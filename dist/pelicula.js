'use strict';
// Reproductor de películas que funciona completo en el navegador. Abre el archivo original (MKV,
// MP4 o TS) por partes, lo reempaqueta sin recomprimir el video y, si el navegador no entiende el
// audio (AC3, E-AC3), lo convierte al momento. No necesita FFmpeg ni un servidor que convierta.
const Pelicula=(()=>{
 const Source=window.MediaSource||window.ManagedMediaSource;
 const AHEAD=30,BEHIND=20;
 const available=!!Source&&!!window.ReadableStream&&!!window.WritableStream;
 class Falla extends Error{constructor(message,info={}){super(message);Object.assign(this,info)}}
 const plays=codecs=>Source.isTypeSupported('video/mp4; codecs="'+codecs.join(',')+'"');

 // El audio se deja igual si el navegador lo entiende; si no, se busca a qué convertirlo.
 async function planAudio(lib,track,videoCodec,load){
   const codec=await track.getCodecParameterString(),name=await track.getCodec();
   if(codec&&plays([videoCodec,codec]))return {copy:true,codec,name};
   if(/^e?ac3$/.test(name))(await load('mediabunny-ac3.min.js','MediabunnyAc3')).registerAc3Decoder();
   if(!await track.canDecode())return null;
   for(const [to,text] of [['aac','mp4a.40.2'],['opus','opus']]){
     if(plays([videoCodec,text])&&await lib.canEncodeAudio(to,{numberOfChannels:2,sampleRate:48000,bitrate:160000}))return {codec:text,name:to};
   }
   return null;
 }

 // Lee el archivo por una sola conexión. Si hace falta otro punto, corta y abre ahí: muchas
 // cuentas admiten una sola pantalla, y con internet lento no conviene bajar lo que ya no se verá.
 function reader(url){
   const KEEP=12*1048576,SKIP=2*1048576;
   let abort=null,stream=null,parts=[],first=0,pos=0,total=0,refusal=null,closed=false,line=Promise.resolve();
   const nap=ms=>new Promise(done=>setTimeout(done,ms));
   function drop(){abort?.abort();abort=stream=null}
   async function connect(at){
     for(let tries=0;;tries++){
       drop();
       if(closed)throw new Falla('Cerrado');
       const mine=abort=new AbortController();
       try{
         const reply=await fetch(url,{headers:{Range:'bytes='+at+'-'},signal:mine.signal,cache:'no-store'});
         if(!reply.ok){
           const info=await reply.json().catch(()=>null);
           refusal={status:reply.status,vencida:info?.vencida?info.error:''};
           throw new Falla('Sin acceso al video',refusal);
         }
         const whole=reply.status===200;
         if(whole&&at)throw new Falla('El servidor no permite saltos',{fixed:true});
         total=total||Number(whole?reply.headers.get('content-length'):reply.headers.get('content-range')?.split('/')[1])||0;
         if(!total)throw new Falla('Tamaño desconocido',{fixed:true});
         refusal=null;stream=reply.body.getReader();return;
       }catch(e){
         if(closed||e.fixed||tries>=4||e.status&&![403,429,502,503,504].includes(e.status))throw e;
         await nap([700,1300,2500,4000][tries]);
       }
     }
   }
   async function pull(){
     for(let tries=0;;tries++){
       let timer;
       try{
         if(!stream)await connect(pos);
         const late=new Promise((_,no)=>{timer=setTimeout(()=>no(new Error('Sin datos')),15000)});
         const {done,value}=await Promise.race([stream.read(),late]);
         if(done)throw new Error('Se cortó la señal');
         parts.push(value);pos+=value.length;
         while(parts.length>1&&pos-first-parts[0].length>KEEP)first+=parts.shift().length;
         return;
       }catch(e){
         if(closed||e instanceof Falla||tries>=4)throw e;
         stream=null;await nap(300*(tries+1));
       }finally{clearTimeout(timer)}
     }
   }
   async function take(start,end){
     if(start<first||start>pos+SKIP){drop();parts=[];first=pos=start}
     while(pos<end)await pull();
     const out=new Uint8Array(end-start);let at=first;
     for(const part of parts){
       const from=Math.max(start,at),to=Math.min(end,at+part.length);
       if(to>from)out.set(part.subarray(from-at,to-at),from-start);
       at+=part.length;
       if(at>=end)break;
     }
     return out;
   }
   const inTurn=task=>{const next=line.then(task);line=next.catch(()=>{});return next};
   return {
     size:()=>inTurn(async()=>{if(!total)await connect(0);return total}),
     read:(start,end)=>inTurn(()=>take(start,end)),
     refusal:()=>refusal,
     close(){closed=true;drop()}
   };
 }

 async function open({url,video,load,from=0,onfail}){
   const lib=await load('mediabunny.min.js','Mediabunny');
   let closed=false;
   const pipe=reader(url);
   const source=new lib.CustomSource({getSize:pipe.size,read:pipe.read,dispose:pipe.close,maxCacheSize:16*1048576,handleUnhandledError:()=>{}});
   const input=new lib.Input({source,formats:[lib.MATROSKA,lib.WEBM,lib.MP4,lib.QTFF,lib.MPEG_TS].filter(Boolean)});
   const explain=e=>pipe.refusal()?new Falla(e.message,pipe.refusal()):e instanceof Falla?e:new Falla(e?.message||'',{format:/format|codec|unsupported/i.test(e?.message)});
   let total,film,filmCodec,filmConfig,tracks=[],chosen=0;
   try{
     film=await input.getPrimaryVideoTrack();
     filmCodec=film&&await film.getCodecParameterString();
     if(!filmCodec||!plays([filmCodec]))throw new Falla('Video no compatible: '+filmCodec,{format:true});
     filmConfig=await film.getDecoderConfig();
     total=await input.getDurationFromMetadata()||await input.computeDuration();
     for(const track of await input.getAudioTracks()){
       const plan=await planAudio(lib,track,filmCodec,load).catch(()=>null);
       if(plan)tracks.push({track,plan,language:await track.getLanguageCode(),label:await track.getName(),main:(await track.getDisposition()).default});
     }
   }catch(e){const reason=explain(e);closed=true;input.dispose();throw reason}
   const silent=!tracks.length&&(await input.getAudioTracks()).length>0;
   // Si hay audio en español se elige ese; si no, el que el archivo marca como principal.
   chosen=tracks.findIndex(t=>/^(spa|es)\b/i.test(t.language));
   if(chosen<0)chosen=Math.max(0,tracks.findIndex(t=>t.main));

   const media=new Source(),address=URL.createObjectURL(media);
   if(!window.MediaSource)video.disableRemotePlayback=true;
   video.src=address;
   await new Promise(done=>media.addEventListener('sourceopen',done,{once:true}));
   if(closed)return null;
   media.duration=total;
   const mime=()=>'video/mp4; codecs="'+[filmCodec,tracks[chosen]?.plan.codec].filter(Boolean).join(',')+'"';
   let buffer=media.addSourceBuffer(mime());

   // Cada salto empieza una vuelta nueva ("run"); lo que quede de la anterior se descarta.
   let run=0,base=0,edge=from,line=Promise.resolve(),timer,output=null;
   const nap=ms=>new Promise(done=>setTimeout(done,ms));
   const settled=()=>buffer.updating?new Promise(done=>buffer.addEventListener('updateend',done,{once:true})):Promise.resolve();
   const inTurn=task=>{const next=line.then(task);line=next.catch(()=>{});return next};
   async function trim(to){
     const ranges=buffer.buffered;
     if(!ranges.length||ranges.start(0)>=to-1)return;
     buffer.remove(0,to);await settled();
   }
   const append=(chunk,id)=>inTurn(async()=>{
     for(;;){
       if(id!==run)return;
       await settled();
       if(id!==run)return;
       try{buffer.appendBuffer(chunk);await settled();break}
       catch(e){
         if(e.name!=='QuotaExceededError')throw e;
         // Memoria llena (pasa en teles): se suelta lo ya visto y se espera.
         await trim(video.currentTime-4);await nap(700);
       }
     }
     if(video.error)throw new Falla('El navegador rechazó el video',{format:true});
   });
   async function pump(at,id){
     const part=tracks[chosen],sink=new lib.EncodedPacketSink(film);
     const key=await sink.getKeyPacket(at,{verifyKeyPackets:true})||await sink.getFirstKeyPacket();
     if(!key)throw new Falla('Sin video',{format:true});
     if(id!==run)return;
     base=key.timestamp;
     await inTurn(async()=>{
       if(id!==run)return;
       if(media.readyState==='open')buffer.abort();
       await settled();
       if(buffer.buffered.length){buffer.remove(0,Infinity);await settled()}
       buffer.changeType?.(mime());
       buffer.timestampOffset=base;
     });
     if(id!==run)return;
     const out=output=new lib.Output({format:new lib.Mp4OutputFormat({fastStart:'fragmented',minimumFragmentDuration:.8}),target:new lib.AppendOnlyStreamTarget(new WritableStream({write:chunk=>append(chunk,id)}))});
     const pictures=new lib.EncodedVideoPacketSource(await film.getCodec());
     out.addVideoTrack(pictures);
     let sound=null,sounds=null;
     if(part){
       sound=part.plan.copy?new lib.EncodedAudioPacketSource(part.plan.name):new lib.AudioSampleSource({codec:part.plan.name,bitrate:160000,transform:{numberOfChannels:2,sampleRate:48000}});
       out.addAudioTrack(sound);
       if(part.plan.copy){const packets=new lib.EncodedPacketSink(part.track);sounds=packets.packets(await packets.getPacket(base)||undefined)}
       else sounds=new lib.AudioSampleSink(part.track).samples(base);
     }
     const soundConfig=part&&await part.track.getDecoderConfig();
     await out.start();
     const images=sink.packets(key);
     let v=await images.next(),a=sounds?await sounds.next():{done:true};
     let firstV=true,firstA=true;
     try{
       while(id===run&&!(v.done&&a.done)){
         const next=Math.min(v.done?Infinity:v.value.timestamp,a.done?Infinity:a.value.timestamp);
         while(id===run&&next-Math.max(video.currentTime,at)>AHEAD)await nap(400);
         if(id!==run)break;
         if(video.currentTime-BEHIND*2>base)await inTurn(async()=>{await settled();if(id===run)await trim(video.currentTime-BEHIND)});
         if(!v.done&&(a.done||v.value.timestamp<=a.value.timestamp)){
           const p=v.value;
           // Cuadros que dependen de algo anterior al punto de inicio.
           if(p.timestamp>=base){await pictures.add(p.clone({timestamp:p.timestamp-base}),firstV?{decoderConfig:filmConfig}:undefined);firstV=false;edge=Math.max(edge,p.timestamp)}
           v=await images.next();
         }else{
           const p=a.value,when=p.timestamp-base;
           if(part.plan.copy){if(when>=0){await sound.add(p.clone({timestamp:when}),firstA?{decoderConfig:soundConfig}:undefined);firstA=false}}
           else{if(when>=0){p.setTimestamp(when);await sound.add(p)}p.close()}
           a=await sounds.next();
         }
       }
       if(id===run){
         await out.finalize();
         if(output===out)output=null;
         await inTurn(async()=>{await settled();if(id===run&&media.readyState==='open')media.endOfStream()});
       }
     }finally{
       if(!a.done&&!part?.plan.copy)a.value?.close?.();
       images.return?.();sounds?.return?.();
       if(id!==run&&out.state!=='finalized')out.cancel().catch(()=>{});
     }
   }
   function begin(at){
     const id=++run;edge=at;base=at;
     pump(at,id).catch(e=>{if(!closed&&id===run)onfail(explain(e))});
   }
   function onseek(){
     clearTimeout(timer);
     const to=video.currentTime;
     if(to>=base-.1&&to<=edge+3)return;
     // Varios saltos seguidos se juntan en uno.
     run++;timer=setTimeout(()=>begin(video.currentTime),180);
   }
   if(from)video.addEventListener('loadedmetadata',()=>{if(!closed)video.currentTime=from},{once:true});
   video.addEventListener('seeking',onseek);
   begin(from);
   return {total,silent,
     audio:tracks.map(t=>({label:t.label||'',language:t.language})),
     get track(){return chosen},
     setAudio(i){if(tracks[i]&&i!==chosen){chosen=i;begin(video.currentTime)}},
     close(){closed=true;run++;clearTimeout(timer);video.removeEventListener('seeking',onseek);output?.cancel?.().catch(()=>{});input.dispose();URL.revokeObjectURL(address)}
   };
 }
 return {available,open,Falla};
})();
