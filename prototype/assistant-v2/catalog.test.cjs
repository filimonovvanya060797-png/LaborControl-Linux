'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {r11,compare}=require('./r11-check.cjs');
const {sample,numeric,withBalance,route}=require('./fixtures.cjs');
const {simulate}=require('./engine.cjs');
const {verify}=require('./verify.cjs');
const {add,coverage,overtime,diagnose}=require('./rules.cjs');

const catalog=fs.readFileSync(path.resolve(__dirname,'../../docs/r11/ASSISTANT_V2_TEST_CASES.md'),'utf8')
  .split('\n').filter(l=>l.startsWith('| AG2-')).map(l=>l.split('|').slice(1,4).map(x=>x.trim()));
assert.equal(catalog.length,200);
const run=r11(process.env.AG2_HTML);
const parameter=(input,re)=>Number(input.match(re)[1]);
function inspect(s) {
  const prior=structuredClone(s);
  const out=simulate(s);
  assert.deepEqual(s,prior);
  for (const p of out.options) assert.ok(verify(prior,p));
  return out;
}
function balance(n,input,expected) {
  const amount=parameter(input,/^(?:Избыток|Дефицит) ([\d.]+)/);
  const b=n<=20?amount:-amount;
  const s=numeric(b), r=inspect(s);
  const target=n<=20?0:parameter(expected,/остаток (-?\d+)/);
  const magnitude=n<=20?parameter(expected,/сокращение ([\d.]+)/):parameter(expected,/Добавить (\d+)/);
  assert.equal(r.initial,b);
  assert.equal(r.capacity,n<=20?300:30);
  assert.equal(r.residual,target);
  assert.ok(r.options.length);
  const fewest=n<=20?Math.ceil(amount/10):Math.min(10,Math.ceil(amount/3));
  assert.equal(r.options[0].changes.length,fewest);
  for (const p of r.options) {
    const delta=p.changes.reduce((a,c)=>a+Math.round(10*Math.abs(+c.after-Number(c.before))),0);
    assert.equal(delta,Math.round(magnitude*10));
    assert.equal(p.balance,target);
  }
}
function leave(n,input) {
  const week=parameter(input,/норма (\d+) ч/);
  const index=Math.floor((n-41)/5);
  const date='2026-11-'+['02','07','08','04','03'][index];
  const h=[week/5,0,0,0,week/5-1][index];
  // The R11 calculator extends a one-day request starting on a holiday.
  const [day,hol,end,reduction]=run("(()=>{const e={week_hours:"+week+"},d='"+date+"';"+
    "const v=vacationCalc(d,1,e);return [employeeNormHour(e,calendarDay(d)),v.holidays,v.end,v.reduction]})()");
  assert.equal(day,h);
  assert.equal(hol,index===3?1:0);
  assert.equal(end,index===3?'2026-11-05':date);
  assert.equal(reduction,index===3?week/5:h);
  const s=sample(1,date);
  s.days[0].plan='1/11';
  s.days[0].absences=[{type:'VACATION',basis:'TEST'}];
  s.norm=8-h;
  const r=inspect(s);
  assert.equal(r.plan,0);
  assert.equal(r.options.length,0);
  assert.equal(s.days[0].plan,'1/11');
}
function flights(n,input) {
  const days=parameter(input,/запрошено (\d+)/);
  const group=Math.floor((n-66)/5);
  const s=sample(days);
  s.route=route(s.from);
  const f=s.route.flights[0];
  if (group===1) s.route.flights.push({...f,date:add(s.from,7),cycle:'B'});
  if (group===2) s.route.flights.forEach(x=>x.point='OTHER');
  if (group===3) delete s.route.cycle;
  if (group===4) s.route.flights=[];
  const prior=structuredClone(s);
  const c=coverage(s);
  const available=group<2?56:0;
  assert.deepEqual(c.flights,!available?[]:days>28?[s.from,'2026-12-29']:[s.from]);
  assert.deepEqual(c.missing,s.days.slice(available).map(d=>d.date));
  assert.deepEqual(c.phases.map(p=>p.phase),!available?[]:days>28?['WORK','FREE']:['WORK']);
  assert.equal(c.errors.length===0,days<=available);
  if (days<=available) {
    for (const [i,d] of s.days.entries()) {
      if (i===0 || i===28) d.plan='ДП';
      else if (i>28) d.plan='В';
    }
    assert.deepEqual(diagnose(s),[]);
    s.days=structuredClone(prior.days);
  }
  if (days>available) assert.equal(inspect(s).options.length,0);
  assert.deepEqual(s,prior);
}
function transition(n,input) {
  const between=parameter(input,/сменами (\d+)/);
  const s=sample(2+between);
  s.days.forEach(d=>d.plan='В');
  s.days[0].plan=input.startsWith('Ночь')?'2/11':'1/11';
  s.days.at(-1).plan=input.includes('→ ночь')?'2/11':'1/11';
  assert.deepEqual(diagnose(s),n===91?['DAY_NIGHT']:[]);
}
function phase(n,input) {
  const count=parameter(input,/Вахта (\d+)/);
  const s=sample(count,'2026-02-01');
  s.phases=[{first:s.from,last:s.to}];
  const expected=['SHORT_PHASE',null,null,null,null,'TECHNICIAN','TECHNICIAN','TECHNICIAN',
    'TECHNICIAN_REASON','TECHNICIAN_REASON',null,null,null,'TECHNICIAN','TECHNICIAN'][n-106];
  assert.deepEqual(diagnose(s),expected?[expected]:[]);
  if (expected) assert.equal(inspect(withBalance(s,3)).options.length,0);
}
function extra(n,input) {
  const hours=parameter(input,/запрошено (\d+)/);
  const i=Math.floor((n-121)/5);
  const day={date:'2026-12-01',plan:'8',column:'A',fact:i===3?'8':null};
  const request={hours,date:day.date,column:i===2?'B':'A',approved:i!==0,basis:i?'TEST':''};
  const before=structuredClone(day);
  assert.equal(overtime(day,request),!hours?'NONE':['BASIS',hours>3?'LIMIT':'REVIEW','COLUMN','FACT'][i]);
  assert.deepEqual(day,before);
}
function boundary(n,input) {
  const carry=parameter(input,/перенос (\d+)/);
  const group=Math.floor((n-141)/4);
  // R11 passes the intersection of employment, accounting period and revision.
  const [start,from,to,control]=[
    ['2026-12-10','2026-12-10','2026-12-31','2026-12-09'],
    ['2026-12-01','2026-12-10','2026-12-15','2026-12-09'],
    ['2026-12-01','2026-12-10','2026-12-20','2026-12-09'],
    ['2026-12-01','2026-12-10','2026-12-31','2026-12-09'],
    ['2027-01-01','2027-01-01','2027-01-31','2026-12-31']
  ][group];
  const s=sample(Number(to.slice(-2))-Number(from.slice(-2))+1,from);
  Object.assign(s,{start,control,carry,carryConfirmed:true,norm:176,
    archive:[{date:control,plan:'8',fact:'11'}]});
  s.days[0].fact='8';
  const r=inspect(s);
  const invalid=carry>0 && [0,4].includes(group);
  assert.equal(r.issues.includes('CARRY'),invalid);
  if (invalid) assert.equal(r.options.length,0);
  else {
    assert.equal(r.initial,carry+8*s.days.filter(d=>d.plan==='8').length-176);
    for (const c of r.options.flatMap(o=>o.changes)) assert.ok(c.date>from && c.date<=to);
  }
}
function absence(n,input) {
  const b=parameter(input,/баланс (-?\d+)/);
  const i=Math.floor((n-161)/5);
  const s=sample(28);
  s.route=route(s.from);
  s.days[0].plan='ДП';
  s.days[2].fact='1/11';
  s.days[3].absences=[{type:['SICK','STUDY','UNPAID','TRIP','VACATION','VACATION'][i],basis:'TEST'}];
  if (i===5) s.days[3].absences.push({type:'SICK',basis:'TEST-2'});
  const r=inspect(withBalance(s,b));
  assert.equal(r.initial,b);
  if (i!==4) {
    assert.ok(r.issues.includes(i===5?'OVERLAP':'FORMULA'));
    assert.equal(r.options.length,0);
  } else {
    assert.deepEqual(r.issues,[]);
    if (b) assert.ok(r.options.length);
    for (const c of r.options.flatMap(o=>o.changes)) assert.ok(c.date>'2026-12-04');
  }
}
function impossible(n) {
  const s=sample();
  const all=values=>s.days.forEach(d=>Object.assign(d,values));
  const code=[
    ()=>{all({limits:null});return 'NO_CAPACITY'},
    ()=>{s.route={...route(s.from),flights:[]};return 'FLIGHTS'},
    ()=>{all({closed:true});return 'CLOSED'},
    ()=>{all({factHours:0});return 'FACT'},
    ()=>{all({plan:'8'});return 'REST4'},
    ()=>{s.route=route(s.from);s.days[2].plan='ДП';return 'UNVERIFIED_DP'},
    ()=>{s.days[1].absences=[{type:'VACATION'}];return 'BASIS'},
    ()=>{s.currentVersion++;return 'STALE'},
    ()=>{s.employee='';return 'SCOPE'},
    ()=>{s.days[1].calendar=false;return 'CALENDAR'}
  ][n-191]();
  const r=inspect(withBalance(s,-33));
  assert.equal(r.options.length,0);
  assert.equal(r.residual,-33);
  assert.ok(r.issues.includes(code) || r.excluded[code]>0);
}
for (const [index,[id,input,expected]] of catalog.entries()) {
  const n=index+1;
  assert.equal(id,'AG2-'+String(n).padStart(3,'0'));
  const check=n<=40?balance:n<=65?leave:n<=90?flights:n<=105?transition:n<=120?phase:
    n<=140?extra:n<=160?boundary:n<=190?absence:impossible;
  test(id+' '+input.split(';')[0],()=>check(n,input,expected));
}
test('Две сокращённые смены, повторный расчёт в R11',()=>compare(run));
