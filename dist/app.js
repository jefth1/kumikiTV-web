'use strict';
const $=id=>document.getElementById(id);
const dialog=$('panel'),video=$('video'),player=$('player'),grid=$('canales');
const STEP=48,STRIP=20;

// ---------- Lo que se recuerda en este equipo. La contraseña nunca se guarda. ----------
const store={
 get(key,fallback=null){try{return JSON.parse(localStorage.getItem('kumiki.'+key))??fallback}catch{return fallback}},
 set(key,value){try{value===null?localStorage.removeItem('kumiki.'+key):localStorage.setItem('kumiki.'+key,JSON.stringify(value))}catch{}},
 clear(){try{Object.keys(localStorage).filter(k=>k.startsWith('kumiki.')).forEach(k=>localStorage.removeItem(k))}catch{}}
};
const agent=navigator.userAgent;
const isTV=/Tizen|Web0S|Smart-?TV|GoogleTV|Google TV|Android TV|BRAVIA|AFT[A-Z]/i.test(agent);
const prefs={tv:isTV,silencio:false,native:/iPhone|iPad|Macintosh|Tizen|Web0S/i.test(agent),...store.get('ajustes',{})};
const calm=matchMedia('(prefers-reduced-motion: reduce)');
for(const id of ['tv','silencio','native']){
 $(id).checked=prefs[id];
 $(id).addEventListener('change',e=>{prefs[id]=e.target.checked;store.set('ajustes',prefs);document.documentElement.classList.toggle('tv',prefs.tv)});
}
document.documentElement.classList.toggle('tv',prefs.tv);

// ---------- Estado ----------
const kinds=['live','vod','series'];
const labels={todos:'Inicio',live:'TV en vivo',vod:'Películas',series:'Series',favoritos:'Mi lista',canales:'Canales y videos'};
const catalog={live:[],vod:[],series:[]},pending=new Set(),errors=new Map();
const tabs=[...document.querySelectorAll('[data-page]')];
let account=null,remembered=false,unencrypted=false,format='',view='inicio',activePanel='',request=null;
let channels=[],favorites=new Map(),progress=new Map(),recent=[];
let filtered=[],shown=STEP,group='',season=[],plot='',seriesItem=null,previous=null;

// ---------- Utilidades ----------
function focusOn(el){if(el&&!el.disabled)el.focus()}
function label(el,name){el.title=name;el.setAttribute('aria-label',name)}
function node(tag,className='',text=''){const el=document.createElement(tag);if(className)el.className=className;if(text)el.textContent=text;return el}
function plain(text){return String(text).normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().trim()}
function fmt(seconds){return [Math.floor(seconds/3600)||null,Math.floor(seconds/60)%60,Math.floor(seconds%60)].filter(v=>v!==null).map((n,i,a)=>i===0&&a.length<3?String(n):String(n).padStart(2,'0')).join(':')}
const count=n=>n.toLocaleString('es-MX');
function message(text){$(dialog.open&&activePanel==='fallo'?'errorPanel':'mensaje').textContent=text}
function usable(el){return !!el&&!el.disabled&&el.getClientRects().length>0}
function clock(){$('hora').textContent=new Date().toTimeString().slice(0,5)}
clock();setInterval(clock,10000);

// ---------- Escena de la entrada: colas, luces y salida ----------
// Cada cola se mueve a su ritmo y descansa entre un movimiento y otro.
const swing=[
 ['haku',7200,[0,0,5,-2,3,0,0]],
 ['kumi',9400,[0,-4,2,-3,0,0,0]],
 ['suki',11800,[0,0,0,3.5,-2.5,1.5,0]]
];
const tails=[];
function moveTails(){
 for(const [name,duration,turns] of swing){
   for(const el of document.querySelectorAll('.cola.'+name)){
     if(!el.animate)return;
     tails.push(el.animate(turns.map(t=>({transform:'rotate('+t+'deg)',easing:'cubic-bezier(.77,0,.175,1)'})),{duration,iterations:Infinity}));
   }
 }
 tuneTails();
}
function tuneTails(){for(const t of tails)calm.matches||document.hidden?t.pause():t.play()}
function hurry(on){for(const t of tails)t.updatePlaybackRate?t.updatePlaybackRate(on?2.6:1):t.playbackRate=on?2.6:1}
calm.addEventListener?.('change',tuneTails);
document.addEventListener('visibilitychange',tuneTails);
moveTails();
// Al entrar se apagan las luces, como cuando empieza la función. Cualquier tecla o toque la salta.
function lightsOut(){
 if(calm.matches||view!=='inicio'||$('entrada').classList.contains('volviendo'))return Promise.resolve();
 $('inicio').classList.add('saliendo');
 return new Promise(done=>{
   const end=()=>{clearTimeout(timer);removeEventListener('keydown',end,true);removeEventListener('pointerdown',end,true);done()};
   const timer=setTimeout(end,900);
   addEventListener('keydown',end,true);addEventListener('pointerdown',end,true);
 });
}

// ---------- Paneles ----------
function popup(id,title){
 activePanel=id;$('panelTitle').textContent=title;
 for(const part of ['config','manual','pistas','fallo','salida'])$(part).hidden=part!==id;
 $('errorPanel').textContent='';
 if(!dialog.open)dialog.showModal();
 focusOn($('cerrar'));
}
function closePanel(){
 if(!dialog.open)return;
 dialog.close();
 const failed=activePanel==='fallo';
 activePanel='';
 if(failed)closePlayer();
}
dialog.oncancel=e=>{e.preventDefault();closePanel()};
dialog.onclick=e=>{if(e.target===dialog)closePanel()};
$('cerrar').onclick=closePanel;
$('ayuda').onclick=()=>popup('manual','Cómo moverte');
$('ajustes').onclick=()=>{
 const info=account?.info?.();
 $('datosCuenta').hidden=!info;
 if(info){
   const days=Math.ceil((info.vence*1000-Date.now())/86400000);
   const date=new Date(info.vence*1000).toLocaleDateString('es-MX',{day:'numeric',month:'long',year:'numeric'});
   $('vence').textContent=info.vence?date+(days<=15?days>1?' · faltan '+days+' días':days===1?' · falta 1 día':' · ya venció':''):'Sin fecha de vencimiento';
   $('pantallas').textContent=info.maximas?info.activas+' de '+info.maximas:String(info.activas);
 }
 $('filaCifrado').hidden=!account;
 $('cifrado').checked=unencrypted;
 $('estadoSesion').textContent=!account?'Aquí se guarda solo lo que marques con "Recordarme en este equipo".':remembered?'Tu sesión queda guardada en este equipo hasta por 30 días. Tu contraseña nunca se guarda.':'Esta sesión se cierra al salir de la página.';
 $('limpiar').textContent=account?'Cerrar sesión':'Borrar lo guardado en este equipo';
 popup('config',account?'Cuenta y ajustes':'Ajustes');
};
$('limpiar').onclick=()=>{
 $('terminar').hidden=!account;
 popup('salida',account?'¿Cerrar sesión?':'Borrar lo guardado');
 focusOn($(account?'terminar':'borrar'));
};
async function finish(erase){
 $('terminar').disabled=$('borrar').disabled=true;
 if(!player.hidden)stop();
 store.set('sesion',null);
 if(erase)store.clear();
 remembered=false;clearFields();
 await Promise.race([Fuentes.forget(),new Promise(done=>setTimeout(done,2500))]);
 history.replaceState({view:'inicio',d:0},'');
 location.reload();
}
$('terminar').onclick=()=>finish(false);
$('borrar').onclick=()=>finish(true);

