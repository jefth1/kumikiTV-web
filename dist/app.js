'use strict';
const $=id=>document.getElementById(id);
const dialog=$('panel'),video=$('video'),player=$('player'),urlInput=$('url');
let channels=[],favorites=new Map(),filtered=[],queue=[],page=0,view='inicio',current=null;
let activePanel='',request=null,hls=null,token=0,lastFocus,hideTimer,loadTimer,numberTimer,digits='';
const pageSize=50;
$('native').checked=/iPhone|iPad|Macintosh|Tizen|Web0S/i.test(navigator.userAgent);
function time(){ $('hora').textContent=new Date().toTimeString().slice(0,5) }
time();setInterval(time,10000);
function focusOn(el){if(el&&!el.disabled)el.focus()}
function label(el,name){el.title=name;el.setAttribute('aria-label',name)}
function message(txt){$(dialog.open?'errorPanel':'mensaje').textContent=txt}
function clearFields(){urlInput.value=$('clave').value=$('server').value=$('usuario').value=''}
function popup(id,title){
 if(player.hidden){cancel();$('mensaje').textContent=''}
 activePanel=id;
 $('panelTitle').textContent=title;
 for(const part of ['cuenta','config','manual','pistas','fallo'])$(part).hidden=part!==id;
 $('errorPanel').textContent='';
 dialog.showModal();
 focusOn(id==='cuenta'?$('server'):id==='fallo'?$('retry'):$('cerrar'));
}
function closePanel(){
 if(!dialog.open)return;
 dialog.close();
 if(activePanel==='cuenta'){$('clave').value='';request?.abort()}
 if(activePanel==='fallo')stop();
 activePanel='';
}
dialog.oncancel=e=>{e.preventDefault();closePanel()};
$('cerrar').onclick=closePanel;
$('ajustes').onclick=()=>popup('config','Ajustes');
$('ayuda').onclick=()=>popup('manual','Controles');
$('xtream').onclick=()=>popup('cuenta','Xtream Codes');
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
$('cuenta').onsubmit=e=>{
 e.preventDefault();
 load(signal=>Fuentes.account($('server').value.trim(),$('usuario').value.trim(),$('clave').value,$('tipo').value,signal));
};
function cancel(){request?.abort();request=null}
async function load(action){
 cancel();
 const controller=request=new AbortController();
 const timer=setTimeout(()=>controller.abort('timeout'),20000);
 message('Abriendo…');
 try{
   const result=await action(controller.signal);
   if(request!==controller||controller.signal.aborted)return;
   request=null;
   closePanel();clearFields();message('');
   if(result.items){
     channels=result.items;
     $('volver').hidden=false;
     show('canales');
     if(result.skipped)$('total').textContent+=' · '+result.skipped+(result.skipped===1?' omitido':' omitidos');
   }else start(result,[result]);
 }catch(err){
   if(controller!==request)return;
   if(controller.signal.aborted&&controller.signal.reason!=='timeout')return;
   message(err instanceof Fuentes.Aviso?err.message:controller.signal.aborted?'El servidor tardó demasiado. Inténtalo de nuevo.':'No se pudo leer la fuente. Revisa la conexión, HTTPS y los permisos CORS. Si es una lista, prueba Abrir archivo.');
 }finally{clearTimeout(timer);if(controller===request)request=null}
}
$('home').onclick=()=>show('inicio');
$('cerrarLista').onclick=()=>show('inicio');
$('fav').onclick=()=>show('favoritos');
$('volver').onclick=()=>show('canales');
function source(){return view==='favoritos'?[...favorites.values()]:channels}
function show(next){
 cancel();message('');view=next;
 const home=view==='inicio',fav=view==='favoritos';
 $('entrada').hidden=!home;$('catalogo').hidden=home;
 $(fav?'home':'fav').removeAttribute('aria-current');
 $(fav?'fav':'home').setAttribute('aria-current','page');
 if(home){focusOn(urlInput);return}
 $('titulo').textContent=fav?'Mi lista':'Canales y videos';
 $('buscar').value='';
 const groups=[...new Set(source().map(v=>v.group).filter(Boolean))];
 $('grupo').replaceChildren(new Option('Todas las categorías',''),...groups.slice(0,1000).map(g=>new Option(g,g)));
 $('grupo').hidden=!groups.length||groups.length>1000;
 filter();focusOn($('canales').querySelector('button')||$('cerrarLista'));
}
function filter(){
 const query=$('buscar').value.toLowerCase().trim(),group=$('grupo').value;
 filtered=source().filter(v=>(!group||v.group===group)&&v.name.toLowerCase().includes(query));
 page=0;render();
}
$('buscar').oninput=$('grupo').onchange=filter;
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
 container.replaceChildren();
 if(!filtered.length)container.textContent=view==='favoritos'&&!favorites.size?'Aún no tienes favoritos. Pulsa el corazón de un canal o video para guardarlo durante esta sesión.':'No hay coincidencias.';
 filtered.slice(startIndex,end).forEach((item,index)=>{
   const row=document.createElement('div'),button=document.createElement('button'),fav=document.createElement('button');
   row.className='item';
   const num=document.createElement('b'),text=document.createElement('span'),small=document.createElement('small');
   num.textContent=String(startIndex+index+1).padStart(2,'0');
   text.textContent=item.name;small.textContent=item.group||'';
   text.append(small);button.append(num,text);
   button.onclick=()=>start(item,filtered);
   fav.className='icon';fav.append(icon('heart'));heart(fav,item);
   row.append(button,fav);container.append(row);
 });
 $('antes').disabled=page===0;$('despues').disabled=end>=filtered.length;
 $('total').textContent=filtered.length?(startIndex+1)+'–'+end+' de '+filtered.length:'';
 container.scrollTop=0;
}
const mediaError='No pudimos reproducir esta fuente. Verifica que el enlace esté vigente y que el servidor permita acceso web (CORS). El formato o códec también puede ser incompatible.';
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
function reset(){
 token++;clearTimeout(loadTimer);clearTimeout(numberTimer);clearTimeout(hideTimer);digits='';
 video.onerror=video.onwaiting=video.onplaying=video.onloadedmetadata=video.oncanplay=null;
 if(hls){hls.destroy();hls=null}
 video.pause();video.removeAttribute('src');video.load();
 $('estado').textContent='';$('tiempo').textContent='';$('seek').hidden=true;
}
function fail(reason=mediaError){
 if(player.hidden||activePanel==='fallo')return;
 reset();if(dialog.open)closePanel();
 $('causa').textContent=reason;popup('fallo','No se pudo abrir');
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
async function start(item,items){
 if(player.hidden){
   lastFocus=document.activeElement;video.muted=$('silencio').checked;
 }
 reset();
 const id=token;
 current=item;queue=items;
 $('inicio').hidden=true;player.hidden=false;
 $('nombre').textContent=item.name;
 $('prev').hidden=$('next').hidden=$('guia').hidden=items.length<2;
 $('corazon').hidden=!!item.local;heart($('corazon'),item);
 $('estado').textContent='Conectando…';
 reveal();focusOn(video);
 const timeout=()=>{clearTimeout(loadTimer);loadTimer=setTimeout(()=>{if(token===id)fail('La señal dejó de responder. Comprueba tu conexión o intenta otro canal.')},30000)};
 timeout();
 video.onplaying=()=>{clearTimeout(loadTimer);$('estado').textContent='';reveal()};
 video.oncanplay=()=>{if(video.paused){$('estado').textContent='Pulsa reproducir para empezar';clearTimeout(loadTimer)}};
 video.onwaiting=()=>{if(!video.paused){$('estado').textContent='Cargando…';timeout()}};
 video.onerror=()=>{if(id===token&&video.error)fail()};
 const native=video.canPlayType('application/vnd.apple.mpegurl');
 try{
   if(item.hls&&(!native||!$('native').checked)){
     const Hls=await getHls();
     if(id!==token)return;
     if(Hls.isSupported()){
       const engine=hls=new Hls({capLevelToPlayerSize:true,maxBufferLength:22,maxMaxBufferLength:45,backBufferLength:15,enableWorker:true});
       let recovered=false;
       engine.on(Hls.Events.ERROR,(_,data)=>{
         if(!data.fatal||id!==token)return;
         if(!recovered&&data.type===Hls.ErrorTypes.MEDIA_ERROR){recovered=true;engine.recoverMediaError()}
         else fail();
       });
       engine.on(Hls.Events.MANIFEST_PARSED,()=>{if(id===token)play()});
       engine.loadSource(item.url);engine.attachMedia(video);
       return;
     }
     if(!native){fail('Este dispositivo no admite HLS. Prueba con un navegador actualizado.');return}
   }
   video.src=item.url;play();
 }catch{if(id===token)fail()}
}
$('retry').onclick=()=>{dialog.close();activePanel='';start(current,queue)};
function stop(){
 if(player.hidden)return;
 if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});
 reset();
 const lastIndex=queue.indexOf(current)%pageSize;
 if(current?.local)URL.revokeObjectURL(current.url);
 current=null;queue=[];
 player.hidden=true;$('inicio').hidden=false;
 if(view==='favoritos'){
   filter();
 }else if(view==='canales')render();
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
function vod(){return Number.isFinite(video.duration)&&video.duration>0&&!hls?.latestLevelDetails?.live}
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
 if(!all.includes(active)){focusOn(player.hidden&&!dialog.open?view==='inicio'?urlInput:all[0]:all[0]);return}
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
   else if(view!=='inicio')show('inicio');
   else if(request){cancel();message('')}
   else return;
   e.preventDefault();return;
 }
 if(k.startsWith('Arrow')||k==='Tab')document.body.classList.add('dpad');
 const arrow=k.startsWith('Arrow');
 if(k==='Enter'&&a.tagName==='BUTTON'&&!e.repeat){e.preventDefault();a.click();return}
 if(k==='Enter'&&a.type==='checkbox'){e.preventDefault();a.click();return}
 if(arrow&&a.closest('.item')&&/Left|Right/.test(k)){
   e.preventDefault();focusOn(a.parentElement.children[k==='ArrowRight'?1:0]);return;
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
 if(/Left|Right/.test(k)&&(a.type==='range'||(field&&a.value)))return;
 if(a===video&&dialog.open)return;
 e.preventDefault();move(k);
});
for(const el of document.querySelectorAll('button[aria-label]'))el.title=el.getAttribute('aria-label');
window.addEventListener('pagehide',()=>{clearFields();cancel();if(current)stop();channels=[];favorites.clear();filtered=[];$('canales').replaceChildren();$('volver').hidden=true});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
