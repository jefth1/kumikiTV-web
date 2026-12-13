'use strict';
const Fuentes=(()=>{
 const MAX=16*1024*1024, LIMIT=40000;
 class Aviso extends Error {}
 function url(raw,base){
   if(!raw||raw.length>8192)throw new Aviso('Pega un enlace HTTPS válido.');
   let u;
   try{u=new URL(raw,base)}catch{throw new Aviso('Escribe el enlace completo, incluido https://.')}
   if(u.protocol!=='https:'||u.username||u.password)throw new Aviso('Usa HTTPS y evita incluir usuario y contraseña antes del dominio.');
   return u;
 }
 function parse(text,base){
   if(/^#EXT-X-(?:TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE|PART:|MAP:)/im.test(text)){
     if(!base)throw new Aviso('Esta señal HLS necesita el enlace original del manifiesto .m3u8.');
     return {url:base,name:new URL(base).hostname,hls:true};
   }
   const items=[]; const extended=/^#EXTM3U/i.test(text.trimStart().slice(0,10));
   let title='',group='',skipped=0;
   for(let line of text.split(/\r?\n/)){
     line=line.trim();
     if(!line)continue;
     if(line.startsWith('#')){
       if(/^#EXTINF:/i.test(line)){
         const meta=line.slice(0,4096);
         const attr=key=> (meta.match(new RegExp(key+'="([^"]*)"','i'))||[])[1]||'';
         title=meta.replace(/^(?:[^",]|"[^"]*")*,/,'');
         if(title===meta||!title)title=attr('tvg-name');
         group=attr('group-title');
       }else if(/^#EXTGRP:/i.test(line))group=line.slice(8);
       continue;
     }
     try{
       if(!/^https?:\/\//i.test(line)&&!extended)throw Error();
       const u=url(line,base);
       items.push({url:u.href,name:(title.trim()||u.hostname).slice(0,180),group:group.trim().slice(0,100),hls:/\.m3u8$/i.test(u.pathname)});
     }catch{skipped++}
     if(items.length>LIMIT)throw new Aviso('La lista supera los 40 000 canales. Usa una lista más pequeña.');
     title=group='';
   }
   if(!items.length)throw new Aviso('La lista no contiene enlaces HTTPS compatibles.');
   return {items,skipped};
 }
 async function read(res,strict){
   const tooLarge=new Aviso('La lista supera los 16 MB. Abre una lista más pequeña.');
   if(Number(res.headers.get('content-length'))>MAX){if(strict)throw tooLarge;return null}
   if(!res.body?.getReader)throw new Aviso('Este navegador no permite leer la lista de forma segura.');
   const reader=res.body.getReader(),decoder=new TextDecoder();
   let size=0,text='';
   try{
     for(;;){
       const {value,done}=await reader.read();
       if(done)break;
       size+=value.length;
       if(size>MAX)throw tooLarge;
       text+=decoder.decode(value,{stream:true});
       if(!strict&&size>256&&!/^\s*(#|https:\/\/)/i.test(text))return null;
     }
     return text+decoder.decode();
   }finally{reader.cancel().catch(()=>{})}
 }
 async function remote(u,signal){
   const hls=/\.m3u8$/i.test(u.pathname);
   const direct={url:u.href,name:u.hostname,hls};
   if(/\.(mp4|m4v|mp3|m4a|webm|wav|ogg|mov|opus|aac|ogv)$/i.test(u.pathname))return direct;
   const list=/\.(m3u|txt)$|\/get\.php$/i.test(u.pathname);
   let res;
   try{res=await fetch(u,{signal,credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'})}
   catch(e){
     if(list||signal.aborted)throw e;
     return direct;
   }
   if(!res.ok)throw new Aviso('El servidor respondió con el código '+res.status+'. Revisa el enlace y los permisos.');
   const type=res.headers.get('content-type')||'';
   if(/text\/html/i.test(type))throw new Aviso('Ese enlace abre una página web. Usa la dirección directa del video o de la lista.');
   if(/^(video|audio)\//i.test(type)&&!/mpegurl/i.test(type)){res.body?.cancel();return direct}
   const txt=await read(res,list||hls||/mpegurl/i.test(type));
   if(!list&&!hls&&(!txt||!/^\s*(#|https:\/\/)/i.test(txt)))return direct;
   return parse(txt||'',url(res.url).href);
 }
 async function local(file){
   if(/\.(m3u8?|txt)$/i.test(file.name)){
     if(file.size>MAX)throw new Aviso('La lista supera los 16 MB.');
     return parse(await file.text());
   }
   return {name:file.name,url:URL.createObjectURL(file),local:true};
 }
 async function account(host,user,key,kind,signal){
   const origin=url(host);
   if(!user||!key||[user,key].some(v=>v==='.'||v==='..'))throw new Aviso('Verifica el usuario y la contraseña.');
   origin.search='';origin.hash='';origin.pathname=origin.pathname.replace(/\/(?:player_api\.php|get\.php)?$/,'')+'/';
   const api=new URL('player_api.php',origin);
   api.search=new URLSearchParams({username:user,password:key,action:'get_'+kind+'_streams'});
   const res=await fetch(api,{credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});
   if(!res.ok)throw new Aviso('El proveedor rechazó la conexión. Revisa tus datos de acceso.');
   let data;
   const body=await read(res,true);
   try{data=JSON.parse(body)}catch{throw new Aviso('El servidor no devolvió un catálogo Xtream válido.')}
   if(!Array.isArray(data)||!data.length)throw new Aviso('No hay contenido disponible. Revisa la cuenta o cambia de catálogo.');
   if(data.length>LIMIT)throw new Aviso('El catálogo supera los 40 000 títulos.');
   const live=kind==='live',prefix=origin.href+(live?'live':'movie')+'/'+encodeURIComponent(user)+'/'+encodeURIComponent(key)+'/';
   const items=data.filter(v=>v&&/^\d+$/.test(v.stream_id)).map(v=>{
     const ext=live?'m3u8':(/^[a-z0-9]{2,6}$/i.test(v.container_extension)?v.container_extension:'mp4');
     return {url:prefix+v.stream_id+'.'+ext,name:String(v.name||v.stream_id).slice(0,180),group:v.category_id?'Grupo '+String(v.category_id).slice(0,16):'',hls:live};
   });
   if(!items.length)throw new Aviso('El catálogo no tiene canales compatibles.');
   return {items};
 }
 return {url,parse,remote,local,account,Aviso};
})();