// ---------- Entrada ----------
let directo=false;
function clearFields(){$('clave').type='password';$('ver').textContent='Mostrar';for(const id of ['url','clave','server','usuario'])$(id).value=''}
$('ver').onclick=()=>{
 const show=$('clave').type==='password';
 $('clave').type=show?'text':'password';$('ver').textContent=show?'Ocultar':'Mostrar';
};
function setDirect(on){
 directo=on;$('direccion').hidden=on;$('server').required=!on;
 if(on)$('otraDireccion').hidden=false;
}
$('otraDireccion').onclick=()=>{setDirect(false);$('otraDireccion').hidden=true;focusOn($('server'))};
$('alternar').onclick=()=>{
 cancel();message('');
 const links=$('cuenta').hidden=!$('cuenta').hidden;
 $('abrir').hidden=!links;
 $('otraDireccion').hidden=links||!directo;
 $('alternar').textContent=links?'Entrar con mi cuenta':'Abrir un enlace o archivo';
 $('entradaTitulo').textContent=links?'Abre un enlace o archivo':'Inicia sesión';
 $('entradaTexto').textContent=links?'Sirve un video o una lista de canales M3U.':'Usa los datos que te dieron al activar tu cuenta.';
 focusOn($(links?'url':'usuario'));
};
$('pegar').onclick=async()=>{
 try{$('url').value=(await navigator.clipboard.readText()).trim().slice(0,8192);message('')}
 catch{message('Mantén presionado el campo, o usa Ctrl + V, para pegar el enlace.')}
 focusOn($('url'));
};
$('url').oninput=()=>message('');
$('archivo').onclick=()=>$('file').click();
$('file').onchange=e=>{
 const file=e.target.files[0];e.target.value='';
 if(file)load(()=>Fuentes.local(file));
};
$('abrir').onsubmit=e=>{
 e.preventDefault();
 load(signal=>Fuentes.remote(Fuentes.url($('url').value.trim()),signal));
};
$('cuenta').onsubmit=e=>{
 e.preventDefault();
 if($('login').getAttribute('aria-busy')==='true')return;
 const server=directo?'':$('server').value.trim(),remember=$('recordar').checked;
 load(signal=>Fuentes.account(server,$('usuario').value.trim(),$('clave').value,signal,remember),async result=>{
   store.set('servidor',remember?server:null);store.set('sesion',null);
   await enter(result,remember);
   if(remember)keepSession(result);
 });
};
function keepSession(result){
 result.keep().then(token=>{if(token&&account===result)store.set('sesion',{token,id:result.id})}).catch(()=>{});
}
for(const id of ['server','usuario','clave'])$(id).addEventListener('input',()=>$(id).removeAttribute('aria-invalid'));
function busy(on){
 $('login').setAttribute('aria-busy',String(on));
 $('login').textContent=on?'Entrando…':'Entrar';
 hurry(on);
 if(!on)$('entrada').classList.remove('volviendo');
}
function cancel(){request?.abort();request=null;busy(false)}
function explain(e){return e instanceof Fuentes.Aviso?e.message:'No pudimos conectarnos. Revisa tu internet y la dirección de tu servicio.'}
function markError(text){
 const field=/usuario|contraseña/i.test(text)?$('clave'):/direcci/i.test(text)&&!directo?$('server'):null;
 if(!field||$('cuenta').hidden)return;
 field.setAttribute('aria-invalid','true');
 if(!dialog.open)focusOn(field);
}
async function load(action,enterWith=null,failed=null){
 cancel();
 const controller=request=new AbortController();
 const timer=setTimeout(()=>controller.abort(),44000);
 busy(true);message(enterWith?'':'Abriendo…');
 try{
   const result=await action(controller.signal);
   if(request!==controller)return;
   if(controller.signal.aborted)throw new Error();
   request=null;message('');
   if(enterWith)await enterWith(result);
   else if(result.items){
     clearFields();channels=result.items;
     history[depth()?'replaceState':'pushState']({view:'canales',d:1},'');
     show('canales');
     if(result.skipped)$('detalle').textContent=result.skipped===1?'Un enlace de esta lista no se puede abrir aquí.':count(result.skipped)+' enlaces de esta lista no se pueden abrir aquí.';
   }else{clearFields();start(result,[result])}
 }catch(err){
   if(controller!==request&&request)return;
   const text=controller.signal.aborted?'Tu servicio tardó demasiado en contestar. Vuelve a intentarlo.':explain(err);
   busy(false);message(text);
   if(failed)failed(err);else if(enterWith)markError(text);
 }finally{clearTimeout(timer);if(controller===request||!request){request=null;busy(false)}}
}
async function enter(result,keep){
 account=result;remembered=!!(keep&&result.id);
 const saved=(name,fallback)=>remembered?store.get(name+'.'+result.id,fallback):fallback;
 const known=item=>item&&typeof item.url==='string'&&typeof item.name==='string';
 favorites=new Map(saved('lista',[]).filter(known).map(item=>[item.url,item]));
 progress=new Map(saved('avance',[]).filter(row=>known(row?.[1]?.item)));
 recent=saved('recientes',[]).filter(known);
 unencrypted=!!saved('cifrado',false);format=saved('formato','');
 for(const k of kinds)catalog[k]=[];
 errors.clear();epg.clear();epgMisses=0;$('buscar').value='';$('reanudar').hidden=true;
 kinds.forEach(k=>pending.add(k));
 for(const k of kinds)loadSection(k);
 await lightsOut();
 if(account!==result)return;
 clearFields();
 const wanted=history.state?.view==='episode'?'series':history.state?.view,d=depth();
 const first=d&&[...kinds,'favoritos'].includes(wanted)?wanted:'todos';
 history.replaceState({view:first,d},'');
 show(first);
 $('catalogo').classList.add('llega');
}
function reopen(){
 const saved=store.get('sesion');
 if(!saved?.token)return;
 $('reanudar').hidden=true;
 load(signal=>Fuentes.resume(saved,signal,!!store.get('cifrado.'+saved.id)),async result=>{
   await enter(result,true);keepSession(result);
 },err=>{
   if(err instanceof Fuentes.Vencida)store.set('sesion',null);else $('reanudar').hidden=false;
   focusOn($('reanudar').hidden?$('usuario'):$('reanudar'));
 });
 $('entrada').classList.add('volviendo');message('Abriendo kumikiTV…');
}
$('reanudar').onclick=reopen;
function expire(text){
 if(!account)return;
 if(dialog.open){dialog.close();activePanel=''}
 if(!player.hidden)stop();
 account=null;remembered=false;favorites=new Map();progress=new Map();recent=[];
 store.set('sesion',null);
 for(const k of kinds)catalog[k]=[];
 pending.clear();errors.clear();
 history.replaceState({view:'inicio',d:depth()},'');
 show('inicio');
 $('server').value=store.get('servidor','')||'';
 message(text);focusOn($('usuario'));
}

// ---------- Catálogo ----------
async function loadSection(kind){
 pending.add(kind);errors.delete(kind);status();
 const owner=account,controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),150000);
 try{
   const rows=await owner.section(kind,controller.signal,part=>{
     if(account===owner){catalog[kind]=part;update(kind)}
   });
   if(account===owner)catalog[kind]=rows;
 }catch(e){
   if(account!==owner)return;
   if(e instanceof Fuentes.Vencida){expire(e.message);return}
   errors.set(kind,true);
 }finally{clearTimeout(timer);if(account===owner){pending.delete(kind);update(kind)}}
}
function status(){
 const relevant=view==='todos'?kinds:[view];
 const failed=relevant.filter(k=>errors.has(k)),waiting=relevant.filter(k=>pending.has(k)&&k!=='episode');
 const names=list=>list.map(k=>k==='episode'?'los episodios':k==='live'?'los canales':k==='vod'?'las películas':'las series').join(' ni ');
 const parts=[];
 if(failed.length)parts.push('No pudimos cargar '+names(failed)+'.'+(view==='todos'&&failed.length<3?' Lo demás sí funciona.':''));
 if(waiting.length&&grid.children.length)parts.push('Cargando '+names(waiting).replace(/ ni /g,', ')+'…');
 $('detalle').textContent=parts.join(' ');
 $('detalle').classList.toggle('mal',failed.length>0);
 $('recargar').hidden=!failed.length;
}
$('recargar').onclick=()=>{
 if(view==='episode')return episodes(seriesItem,true);
 for(const k of [...errors.keys()])if(view==='todos'||k===view)loadSection(k);
};
function update(kind){
 if(view!=='todos'&&view!==kind)return;
 const box=scroller(),top=box.scrollTop,held=document.activeElement.closest?.('.item')?.item;
 const railHeld=document.activeElement.closest?.('#rail')?document.activeElement.value:null;
 const strip=document.activeElement.closest?.('.tira');
 const left=strip?strip.scrollLeft:0,row=strip?.dataset.row;
 groups();filter(true);status();
 box.scrollTop=top;
 if(held){const el=findCard(held,row);if(el){focusOn(el);if(left)el.closest('.tira').scrollLeft=left}}
 else if(railHeld!==null)focusOn([...$('rail').children].find(b=>b.value===railHeld));
}
function source(){
 if(view==='favoritos')return [...favorites.values()];
 if(view==='episode')return season;
 return catalog[view]||channels;
}
// Categorías: columna en PC y TV, menú en el teléfono.
function groups(){
 const tally=new Map();
 if(view!=='todos')for(const v of source())if(v.group)tally.set(v.group,(tally.get(v.group)||0)+1);
 if(!tally.has(group))group='';
 const isSeries=view==='episode';
 if(isSeries&&!group&&tally.size)group=tally.keys().next().value;
 const all=isSeries||!tally.size?[]:[['','Todas las categorías',source().length]];
 const entries=[...all,...[...tally].map(([name,n])=>[name,name,n])];
 const button=([value,name,n])=>{
   const b=node('button');b.type='button';b.value=value;b.append(node('span','',name));
   if(!isSeries)b.append(node('small','',count(n)));
   if(value===group)b.setAttribute('aria-current','true');
   b.onclick=()=>pick(value);return b;
 };
 const useRail=!isSeries&&view!=='favoritos'&&tally.size>1;
 $('rail').replaceChildren(...(useRail?entries.map(button):[]));
 $('rail').hidden=!useRail;
 $('catalogo').classList.toggle('conRail',useRail);
 $('temporadas').replaceChildren(...(isSeries?entries.map(button):[]));
 $('grupo').replaceChildren(...entries.map(([value,name,n])=>new Option((value?name:'Todas')+(isSeries?'':' ('+count(n)+')'),value)));
 $('grupo').value=group;$('grupo').hidden=!useRail;
}
function pick(value){
 group=value;
 for(const b of [...$('rail').children,...$('temporadas').children]){
   if(b.value===value)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');
 }
 $('grupo').value=value;
 filter();scroller().scrollTop=0;
}
$('grupo').onchange=e=>pick(e.target.value);
let searchTimer;
$('buscar').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(filter,120)};
// Sin acentos ni mayúsculas, y con las palabras en cualquier orden.
function matcher(){
 const words=plain($('buscar').value).split(/\s+/).filter(Boolean);
 return v=>words.every(w=>(v.key??=plain(v.name)).includes(w));
}
function filter(keep=false){
 const match=matcher();
 if(keep!==true)shown=STEP;
 filtered=view==='todos'?[]:source().filter(v=>(!group||v.group===group)&&match(v));
 render();
}
function show(next){
 cancel();message('');view=next;
 $('catalogo').dataset.view=view;$('catalogo').classList.remove('llega');
 const home=view==='inicio',loose=!account&&!home;
 $('inicio').classList.remove('saliendo');
 $('inicio').classList.toggle('inside',!home);
 $('entrada').hidden=!home;$('catalogo').hidden=home;$('tabs').hidden=home;
 for(const b of tabs){
   const k=b.dataset.page;
   b.hidden=loose&&k!=='todos'&&k!=='favoritos';
   if(k==='todos')b.textContent=loose?'Canales':'Inicio';
   if(k===next||k==='series'&&view==='episode'||k==='todos'&&next==='canales')b.setAttribute('aria-current','page');
   else b.removeAttribute('aria-current');
 }
 document.title=home?'kumikiTV':(next==='episode'?seriesItem.name:labels[next])+' · kumikiTV';
 tuneTails();
 if(home){focusOn($($('cuenta').hidden?'url':'usuario'));return}
 const up=next==='episode'||next==='canales';
 $('cerrarLista').hidden=!up;
 $('cerrarLista').lastChild.textContent=next==='episode'?labels[previous?.section]||'Series':'Salir';
 $('titulo').textContent=next==='episode'?seriesItem.name:labels[next];
 $('serie').hidden=next!=='episode';
 $('buscar').hidden=next==='episode';
 $('buscar').placeholder=next==='todos'?'Buscar canales, películas o series':'Buscar';
 if(next==='episode')$('buscar').value='';
 group='';groups();filter();status();
 scroller().scrollTop=0;
 focusOn(next==='episode'?$('cerrarLista'):$('tabs').querySelector('[aria-current]'));
}

