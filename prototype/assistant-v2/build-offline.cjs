'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {formulas}=require('./source.cjs');
const files=['rules','verify','engine','snapshot','read-r11','rotations','switch','demo','preview','ui'];
const read=f=>fs.readFileSync(path.resolve(__dirname,f),'utf8');

function build(html) {
  const bundle=files.map(name=>{
    const code=name==='preview' ? 'module.exports='+JSON.stringify({reasons:require('./preview.cjs').reasons})+';'
      : read(name+'.cjs');
    return 'modules["./'+name+'.cjs"]=function(module,require){\n'+code+'\n};';
  }).join('\n');
  const js="(()=>{\n'use strict';\n"+formulas(html)+
    '\nconst modules=Object.create(null),cache=Object.create(null);\n'+bundle+
    '\nfunction get(name){if(!cache[name]){const m={exports:{}};modules[name](m,get);cache[name]=m.exports}return cache[name]}\n'+
    'get("./ui.cjs");})();';
  if (/<\/script\b/i.test(js)) throw Error('SCRIPT');
  return read('offline.html').replace('/*OFFLINE_BUNDLE*/',()=>js);
}
if(require.main===module) {
  const [out,html]=process.argv.slice(2);
  if (!out || path.extname(out)!=='.html') throw Error('Укажите новое имя файла .html');
  fs.writeFileSync(out,build(html),{flag:'wx'});
}
module.exports={build};
