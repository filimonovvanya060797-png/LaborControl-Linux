'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {buildDesktop,output}=require('./build-desktop.cjs');

test('Встроенный Помощник собран из текущих исходников и не содержит записи в базу',()=>{
  const js=buildDesktop();
  assert.equal(fs.readFileSync(output,'utf8'),js,'Run node prototype/assistant-v2/build-desktop.cjs');
  assert.doesNotMatch(js,/\b(?:fetch|XMLHttpRequest|localStorage|sessionStorage|sendBeacon|indexedDB)\b|\/api\/|modules\["\.\/demo\.cjs"\]/);
  const ctx={window:{}};
  vm.runInNewContext(js,ctx,{timeout:2000});
  assert.equal(typeof ctx.window.openAg22,'function');
  const page=fs.readFileSync(path.join(path.dirname(output),'r11_original.html'),'utf8');
  const marker='/*R11_ASSISTANT_V2*/';
  assert.equal(page.split(marker).length,2);
  const script=Array.from(page.matchAll(/<script>([\s\S]*?)<\/script>/g),m=>m[1]).find(s=>s.includes(marker));
  new vm.Script(script.replace(marker,()=>js));
});
