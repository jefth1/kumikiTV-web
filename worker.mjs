// Las peticiones externas no heredan cookies ni cabeceras del visitante.
// Cada navegador recibe una cookie HttpOnly propia. El token cifrado solo se abre junto con ella,
// así que copiar el token o un enlace de video no sirve en otro equipo.
// Para abrir el sitio sin cuenta de ChatGPT hay que definir KUMIKI_PROVIDERS con los dominios
// permitidos, separados por comas. Sin esa lista, el servidor sigue exigiendo la identidad de Sites.
const enc=new TextEncoder(),dec=new TextDecoder();
function binary(s){
 const data=atob(s),bytes=new Uint8Array(data.length);
 for(let i=0;i<data.length;i++)bytes[i]=data.charCodeAt(i);
 return bytes;
}
const headers={'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','cross-origin-resource-policy':'same-origin'};
function json(data,status=200){return Response.json(data,{status,headers})}
function deny(error,status=400,extra){throw json({error,...extra},status)}
const HOURS=3600000,REMEMBER_DAYS=30;
function cookieName(secure){return (secure?'__Host-':'')+'kumiki'}
function visitor(req,secure){
 const found=(req.headers.get('cookie')||'').split(/;\s*/).find(c=>c.startsWith(cookieName(secure)+'='));
 const id=found?.slice(found.indexOf('=')+1);
 return /^[a-f0-9]{64}$/.test(id||'')?id:'';
}
function newVisitor(){return [...crypto.getRandomValues(new Uint8Array(32))].map(b=>b.toString(16).padStart(2,'0')).join('')}
function cookie(id,secure,age){return cookieName(secure)+'='+id+'; Path=/; HttpOnly; SameSite=Strict'+(secure?'; Secure':'')+(age===undefined?'':'; Max-Age='+age)}
function providers(env){
 return String(env.KUMIKI_PROVIDERS||'').toLowerCase().split(/[\s,]+/).filter(Boolean).map(p=>'https://'+p.replace(/^https?:\/\//,'').replace(/\/+$/,'')+'/').filter(p=>URL.canParse(p));
}
// Con un solo proveedor, el cliente puede entrar sin escribir la dirección.
function onlyProvider(env){const list=providers(env);return list.length===1?list[0]:''}
function authorize(base,env,uid){
 const list=providers(env);
 if(list.length){
   if(!list.some(p=>new URL(p).hostname===new URL(base).hostname))deny('Esta dirección no está habilitada en kumikiTV. Revísala con quien activó tu cuenta.',403);
 }else if(!uid)deny('kumikiTV todavía no está abierto al público. Avisa a quien activó tu cuenta.',403);
}
// Freno por instancia contra quien intente adivinar contraseñas. No sustituye un límite global.
const attempts=new Map();
function throttle(req){
 const ip=req.headers.get('cf-connecting-ip');
 if(!ip)return ()=>{};
 const now=Date.now();
 if(attempts.size>5000)attempts.clear();
 const recent=(attempts.get(ip)||[]).filter(t=>now-t<10*60000);
 if(recent.length>=10)deny('Demasiados intentos. Espera 10 minutos y vuelve a probar.',429);
 attempts.set(ip,[...recent,now]);
 return ()=>attempts.delete(ip);
}
function check(url){
 const u=new URL(url);
 if(u.protocol!=='https:'||u.username||u.password||u.href.length>8192||
 !/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(u.hostname)||
 /(^|\.)(localhost|local|internal|lan|home|test|invalid|arpa|chatgpt\.site)$/i.test(u.hostname))deny('Esa dirección no es válida. Revísala con quien activó tu cuenta.');
 return u;
}
// Las credenciales de inicio siempre van a un dominio HTTPS. Una señal puede pasar a otro
// nodo público. El video sin cifrar (HTTP) exige que la persona lo acepte: muchos proveedores
// incluyen los datos de la cuenta en ese enlace, y el aviso de la página lo dice.
export function publicIPv4(address){
 if(!/^\d+\.\d+\.\d+\.\d+$/.test(address))return false;
 const [a,b,c,d]=address.split('.').map(Number);
 return !([a,b,c,d].some(n=>n>255)||[0,10,127].includes(a)||a>=224||a===100&&b>=64&&b<=127||a===169&&b===254||
      a===172&&b>=16&&b<=31||a===192&&(b===168||b===0||b===88&&c===99)||
      a===198&&([18,19].includes(b)||b===51&&c===100)||a===203&&b===0&&c===113);
}
function mediaTarget(value,base,session){

 const u=new URL(value,base);
 const upgrade=u.protocol==='http:';
 if(upgrade&&session?.httpMedia===true){
   const secure=new URL(u);
   secure.protocol='https:';
   mediaTarget(secure,base);
   return u;
 }
 if(upgrade){
   u.protocol='https:';
   if(u.hostname===base.hostname&&base.port&&!u.port)u.port=base.port;
 }
 const ip=/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname);
 if(u.protocol!=='https:'||u.username||u.password||u.href.length>8192)deny('Redirección de video no permitida.',422);
 if(ip){
   if(!publicIPv4(u.hostname))
     deny('El proveedor redirigió el video a una red reservada.',403);
 }else check(u);

 return u;
}
async function limited(r,max){
 if(Number(r.headers.get('content-length'))>max)deny('Respuesta demasiado grande. Selecciona una categoría.',413);
 const reader=r.body?.getReader();
 if(!reader)deny('Sin respuesta del proveedor.',502);
 const chunks=[];let size=0;
 for(;;){
  const {value,done}=await reader.read();if(done)break;
  if((size+=value.length)>max){await reader.cancel();deny('Respuesta demasiado grande. Selecciona una categoría.',413)}
  chunks.push(value);
 }
 const bytes=new Uint8Array(size);let i=0;
 for(const part of chunks){bytes.set(part,i);i+=part.length}
 return dec.decode(bytes);
}
async function sessionCipher(env,id){
 const key=await crypto.subtle.importKey('raw',binary(env.KUMIKI_SESSION_KEY),'AES-GCM',false,['encrypt','decrypt']);
 const params=iv=>({name:'AES-GCM',iv,additionalData:enc.encode(id)});
 return {
  async seal(data){
   const iv=crypto.getRandomValues(new Uint8Array(12));
   const buf=await crypto.subtle.encrypt(params(iv),key,enc.encode(JSON.stringify(data)));
   return btoa(String.fromCharCode(...iv,...new Uint8Array(buf))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  },
  async open(s){
   try{
    if(!s||s.length>18000)throw Error();
    const b=binary(s.replaceAll('-','+').replaceAll('_','/'));
    const v=JSON.parse(dec.decode(await crypto.subtle.decrypt(params(b.slice(0,12)),key,b.slice(12))));
    if(v.exp>Date.now())return v;
   }catch{}
   deny('Tu sesión venció. Vuelve a entrar.',401,{vencida:true});
  }
 };
}
// Servidores de video que hace poco no aceptaron HTTPS, para no esperarlos en cada intento.
const insecure=new Map();
async function requestProvider(env,url,media=false,range='',session=null){
 let upgraded=false,fallback='';
 const h={'User-Agent':'kumikiTV/1.0','Accept':'*/*'};
 if(media&&/^bytes=\d*-\d*$/.test(range))h.Range=range;
 for(let hop=0;hop<5;hop++){
   const u=media?mediaTarget(url,new URL(url),session):check(url);
   if(upgraded&&!fallback&&insecure.get(u.host)>Date.now())deny('El proveedor envió una señal HTTP y su servidor no aceptó HTTPS.',426);
   // Si HTTPS no responde en el puerto que dio el proveedor, se prueba el puerto normal de HTTPS.
   const second=()=>{
     if(!upgraded)return false;
     if(!fallback&&u.port){fallback=u.host;u.port='';url=u.href;return true}
     insecure.set(fallback||u.host,Date.now()+10*60000);
     if(insecure.size>500)insecure.delete(insecure.keys().next().value);
     return false;
   };
   const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),upgraded?5000:media?18000:40000);
   let r;
   try{r=await (env.requestUpstream||fetch)(u,{method:'GET',headers:h,redirect:'manual',signal:ctrl.signal,cache:'no-store'})}catch{
     if(second())continue;
     if(upgraded)deny('El proveedor envió una señal HTTP y su servidor no aceptó HTTPS.',426);
     if(media)deny('No se pudo conectar de forma segura al servidor de video.',ctrl.signal.aborted?504:525);
     deny('No pudimos conectarnos a tu servicio. Revisa tu internet o intenta en unos minutos.',502);
   }finally{clearTimeout(timer)}
   if(r.status>=300&&r.status<400&&r.headers.has('location')){
     const next=new URL(r.headers.get('location'),u);
     const target=media?mediaTarget(next,u,session):check(next);
     upgraded=next.protocol==='http:'&&target.protocol==='https:';
     if(!media&&target.origin!==u.origin)deny('Usa la dirección final del proveedor sin redirecciones.');
     await r.body?.cancel();url=target.href;continue;
   }
   if(!r.ok){
    // Algunos servidores alojados no pueden abrir direcciones numéricas.
    const blocked=media&&r.status===403&&/^[\d.]+$/.test(u.hostname)&&/\b1003\b/.test(await limited(r,4096).catch(()=>''));
    if(blocked)deny('La web publicada no puede abrir el servidor de video de este proveedor.',421);
    await r.body?.cancel().catch(()=>{});
    if(second())continue;
    if(upgraded)deny('La señal redirige a HTTP y el servidor rechazó HTTPS (código '+r.status+').',426);
    if([401,403].includes(r.status))deny(media?'Tu servicio no dejó abrir este video. Puede haber otra pantalla usando tu cuenta.':'Ese usuario o contraseña no coincide. Revísalos e intenta otra vez.',r.status);
    if(media)console.info('kumiki:upstream:'+r.status);
    deny('El proveedor respondió con código '+r.status+'.',[404,410,416,429].includes(r.status)?r.status:502);
   }
   return {r,u};
 }
 deny('El servidor redirigió demasiadas veces.',502);
}
const actions=new Set(['get_live_streams','get_vod_streams','get_series','get_live_categories','get_vod_categories','get_series_categories','get_series_info','get_short_epg']);
async function api(req,env,uid,secure){
 if(!req.headers.get('content-type')?.startsWith('application/json')||req.headers.get('x-kumiki')!=='1')deny('Solicitud no permitida.',403);
 const data=JSON.parse(await limited(req,24576));
 let session;
 if(data.action==='estado')return json({directo:!!onlyProvider(env)});
 if(data.action==='logout')return new Response(null,{status:204,headers:{...headers,'set-cookie':cookie('',secure,0)}});
 const known=visitor(req,secure),id=known||newVisitor(),cipher=await sessionCipher(env,id);
 const login=data.action==='login'||data.action==='renew';
 let passed=()=>{};
 if(data.action==='renew'){
   const old=await cipher.open(data.token);
   if(!old.base)deny('Acción no disponible.');
   authorize(old.base,env,uid);
   session={...old,httpMedia:data.httpMedia===undefined?old.httpMedia:data.httpMedia===true};
 }else if(login){
   const {user,password}=data,base=data.base||onlyProvider(env);
   if(!base)deny('Escribe la dirección de tu servicio.');
   const origin=check(base);
   if(origin.search||origin.hash||!origin.pathname.endsWith('/')||base.length>2048||![user,password].every(s=>typeof s==='string'&&s.length>0&&s.length<=256&&!/^\.{1,2}$/.test(s)))deny('Verifica los datos de conexión.');
   authorize(origin.href,env,uid);
   passed=throttle(req);
   session={base:origin.href,user,password,httpMedia:data.httpMedia===true,remember:data.remember===true};
 }else{
   session=await cipher.open(data.token);
   if(session.base)authorize(session.base,env,uid);
   if(!session.base||!actions.has(data.action))deny('Acción no disponible.');
 }
 const u=new URL('player_api.php',session.base);
 u.searchParams.set('username',session.user);u.searchParams.set('password',session.password);
 if(!login)u.searchParams.set('action',data.action);
 if(data.action==='get_short_epg')u.searchParams.set('limit','2');
 for(const k of ['series_id','category_id','stream_id'])if(/^\d{1,16}$/.test(data[k]))u.searchParams.set(k,data[k]);
 const {r}=await requestProvider(env,u);
 if(!login)return new Response(r.body,{headers:{...headers,'content-type':'application/json','content-security-policy':"default-src 'none'"}});
 const text=await limited(r,1024*1024);
 // Algunos paneles contestan con una página HTML y un código, en vez de JSON, cuando rechazan la cuenta.
 if(/\bINVALID_CREDENTIALS\b/.test(text))deny('Ese usuario o contraseña no coincide. Revísalos e intenta otra vez.',401,{vencida:data.action==='renew'});
 if(/^\s*</.test(text)&&/\b(EXPIRED|BANNED|DISABLED)\b/.test(text))deny('Tu cuenta no está activa. Escríbele a quien te la activó para renovarla.',403);
 const info=JSON.parse(text).user_info;
 if(String(info?.auth)!=='1')deny('Ese usuario o contraseña no coincide. Revísalos e intenta otra vez.',401,{vencida:data.action==='renew'});
 if(info.status&&!/^active$/i.test(info.status))deny('Tu cuenta no está activa. Escríbele a quien te la activó para renovarla.',403);
 passed();
 session.exp=Date.now()+(session.remember?REMEMBER_DAYS*24:12)*HOURS;
 const reply=json({token:await cipher.seal(session),formats:info.allowed_output_formats||[],httpMedia:session.httpMedia,
   cuenta:{vence:Number(info.exp_date)||0,activas:Number(info.active_cons)||0,maximas:Number(info.max_connections)||0}});
 reply.headers.append('set-cookie',cookie(id,secure,session.remember?REMEMBER_DAYS*24*3600:undefined));
 return reply;
}
async function media(req,cipher,path,env,uid){
 const [,route,s,kind,file]=path.split('/');
 const data=await cipher.open(s);
 if(data.base)authorize(data.base,env,uid);
 let target,playlist=false;
 if(route==='stream'&&data.base&&['live','movie','series'].includes(kind)&&/^\d{1,16}\.[a-z0-9]{1,8}$/i.test(file)){
   target=data.base+[kind,encodeURIComponent(data.user),encodeURIComponent(data.password),file].join('/');
   playlist=file.endsWith('.m3u8');
 }else if(route==='segment'&&data.target){target=data.target;playlist=data.playlist}
 else deny('Señal inválida.',422);
 const {r,u}=await requestProvider(env,target,true,req.headers.get('range')||'',data);
 const type=(r.headers.get('content-type')||'').split(';')[0].toLowerCase();
 const common={...headers,'content-security-policy':"default-src 'none'; sandbox"};
 if(playlist||/mpegurl/i.test(type)||u.pathname.endsWith('.m3u8')){
   const txt=await limited(r,2*1024*1024);
   if(!txt.trimStart().startsWith('#EXTM3U'))deny('El proveedor no envió HLS.',422);
   const lines=txt.split(/\r?\n/);
   if(lines.length>30000)deny('Manifiesto demasiado largo.',413);
   async function link(value,isPlaylist){
     const uri=mediaTarget(value,u,data);
     return '/segment/'+await cipher.seal({target:uri.href,exp:data.exp,playlist:isPlaylist,httpMedia:data.httpMedia,user:data.user,password:data.password});
   }
   const mapped=await Promise.all(lines.map(async(line,i)=>{
     if(!line.trim())return line;
     if(!line.startsWith('#'))return link(line.trim(),/^#EXT-X-STREAM-INF:/.test(lines[i-1]));
     const attr=line.match(/\bURI="([^"]+)"/);
     return attr?line.replace(attr[0],'URI="'+await link(attr[1],/^#EXT-X-(MEDIA|I-FRAME-STREAM-INF):/.test(line))+'"'):line;
   }));
   return new Response(mapped.join('\n'),{headers:{...common,'content-type':'application/vnd.apple.mpegurl'}});
 }
 if(type==='text/html'||type.includes('json'))deny('El servidor devolvió una página en lugar de video.',422);
 const ext=(file||u.pathname).split('.').pop().toLowerCase();
 common['content-type']=/^(audio|video)\/[a-z0-9.+-]+$/.test(type)||type==='text/vtt'?type:({mp4:'video/mp4',m4s:'video/mp4',ts:'video/mp2t',webm:'video/webm',mkv:'video/x-matroska',vtt:'text/vtt'}[ext]||'application/octet-stream');
 for(const key of ['accept-ranges','content-range','content-length'])if(r.headers.has(key))common[key]=r.headers.get(key);
 return new Response(r.body,{status:r.status,headers:common});
}
export default {async fetch(req,env){
 try{
  const u=new URL(req.url),path=u.pathname;
  if(/^\/(stream\/|segment\/|api$)/.test(path)){
   const uid=req.headers.get('oai-authenticated-user-id');
   if(req.headers.get('sec-fetch-site')==='cross-site')deny('Solicitud no permitida.',403);
   const secure=u.protocol==='https:';
   if(path==='/api'&&req.method==='POST')return await api(req,env,uid,secure);
   if(req.method==='GET'){
     const id=visitor(req,secure);
     if(!id)deny('Tu sesión venció. Vuelve a entrar.',401,{vencida:true});
     return await media(req,await sessionCipher(env,id),path,env,uid);
   }
   deny('Método no permitido.',405);
  }
  const asset=assets[path==='/'?'/index.html':path];
  if(!Array.isArray(asset))return new Response('No encontrado',{status:404});
  return new Response(binary(asset[1]),{headers:{...headers,'content-type':asset[0],'cache-control':path.startsWith('/assets/')?'private, max-age=86400':'no-store'}});
 }catch(e){
   if(e instanceof Response)return e;
   return json({error:e instanceof SyntaxError?'Esa dirección no corresponde a un servicio de TV. Revísala con quien activó tu cuenta.':'No pudimos conectarnos a tu servicio. Revisa la dirección o intenta en unos minutos.'},502);
 }
}};
