'use strict';
const $=id=>document.getElementById(id);
const dialog=$('panel'),video=$('video'),player=$('player'),urlInput=$('url');
let channels=[],favorites=new Map(),filtered=[],queue=[],page=0,view='inicio',current=null;
let activePanel='',request=null,hls=null,token=0,lastFocus,hideTimer,loadTimer,numberTimer,digits='';
const pageSize=48;
$('native').checked=/iPhone|iPad|Macintosh|Tizen|Web0S/i.test(navigator.userAgent);
function time(){ $('hora').textContent=new Date().toTimeString().slice(0,5) }
time();setInterval(time,10000);
function focusOn(el){if(el&&!el.disabled)el.focus()}
function label(el,name){el.title=name;el.setAttribute('aria-label',name)}
function message(txt){$(dialog.open?'errorPanel':'mensaje').textContent=txt}
function clearFields(){$('clave').type='password';$('ver').textContent='Mostrar';urlInput.value=$('clave').value=$('server').value=$('usuario').value=''}
function popup(id,title){
 if(view==='inicio'&&player.hidden){cancel();$('mensaje').textContent=''}
 activePanel=id;
 $('panelTitle').textContent=title;
 for(const part of ['config','manual','pistas','fallo'])$(part).hidden=part!==id;
 $('errorPanel').textContent='';
 dialog.showModal();
 focusOn(id==='fallo'?$('retry'):$('cerrar'));
}
function closePanel(){
 if(!dialog.open)return;
 dialog.close();
 if(activePanel==='fallo')stop();
 activePanel='';
}
dialog.oncancel=e=>{e.preventDefault();closePanel()};
$('cerrar').onclick=closePanel;
$('ajustes').onclick=()=>popup('config','Ajustes');
$('ayuda').onclick=()=>popup('manual','Controles');

