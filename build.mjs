import fs from 'node:fs';
const assets={};
for(const dir of ['','assets/']){
 for(const f of fs.readdirSync('dist/'+dir,{withFileTypes:true})){
  if(!f.isFile())continue;
  const ext=f.name.split('.').pop();
  const type={js:'text/javascript',html:'text/html',css:'text/css',webp:'image/webp',png:'image/png',woff2:'font/woff2',txt:'text/plain'}[ext];
  if(!type)throw Error('Tipo no previsto');
  assets['/'+dir+f.name]=[type,fs.readFileSync('dist/'+dir+f.name,'base64')];
 }
}
fs.mkdirSync('dist/server',{recursive:true});
fs.mkdirSync('dist/.openai',{recursive:true});
fs.copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');
fs.writeFileSync('dist/server/index.js','const assets='+JSON.stringify(assets)+';\n'+fs.readFileSync('worker.mjs','utf8'));
