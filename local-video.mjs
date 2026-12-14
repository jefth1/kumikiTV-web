// Adaptador para la vista en 127.0.0.1. No recibe URLs de medios arbitrarias.
import http from 'node:http';
import https from 'node:https';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {spawn} from 'node:child_process';
import {lookup} from 'node:dns/promises';
import {randomBytes} from 'node:crypto';
import worker, {publicIPv4} from './worker.mjs';

export const env={KUMIKI_SESSION_KEY:randomBytes(32).toString('base64'),requestUpstream:localFetch};
const localUser=randomBytes(16).toString('hex');

async function localFetch(url,{headers,signal}){
 const {address}=await lookup(url.hostname,{family:4});
 if(!publicIPv4(address))throw Error('Destino no admitido');
 const client=url.protocol==='https:'?https:http;
 return new Promise((resolve,reject)=>{
   const request=client.get(url,{headers,signal,agent:false,family:4,
     lookup(_name,opts,cb){cb(null,address,4)}
   },incoming=>{
     const out=new Headers();
     for(const key of ['location','content-length','content-type','content-range','accept-ranges']){
       if(incoming.headers[key])out.set(key,incoming.headers[key]);
     }
     const status=incoming.statusCode;
     if([204,205,304].includes(status))incoming.resume();
     resolve(new Response([204,205,304].includes(status)?null:Readable.toWeb(incoming),{status,headers:out}));
   });
   request.on('error',e=>{
     // Solo el tipo de falla: ayuda a saber si el servidor de video acepta HTTPS.
     if(e.name!=='AbortError'||url.protocol==='https:')console.log(new Date().toTimeString().slice(0,8),'sin conexión',url.protocol.slice(0,-1),'puerto',url.port||(url.protocol==='https:'?443:80),e.code||e.name);
     reject(e);
   });
 });
}
// FFmpeg lee las películas a través de esta entrada, que admite saltos. Recibe una clave de un
// solo uso en 127.0.0.1 y nunca la dirección del proveedor ni los datos de la cuenta.
const inputs=new Map(),facts=new Map();
function openInput(origin,path,headers){
 const key=randomBytes(24).toString('hex');
 inputs.set(key,{url:origin+path,headers});
 return {url:origin+'/entrada/'+key,close:()=>inputs.delete(key)};
}
export async function serveInput(req,res){
 const source=inputs.get(req.url.slice('/entrada/'.length));
 if(!source||req.method!=='GET'||req.headers['sec-fetch-site']){res.writeHead(404);res.end();return}
 try{
   const headers=new Headers(source.headers);
   if(req.headers.range)headers.set('range',req.headers.range);
   let reply=await worker.fetch(new Request(source.url,{headers}),env);
   // El servicio puede tardar un momento en soltar la conexión anterior.
   if([403,429,502].includes(reply.status)){
     await reply.body?.cancel();await new Promise(done=>setTimeout(done,1200));
     if(res.destroyed)return;
     reply=await worker.fetch(new Request(source.url,{headers}),env);
   }
   if(res.destroyed){await reply.body?.cancel();return}
   res.writeHead(reply.status,Object.fromEntries(reply.headers));
   await pipeline(Readable.fromWeb(reply.body),res);
 }catch{res.destroy()}
}
// Duración y formato de una película. Se pregunta una vez y se recuerda mientras corre la vista.
function inspect(input,name){
 if(facts.has(name))return facts.get(name);
 const found=new Promise(done=>{
   const child=spawn('ffprobe',['-v','error','-protocol_whitelist','http,tcp','-show_entries','format=duration:stream=codec_type,codec_name,pix_fmt','-of','json',input.url],{stdio:['ignore','pipe','ignore'],timeout:25000});
   let text='';child.stdout.on('data',part=>{if(text.length<200000)text+=part});
   child.on('error',()=>done(null));
   child.on('close',()=>{try{
     const data=JSON.parse(text),film=data.streams.find(s=>s.codec_type==='video');
     done(film?{total:Number(data.format?.duration)||0,copy:film.codec_name==='h264'&&film.pix_fmt==='yuv420p'}:null);
   }catch{done(null)}});
 });
 facts.set(name,found);
 if(facts.size>300)facts.delete(facts.keys().next().value);
 found.then(value=>{if(!value)facts.delete(name)});
 return found;
}
// Solo una conversión a la vez: al abrir otro video se detiene la anterior.
let stopCurrent=null;
async function convert(body,res,{input,from=0,copy=false}={}){
 stopCurrent?.();
 // El proceso no recibe direcciones ni credenciales. Solo puede leer el flujo por stdin.
 const child=spawn('ffmpeg',['-nostdin','-loglevel','error',
   ...(input?['-protocol_whitelist','http,tcp','-seekable','1',...(copy?['-noaccurate_seek']:[]),...(from?['-ss',String(from)]:[]),'-i',input.url]:['-protocol_whitelist','pipe','-i','pipe:0']),'-map','0:v:0','-map','0:a:0?','-sn','-dn','-map_metadata','-1',
   // El video H.264 se pasa tal cual: conserva la calidad y salta más rápido.
   ...(copy?['-c:v','copy']:['-vf',"scale=w='min(1280,iw)':h=-2:force_divisible_by=2",'-c:v','libx264','-preset','veryfast',
   '-threads','3','-crf','22','-pix_fmt','yuv420p','-g','48']),'-c:a','aac','-ac','2','-b:a','160k',
   '-movflags','frag_keyframe+empty_moov+default_base_moof','-frag_duration','1000000','-f','mp4','pipe:1'],
   {stdio:['pipe','pipe','ignore']});
 const source=body&&Readable.fromWeb(body);
 const stop=()=>{source?.destroy();input?.close();res.destroy();if(child.exitCode===null&&!child.killed)child.kill('SIGKILL')};
 stopCurrent=stop;
 res.once('close',stop);
 child.on('error',()=>{stop();res.destroy()});
 try{
   res.writeHead(200,{'Content-Type':'video/mp4','Accept-Ranges':'none','Cache-Control':'no-store'});
   await Promise.all([source?pipeline(source,child.stdin).catch(()=>{}):child.stdin.end(),pipeline(child.stdout,res)]);
 }catch{}finally{res.off('close',stop);stop();if(stopCurrent===stop)stopCurrent=null}
}
export async function serveLocal(req,res,origin){
 try{
   if(req.headers['sec-fetch-site']!=='same-origin'||req.method==='POST'&&req.headers.origin!==origin){
     res.writeHead(403);res.end();return;
   }
   const u=new URL(req.url,origin);
   if(u.origin!==origin){res.writeHead(400);res.end();return}
   const matroska=/^\/stream\/[^/]+\/(movie|series)\/\d+\.mkv$/i.test(u.pathname);
   // La página pide ?convertir=1 cuando el navegador no pudo leer el formato original.
   const mkv=!req.headers['x-kumiki-diagnosis']&&(matroska||u.pathname.startsWith('/stream/')&&u.searchParams.has('convertir'));
   const headers=new Headers({'oai-authenticated-user-id':localUser});
   for(const key of ['content-type','x-kumiki','range','cookie'])if(req.headers[key])headers.set(key,req.headers[key]);
   if(mkv)headers.delete('range');
   // Películas y episodios: primero la duración, luego el video desde el segundo pedido.
   const film=mkv&&req.method==='GET'&&/^\/stream\/[^/]+\/((?:movie|series)\/\d+\.[a-z0-9]{1,8})$/i.exec(u.pathname);
   if(film){
     const note=(status,text)=>console.log(new Date().toTimeString().slice(0,8),film[1].replace(/\d+/,'#'),status,text);
     stopCurrent?.();
     const asks=u.searchParams.has('datos');
     const test=!asks&&facts.has(film[1])?null:await worker.fetch(new Request(origin+u.pathname,{headers:{...Object.fromEntries(headers),range:'bytes=0-0'}}),env);
     if(test&&!test.ok){
       note(test.status,'');
       res.writeHead(test.status,Object.fromEntries(test.headers));res.end(Buffer.from(await test.arrayBuffer()));return;
     }
     await test?.body?.cancel();
     const input=openInput(origin,u.pathname,headers);
     let data;
     try{data=await inspect(input,film[1])}catch{}
     if(asks||res.destroyed){
       input.close();note(200,data?'duración '+Math.round(data.total)+' s'+(data.copy?', sin recomprimir':''):'sin datos');
       if(!res.destroyed){res.writeHead(data?200:415,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({total:data?.total||0}))}
       return;
     }
     const from=Math.max(0,Math.min(Number(u.searchParams.get('desde'))||0,data?.total||0));
     note(200,'convirtiendo desde '+Math.round(from)+' s');
     return await convert(null,res,{input,from,copy:data?.copy});
   }
   const init={method:req.method,headers};
   if(req.method==='POST'){
     if(!Number(req.headers['content-length'])||Number(req.headers['content-length'])>24576){res.writeHead(413);res.end();return}
     const chunks=[];for await(const chunk of req)chunks.push(chunk);
     init.body=Buffer.concat(chunks);
   }
   const reply=await worker.fetch(new Request(u,init),env);
   if(!u.pathname.startsWith('/segment/')){
     // Registro sin direcciones ni datos de la cuenta, para saber qué falló.
     const kind=u.pathname.startsWith('/stream/')?u.pathname.split('/').slice(3).join('/').replace(/\d+/,'#'):'cuenta o catálogo';
     if(!reply.ok||kind.includes('#'))console.log(new Date().toTimeString().slice(0,8),kind,reply.status,reply.headers.get('content-type')||'',mkv?'convirtiendo':'');
   }
   if(res.destroyed){await reply.body?.cancel();return}
   if(mkv&&reply.ok&&reply.body)return await convert(reply.body,res);
   res.writeHead(reply.status,Object.fromEntries(reply.headers));
   if(reply.body)await pipeline(Readable.fromWeb(reply.body),res);
   else res.end();
 }catch{
   if(!res.headersSent){res.writeHead(502,{'Content-Type':'application/json'});res.end('{"error":"No se pudo abrir la señal local."}')}
   else res.destroy();
 }
}
