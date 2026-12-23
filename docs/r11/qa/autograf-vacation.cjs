// Node 22+, без зависимостей. Ничего не пишет в приложение.
// Запуск из корня проекта: node docs/r11/qa/autograf-vacation.cjs
// --observe выводит наблюдения даже для сборки с известными ошибками.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const html = fs.readFileSync(path.resolve(__dirname, '../../../port/controller/r11_original.html'), 'utf8');
const script = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g), m => m[1])
  .find(js => js.includes('function vacationCalc('));
assert(script);
const ctx = vm.createContext({
  console, URL, Blob, TextEncoder, TextDecoder, window:{}, document:{}, localStorage:{},
  setTimeout(){}, clearTimeout(){}, fetch(){throw Error('Unexpected network call')}
});
vm.runInContext(script.replace(/\bload\(\);\s*$/, ''),ctx);
const app = vm.runInContext(`(()=>{
 state={data:{},discrepancies:[]};normalize();current='autograf';agSection='graph';
 render=()=>{};toast=()=>{};agYear=2026;agMonth=12;agTab='9202';selectedDate='2026-12-01';
 const e={id:1,tab_no:agTab,week_hours:40,shift_hours:11,hire_date:'2025-12-25'};
 state.data.employees=[e];
 const r={id:2,employee_id:1,status:'ACTIVE',revision_no:2,effective_date:'2026-12-01',
  accounting_start:'2026-12-01',control_date:'2026-11-30',fixed_hours:0,hours_source:'NEW_ACCOUNTING_PERIOD'};
 return {
  set(week,dates,revision){
   e.week_hours=week;state.data.days=dates;state.data.events=[];state.data.graph_revisions=revision?[r]:[]
  },
  hours(d){return employeeNormHour(e,calendarDay(d))},
  add(start,n){
   const v=vacationCalc(start,n,e);
   state.data.events=[{id:1,employee_id:1,event_type:'VACATION',date_from:start,date_to:v.end}];return v
  },
  clear(){state.data.events=[]},
  metrics(){
   const x=revisionMetrics(e,r);return [x.plan,x.norm,x.bal]
  },
  annual(){const plan=sumPlan(e,2026),norm=employeeNorm(e,2026);return [plan,norm,roundedBalance(plan-norm)]},
  range(){agRange=['2026-12-19','2026-12-22'];return rangeBox(e).replace(/<[^>]+>/g,' ').replace(/\\s+/g,' ').trim()},
  assistant(){makeAssistantProposal();return assistantProposal?.changes.map(x=>[x.date,x.delta])||[]}
 }
})()`,ctx);
// Независимый календарь для проверки, все величины в десятых долях часа.
const dates = Array.from({length:365},(_,i)=>new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10));
const holidays = new Set([101,102,103,104,105,106,107,108,223,308,501,509,612,1104]);
const daysOff = new Set([109,309,511,1231]);
const short = new Set([430,508,611,1103]);
const code = date => Number(date.slice(5).replace('-',''));
function norm(date,week) {
 const day = code(date);
 if (holidays.has(day)||daysOff.has(day)||[0,6].includes(new Date(date+'T00:00Z').getUTCDay()))return 0;
 return 2*week-(short.has(day)?10:0);
}
const asDay=(date,plan)=>({employee_id:1,date,plan:String(plan),plan_hours:+plan||0,state:+plan?'WORK':'FREE'});
const result={december:{},annual:[],errorExamples:[]};
let errors=0;
function compare(g,k,expected,actual,label){
 if(JSON.stringify(expected)===JSON.stringify(actual))return;
 g[k]++;errors++;
 if(result.errorExamples.length<4)result.errorExamples.push({label,k,expected,actual});
}
const dec = dates.slice(-31).map((d,i)=>asDay(d,i<17?'В':i===17?'ДП':11));
app.set(40,dec,true);
const g=result.december={intervals:0,badNorm:0,badPlan:0,badBalance:0,badRestore:0};
for(let i=0;i<31;i++)for(let j=i;j<31;j++){
 const label=dec[i].date+'..'+dec[j].date;
 const v=app.add(dec[i].date,j-i+1);
 const [plan,n,b]=app.metrics();
 const targetPlan=143-11*Math.max(0,j-Math.max(18,i)+1);
 const targetNorm=176-dec.slice(i,j+1).reduce((s,d)=>s+norm(d.date,40),0)/10;
 g.intervals++;assert.equal(v.end,dec[j].date);
 compare(g,'badNorm',targetNorm,n,label);
 compare(g,'badPlan',targetPlan,plan,label);
 compare(g,'badBalance',targetPlan-targetNorm,b,label);
 if(i===20&&j===24)result.example={plan,n,b,range:app.range(),proposal:app.assistant()};
 app.clear();compare(g,'badRestore',[143,176,-33],app.metrics(),label);
}
for(const week of [40,36]){
 const hours=dates.map(d=>norm(d,week)),total=hours.reduce((a,b)=>a+b,0);
 assert.equal(total,week===40?19720:17744);
 for(const type of ['вахта','пятидневка']){
  // Искусственный цикл с двумя ДП, рабочей и свободной фазами.
  const days=dates.map((date,i)=>asDay(date,type==='пятидневка'?hours[i]/10||'В':
   i%56===0||i%56===28?'ДП':i%56<28?(week===40?11:10):'В'));
  const work=days.map(x=>Math.round(x.plan_hours*10)),sum=work.reduce((a,b)=>a+b,0);
  app.set(week,days,false);
  for(let i=0;i<365;i++)assert.equal(Math.round(app.hours(dates[i])*10),hours[i],dates[i]);
  const t={week,type,intervals:0,crossMonth:0,withHoliday:0,badPeriod:0,badNorm:0,badPlan:0,badBalance:0};
  result.annual.push(t);
  for(let a=0;a<365;a++){
   let count=0,reduction=0,removed=0,hol=0;
   for(let j=a;j<365&&count<28;j++){
    reduction+=hours[j];removed+=work[j];
    if(holidays.has(code(dates[j]))){hol++;continue}
    if(![1,2,3,5,7,14,28].includes(++count))continue;
    const label=dates[a]+'..'+dates[j],v=app.add(dates[a],count);
    const [pl,n,b]=app.annual();
    t.intervals++;if(hol)t.withHoliday++;if(dates[a].slice(5,7)!==dates[j].slice(5,7))t.crossMonth++;
    compare(t,'badPeriod',[dates[j],hol,reduction/10],[v.end,v.holidays,v.reduction],label);
    compare(t,'badNorm',(total-reduction)/10,n,label);
    compare(t,'badPlan',sum-removed,Math.round(pl*10),label);
    compare(t,'badBalance',(sum-removed-total+reduction)/10,b,label);
   }
  }
 }
}
console.log(JSON.stringify(result,null,2));
if(errors&&!process.argv.includes('--observe'))process.exitCode=1;
