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
   request.on('error',reject);
 });
}
// Solo una conversión a la vez: al abrir otro video se detiene la anterior.
let stopCurrent=null;
async function convert(body,res,matroska){
 stopCurrent?.();
 // El proceso no recibe direcciones ni credenciales. Solo puede leer el flujo por stdin.
 const child=spawn('ffmpeg',['-nostdin','-loglevel','error','-protocol_whitelist','pipe',
   ...(matroska?['-f','matroska']:[]),'-i','pipe:0','-map','0:v:0','-map','0:a:0?','-sn','-dn','-map_metadata','-1',
   '-vf',"scale=w='min(1280,iw)':h=-2:force_divisible_by=2",'-c:v','libx264','-preset','veryfast',
   '-threads','3','-crf','22','-pix_fmt','yuv420p','-g','48','-c:a','aac','-ac','2','-b:a','160k',
   '-movflags','frag_keyframe+empty_moov+default_base_moof','-frag_duration','1000000','-f','mp4','pipe:1'],
   {stdio:['pipe','pipe','ignore']});
 const input=Readable.fromWeb(body);
 const stop=()=>{input.destroy();res.destroy();if(child.exitCode===null&&!child.killed)child.kill('SIGKILL')};
 stopCurrent=stop;
 res.once('close',stop);
 child.on('error',()=>{stop();res.destroy()});
 try{
   res.writeHead(200,{'Content-Type':'video/mp4','Accept-Ranges':'none','Cache-Control':'no-store'});
   await Promise.all([pipeline(input,child.stdin).catch(()=>{}),pipeline(child.stdout,res)]);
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
   if(mkv&&reply.ok&&reply.body)return await convert(reply.body,res,matroska);
   res.writeHead(reply.status,Object.fromEntries(reply.headers));
   if(reply.body)await pipeline(Readable.fromWeb(reply.body),res);
   else res.end();
 }catch{
   if(!res.headersSent){res.writeHead(502,{'Content-Type':'application/json'});res.end('{"error":"No se pudo abrir la señal local."}')}
   else res.destroy();
 }
}
