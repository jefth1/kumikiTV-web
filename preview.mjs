// Vista de desarrollo. Solo se sirven los archivos públicos de la interfaz.
import {serveLocal,serveInput} from './local-video.mjs';
import {createServer} from 'node:http';
import {watch} from 'node:fs';
import {readFile, lstat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const port=8775;
const host='127.0.0.1';
const root=fileURLToPath(new URL('./dist/',import.meta.url));
const types={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',webp:'image/webp',png:'image/png',woff2:'font/woff2',txt:'text/plain; charset=utf-8'};
const clients=new Set();
const script=`
const changes=new EventSource('/__cambios');
changes.onmessage=({data})=>{
 if(data==='css'){
  const css=document.querySelector('link[rel=stylesheet]');
  css.href='estilo.css?v='+Date.now();
 }else location.reload();
};`;
let timer,refresh=false;
for(const dir of [root,root+'assets']){
 watch(dir,(_event,name)=>{
   if(!name||!Object.hasOwn(types,name.split('.').pop()))return;
   if(name!=='estilo.css')refresh=true;
   clearTimeout(timer);
   timer=setTimeout(()=>{
     for(const client of clients)client.write('data: '+(refresh?'reload':'css')+'\n\n');
     refresh=false;
   },150);
 });
}
const server=createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('X-Frame-Options','DENY');
 const send=(code,type,body)=>{res.writeHead(code,{'Content-Type':type});res.end(body)};
 if(req.headers.host!==host+':'+port||req.headers['sec-fetch-site']==='cross-site'&&req.headers['sec-fetch-mode']!=='navigate')return send(403,'text/plain','Acceso local');
 const path=req.url.split('?')[0];
 if(path.startsWith('/entrada/'))return serveInput(req,res);
 if(path==='/api'||path.startsWith('/stream/')||path.startsWith('/segment/'))return serveLocal(req,res,'http://'+host+':'+port);
 if(!['GET','HEAD'].includes(req.method))return send(405,'text/plain','');
 if(path==='/__cambios'){
   res.writeHead(200,{'Content-Type':'text/event-stream','Connection':'keep-alive'});
   res.write(': conectado\n\n');
   clients.add(res);
   res.on('close',()=>clients.delete(res));
   return;
 }
 if(path==='/__vista.js')return send(200,types.js,script);
 const file=path==='/'?'index.html':path.slice(1);
 const type=types[file.split('.').pop()];
 if(!type||!(/^(?:assets\/)?[\w-][\w.-]*$/.test(file)))return send(404,'text/plain','');
 try{
   if(!(await lstat(root+file)).isFile())return send(404,'text/plain','');
   let content=await readFile(root+file);
   if(file==='index.html')content=content.toString().replace('<title>kumikiTV','<title>Vista local · kumikiTV').replace('</head>','<script defer src="/__vista.js"></script></head>');
   send(200,type,content);
 }catch{send(404,'text/plain','')}
});
server.listen(port,host,()=>console.log('Vista local de kumikiTV en http://'+host+':'+port+'/'));