$('tv').onchange=e=>document.documentElement.classList.toggle('tv',e.target.checked);
$('limpiar').onclick=()=>{clearFields();location.reload()};
$('pegar').onclick=async()=>{
 try{urlInput.value=(await navigator.clipboard.readText()).trim().slice(0,8192);message('')}
 catch{message('Pega el enlace con Ctrl + V o mantén presionado el campo.')}
 focusOn(urlInput);
};
urlInput.oninput=()=>message('');
$('archivo').onclick=()=>$('file').click();
$('file').onchange=e=>{
 const file=e.target.files[0];e.target.value='';
 if(file)load(()=>Fuentes.local(file));
};
$('abrir').onsubmit=e=>{
 e.preventDefault();
 load(signal=>Fuentes.remote(Fuentes.url(urlInput.value.trim()),signal));
};
let account=null,season=[],seriesItem=null,previous=null;
const labels={todos:'Todo el catálogo',live:'TV en vivo',vod:'Películas',series:'Series',favoritos:'Mi lista',canales:'Canales y videos',episode:'Episodios'};
const kinds=['live','vod','series'],catalog={live:[],vod:[],series:[]},pending=new Set(),errors=new Map();
const pages=[...document.querySelectorAll('[data-page]')];
$('ver').onclick=()=>{
 const visible=$('clave').type==='password';
 $('clave').type=visible?'text':'password';$('ver').textContent=visible?'Ocultar':'Mostrar';
};
$('alternar').onclick=()=>{
 cancel();clearFields();message('');
 const alt=$('cuenta').hidden=!$('cuenta').hidden;
 $('entrada').classList.toggle('links',alt);
 $('abrir').hidden=$('opciones').hidden=!alt;
 $('alternar').textContent=alt?'Iniciar sesión con mi cuenta':'Usar un enlace o archivo';
 $('entrada').querySelector('h1').textContent=alt?'Abrir fuente':'Inicia sesión';
 $('entrada').querySelector('p').textContent=alt?'Usa un enlace directo de video o una lista M3U.':'Usa los datos de tu proveedor de IPTV.';
 focusOn(alt?urlInput:$('server'));
};
$('cuenta').onsubmit=e=>{
 e.preventDefault();
 load(signal=>Fuentes.account($('server').value.trim(),$('usuario').value.trim(),$('clave').value,signal),true);
};
function cancel(){request?.abort();request=null;$('login').disabled=false}
function explain(e){return e instanceof Fuentes.Aviso?e.message:'No se pudo conectar. Comprueba el servidor HTTPS, el puerto y tu conexión.'}
async function load(action,auth=false){
 cancel();
 const controller=request=new AbortController();
 const timer=setTimeout(()=>controller.abort('timeout'),44000);
 $('login').disabled=auth;
 message(auth?'Verificando tu cuenta…':'Abriendo…');
 try{
   const result=await action(controller.signal);
   if(request!==controller)return;
   if(controller.signal.aborted)throw new Error();
   request=null;clearFields();message('');
   if(auth){
     account=result;
     kinds.forEach(k=>pending.add(k));
     show('todos');
     for(const k of kinds)loadSection(k);
   }else if(result.items){
     channels=result.items;show('canales');
     if(result.skipped)$('detalle').textContent='Se omitieron '+result.skipped+' enlaces incompatibles.';
   }else start(result,[result]);
 }catch(err){
   if(controller===request)message(controller.signal.aborted?'El proveedor tardó demasiado. Vuelve a intentarlo.':explain(err));
 }finally{clearTimeout(timer);if(controller===request||!request){request=null;$('login').disabled=false}}
}
async function loadSection(kind){
 pending.add(kind);errors.delete(kind);status();
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),150000);
 try{
   catalog[kind]=await account.section(kind,controller.signal,part=>{
     catalog[kind]=part;update(kind);
   });
 }catch(e){errors.set(kind,controller.signal.aborted?'El catálogo tardó demasiado.':explain(e))}
 finally{clearTimeout(timer);pending.delete(kind);update(kind)}
}
function status(){
 const relevant=view==='todos'?kinds:[view];
 const waiting=relevant.filter(k=>pending.has(k));
 const failed=relevant.filter(k=>errors.has(k));
 $('detalle').textContent=[waiting.length?'Cargando '+waiting.map(k=>labels[k]).join(', ')+'…':'',...failed.map(k=>labels[k]+' · '+errors.get(k))].filter(Boolean).join(' ');
 $('recargar').hidden=!failed.length;
}
function update(kind){
 if(view!=='todos'&&view!==kind)return;
 const pos=$('canales').scrollTop;
 const selected=document.activeElement.closest('.item');
 const idx=selected&&[...$('canales').children].indexOf(selected);
 const col=selected?.lastChild===document.activeElement?1:0;
 groups();filter(true);status();
 $('canales').scrollTop=pos;
 if(selected)focusOn($('canales').children[idx]?.children[col]);
}
$('recargar').onclick=()=>{
 if(view==='episode')return episodes(seriesItem,true);
 for(const k of [...errors.keys()])if(view==='todos'||k===view)loadSection(k);
};
$('logout').onclick=$('limpiar').onclick;
pages.forEach(b=>b.onclick=()=>show(b.dataset.page));
function back(){
 if(view==='episode'&&previous){
   const {section,query,group,num,scroll,idx}=previous;
   previous=null;show(section);$('buscar').value=query;$('grupo').value=group;page=num;filter(true);
   $('canales').scrollTop=scroll;focusOn($('canales').children[idx]?.firstChild);
 }else if(account)show('todos');
 else if(view==='favoritos')show('canales');
 else show('inicio');
}
$('cerrarLista').onclick=back;
function source(){
 if(view==='favoritos')return [...favorites.values()];
 if(view==='episode')return season;
 if(view==='todos')return [...catalog.live,...catalog.vod,...catalog.series];
 return catalog[view]||channels;
}
function groups(){
 const old=$('grupo').value;
 const items=[...new Set(source().map(v=>v.group).filter(Boolean))];
 const seasons=view==='episode';
 const opts=document.createDocumentFragment();
 opts.append(new Option(seasons?'Temporadas':'Categorías',''));
 items.forEach(g=>opts.append(new Option(g,g)));
 $('grupo').replaceChildren(opts);
 $('grupo').hidden=!items.length;
 if(items.includes(old))$('grupo').value=old;
}
function show(next){
 cancel();message('');view=next;
 $('catalogo').dataset.view=view;
 const home=view==='inicio',list=!account&&!home;
 $('inicio').classList.toggle('inside',!home);
 $('entrada').hidden=!home;$('catalogo').hidden=home;
 $('tabs').hidden=home;$('logout').hidden=!account;
 $('cerrarLista').hidden=!!account&&next!=='episode';
 pages.forEach(b=>{
   const k=b.dataset.page;
   b.hidden=list&&k!=='todos'&&k!=='favoritos';
   if(k==='todos'){b.textContent=list?'Canales':'Todo';b.onclick=()=>show(list?'canales':'todos')}
   if(k===next||k==='series'&&view==='episode'||k==='todos'&&next==='canales')b.setAttribute('aria-current','page');
   else b.removeAttribute('aria-current');
 });
 if(home){focusOn(urlInput);return}
 $('titulo').textContent=next==='episode'?seriesItem.name:labels[next];
 $('buscar').value='';$('grupo').value='';
 groups();filter();status();
 focusOn(next==='episode'?$('cerrarLista'):$('tabs').querySelector('[aria-current]'));
}
async function episodes(item,retry=false){
 if(!retry)previous={section:view,query:$('buscar').value,group:$('grupo').value,num:page,scroll:$('canales').scrollTop,idx:filtered.indexOf(item)%pageSize};
 seriesItem=item;season=[];errors.delete('episode');pending.add('episode');show('episode');
 const ctrl=request=new AbortController();
 const timer=setTimeout(()=>ctrl.abort(),42000);
 try{
   const entries=await account.episodes(item,ctrl.signal);
   if(ctrl!==request)return;
   season=entries;
 }catch(e){if(ctrl===request)errors.set('episode',explain(e))}
 finally{
   clearTimeout(timer);
   if(ctrl===request){
     pending.delete('episode');request=null;update('episode');focusOn($('canales').querySelector('button'));
   }
 }
}
function filter(keep=false){
 const query=$('buscar').value.toLowerCase().trim(),group=$('grupo').value;
 filtered=source().filter(v=>(!group||v.group===group)&&(!query||v.name.toLowerCase().includes(query)));
 page=keep===true?Math.min(page,Math.max(0,Math.ceil(filtered.length/pageSize)-1)):0;render();
}
$('buscar').oninput=$('grupo').onchange=()=>filter();
function turn(n){page+=n;render();focusOn($('canales').querySelector('button'))}
$('antes').onclick=()=>turn(-1);$('despues').onclick=()=>turn(1);
function heart(btn,item){
 const saved=favorites.has(item.url);
 label(btn,(saved?'Quitar de':'Agregar a')+' Mi lista · '+item.name);
 btn.setAttribute('aria-pressed',String(saved));
 btn.onclick=()=>{
   if(favorites.has(item.url))favorites.delete(item.url);
   else favorites.set(item.url,item);
   heart(btn,item);
   if(view==='favoritos'&&player.hidden){filter();focusOn($('canales').querySelector('button')||$('cerrarLista'))}
 };
}
function render(){
 const container=$('canales'),startIndex=page*pageSize,end=Math.min(startIndex+pageSize,filtered.length);
 container.replaceChildren();container.classList.toggle('empty',!filtered.length);
 if(!filtered.length&&!pending.has(view)&&!(view==='todos'&&pending.size))container.textContent=view==='favoritos'&&!favorites.size?'Aún no tienes favoritos. Pulsa el corazón de un canal o video para guardarlo durante esta sesión.':'No hay coincidencias.';
 filtered.slice(startIndex,end).forEach((item,index)=>{
   const row=document.createElement('div'),button=document.createElement('button'),fav=document.createElement('button');
   row.className='item';
   const num=document.createElement('b'),text=document.createElement('span'),small=document.createElement('small');
   num.textContent=String(startIndex+index+1).padStart(2,'0');
   text.textContent=item.name;small.textContent=[view==='todos'||view==='favoritos'?labels[item.kind]:'',item.group,item.year].filter(Boolean).join(' · ');
   if(item.image){
     const img=new Image();img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';
     img.onerror=()=>{img.hidden=true};img.src=item.image;
     num.append(img);
   }
   row.classList.toggle('station',item.kind==='live');
   text.append(small);button.append(num,text);
   button.onclick=()=>item.kind==='series'?episodes(item):start(item,filtered.filter(v=>v.kind===item.kind));
   fav.className='icon';fav.append(icon('heart'));heart(fav,item);
   row.append(button,fav);container.append(row);
 });
 $('antes').disabled=page===0;$('despues').disabled=end>=filtered.length;
 $('total').textContent=filtered.length?(startIndex+1)+'–'+end+' de '+filtered.length:'';
 container.scrollTop=0;
}
const mediaError='El video no se pudo abrir. Comprueba que tu cuenta tenga una conexión libre. Si falla solo este título, es posible que su formato no sea compatible con el navegador.';
let library;
function getHls(){
 if(window.Hls)return Promise.resolve(window.Hls);
 if(!library)library=new Promise((resolve,reject)=>{
   const script=document.createElement('script');script.src='assets/hls.min.js';
   script.onload=()=>resolve(window.Hls);script.onerror=()=>{library=null;reject(Error())};
   document.head.append(script);
 });
 return library;
}
const localMode=location.hostname==='127.0.0.1'&&location.port==='8775';
if(localMode)$('privacidad').textContent='Esta vista usa tu computadora para conectarse al proveedor y convertir películas MKV.';
let lastIssue=null;
let transport=null,attempt=0,connected=false,connectAbort,variants=[];
async function getTransport(){
 if(window.mpegts)return window.mpegts;
 await new Promise((resolve,reject)=>{
   const script=document.createElement('script');script.src='assets/mpegts.js';
   script.onload=resolve;script.onerror=reject;document.head.append(script);
 });
 return window.mpegts;
}
function sources(item){
 if(!item.kind)return [()=>({src:item.url,hls:item.hls,ts:/\.ts(?:[?#]|$)/i.test(item.local?item.name:item.url)})];
 const exts=item.kind==='live'?[item.ext,item.ext==='ts'?'m3u8':'ts']:[item.ext];
 const relay=account.relayed()||localMode;
 const routes=account.allowsHTTP()?[true]:relay?[true,false]:[false,true];
 return exts.flatMap(ext=>routes.map(via=>async signal=>{
   if(via&&!account.relayed()&&!await account.bridge(signal))return null;
   return account.stream(item,ext,via);
 }));
}
function reset(){
 token++;clearTimeout(loadTimer);clearTimeout(numberTimer);clearTimeout(hideTimer);digits='';
 video.onerror=video.onwaiting=video.onplaying=video.onloadedmetadata=video.oncanplay=null;
 connectAbort?.abort();
 if(hls){hls.destroy();hls=null}
 if(transport){const old=transport;transport=null;old.destroy()}
 video.pause();video.removeAttribute('src');video.load();
 $('estado').textContent='';$('tiempo').textContent='';$('seek').hidden=true;
}
function signalIssue(code,description){
 const problems={
   401:'La sesión o la cuenta no está autorizada. Vuelve a iniciar sesión.',
   403:'El servidor de video denegó el acceso (403). Si usas la web publicada, prueba la versión local desde tu computadora.',
   404:'El proveedor no encontró esta señal (404).',
   409:'Ya se está convirtiendo otro video. Cierra la otra reproducción e inténtalo de nuevo.',
   416:'El servidor no permite saltar a esa parte del video.',
   422:'El proveedor no devolvió el tipo de señal solicitado.',
   426:'Tu proveedor redirige el video a HTTP y su servidor rechazó la conexión HTTPS.',
   429:'El proveedor limitó temporalmente las solicitudes.',
   451:'Se bloqueó un enlace HTTP que contenía datos de tu cuenta.',
   502:'No se recibió video del proveedor. Intenta otra señal.',
   504:'El servidor de video no respondió a tiempo.',
   525:'No se pudo establecer una conexión segura con el servidor de video.'
 };
 if(code&&(!lastIssue||![426,451].includes(lastIssue.code)))lastIssue={code,reason:description||problems[code]||'El servidor de video respondió con el código '+code+'.'};
}
async function videoFailure(src,id,code){
 if(id!==token)return;
 if(src.relay&&src.src.startsWith(location.origin+'/stream/')){
   const controller=new AbortController();
   const timer=setTimeout(()=>controller.abort(),4500);
   try{
     const r=await fetch(src.src,{headers:{Range:'bytes=0-1023','X-Kumiki-Diagnosis':'1'},signal:controller.signal,cache:'no-store'});
     if(!r.ok){
       const json=await r.json().catch(()=>null);
       if(token===id)signalIssue(r.status,json?.error);
     }else await r.body?.cancel();
   }catch{}finally{clearTimeout(timer)}
 }
 if(id!==token)return;
 const mkv=current?.ext?.toLowerCase()==='mkv';
 fail(mkv&&!localMode?'El navegador no pudo leer esta película MKV. La vista local de kumikiTV en tu PC puede convertirla con FFmpeg.':
 code===3?'El navegador no pudo decodificar el video o el audio.':mediaError);
}
function fail(reason=mediaError){
 if(player.hidden||activePanel==='fallo')return;
 if(!connected&&attempt+1<variants.length&&![426,451].includes(lastIssue?.code)){
   attempt++;start(current,queue,true);return;
 }
 reset();if(dialog.open)closePanel();
 $('compat').hidden=!(lastIssue?.code===426&&account&&!account.allowsHTTP());
 $('causa').textContent=lastIssue?.reason||reason;popup('fallo','No se pudo abrir');
}
function play(){
 const id=token;
 video.play()?.catch(err=>{
   if(id!==token||err.name==='AbortError')return;
   if(err.name==='NotAllowedError'){
     clearTimeout(loadTimer);$('estado').textContent='Pulsa reproducir para empezar';reveal();
   }else fail();
 });
}
async function start(item,items,again=false){
 if(!again){lastIssue=null;attempt=0;variants=sources(item)}
 connected=false;
 if(player.hidden){
   lastFocus=document.activeElement;video.muted=$('silencio').checked;
 }
 reset();
 const id=token;
 connectAbort=new AbortController();
 current=item;queue=items;
 $('inicio').hidden=true;player.hidden=false;
 $('nombre').textContent=item.name;
 $('prev').hidden=$('next').hidden=$('guia').hidden=items.length<2;
 $('corazon').hidden=!!item.local;heart($('corazon'),item);
 $('estado').textContent=again?'Probando otra conexión…':'Conectando…';
 reveal();focusOn(video);
 const timeout=()=>{clearTimeout(loadTimer);loadTimer=setTimeout(()=>{if(token===id)fail('La señal dejó de responder. Comprueba tu conexión o intenta otro canal.')},connected?30000:13500)};
 timeout();
 video.onplaying=()=>{connected=true;clearTimeout(loadTimer);$('estado').textContent='';reveal()};
 video.oncanplay=()=>{if(video.paused){$('estado').textContent='Pulsa reproducir para empezar';clearTimeout(loadTimer)}};
 video.onwaiting=()=>{if(!video.paused){$('estado').textContent='Cargando…';timeout()}};
 video.onerror=()=>{if(id===token&&video.error)fail()};
 const native=video.canPlayType('application/vnd.apple.mpegurl');
 try{
   const source=await variants[attempt](connectAbort.signal);
   if(id!==token)return;
   if(!source){fail();return}
   const {src}=source;
   let checking=false;
   const diagnose=()=>{
     if(checking||id!==token)return;
     checking=true;clearTimeout(loadTimer);
     videoFailure(source,id,video.error?.code);
   };
   video.onerror=()=>{if(video.error)diagnose()};
   const normalPlay=()=>video.play()?.catch(e=>{
     if(id!==token||e.name==='AbortError')return;
     if(e.name==='NotAllowedError'){clearTimeout(loadTimer);$('estado').textContent='Pulsa reproducir para empezar';reveal()}
     else diagnose();
   });
   if(source.ts){
     const lib=await getTransport();
     if(id!==token)return;
     if(lib?.getFeatureList().mseLivePlayback){
       const engine=transport=lib.createPlayer({type:'mpegts',isLive:true,url:src},{enableWorker:false,enableStashBuffer:false,lazyLoad:false,autoCleanupSourceBuffer:true});
       engine.on(lib.Events.ERROR,(_,detail,info)=>{if(id===token){if(source.relay&&info?.code>0)signalIssue(info.code);diagnose()}});
       engine.attachMediaElement(video);engine.load();play();return;
     }
   }
   if(source.hls&&(!native||!$('native').checked)){
     const Hls=await getHls();
     if(id!==token)return;
     if(Hls.isSupported()){
       const engine=hls=new Hls({capLevelToPlayerSize:true,maxBufferLength:22,maxMaxBufferLength:45,backBufferLength:15,enableWorker:true,manifestLoadingMaxRetry:1,manifestLoadingTimeOut:8500});
       let recovered=false;
       engine.on(Hls.Events.ERROR,(_,data)=>{
         if(!data.fatal||id!==token)return;
         if(source.relay&&data.response?.code)signalIssue(data.response.code);
         if(!recovered&&data.type===Hls.ErrorTypes.MEDIA_ERROR){recovered=true;engine.recoverMediaError()}
         else fail(data.response?.code?'El servidor rechazó la señal (código '+data.response.code+'). Prueba otro canal o revisa la cuenta.':mediaError);
       });
       engine.on(Hls.Events.MANIFEST_PARSED,()=>{if(id===token)play()});
       engine.loadSource(src);engine.attachMedia(video);
       return;
     }
     if(!native){fail('Este dispositivo no admite HLS. Prueba con un navegador actualizado.');return}
   }
   video.src=src;normalPlay();
 }catch{if(id===token)fail()}
}
$('allowHTTP').onclick=async()=>{
 if(!account||!current||activePanel!=='fallo')return;
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),22000);
 const id=token;
 $('allowHTTP').disabled=true;
 try{
   const ok=await account.bridge(ctrl.signal,true);
   if(ok&&id===token&&activePanel==='fallo')$('retry').click();
 }catch(e){if(id===token)message(explain(e))}
 finally{clearTimeout(timer);$('allowHTTP').disabled=false}
};
$('retry').onclick=()=>{dialog.close();activePanel='';start(current,queue)};
function stop(){
 if(player.hidden)return;
 if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});
 reset();
 const lastIndex=filtered.indexOf(current)%pageSize;
 if(current?.local)URL.revokeObjectURL(current.url);
 current=null;queue=[];variants=[];
 player.hidden=true;$('inicio').hidden=false;
 if(view==='favoritos'){
   filter();
 }else if(view!=='inicio')render();
 if(view==='inicio')focusOn(lastFocus===document.body||!lastFocus?.getClientRects().length?urlInput:lastFocus);
 else focusOn($('canales').querySelectorAll('.item button:first-child')[lastIndex]||$('canales').querySelector('button')||$('cerrarLista'));
}
$('salir').onclick=$('guia').onclick=stop;
function reveal(){
 player.classList.remove('oculto');clearTimeout(hideTimer);
 if(!video.paused)hideTimer=setTimeout(()=>{
   if(!dialog.open&&!video.paused&&document.activeElement===video)player.classList.add('oculto');
 },3300);
}
player.onpointermove=e=>{if(e.pointerType==='mouse')reveal()};player.onfocusin=reveal;
player.addEventListener('click',e=>{
 if(e.target===video){if(e.pointerType==='mouse')toggle();focusOn(video);reveal()}
 else if(!dialog.open&&!player.hidden&&e.detail>0){focusOn(video);reveal()}
});
function toggle(){if(video.paused)play();else video.pause()}
$('play').onclick=toggle;
video.onplay=video.onpause=()=>{
 $('play').replaceChildren(icon(video.paused?'play':'pause'));label($('play'),video.paused?'Reproducir':'Pausar');reveal();
};
function navigate(by){
 if(queue.length>1)start(queue[(queue.indexOf(current)+by+queue.length)%queue.length],queue);
}
$('prev').onclick=()=>navigate(-1);$('next').onclick=()=>navigate(1);
$('mute').onclick=()=>{video.muted=!video.muted;if(!video.volume)video.volume=.6};
$('vol').oninput=e=>{video.volume=Number(e.target.value);video.muted=false};
video.onvolumechange=()=>{
 const muted=video.muted||!video.volume;
 $('vol').value=muted?0:video.volume;
 $('mute').replaceChildren(icon(muted?'muted':'volume'));label($('mute'),muted?'Activar sonido':'Silenciar');
};
function fmt(seconds){return [Math.floor(seconds/3600)||null,Math.floor(seconds/60)%60,Math.floor(seconds%60)].filter(v=>v!==null).map(n=>String(n).padStart(2,'0')).join(':')}
function vod(){return !transport&&current?.kind!=='live'&&Number.isFinite(video.duration)&&video.duration>0&&!hls?.latestLevelDetails?.live}
video.ontimeupdate=()=>{
 if(!video.currentSrc)return;
 $('seek').hidden=!vod();
 if(vod())$('seek').value=1000*video.currentTime/video.duration;
 $('tiempo').textContent=vod()?fmt(video.currentTime)+' / '+fmt(video.duration):video.readyState?'En vivo':'';
};
$('seek').oninput=e=>{if(vod())video.currentTime=video.duration*e.target.value/1000};
$('full').onclick=async()=>{
 try{
   if(document.fullscreenElement)await document.exitFullscreen();
   else if(player.requestFullscreen)await player.requestFullscreen();
   else if(video.webkitEnterFullscreen)video.webkitEnterFullscreen();
   else throw Error();
 }catch{$('estado').textContent='Pantalla completa no disponible';setTimeout(()=>{$('estado').textContent=''},2200)}
};
$('tracks').onclick=()=>{
 function options(id,tracks,empty,index,change){
   const list=$(id);
   list.replaceChildren(...(empty?[new Option(empty,-1)]:[]),...Array.from(tracks,(t,i)=>new Option(t.name||t.label||t.language||t.lang||('Pista '+(i+1)),i)));
   if(!list.length)list.add(new Option('Predeterminado',-1));
   list.value=String(index);if(list.selectedIndex<0)list.selectedIndex=0;
   list.disabled=list.length===1;
   list.onchange=()=>change(Number(list.value));
 }
 options('quality',(hls?.levels.length>1?hls.levels:[]).map(l=>({name:l.height?l.height+'p':Math.round(l.bitrate/1000)+' kb/s'}))||[],'Automática',hls&&!hls.autoLevelEnabled?hls.currentLevel:-1,i=>{hls.currentLevel=i});
 const audio=video.audioTracks||[],subs=video.textTracks||[];
 options('audio',hls?hls.audioTracks:audio,null,hls?hls.audioTrack:Array.from(audio).findIndex(t=>t.enabled),i=>{if(hls)hls.audioTrack=i;else Array.from(audio).forEach((t,n)=>t.enabled=n===i)});
 options('subs',hls?hls.subtitleTracks:subs,'Desactivados',hls?hls.subtitleTrack:Array.from(subs).findIndex(t=>t.mode==='showing'),i=>{if(hls)hls.subtitleTrack=i;else Array.from(subs).forEach((t,n)=>t.mode=n===i?'showing':'disabled')});
 $('info').textContent=video.videoWidth?video.videoWidth+' × '+video.videoHeight:'Las opciones dependen de la fuente.';
 popup('pistas','Pistas y calidad');
};
// Navegación espacial para teclado y cruceta.
function move(key){
 const root=dialog.open?dialog:player.hidden?$('inicio'):player;
 const active=document.activeElement;
 const all=[...root.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),video')].filter(v=>v.getClientRects().length);
 if(!all.includes(active)){focusOn(player.hidden&&!dialog.open?view==='inicio'?($('cuenta').hidden?urlInput:$('server')):all[0]:all[0]);return}
 const a=active.getBoundingClientRect();
 const vertical=/Up|Down/.test(key),sign=/Left|Up/.test(key)?-1:1;
 let best=Infinity,target;
 for(const el of all){
   if(el===active)continue;
   const b=el.getBoundingClientRect();
   const dx=b.left+b.width/2-a.left-a.width/2,dy=b.top+b.height/2-a.top-a.height/2;
   const forward=(vertical?dy:dx)*sign,side=Math.abs(vertical?dx:dy);
   if(forward<5)continue;
   const overlap=vertical?Math.min(a.right,b.right)-Math.max(a.left,b.left):Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);
   const score=forward+side*(overlap>0 ? .24 : 2)+(overlap>0?0:innerWidth);
   if(score<best){best=score;target=el}
 }
 if(target)focusOn(target);
 else if(active.closest('.item')&&vertical){
   if(sign>0&&!$('despues').disabled)turn(1);
   else if(sign<0&&!$('antes').disabled)turn(-1);
 }
}
document.addEventListener('pointerdown',()=>document.body.classList.remove('dpad'));
document.addEventListener('keydown',e=>{
 const k=e.key,a=document.activeElement;
 const field=a.matches('input:not([type=range],[type=checkbox])');
 if(e.ctrlKey||e.altKey||e.metaKey)return;
 if(k==='Escape'||k==='BrowserBack'||e.keyCode===10009||e.keyCode===461||(!field&&k==='Backspace')){
   if(dialog.open)closePanel();
   else if(!player.hidden&&a!==video&&a!==document.body){focusOn(video);reveal()}
   else if(!player.hidden)stop();
   else if(view!=='inicio'&&view!=='todos')back();
   else if(request){cancel();message('')}
   else return;
   e.preventDefault();return;
 }
 if(k.startsWith('Arrow')||k==='Tab')document.body.classList.add('dpad');
 const arrow=k.startsWith('Arrow');
 if(k==='Enter'&&a.id==='server'){e.preventDefault();focusOn($('usuario'));return}
 if(k==='Enter'&&a.id==='usuario'){e.preventDefault();focusOn($('clave'));return}
 if(k==='Enter'&&a.tagName==='BUTTON'&&!e.repeat){e.preventDefault();a.click();return}
 if(k==='Enter'&&a.type==='checkbox'){e.preventDefault();a.click();return}
 if(arrow&&a.closest('.item')&&/Left|Right/.test(k)){
   const row=a.closest('.item'),right=k==='ArrowRight';
   const target=right?(a===row.firstChild?row.lastChild:row.nextElementSibling?.firstChild)
                     :(a===row.lastChild?row.firstChild:row.previousElementSibling?.lastChild);
   if(target){e.preventDefault();focusOn(target);return}
 }
 if(!dialog.open&&!player.hidden){
   reveal();
   if(/^\d$/.test(k)&&queue.length>1){
     clearTimeout(numberTimer);digits=(digits+k).slice(-5);$('estado').textContent=digits;
     numberTimer=setTimeout(()=>{
       const item=queue[Number(digits)-1];digits='';$('estado').textContent='';
       if(item)start(item,queue);
     },950);return;
   }
   const action=({'k':toggle,'MediaPlayPause':toggle,'MediaPlay':play,'MediaPause':()=>video.pause(),'MediaStop':stop,
     'f':()=>$('full').click(),'m':()=>$('mute').click(),'ChannelUp':()=>navigate(1),'ChannelDown':()=>navigate(-1),
     'PageUp':()=>navigate(1),'PageDown':()=>navigate(-1),'MediaTrackNext':()=>navigate(1),'MediaTrackPrevious':()=>navigate(-1)})[k];
   if(action){e.preventDefault();action();return}
   if(a===video||a===document.body){
     if(k==='Enter'||k===' '){e.preventDefault();toggle();return}
     if(arrow){
       e.preventDefault();
       if(k==='ArrowDown'||k==='ArrowUp'){
         if(queue.length>1&&!vod())navigate(k==='ArrowUp'?1:-1);else focusOn(k==='ArrowDown'?$('play'):$('salir'));
       }else if(vod())video.currentTime=Math.max(0,Math.min(video.duration,video.currentTime+(k==='ArrowLeft'?-10:10)));
       else focusOn($('play'));
       return;
     }
   }
 }
 if(!arrow)return;
 if(a.tagName==='SELECT'&&/Up|Down/.test(k)&&a.size>1)return;
 if(a.tagName==='SELECT'&&/Left|Right/.test(k)){
   e.preventDefault();a.selectedIndex=Math.max(0,Math.min(a.length-1,a.selectedIndex+(k==='ArrowRight'?1:-1)));a.dispatchEvent(new Event('change'));return;
 }
 if(/Left|Right/.test(k)&&((a.type==='range'&&((k==='ArrowLeft'&&+a.value>+a.min)||(k==='ArrowRight'&&+a.value<+a.max)))||(field&&a.value&&a.selectionStart!==null&&((k==='ArrowLeft'&&a.selectionStart>0)||(k==='ArrowRight'&&a.selectionEnd<a.value.length)))))return;
 if(a===video&&dialog.open)return;
 e.preventDefault();move(k);
});
for(const el of document.querySelectorAll('button[aria-label]'))el.title=el.getAttribute('aria-label');
window.addEventListener('pagehide',()=>{clearFields();cancel();if(current)stop();channels=[];favorites.clear();filtered=[];$('canales').replaceChildren()});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