// ---------- Tarjetas ----------
function saveFavorites(){if(remembered)store.set('lista.'+account.id,[...favorites.values()].map(slim))}
function slim({kind,id,num,name,image,group,ext,url,year,serie}){return {kind,id,num,name,image,group,ext,url,year,serie}}
function heart(btn,item){
 const saved=favorites.has(item.url);
 label(btn,(saved?'Quitar de':'Agregar a')+' Mi lista · '+item.name);
 btn.setAttribute('aria-pressed',String(saved));
 btn.onclick=()=>{
   if(favorites.has(item.url))favorites.delete(item.url);else favorites.set(item.url,slim(item));
   saveFavorites();heart(btn,item);
   if(player.hidden&&view==='favoritos'){
     const at=[...grid.children].findIndex(r=>r.contains(btn));
     filter(true);
     focusOn(grid.children[Math.min(at,grid.children.length-1)]?.firstChild||$('tabs').querySelector('[aria-current]'));
   }
 };
}
function card(item,{row='',list=null}={}){
 const el=node('div','item '+(item.kind==='live'||!item.kind?'canal':item.kind==='episode'&&view==='episode'?'episodio':'cartel'));
 el.setAttribute('role','listitem');el.item=item;
 const open=node('button','abrir'),art=node('span','arte'),words=node('span','texto'),fav=node('button','icon');
 const fallback=node('span','sinArte',item.kind==='live'||!item.kind?'':item.name);
 if(!fallback.textContent)fallback.append(icon('tele'));
 fallback.setAttribute('aria-hidden','true');art.append(fallback);
 if(item.image){
   const img=new Image();img.alt='';img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';
   img.onload=()=>fallback.remove();img.onerror=()=>img.remove();img.src=item.image;art.append(img);
 }
 if(item.num&&(item.kind==='live'||!item.kind))open.append(node('span','num',String(item.num)));
 if(item.kind==='episode'&&view==='episode')open.append(node('span','num',String(item.num)));
 words.append(node('span','nombre',item.name));
 const meta=[view==='favoritos'&&item.kind&&item.kind!=='live'?labels[item.kind]:'',item.serie&&view!=='episode'?item.serie:'',!group&&view!=='episode'&&view!=='todos'?item.group:'',item.name.includes(item.year)?'':item.year].filter(Boolean).join(' · ');
 if(meta)words.append(node('small','meta',meta));
 if(item.kind==='live'){const now=node('small','ahora');now.hidden=true;words.append(now);fillProgram(now,item)}
 const mark=progress.get(item.url);
 if(mark){
   const bar=node('span','avance'),fill=node('span');
   fill.style.width=Math.round(100*mark.at/mark.total)+'%';bar.append(fill);art.append(bar);
   words.append(node('small','resta','Quedan '+Math.max(1,Math.round((mark.total-mark.at)/60))+' min'));
 }
 open.append(art,words);
 open.onclick=()=>item.kind==='series'?episodes(item):start(item,list?list():filtered.filter(v=>v.kind===item.kind),row);
 fav.append(icon('heart'));heart(fav,item);
 el.append(open,fav);return el;
}
function findCard(item,row){
 const all=[...grid.querySelectorAll('.item')].filter(el=>el.item.url===item.url);
 return (all.find(el=>el.closest('.tira')?.dataset.row===row)||all[0])?.firstChild;
}
// Inicio: lo tuyo primero, luego la tele.
function homeRows(){
 const searching=!!plain($('buscar').value),match=matcher(),rows=[];
 const add=(id,title,items,list,more)=>{if(items.length)rows.push({id,title,items:items.slice(0,STRIP),total:items.length,list:list||(()=>items),more})};
 if(!searching){
   add('continuar','Sigue viendo',[...progress.values()].reverse().map(p=>p.item),()=>[]);
   add('recientes','Tus últimos canales',recent,()=>recent);
   add('lista','Mi lista',[...favorites.values()].reverse(),null,'favoritos');
 }
 const live=catalog.live.filter(match),vod=catalog.vod.filter(match),series=catalog.series.filter(match);
 const fresh=list=>searching?list:[...list].sort((a,b)=>b.added-a.added);
 add('live','TV en vivo',live,()=>live,'live');
 add('vod',searching?'Películas':'Películas recién llegadas',fresh(vod),null,'vod');
 add('series',searching?'Series':'Series con novedades',fresh(series),null,'series');
 return rows;
}
function render(){
 const home=view==='todos';
 grid.className=home?'casa':view==='live'||view==='canales'?'lista':view==='episode'?'episodios':'carteles';
 if(home){
   grid.replaceChildren(...homeRows().map(row=>{
     const part=node('section','fila'),head=node('div','filaCabeza'),strip=node('div','tira');
     head.append(node('h2','',row.title));
     if(plain($('buscar').value))head.append(node('span','',count(row.total)));
     strip.dataset.row=row.id;
     strip.append(...row.items.map(item=>card(item,{row:row.id,list:()=>row.list().filter(v=>v.kind===item.kind)})));
     if(row.more&&row.total>row.items.length){
       const all=node('button','todo','Ver todo');all.onclick=()=>go(row.more);strip.append(all);
     }
     part.append(head,strip);return part;
   }));
   $('total').textContent='';
 }else{
   grid.replaceChildren(...filtered.slice(0,shown).map(item=>card(item)));
   $('total').textContent=filtered.length&&view!=='episode'?count(filtered.length):'';
 }
 empty();watchPrograms();
}
function more(){
 if(view==='todos'||view==='inicio'||shown>=filtered.length)return false;
 const from=shown;shown+=STEP;
 grid.append(...filtered.slice(from,shown).map(item=>card(item)));
 watchPrograms();return true;
}
function empty(){
 const none=!grid.children.length,wait=view==='todos'?pending.size>0:pending.has(view);
 $('vacio').hidden=!none;grid.hidden=none;
 $('vacio').classList.toggle('cargando',none&&wait);
 tuneTails();
 if(!none)return;
 const query=$('buscar').value.trim(),failed=view==='todos'?errors.size:errors.has(view);
 const act=$('vacioAccion');act.hidden=true;
 let title,text='';
 if(wait){title=view==='episode'?'Buscando los episodios…':'Acomodando tus canales…';text='La primera vez puede tardar un poco.'}
 else if(query){
   title='No encontramos “'+query+'”';text='Prueba con menos palabras.';
   act.hidden=false;
   if(view!=='todos'&&account){act.textContent='Buscar en todo';act.onclick=()=>go('todos')}
   else{act.textContent='Borrar búsqueda';act.onclick=()=>{$('buscar').value='';filter();focusOn($('buscar'))}}
 }else if(failed){title='Aquí no hay señal por ahora';text='Tu servicio no contestó. Vuelve a cargar en un momento.'}
 else if(view==='favoritos'){title='Mi lista está vacía';text='Toca el corazón de un canal, película o serie y lo tendrás aquí.'}
 else title=view==='episode'?'Esta serie todavía no tiene episodios':'Tu servicio no incluye esta sección';
 $('vacioTitulo').textContent=title;$('vacioTexto').textContent=text;
}
// En el teléfono se desplaza la página completa; en PC y TV, solo la lista.
function scroller(){return getComputedStyle(grid).overflowY==='visible'?document.scrollingElement:grid}
function nearEnd(){
 const box=scroller();
 if(box.scrollHeight-box.scrollTop-box.clientHeight<900)more();
 watchPrograms();
}
grid.addEventListener('scroll',nearEnd,{passive:true});
addEventListener('scroll',()=>{if(!$('catalogo').hidden&&scroller()!==grid)nearEnd()},{passive:true});
addEventListener('resize',()=>{if(!$('catalogo').hidden)nearEnd()});

