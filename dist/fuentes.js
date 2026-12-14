'use strict';
const Fuentes=(()=>{
 const MAX=16*1024*1024, LIMIT=40000;
 class Aviso extends Error {}
 class Vencida extends Aviso {}
 function url(raw,base){
   if(!raw||raw.length>8192)throw new Aviso('Pega un enlace que empiece con https://.');
   let u;
   try{u=new URL(raw,base)}catch{throw new Aviso('Escribe el enlace completo, incluido https://.')}
   if(u.username||u.password)throw new Aviso('Quita el usuario y la contraseña de la dirección y escríbelos en sus campos.');
   if(u.protocol!=='https:')throw new Aviso('Esta dirección no es segura y no se puede abrir aquí. Pide una que empiece con https://.');
   return u;
 }
 function parse(text,base){
   if(/^#EXT-X-(?:TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE|PART:|MAP:)/im.test(text)){
     if(!base)throw new Aviso('Esta señal HLS necesita el enlace original del manifiesto .m3u8.');
     return {url:base,name:new URL(base).hostname,hls:true};
   }
   const items=[]; const extended=/^#EXTM3U/i.test(text.trimStart().slice(0,10));
   let title='',group='',num=0,image='',skipped=0;
   for(let line of text.split(/\r?\n/)){
     line=line.trim();
     if(!line)continue;
     if(line.startsWith('#')){
       if(/^#EXTINF:/i.test(line)){
         const meta=line.slice(0,4096);
         const attr=key=> (meta.match(new RegExp(key+'="([^"]*)"','i'))||[])[1]||'';
         title=meta.replace(/^(?:[^",]|"[^"]*")*,/,'');
         if(title===meta||!title)title=attr('tvg-name');
         group=attr('group-title');num=Number(attr('tvg-chno'))||0;image=/^https:\/\//i.test(attr('tvg-logo'))?attr('tvg-logo'):'';
       }else if(/^#EXTGRP:/i.test(line))group=line.slice(8);
       continue;
     }
     try{
       if(!/^https?:\/\//i.test(line)&&!extended)throw Error();
       const u=url(line,base);
       items.push({url:u.href,name:(title.trim()||u.hostname).slice(0,180),group:group.trim().slice(0,100),num:num||items.length+1,image,hls:/\.m3u8$/i.test(u.pathname)});
     }catch{skipped++}
     if(items.length>LIMIT)throw new Aviso('La lista supera los 40 000 canales. Usa una lista más pequeña.');
     title=group=image='';num=0;
   }
   if(!items.length)throw new Aviso('Esta lista no trae enlaces que se puedan abrir aquí. Pide una con enlaces https://.');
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
   if(!res.ok)throw new Aviso('Ese enlace no está disponible (código '+res.status+'). Revisa que esté completo.');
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
 const hosted=/^https?:$/.test(location.protocol);
 async function gateway(body,signal){
   const response=await fetch('/api',{method:'POST',headers:{'content-type':'application/json','x-kumiki':'1'},body:JSON.stringify(body),signal,cache:'no-store',redirect:'error'});
   if(!response.ok){
     const info=await response.json().catch(()=>({}));
     throw new (info.vencida?Vencida:Aviso)(info.error||'No se pudo acceder al proveedor.');
   }
   return response;
 }
 // Solo se guarda el token cifrado que entrega el servidor. Nunca la contraseña.
 async function forget(){if(hosted)await gateway({action:'logout'}).catch(()=>{})}
 const fingerprint=async text=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].slice(0,12).map(b=>b.toString(16).padStart(2,'0')).join('');
 // ¿El servidor ya sabe a qué proveedor conectarse?
 async function ready(){
   if(!hosted)return false;
   try{return !!(await (await gateway({action:'estado'},undefined)).json()).directo}catch{return false}
 }
 async function resume(saved,signal,httpMedia=false){
   const info=await (await gateway({action:'renew',token:saved.token,httpMedia},signal)).json();
   if(!info.token)throw new Vencida('Tu sesión venció. Vuelve a entrar.');
   return session({token:info.token,formats:info.formats,id:saved.id,httpMedia,cuenta:info.cuenta});
 }
 async function account(host,user,password,signal,remember=false){
   // Mucha gente escribe http:// por costumbre. Se intenta siempre la versión segura.
   if(!user||!password||[user,password].some(v=>v==='.'||v==='..'))throw new Aviso('Verifica el usuario y la contraseña.');
   if(!host){
     const known=session({user,password,remember,id:crypto.subtle?await fingerprint('|'+user):''});
     await known.bridge(signal);return known;
   }
   const origin=url('https://'+host.replace(/^https?:\/\//i,''));
   origin.search='';origin.hash='';origin.pathname=origin.pathname.replace(/\/(?:player_api\.php|get\.php|xmltv\.php)?$/i,'')+'/';
   const base=origin.href;
   const ready=session({base,user,password,remember,id:crypto.subtle?await fingerprint(base+'|'+user):''});
   await ready.login(signal);
   return ready;
 }
 function session({base='',user='',password='',remember=false,token='',formats=[],id='',httpMedia=false,cuenta=null}){
   async function direct(action,args,signal){
     const api=new URL('player_api.php',base);
     api.search=new URLSearchParams({username:user,password,...(action?{action}:{}),...args});
     const r=await fetch(api,{credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal});
     if(!r.ok)throw new Aviso('Tu servicio no respondió bien (código '+r.status+'). Intenta en unos minutos.');
     return r;
   }
   // Una solicitud a la vez: la primera respuesta fija la cookie que abre los tokens siguientes.
   let line=Promise.resolve();
   function inTurn(task){const next=line.catch(()=>{}).then(task);line=next;return next}
   function bridge(signal,allow=httpMedia){return inTurn(()=>connect(signal,allow))}
   async function connect(signal,allow){
     if(!hosted)return false;
     if(token&&allow===httpMedia)return true;
     const info=await (await gateway(password?{action:'login',base,user,password,remember,httpMedia:allow}:{action:'renew',token,httpMedia:allow},signal)).json();
     if(!info.token)throw new Aviso('No se pudo conectar al servidor privado.');
     token=info.token;formats=info.formats;httpMedia=allow;cuenta=info.cuenta||cuenta;
     return true;
   }
   // Token para volver a entrar después, sin cambiar la ruta que ya funciona.
   function keep(signal){return inTurn(async()=>{
     if(token&&remember||!hosted||!password)return token;
     const info=await (await gateway({action:'login',base,user,password,remember:true,httpMedia},signal)).json();
     return info.token||'';
   })}
   async function login(signal){
   try{
     const info=(await (await direct('',{},signal)).json()).user_info;
     if(String(info?.auth)!=='1')throw new Aviso('Ese usuario o contraseña no coincide. Revísalos e intenta otra vez.');
     if(info.status&&!/^active$/i.test(info.status))throw new Aviso('Tu cuenta no está activa. Escríbele a quien te la activó para renovarla.');
     formats=info.allowed_output_formats||[];
     cuenta={vence:Number(info.exp_date)||0,activas:Number(info.active_cons)||0,maximas:Number(info.max_connections)||0};
   }catch(e){
     if(signal.aborted||e instanceof Aviso&&/cuenta|contraseña/.test(e.message))throw e;
     if(!await bridge(signal))throw new Aviso('No pudimos conectarnos a tu servicio desde esta copia. Abre kumikiTV en su página.');
   }
   }
   async function query(action,args,signal){
     let res;
     if(!token){
       try{res=await direct(action,args,signal)}
       catch(e){if(signal.aborted||!await bridge(signal))throw e}
     }
     if(!res)res=await gateway({token,action,...args},signal);
     let data;
     try{data=JSON.parse((await read(res,true)).replace(/^\uFEFF/,''))}
     catch(e){if(e instanceof Aviso)throw e;throw new Aviso('El proveedor devolvió datos ilegibles.')}
     if(data?.user_info&&String(data.user_info.auth)!=='1')throw new Aviso('El proveedor rechazó la cuenta.');
     return data;
   }
   function item(v,kind,groups,parent=''){
     const id=kind==='series'?v.series_id:kind==='episode'?v.id||v.stream_id:v.stream_id;
     if(!/^\d{1,16}$/.test(id))return null;
     const group=groups.get(String(v.category_id))||parent||'';
     const title=String(v.name||v.title||'Título '+id).slice(0,200);
     let image=v.stream_icon||v.cover||v.info?.movie_image||'';
     if(typeof image!=='string'||!/^https:\/\//i.test(image)||image.length>4096)image='';
     const num=Number(v.num)||0,added=Number(v.added||v.last_modified)||0;
     const ext=kind==='live'?(/\bts\b/i.test(String(formats))&&!/m3u8/i.test(String(formats))?'ts':'m3u8'):/^[a-z0-9]{1,8}$/i.test(v.container_extension)?v.container_extension:'mp4';
     return {kind,id:String(id),name:title,image,group,ext,num,added,url:kind+':'+id,year:String(v.year||'').slice(0,4)};
   }
   function stream(v,ext,relay=!!token){
     const path={live:'live',vod:'movie',episode:'series'}[v.kind];
     const src=relay?location.origin+'/stream/'+token+'/'+path+'/':base+path+'/'+encodeURIComponent(user)+'/'+encodeURIComponent(password)+'/';
     return {src:src+v.id+'.'+ext,hls:ext==='m3u8',ts:ext==='ts',relay};
   }
   async function section(kind,signal,progress){
     const action=kind==='series'?'get_series':'get_'+kind+'_streams';
     let categories=[];
     try{categories=await query('get_'+kind+'_categories',{},signal)}catch(e){if(signal.aborted)throw e}
     const groups=new Map((Array.isArray(categories)?categories:[]).filter(Boolean).map(g=>[String(g.category_id),String(g.category_name||'').slice(0,140)]));
     const convert=rows=>{
       if(!Array.isArray(rows))throw new Aviso('El servidor no devolvió una lista de títulos.');
       return rows.filter(Boolean).map(v=>item(v,kind,groups)).filter(Boolean);
     };
     try{return convert(await query(action,{},signal))}
     catch(e){
       if(signal.aborted||!groups.size||!/16 MB|demasiado grande/.test(e.message))throw e;
       const rows=new Map();
       for(const category_id of groups.keys()){
         const part=convert(await query(action,{category_id},signal));
         for(const row of part)rows.set(row.url,row);
         progress([...rows.values()]);
       }
       return [...rows.values()];
     }
   }
   async function episodes(series,signal){
     const result=await query('get_series_info',{series_id:series.id},signal);
     const rows=[];
     for(const [season,entries] of Object.entries(result?.episodes||{})){
       if(!Array.isArray(entries))continue;
       for(const ep of entries){
         if(!ep)continue;
         const entry=item(ep,'episode',new Map(),'Temporada '+(ep.season??season));
         if(!entry)continue;
         entry.num=Number(ep.episode_num)||rows.filter(r=>r.group===entry.group).length+1;
         // El proveedor suele repetir "Serie - S01E01 - Título". Aquí solo interesa el título.
         entry.name=entry.name.replace(/^.*?\bS\d{1,3}\s?E\d{1,4}\b[\s\-–—:·.]*/i,'').trim()||'Episodio '+entry.num;
         entry.serie=series.name;entry.image=entry.image||series.image;
         rows.push(entry);
       }
     }
     const plot=String(result?.info?.plot||result?.info?.description||'').slice(0,600);
     return {rows,plot};
   }
   const text=raw=>{try{return new TextDecoder().decode(Uint8Array.from(atob(String(raw)),c=>c.charCodeAt(0))).trim()}catch{return String(raw||'').trim()}};
   async function program(item,signal){
     const data=await query('get_short_epg',{stream_id:item.id},signal);
     const now=Date.now()/1000;
     const shows=(Array.isArray(data?.epg_listings)?data.epg_listings:[]).map(p=>({title:text(p.title).slice(0,140),from:Number(p.start_timestamp)||0,to:Number(p.stop_timestamp)||0})).filter(p=>p.title&&p.to>now);
     return {now:shows.find(p=>p.from<=now)||null,next:shows.find(p=>p.from>now)||null};
   }
   return {id,program,info:()=>cuenta,login,keep,section,episodes,stream,bridge,relayed:()=>!!token,direct:()=>!!password,allowsHTTP:()=>httpMedia};
 }
 return {url,parse,remote,local,account,ready,resume,forget,Aviso,Vencida};
})();
