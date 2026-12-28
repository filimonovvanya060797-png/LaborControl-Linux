'use strict';
// Run only against the trusted repository checkout, with synthetic records.
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const {simulate}=require('./engine.cjs');
const {snapshot}=require('./snapshot.cjs');
const {limits}=require('./fixtures.cjs');

function r11(file=path.resolve(__dirname,'../../port/controller/r11_original.html')) {
  const sources=Array.from(fs.readFileSync(file,'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g),m=>m[1]);
  const source=sources.find(x=>x.includes('function vacationCalc('));
  assert(source,'Не найден модуль АвтоГрафа');
  const ctx=vm.createContext({
    console,URL,Blob,TextEncoder,TextDecoder,window:{},document:{},localStorage:{},
    setTimeout(){},clearTimeout(){},fetch(){throw Error('Network disabled');}
  });
  const run=code=>vm.runInContext(code,ctx,{timeout:10000});
  run(source.replace(/\bload\(\);\s*$/,''));
  run("state={data:{},discrepancies:[]};normalize();agYear=2026;agMonth=12;agTab='8101';"+
      "selectedDate='2026-12-01';current='autograf';agSection='graph';render=()=>{};toast=()=>{};"+
      "state.data.employees=[{id:1,tab_no:'8101',full_name:'Тест',week_hours:40,shift_hours:11,hire_date:'2026-01-01'}]");
  return run;
}

function compare(run) {
  // Eight hours short, in two explicitly restorable shifts. Keep the
  // production source untouched. Rescore each candidate in a fresh copy.
  run("const agTwoDemo=buildFiveDay(agEmployee(),'2026-01-01','2026-12-31');"+
      "state.data.days=Object.values(agTwoDemo.days).map((d,i)=>({id:i+1,employee_id:1,date:d.date,"+
      "plan:d.plan,plan_hours:d.hours,state:d.state,construction_mode:'FIVE_DAY'}));"+
      "for(const d of state.data.days.filter(x=>['2026-12-01','2026-12-02'].includes(x.date)))"+
      "{d.plan='4';d.plan_hours=4} assistantProposal=null;makeAssistantProposal()");
  const old=run("assistantProposal?.changes.length||0");
  const original=run("JSON.stringify(state.data.days)");
  const from='2026-01-01',to='2026-12-31';
  const s=snapshot({
    employee:run('agEmployee()'),revision:'demo',version:1,currentVersion:1,
    rows:JSON.parse(original),calendar:run('calRows(2026)'),events:[],activeRVD:[],
    allowed:{'2026-12-01':limits(4,8),'2026-12-02':limits(4,8)},
    metrics:{p:{start:from,end:to},from,to,carry:0,plan:run('sumPlan(agEmployee(),2026)'),
      norm:run('employeeNorm(agEmployee(),2026)'),bal:-8},
    editFrom:'2026-12-01',step:0.1
  });
  const actual=run('sumPlan(agEmployee(),2026)-employeeNorm(agEmployee(),2026)');
  assert.equal(actual,-8);
  const out=simulate(s);
  assert.equal(out.initial,actual);
  assert.equal(out.residual,0);
  assert.equal(out.options[0].changes.length,2);
  for (const option of out.options) {
    const score=run("(()=>{const saved=state.data.days;try{state.data.days=JSON.parse(JSON.stringify(saved));"+
      "for(const c of "+JSON.stringify(option.changes)+"){const d=state.data.days.find(x=>x.date===c.date);"+
      "const p=planInfo(c.after);d.plan=p.plan;d.plan_hours=p.hours}"+
      "return sumPlan(agEmployee(),2026)-employeeNorm(agEmployee(),2026)"+
      "}finally{state.data.days=saved}})()");
    assert.equal(score,0);
  }
  assert.equal(run("JSON.stringify(state.data.days)"),original);
  return {oldChanges:old,from:actual,after:out.residual,changes:out.options[0].changes};
}
module.exports={r11,compare};
if (require.main===module) console.log(compare(r11(process.argv[2])));