// ---------- Qué están pasando ----------
// Solo se pregunta por los canales a la vista, de dos en dos. Si el servicio no trae guía, se deja de preguntar.
const epg=new Map();
let epgMisses=0,epgBusy=0,epgTimer;
function fillProgram(el,item){
 const data=epg.get(item.id);
 if(!data?.now)return;
 el.textContent='Ahora: '+data.now.title;el.hidden=false;
}
async function program(item){
 const had=epg.get(item.id);
 if(had&&(had.until>Date.now()||had.loading))return had;
 epg.set(item.id,{loading:true,until:0});
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),9000);
 try{
   const data=await account.program(item,controller.signal);
   if(data.now||data.next)epgMisses=0;else epgMisses++;
   const until=Math.min(data.now?data.now.to*1000:Infinity,Date.now()+20*60000);
   epg.set(item.id,{...data,until});
 }catch{epgMisses++;epg.set(item.id,{until:Date.now()+5*60000})}
 finally{clearTimeout(timer)}
 return epg.get(item.id);
}
function watchPrograms(){clearTimeout(epgTimer);epgTimer=setTimeout(askPrograms,280)}
async function askPrograms(){
 if(!account||!player.hidden||epgMisses>=8||epgBusy)return;
 const seen=[...grid.querySelectorAll('.canal')].filter(el=>{
   if(el.item.kind!=='live')return false;
   const r=el.getBoundingClientRect();
   return r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth;
 }).filter(el=>!(epg.get(el.item.id)?.until>Date.now())).slice(0,18);
 if(!seen.length)return;
 const owner=account,worker=async()=>{
   while(seen.length&&account===owner&&player.hidden&&epgMisses<8){
     const el=seen.shift();await program(el.item);
     for(const c of grid.querySelectorAll('.canal'))if(c.item.id===el.item.id){const now=c.querySelector('.ahora');if(now)fillProgram(now,c.item)}
   }
 };
 epgBusy=1;
 await Promise.all([worker(),worker()]);
 epgBusy=0;
}

// ---------- Historial: "Atrás" quita un nivel (sección, serie o video) ----------
let leaving=false;
function depth(){return history.state?.d||0}
function go(next){
 if(next===view)return;
 const home=account?'todos':'canales',base=account?0:1,d=depth();
 if(next===home&&d>base){history.go(base-d);return}
 if(view==='episode'&&previous?.section===next){back();return}
 if(d<=base)history.pushState({view:next,d:d+1},'');else history.replaceState({view:next,d},'');
 show(next);
}
function back(){
 if(leaving)return;
 if(depth()>0){leaving=true;history.back()}
 else show(account?'todos':'inicio');
}
for(const b of tabs)b.onclick=()=>go(b.dataset.page==='todos'&&!account?'canales':b.dataset.page);
$('cerrarLista').onclick=back;
addEventListener('popstate',()=>{
 leaving=false;
 const state=history.state||{view:'inicio',d:0};
 if(state.player&&player.hidden){history.back();return}
 if(dialog.open){dialog.close();activePanel=''}
 if(!player.hidden&&!state.player)stop();
 let next=state.view;
 if(account){if(next==='inicio'||next==='canales'||next==='episode'&&!seriesItem)next='todos'}
 else if(!channels.length||!['canales','favoritos'].includes(next))next='inicio';
 if(next===view)return;
 if(view==='episode'&&previous?.section===next){
   const p=previous;previous=null;show(next);
   $('buscar').value=p.query;group=p.group;shown=p.shown;groups();filter(true);
   scroller().scrollTop=p.scroll;focusOn(findCard(p.item,p.row));
 }else show(next);
});
async function episodes(item,retry=false){
 if(!retry)previous={section:view,query:$('buscar').value,group,shown,scroll:scroller().scrollTop,item,row:document.activeElement.closest?.('.tira')?.dataset.row};
 seriesItem=item;season=[];plot='';errors.delete('episode');pending.add('episode');
 $('sinopsis').textContent=item.year||'';
 $('serieArte').hidden=!item.image;if(item.image){$('serieArte').referrerPolicy='no-referrer';$('serieArte').src=item.image}
 $('serieArte').onerror=()=>{$('serieArte').hidden=true};
 if(!retry)history.pushState({view:'episode',d:depth()+1},'');
 show('episode');
 const controller=request=new AbortController();
 const timer=setTimeout(()=>controller.abort(),42000);
 try{
   const result=await account.episodes(item,controller.signal);
   if(controller!==request)return;
   season=result.rows;plot=result.plot;
   $('sinopsis').textContent=[item.year,plot].filter(Boolean).join(' · ');
 }catch(e){
   if(e instanceof Fuentes.Vencida){expire(e.message);return}
   if(controller===request)errors.set('episode',true);
 }finally{
   clearTimeout(timer);
   if(controller===request){
     pending.delete('episode');request=null;
     if(view==='episode'){
       // Abre la temporada donde te quedaste.
       const last=[...progress.values()].reverse().find(p=>season.some(e=>e.url===p.item.url));
       if(last)group=season.find(e=>e.url===last.item.url).group;
       groups();filter();status();
       focusOn(last&&findCard(last.item)||grid.querySelector('button'));
     }
   }
 }
}

// ---------- Reproductor ----------
const localMode=location.hostname==='127.0.0.1'&&location.port==='8775';
let current=null,queue=[],variants=[],attempt=0,connected=false,retried=false,drops=0,token=0;
let hls=null,transport=null,film=null,connectAbort,lastFocus,openedFrom='',lastIssue=null;
let hideTimer,loadTimer,slowTimer,numberTimer,audioTimer,nextTimer,digits='';
const libs={};
function library(file,name){
 return libs[name]??=window[name]?Promise.resolve(window[name]):new Promise((resolve,reject)=>{
   const script=document.createElement('script');script.src='assets/'+file;
   script.onload=()=>resolve(window[name]);script.onerror=()=>{delete libs[name];reject(Error())};
   document.head.append(script);
 });
}
const isLive=()=>current?.kind==='live';
// Una película convertida llega como un flujo que empieza donde se pidió: "shift" es ese punto y
// "total" lo que dura completa. En los demás videos el navegador ya sabe las dos cosas.
let converted='',shift=0,total=0,goal=null,seekTimer;
function position(){return goal??shift+video.currentTime}
function length(){return converted?total:video.duration}
function vod(){return !transport&&!isLive()&&(converted?total>0:Number.isFinite(video.duration)&&video.duration>0)&&!hls?.latestLevelDetails?.live}
function seekTo(at){
 at=Math.max(0,Math.min(length()-1,at));
 if(!converted){video.currentTime=at;return}
 // Varios saltos seguidos se juntan en uno solo.
 goal=at;showTime();clearTimeout(seekTimer);
 seekTimer=setTimeout(()=>playFrom(at),450);
}
function playFrom(at){
 goal=null;shift=Math.floor(at);showTime();say('Cargando…');
 video.src=converted+'&desde='+shift;play();
 clearTimeout(loadTimer);loadTimer=setTimeout(()=>{note(504);fail()},40000);
}
// Números y cambio de canal solo valen en TV en vivo: en una película harían perder lo que se ve.
function zappable(){return queue.length>1&&(isLive()||!current?.kind&&!vod())}
// Permiso para video sin cifrar: se recuerda solo si la persona pidió recordar la cuenta.
function allowUnencrypted(on){unencrypted=on;if(remembered)store.set('cifrado.'+account.id,on||null)}
// Rutas para abrir un video, de la más probable a la menos probable.
function sources(item){
 if(!item.kind)return [{src:item.url,hls:item.hls,ts:/\.ts(?:[?#]|$)/i.test(item.local?item.name:item.url)}];
 const good=format;
 const exts=item.kind==='live'?[...new Set([good||item.ext,item.ext,item.ext==='ts'?'m3u8':'ts'])]:[item.ext];
 // Si el catálogo ya necesitó del servidor, un canal directo tampoco abrirá.
 const only=unencrypted||!account.direct()||localMode||account.relayed()&&item.kind==='live';
 const list=exts.flatMap(ext=>(only?[true]:account.relayed()?[true,false]:[false,true]).map(via=>({ext,via})));
 // En la computadora local, FFmpeg convierte lo que el navegador no sabe leer.
 const ours={ext:item.kind==='live'?'ts':item.ext,via:true,convert:true};
 if(item.kind!=='live'){
   // MP4 lo abre el navegador. Lo demás va primero al reproductor propio, que lee MKV y audio AC3.
   if(!/^(mp4|m4v|webm|m3u8)$/i.test(item.ext))list.length=0;
   if(Pelicula.available&&/^(mkv|mp4|m4v|mov|ts|webm)$/i.test(item.ext))list.push({ext:item.ext,via:true,own:true});
   if(!localMode&&!list.some(p=>!p.own))list.push({ext:item.ext,via:true});
 }
 if(localMode)list.push(ours);
 return list;
}
async function resolveSource(plan,signal){
 if(plan.src)return plan;
 if(plan.via){
   const open=unencrypted;
   if(!account.relayed()||open!==account.allowsHTTP())if(!await account.bridge(signal,open))return null;
 }
 const out=account.stream(current,plan.ext,plan.via);
 if(plan.own)return {...out,hls:false,ts:false,own:true};
 return plan.convert?{...out,src:out.src+'?convertir=1',hls:false,ts:false,convert:true}:out;
}
function reset(){
 token++;
 converted='';shift=total=0;goal=null;
 for(const t of [seekTimer,loadTimer,slowTimer,numberTimer,hideTimer,audioTimer])clearTimeout(t);
 clearInterval(nextTimer);$('siguiente').hidden=true;digits='';
 video.onerror=video.onwaiting=video.onplaying=video.onloadedmetadata=video.oncanplay=video.onended=null;
 connectAbort?.abort();
 if(hls){hls.destroy();hls=null}
 if(transport){const old=transport;transport=null;try{old.destroy()}catch{}}
 if(film){film.close();film=null}
 video.pause();video.removeAttribute('src');video.load();
 say('');$('tiempo').textContent=$('duracion').textContent='';player.classList.remove('conTiempo');
}
function say(text,ms=0){
 $('estado').textContent=text;
 if(ms)setTimeout(()=>{if($('estado').textContent===text)say('')},ms);
}
const reasons={
 403:'Tu servicio no dejó abrir este video. Puede haber otra pantalla usando tu cuenta.',
 404:'no está disponible ahorita',410:'no está disponible ahorita',
 421:'La página publicada no puede abrir el servidor de video de tu servicio. Avísale a quien activó tu cuenta.',
 429:'Tu servicio pide esperar un momento antes de abrir otro video.'
};
function reason(){
 const thing=isLive()?'Este canal':'Este video',known=reasons[lastIssue?.code];
 if([426,451].includes(lastIssue?.code))return 'Tu servicio manda este video sin cifrar. Alguien en el camino podría ver qué estás viendo y los datos de tu cuenta de TV. Si confías en tu servicio, puedes verlo así; kumikiTV lo recordará y lo puedes quitar en Ajustes.';
 if(known&&/^[A-Z]/.test(known))return known;
 if(known)return thing+' '+known+'. Prueba otro o vuelve a intentar en unos minutos.';
 if(lastIssue?.format)return thing+' viene en un formato que este navegador no puede leer. Prueba otro o ábrelo en otro equipo.';
 return thing+' no está contestando. Prueba otro o vuelve a intentar en unos minutos.';
}
function note(code,format=false){
 if(lastIssue&&[426,451,421].includes(lastIssue.code))return;
 const plan=variants[attempt]||{};
 lastIssue={code:code||lastIssue?.code||0,format,plan:(plan.ext||'enlace')+(plan.convert?' convertido':plan.own?' reproductor propio':'')+(plan.via?' por servidor':' directo')};
}
// Pregunta al servidor por qué falló, para dar un motivo real.
async function diagnose(src,id,mediaCode){
 if(id!==token)return;
 clearTimeout(loadTimer);
 note(0,mediaCode===3||mediaCode===4);
 if(src.relay&&!src.convert&&!src.own){
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),4500);
   try{
     const r=await fetch(src.src,{headers:{Range:'bytes=0-1023','X-Kumiki-Diagnosis':'1'},signal:controller.signal,cache:'no-store'});
     if(r.ok)await r.body?.cancel();
     else{
       const info=await r.json().catch(()=>null);
       if(id!==token)return;
       if(info?.vencida){expire(info.error);return}
       note(r.status);
     }
   }catch{}finally{clearTimeout(timer)}
 }
 if(id===token)fail();
}
function fail(){
 if(player.hidden||activePanel==='fallo')return;
 const blocked=[426,451,421].includes(lastIssue?.code);
 // Un canal que ya se veía y se cortó: se reconecta solo.
 if(connected&&isLive()&&drops<3&&!blocked){drops++;again('Se cortó la señal. Reconectando…',1200*drops);return}
 // El servicio puede tardar en liberar la pantalla anterior.
 if([403,429,503].includes(lastIssue?.code)&&!retried){retried=true;lastIssue=null;again('Esperando a tu servicio…',1600);return}
 if(!connected&&attempt+1<variants.length&&!blocked){attempt++;retried=false;again('Probando de otra forma…');return}
 const issue=lastIssue;
 reset();lastIssue=issue;
 if(dialog.open){dialog.close();activePanel=''}
 closeGuide();
 const open=[426,451].includes(issue?.code);
 $('causa').textContent=reason();
 $('allowHTTP').hidden=!open;
 $('otro').hidden=!zappable()||open;$('retry').hidden=open;
 $('detalleFallo').textContent=['Código '+(issue?.code||'sin respuesta'),issue?.plan,new Date().toLocaleString('es-MX')].filter(Boolean).join(' · ');
 popup('fallo',open?'Video sin cifrar':isLive()?'Este canal no abrió':'Este video no abrió');
 focusOn([$('allowHTTP'),$('otro'),$('retry')].find(b=>!b.hidden));
}
function again(text,wait=0){
 const item=current,items=queue;
 reset();say(text);
 const id=token;
 setTimeout(()=>{if(id===token&&current===item&&!player.hidden){start(item,items,openedFrom,true);say(text)}},wait);
}
$('allowHTTP').onclick=()=>{
 allowUnencrypted(true);
 dialog.close();activePanel='';start(current,queue,openedFrom);
};
$('cifrado').onchange=e=>allowUnencrypted(e.target.checked);
$('retry').onclick=()=>{dialog.close();activePanel='';start(current,queue,openedFrom)};
$('otro').onclick=()=>{dialog.close();activePanel='';navigate(1)};
$('regresar').onclick=closePanel;
function play(id=token){
 video.play()?.catch(err=>{
   if(id!==token||err.name==='AbortError')return;
   if(err.name==='NotAllowedError'){clearTimeout(loadTimer);clearTimeout(slowTimer);say('Pulsa reproducir para empezar');reveal()}
   // Los demás errores llegan también por video.onerror o por el motor.
 });
}
async function start(item,items,from='',again=false){
 if(!again){noteProgress(true);attempt=0;retried=false;drops=0;lastIssue=null;current=item;variants=sources(item)}
 connected=false;
 if(player.hidden){
   if(dialog.open){dialog.close();activePanel=''}
   history.pushState({view,player:true,d:depth()+1},'');
   lastFocus=document.activeElement;openedFrom=from;video.muted=prefs.silencio;
 }
 reset();
 const id=token,abort=connectAbort=new AbortController();
 current=item;queue=items.length?items:[item];
 $('inicio').hidden=true;player.hidden=false;
 caption();
 say(item.kind==='live'?'Abriendo canal…':'Abriendo…');reveal();
 if(!again||document.activeElement===document.body)focusOn(video);
 const wait=ms=>{clearTimeout(loadTimer);loadTimer=setTimeout(()=>{if(id===token){note(504);fail()}},ms)};
 wait(variants[attempt]?.convert?40000:variants[attempt]?.own?30000:13000);
 slowTimer=setTimeout(()=>{if(id===token&&!connected)say(isLive()&&queue.length>1?'Está tardando. Con ↑ y ↓ puedes probar otro canal.':'Está tardando más de lo normal…')},7000);
 let resumed='';
 const mark=progress.get(item.url);
 video.onloadedmetadata=()=>{
   player.classList.toggle('conTiempo',vod());
   if(converted||src?.own)return;
   if(!mark||!vod()||mark.at>video.duration*.95||!video.seekable.length||video.seekable.end(video.seekable.length-1)<mark.at)return;
   video.currentTime=mark.at;resumed='Continúa donde ibas · '+fmt(mark.at);
 };
 video.onplaying=()=>{
   if(id!==token)return;
   if(!connected){
     connected=true;lastIssue=null;remember(item);
     const ext=variants[attempt]?.ext;
     if(isLive()&&ext&&!variants[attempt].convert){format=ext;if(remembered)store.set('formato.'+account.id,ext)}
     audioTimer=setTimeout(()=>checkSound(id),5000);
   }
   clearTimeout(loadTimer);clearTimeout(slowTimer);
   say(resumed,resumed?3500:0);resumed='';reveal();
 };
 video.oncanplay=()=>{if(video.paused&&id===token&&!connected){clearTimeout(loadTimer);clearTimeout(slowTimer)}};
 video.onwaiting=()=>{if(!video.paused&&id===token){if(connected)say('Cargando…');wait(connected?20000:13000)}};
 video.onended=()=>{
   if(id!==token||goal!==null)return;
   // Si el flujo convertido se cortó antes del final, se retoma en el mismo punto.
   if(converted&&total&&position()<total-20&&drops<3){drops++;playFrom(position());return}
   ended();
 };
 let checking=false;
 const broken=code=>{if(checking||id!==token)return;checking=true;diagnose(src,id,code)};
 let src;
 try{
   src=await resolveSource(variants[attempt],abort.signal);
   if(id!==token)return;
   if(!src){fail();return}
   video.onerror=()=>{if(video.error&&id===token)broken(video.error.code)};
   if(src.own){
     const point=mark&&mark.at<mark.total*.95?mark.at:0;
     const opened=await Pelicula.open({url:src.src,video,load:library,from:point,onfail:e=>{if(id===token){note(e.status||0,!!e.format);fail()}}}).catch(e=>e);
     if(id!==token){opened?.close?.();return}
     if(opened instanceof Error||!opened){
       if(opened?.vencida){expire(opened.vencida);return}
       note(opened?.status||0,!!opened?.format);fail();return;
     }
     film=opened;
     const better=variants.findIndex(v=>v.convert);
     if(film.silent&&better>=0){attempt=better;again('Preparando el sonido…');return}
     if(point)resumed='Continúa donde ibas · '+fmt(point);
     play(id);return;
   }
   if(src.ts){
     const lib=await library('mpegts.js','mpegts');
     if(id!==token)return;
     if(lib?.getFeatureList().mseLivePlayback){
       const engine=transport=lib.createPlayer({type:'mpegts',isLive:true,url:src.src},{enableWorker:false,lazyLoad:false,enableStashBuffer:true,stashInitialSize:384*1024,liveBufferLatencyChasing:false,autoCleanupSourceBuffer:true,autoCleanupMaxBackwardDuration:60,autoCleanupMinBackwardDuration:30});
       engine.on(lib.Events.ERROR,(type,detail,info)=>{if(id!==token)return;if(info?.code>0)note(info.code);broken(type===lib.ErrorTypes.MEDIA_ERROR?3:2)});
       engine.on(lib.Events.LOADING_COMPLETE,()=>{if(id===token&&connected)broken(2)});
       engine.attachMediaElement(video);engine.load();play(id);return;
     }
   }
   const native=video.canPlayType('application/vnd.apple.mpegurl');
   if(src.hls&&(!native||!prefs.native)){
     const Hls=await library('hls.min.js','Hls');
     if(id!==token)return;
     if(Hls.isSupported()){
       const engine=hls=new Hls({capLevelToPlayerSize:true,maxBufferLength:30,maxMaxBufferLength:60,backBufferLength:20,enableWorker:true,manifestLoadingMaxRetry:1,manifestLoadingTimeOut:9000,fragLoadingMaxRetry:4});
       let fixed=0;
       engine.on(Hls.Events.ERROR,(_,data)=>{
         if(!data.fatal||id!==token)return;
         if(data.type===Hls.ErrorTypes.MEDIA_ERROR&&fixed<2){if(fixed++)engine.swapAudioCodec();engine.recoverMediaError();play(id);return}
         if(data.response?.code)note(data.response.code);
         broken(data.type===Hls.ErrorTypes.MEDIA_ERROR||/codec/i.test(data.details)?3:2);
       });
       engine.on(Hls.Events.MANIFEST_PARSED,()=>play(id));
       engine.loadSource(src.src);engine.attachMedia(video);return;
     }
     if(!native){note(0,true);fail();return}
   }
   if(src.convert&&!isLive()){
     const reply=await fetch(src.src+'&datos=1',{signal:abort.signal,cache:'no-store'});
     const data=await reply.json().catch(()=>null);
     if(id!==token)return;
     if(data?.vencida){expire(data.error);return}
     if(!reply.ok){note(reply.status,reply.status===415);fail();return}
     converted=src.src;total=data.total;
     if(mark&&mark.at<total*.95){shift=mark.at;resumed='Continúa donde ibas · '+fmt(mark.at)}
     video.src=src.src+'&desde='+shift;play(id);return;
   }
   video.src=src.src;play(id);
 }catch(e){
   if(id!==token||abort.signal.aborted)return;
   if(e instanceof Fuentes.Vencida){expire(e.message);return}
   note(0);fail();
 }
}
// Hay videos con un audio que el navegador no sabe leer: se ven, pero no se oyen.
function checkSound(id){
 if(id!==token||video.paused||video.currentTime<3)return;
 const mute=video.webkitAudioDecodedByteCount===0||video.mozHasAudio===false;
 if(!mute)return;
 const other=variants.findIndex((v,i)=>i>attempt&&(v.own||v.convert));
 if(other>=0){attempt=other;connected=false;noteProgress(true);again('Preparando el sonido…')}
 else say('Este video trae un sonido que este navegador no puede leer.',7000);
}
function caption(){
 const item=current,live=isLive();
 $('nombre').textContent=item.serie?item.serie:item.name;
 $('numero').textContent=(live||!item.kind)&&item.num&&queue.length>1?item.num:'';
 $('programa').textContent=item.serie?[item.group,'Episodio '+item.num,item.name].filter((v,i,a)=>v&&a.indexOf(v)===i).join(' · '):item.group||'';
 $('corazon').hidden=!!item.local||item.kind==='episode';heart($('corazon'),item);
 const many=queue.length>1,series=item.kind==='episode';
 $('prev').hidden=$('next').hidden=!many||item.kind==='vod';
 label($('prev'),series?'Episodio anterior':'Canal anterior');label($('next'),series?'Episodio siguiente':'Canal siguiente');
 $('guia').hidden=!many||item.kind==='vod';$('guia').lastChild.textContent=series?'Episodios':'Canales';
 document.title=$('nombre').textContent+' · kumikiTV';
 if(live&&account&&epgMisses<8)program(item).then(data=>{
   if(current!==item||!data||!(data.now||data.next))return;
   $('programa').textContent=[data.now?'Ahora: '+data.now.title:'',data.next?'Sigue: '+data.next.title:''].filter(Boolean).join(' · ');
 });
}
function remember(item){
 if(item.kind!=='live')return;
 recent=[slim(item),...recent.filter(v=>v.url!==item.url)].slice(0,12);
 if(remembered)store.set('recientes.'+account.id,recent);
}
// Avance de películas y episodios.
let noted=0;
function noteProgress(now=false){
 if(!connected||!['vod','episode'].includes(current?.kind)||!vod()||!now&&Date.now()-noted<10000)return;
 noted=Date.now();
 const at=Math.floor(position()),all=Math.floor(length());
 if(at>all*.95)progress.delete(current.url);
 else if(at>=30){progress.delete(current.url);progress.set(current.url,{at,total:all,item:slim(current)})}
 else return;
 if(remembered)store.set('avance.'+account.id,[...progress].slice(-200));
}
function ended(){
 const at=queue.indexOf(current),next=current?.kind==='episode'&&queue[at+1];
 if(isLive()){note(0);fail();return}
 noteProgress(true);
 if(!next){closePlayer();return}
 let left=8;
 $('cuenta10').textContent=left;$('siguienteNombre').textContent=next.num+'. '+next.name;
 $('siguiente').hidden=false;focusOn($('verYa'));
 clearInterval(nextTimer);
 nextTimer=setInterval(()=>{$('cuenta10').textContent=--left;if(left<=0)start(next,queue,openedFrom)},1000);
}
$('verYa').onclick=()=>{const next=queue[queue.indexOf(current)+1];if(next){focusOn(video);start(next,queue,openedFrom)}};
$('noSeguir').onclick=()=>{clearInterval(nextTimer);$('siguiente').hidden=true;reveal();focusOn($('play'))};
function stop(){
 if(player.hidden)return;
 if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});
 noteProgress(true);reset();closeGuide();
 const last=current;
 if(last?.local)URL.revokeObjectURL(last.url);
 current=null;queue=[];variants=[];connected=false;
 player.hidden=true;$('inicio').hidden=false;
 document.title=view==='inicio'?'kumikiTV':(view==='episode'?seriesItem.name:labels[view])+' · kumikiTV';
 if(view==='inicio'){focusOn(lastFocus&&usable(lastFocus)?lastFocus:$($('cuenta').hidden?'url':'usuario'));return}
 const box=scroller(),top=box.scrollTop;
 filter(true);
 const at=filtered.indexOf(last);
 if(at>=shown){shown=Math.ceil((at+1)/STEP)*STEP;render()}
 box.scrollTop=top;
 focusOn(findCard(last,openedFrom)||grid.querySelector('button')||$('tabs').querySelector('[aria-current]'));
}
// Cerrar el video y el "Atrás" del navegador siguen el mismo camino.
function closePlayer(){
 if(player.hidden||leaving)return;
 if(history.state?.player){leaving=true;history.back()}else stop();
}
$('salir').onclick=closePlayer;
function navigate(by){
 if(queue.length>1)start(queue[(queue.indexOf(current)+by+queue.length)%queue.length],queue,openedFrom);
}
$('prev').onclick=()=>navigate(-1);$('next').onclick=()=>navigate(1);
function skip(by){if(vod()){seekTo(position()+by);reveal()}}
$('menos').onclick=()=>skip(-10);$('mas').onclick=()=>skip(10);
// Lista lateral: cambiar de canal sin cortar lo que se ve.
function openGuide(){
 if($('guia').hidden)return;
 const at=queue.indexOf(current),from=Math.max(0,at-60);
 $('lateral').replaceChildren(...queue.slice(from,at+140).map(item=>{
   const b=node('button'),words=node('span','texto');
   words.append(node('span','nombre',item.name));
   if(item.kind==='live'){const now=node('small','ahora');now.hidden=true;fillProgram(now,item);words.append(now)}
   if(item.num)b.append(node('span','num',String(item.num)));
   b.append(words);
   if(item===current)b.setAttribute('aria-current','true');
   b.onclick=()=>{closeGuide();focusOn(video);if(item!==current)start(item,queue,openedFrom)};
   return b;
 }));
 $('lateral').hidden=false;player.classList.add('conLista');
 const here=$('lateral').querySelector('[aria-current]');
 here?.scrollIntoView({block:'center'});focusOn(here);
}
function closeGuide(){$('lateral').hidden=true;player.classList.remove('conLista')}
$('guia').onclick=()=>$('lateral').hidden?openGuide():(closeGuide(),focusOn($('guia')));
function reveal(){
 player.classList.remove('oculto');clearTimeout(hideTimer);
 if(!video.paused)hideTimer=setTimeout(()=>{
   if(dialog.open||video.paused||!$('lateral').hidden||!$('siguiente').hidden)return;
   if(document.activeElement!==video){focusOn(video);clearTimeout(hideTimer)}
   player.classList.add('oculto');
 },document.activeElement===video?3300:7000);
}
player.onpointermove=e=>{if(e.pointerType==='mouse')reveal()};player.onfocusin=reveal;
let tap=0;
player.addEventListener('click',e=>{
 if(e.target!==video){if(!dialog.open&&!player.hidden&&e.detail>0)reveal();return}
 if(!$('lateral').hidden){closeGuide();focusOn(video);return}
 if(e.pointerType==='mouse'){toggle();focusOn(video);reveal();return}
 // Doble toque a los lados: ±10 segundos.
 const side=e.clientX/innerWidth;
 if(e.timeStamp-tap<320&&vod()&&(side<.35||side>.65)){skip(side<.5?-10:10);say(side<.5?'− 10 s':'+ 10 s',700);tap=0;return}
 tap=e.timeStamp;
 const hidden=player.classList.contains('oculto');
 focusOn(video);
 if(hidden)reveal();else if(!video.paused){clearTimeout(hideTimer);player.classList.add('oculto')}
});
video.addEventListener('dblclick',e=>{if(e.pointerType!=='touch'&&matchMedia('(pointer:fine)').matches)$('full').click()});
function toggle(){if(video.paused)play();else video.pause()}
$('play').onclick=toggle;
video.onplay=video.onpause=()=>{
 $('play').replaceChildren(icon(video.paused?'play':'pause'));label($('play'),video.paused?'Reproducir':'Pausar');reveal();
};
const savedVolume=store.get('volumen');
if(typeof savedVolume==='number')video.volume=Math.max(.05,Math.min(1,savedVolume));
$('mute').onclick=()=>{video.muted=!video.muted;if(!video.volume)video.volume=.6};
$('vol').oninput=e=>{video.volume=Number(e.target.value);video.muted=false};
video.onvolumechange=()=>{
 const muted=video.muted||!video.volume;
 $('vol').value=muted?0:video.volume;
 if(video.volume)store.set('volumen',video.volume);
 $('mute').replaceChildren(icon(muted?'muted':'volume'));label($('mute'),muted?'Activar sonido':'Silenciar');
};
$('vol').value=video.volume;
video.ontimeupdate=()=>{
 if(!video.currentSrc)return;
 const film=vod();player.classList.toggle('conTiempo',film);
 if(film){
   showTime();
 }else $('tiempo').textContent=video.readyState?'En vivo':'';
 noteProgress();
};
function showTime(){
 const at=position(),all=length();
 if(!dragging)$('seek').value=1000*at/all;
 $('seek').setAttribute('aria-valuetext',fmt(at)+' de '+fmt(all));
 $('tiempo').textContent=fmt(at);$('duracion').textContent=fmt(all);
}
let dragging=false;
$('seek').onpointerdown=()=>{dragging=true};$('seek').onpointerup=$('seek').onpointercancel=()=>{dragging=false};
$('seek').oninput=e=>{if(vod())seekTo(length()*e.target.value/1000)};
$('full').onclick=async()=>{
 try{
   if(document.fullscreenElement)await document.exitFullscreen();
   else if(player.requestFullscreen)await player.requestFullscreen();
   else if(video.webkitEnterFullscreen)video.webkitEnterFullscreen();
   else throw Error();
 }catch{say('Aquí no se puede usar pantalla completa',2400)}
};
function language(code){
 if(!code||code==='und')return '';
 try{const name=new Intl.DisplayNames('es',{type:'language'}).of(code);return name===code?'':name[0].toUpperCase()+name.slice(1)}catch{return ''}
}
$('tracks').onclick=()=>{
 const rows=[];
 function options(row,id,tracks,empty,index,change){
   const list=$(id),names=Array.from(tracks,(t,i)=>new Option(t.name||t.label||t.language||t.lang||('Opción '+(i+1)),i));
   list.replaceChildren(...(empty?[new Option(empty,-1)]:[]),...names);
   list.value=String(index);if(list.selectedIndex<0)list.selectedIndex=0;
   list.onchange=()=>change(Number(list.value));
   $(row).hidden=list.length<2;if(list.length>1)rows.push(row);
 }
 const ours=film?.audio.map((t,i)=>({name:t.label||language(t.language)||'Audio '+(i+1)}));
 const audio=video.audioTracks||[],subs=video.textTracks||[];
 if(ours)options('filaAudio','audio',ours,null,film.track,i=>film.setAudio(i));
 else options('filaAudio','audio',hls?hls.audioTracks:audio,null,hls?hls.audioTrack:Array.from(audio).findIndex(t=>t.enabled),i=>{if(hls)hls.audioTrack=i;else Array.from(audio).forEach((t,n)=>t.enabled=n===i)});
 options('filaSubs','subs',hls?hls.subtitleTracks:subs,'Sin subtítulos',hls?hls.subtitleTrack:Array.from(subs).findIndex(t=>t.mode==='showing'),i=>{if(hls)hls.subtitleTrack=i;else Array.from(subs).forEach((t,n)=>t.mode=n===i?'showing':'disabled')});
 options('filaCalidad','quality',(hls?.levels.length>1?hls.levels:[]).map(l=>({name:l.height?l.height+'p':Math.round(l.bitrate/1000)+' kb/s'})),'Automática',hls&&!hls.autoLevelEnabled?hls.currentLevel:-1,i=>{hls.currentLevel=i});
 $('info').textContent=rows.length?'':(isLive()?'Este canal':'Este video')+' solo trae un audio y no tiene subtítulos.';
 popup('pistas','Audio y subtítulos');
 if(rows.length)focusOn($(rows[0]).querySelector('select'));
};

// ---------- Flechas y control remoto ----------
function middle(el){const r=el.getBoundingClientRect();return r.left+r.width/2}
function nearest(list,x){return list.reduce((best,el)=>!best||Math.abs(middle(el)-x)<Math.abs(middle(best)-x)?el:best,null)}
// Filas de tarjetas: las tiras del inicio o las filas de la cuadrícula.
function cardRows(){
 if(view==='todos')return [...grid.querySelectorAll('.tira')].map(t=>[...t.children].map(c=>c.matches('button')?c:c.firstChild));
 const rows=[];let top=null;
 for(const el of grid.children){
   if(el.offsetTop!==top){rows.push([]);top=el.offsetTop}
   rows.at?rows.at(-1).push(el.firstChild):rows[rows.length-1].push(el.firstChild);
 }
 return rows;
}
function currentCategory(){return $('rail').querySelector('[aria-current]')||$('rail').firstChild}
function moveCatalog(key){
 const a=document.activeElement,step=/Left|Up/.test(key)?-1:1,vertical=/Up|Down/.test(key);
 const here=a.closest('.item')?.firstChild||a;
 let rows=cardRows(),r=rows.findIndex(row=>row.includes(here));
 const railOpen=usable($('rail').firstChild);
 if(a.closest('#rail')){
   const list=[...$('rail').children],i=list.indexOf(a);
   if(vertical){if(list[i+step])focusOn(list[i+step]);else if(step<0)focusOn($('buscar'))}
   else if(step>0)focusOn(firstSeen(rows)||list[i]);
   return;
 }
 if(r>=0){
   const c=rows[r].indexOf(here);
   if(!vertical){
     if(rows[r][c+step])focusOn(rows[r][c+step]);
     else if(step<0&&railOpen)focusOn(currentCategory());
     return;
   }
   if(step>0&&!rows[r+1]&&more()){rows=cardRows();r=rows.findIndex(row=>row.includes(here))}
   if(rows[r+step]){
     const target=view==='todos'?nearest(rows[r+step].filter(inStrip),middle(here)):rows[r+step][Math.min(c,rows[r+step].length-1)];
     focusOn(target||rows[r+step][0]);return;
   }
   if(step>0)return;
 }
 const zones=[[...tabs,$('ayuda'),$('ajustes')],[$('cerrarLista'),$('buscar'),$('grupo')],[...$('temporadas').children],[$('recargar')],null,[$('vacioAccion')]].map(z=>z&&z.filter(usable));
 let zone=r>=0?4:zones.findIndex(z=>z?.includes(a));
 if(zone<0){focusOn($('tabs').querySelector('[aria-current]'));return}
 if(!vertical){focusOn(zones[zone][zones[zone].indexOf(a)+step]);return}
 for(zone+=step;zone>=0&&zone<zones.length;zone+=step){
   if(zones[zone]===null){const target=firstSeen(rows,middle(a));if(target){focusOn(target);return}continue}
   if(!zones[zone].length)continue;
   focusOn(zone===0?$('tabs').querySelector('[aria-current]'):zones[zone].find(el=>el.hasAttribute('aria-current'))||nearest(zones[zone],middle(a)));return;
 }
}
function inStrip(el){const r=el.getBoundingClientRect(),s=el.closest('.tira').getBoundingClientRect();return r.left>=s.left-8&&r.left<s.right-40}
function firstSeen(rows,x=0){
 const top=Math.max(0,grid.getBoundingClientRect().top)-6;
 const row=rows.find(row=>row[0]?.getBoundingClientRect().top>=top)||rows[0];
 return row&&nearest(view==='todos'?row.filter(inStrip):row,x);
}
function movePlayer(key){
 const a=document.activeElement,step=/Left|Up/.test(key)?-1:1,side=/Left|Right/.test(key);
 if(!$('siguiente').hidden){if(side)focusOn($(step<0?'verYa':'noSeguir'));return}
 if(a.closest('#lateral')){
   if(side){if(step<0)return;closeGuide();focusOn(video);return}
   focusOn(step<0?a.previousElementSibling:a.nextElementSibling);return;
 }
 const rows=[['salir','corazon'],['seek'],['prev','menos','play','mas','next','mute','vol','guia','tracks','full']].map(row=>row.map($).filter(usable)).filter(row=>row.length);
 const at=rows.findIndex(row=>row.includes(a));
 if(at<0){focusOn($('play'));return}
 if(side){
   if(a===$('seek'))skip(step*10);
   else focusOn(rows[at][rows[at].indexOf(a)+step]);
 }else if(a===$('vol')){video.volume=Math.max(0,Math.min(1,video.volume-step*.05));video.muted=false}
 else if(rows[at+step])focusOn(rows[at+step].includes($('play'))?$('play'):nearest(rows[at+step],middle(a)));
}
function move(key){
 if(!dialog.open&&!player.hidden)return movePlayer(key);
 if(!dialog.open&&view!=='inicio')return moveCatalog(key);
 const root=dialog.open?dialog:$('inicio'),active=document.activeElement;
 const all=[...root.querySelectorAll('button,input,select,summary')].filter(usable);
 if(!all.includes(active)){focusOn(!dialog.open?$($('cuenta').hidden?'url':'usuario'):all[0]);return}
 const a=active.getBoundingClientRect(),vertical=/Up|Down/.test(key),sign=/Left|Up/.test(key)?-1:1;
 let best=Infinity,target;
 for(const el of all){
   if(el===active)continue;
   const b=el.getBoundingClientRect();
   const dx=b.left+b.width/2-a.left-a.width/2,dy=b.top+b.height/2-a.top-a.height/2;
   const forward=(vertical?dy:dx)*sign,off=Math.abs(vertical?dx:dy);
   if(forward<5)continue;
   const overlap=vertical?Math.min(a.right,b.right)-Math.max(a.left,b.left):Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);
   const score=forward+off*(overlap>0 ? .24 : 2)+(overlap>0?0:innerWidth);
   if(score<best){best=score;target=el}
 }
 focusOn(target);
}
function typeNumber(k){
 clearTimeout(numberTimer);digits=(digits+k).slice(-5);
 // Busca en todos los canales, no solo en la categoría abierta.
 const find=()=>{const n=Number(digits);return (isLive()?catalog.live:queue).find(v=>v.num===n)};
 const hit=find();
 say(digits+(hit?' · '+hit.name:''));
 numberTimer=setTimeout(()=>{
   const item=find(),n=digits;digits='';
   if(item)start(item,queue.includes(item)?queue:catalog.live,openedFrom);else say('No hay canal '+n,1600);
 },1100);
}
const pointer=()=>document.body.classList.remove('dpad');
document.addEventListener('pointerdown',pointer);
document.addEventListener('pointermove',e=>{if(e.pointerType==='mouse'&&(e.movementX||e.movementY))pointer()});
document.addEventListener('keydown',e=>{
 const k=e.key,a=document.activeElement;
 const field=a.matches('input:not([type=range],[type=checkbox])');
 if(e.ctrlKey||e.altKey||e.metaKey)return;
 if(k==='Escape'||k==='BrowserBack'||e.keyCode===10009||e.keyCode===461||!field&&k==='Backspace'){
   if(dialog.open)closePanel();
   else if(!player.hidden&&!$('lateral').hidden){closeGuide();focusOn(video);reveal()}
   else if(!player.hidden&&!$('siguiente').hidden)$('noSeguir').click();
   else if(!player.hidden&&a!==video&&a!==document.body){focusOn(video);reveal()}
   else if(!player.hidden)closePlayer();
   else if(a===$('buscar')&&a.value){a.value='';filter()}
   else if(view!=='inicio'&&view!=='todos')back();
   else if(view==='todos')focusOn($('tabs').querySelector('[aria-current]'));
   else if(request){cancel();message('')}
   else return;
   e.preventDefault();return;
 }
 const arrow=k.startsWith('Arrow');
 if(arrow||k==='Tab')document.body.classList.add('dpad');
 if(k==='Enter'&&(a.id==='usuario'||a.id==='clave'&&!directo&&!$('server').value)){e.preventDefault();focusOn($(a.id==='usuario'?'clave':'server'));return}
 if(k==='Enter'&&a.id==='buscar'){e.preventDefault();clearTimeout(searchTimer);filter();focusOn(firstSeen(cardRows()));return}
 if(k==='Enter'&&a.tagName==='BUTTON'){e.preventDefault();if(!e.repeat)a.click();return}
 if(k==='Enter'&&a.type==='checkbox'){e.preventDefault();a.click();return}
 if(k.toLowerCase()==='l'&&!field&&!dialog.open){
   const btn=player.hidden?a.closest('.item')?.lastChild:$('corazon');
   if(btn&&!btn.hidden){e.preventDefault();btn.click();if(!player.hidden)say(favorites.has(current.url)?'En Mi lista':'Fuera de Mi lista',1400);return}
 }
 if(!dialog.open&&!player.hidden){
   reveal();
   if(/^\d$/.test(k)&&zappable()){typeNumber(k);return}
   const action=({'k':toggle,'MediaPlayPause':toggle,'MediaPlay':()=>play(),'MediaPause':()=>video.pause(),'MediaStop':closePlayer,
     'f':()=>$('full').click(),'m':()=>$('mute').click(),'g':()=>$('guia').click(),'?':()=>$('ayuda').click(),
     ...(zappable()?{'ChannelUp':()=>navigate(1),'ChannelDown':()=>navigate(-1),'PageUp':()=>navigate(1),'PageDown':()=>navigate(-1)}:{}),
     'MediaTrackNext':()=>navigate(1),'MediaTrackPrevious':()=>navigate(-1),'MediaFastForward':()=>skip(10),'MediaRewind':()=>skip(-10)})[k.length===1?k.toLowerCase():k];
   if(action){e.preventDefault();action();return}
   if(a===video||a===document.body){
     if(k==='Enter'||k===' '){e.preventDefault();toggle();return}
     if(arrow){
       e.preventDefault();
       if(k==='ArrowDown'||k==='ArrowUp'){if(zappable())navigate(k==='ArrowUp'?1:-1);else focusOn($(k==='ArrowDown'?'play':'salir'))}
       else if(vod())skip(k==='ArrowLeft'?-10:10);
       else focusOn($('play'));
       return;
     }
   }
 }
 if(!arrow)return;
 // En los paneles, izquierda y derecha cambian la opción. En el catálogo solo mueven el foco.
 if(dialog.open&&a.tagName==='SELECT'&&/Left|Right/.test(k)){
   e.preventDefault();a.selectedIndex=Math.max(0,Math.min(a.length-1,a.selectedIndex+(k==='ArrowRight'?1:-1)));a.dispatchEvent(new Event('change'));return;
 }
 if(/Left|Right/.test(k)&&field&&a.value&&a.selectionStart!==null&&(k==='ArrowLeft'?a.selectionStart>0:a.selectionEnd<a.value.length))return;
 e.preventDefault();move(k);
});
for(const el of document.querySelectorAll('button[aria-label]'))el.title=el.getAttribute('aria-label');
addEventListener('pagehide',()=>{clearFields();cancel();if(current)stop()});
addEventListener('pageshow',e=>{if(e.persisted)location.reload()});

// ---------- Al abrir la página ----------
$('server').value=store.get('servidor','')||'';
setDirect(false);
if(!history.state)history.replaceState({view:'inicio',d:0},'');
reopen();
// En el teléfono no, para no abrir el teclado antes de tiempo.
if(!request&&innerWidth>820)focusOn($('usuario'));
Fuentes.ready().then(on=>{if(on&&!$('server').value&&view==='inicio')setDirect(true)});
