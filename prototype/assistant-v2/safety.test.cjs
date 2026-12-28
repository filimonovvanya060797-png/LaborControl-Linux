'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {add,diagnose,phaseCheck,overtime}=require('./rules.cjs');
const {simulate}=require('./engine.cjs');
const {verify}=require('./verify.cjs');
const {snapshot}=require('./snapshot.cjs');
const {numeric,sample,withBalance,route,limits}=require('./fixtures.cjs');

test('ДП входит в четыре выходных, но не открывает ночную смену',()=>{
  const s=sample(31,'2026-03-01');
  s.days.forEach(d=>d.plan='1/11');
  for (const i of [5,10,15]) s.days[i].plan='В';
  s.route=route(s.days[20].date);
  s.route.flights.unshift({...s.route.flights[0],date:s.from});
  s.days[0].plan='ДП';
  s.days[5].plan='1/11';
  s.days[20].plan='ДП';
  s.days[21].plan='2/11';
  assert.deepEqual(diagnose(s),['SHIFT_FLIGHT']);
  s.days[20].plan='В';
  assert.deepEqual(diagnose(s),['FLIGHT_PLAN']);
  s.days[20].plan='ДП';
  s.days[19].plan='В';
  assert.deepEqual(diagnose(s),['SHIFT_FLIGHT']);
  s.days[21].plan='1/11';
  assert.deepEqual(diagnose(s),[]);
  s.days[20].factHours=11;
  assert.ok(diagnose(s).includes('ACTUAL_REVIEW'));
});
test('Разрыв ДП, десять В, ДП с РВД требует проверки',()=>{
  const s=sample(20);
  s.route=route(s.from);
  s.route.flights[0].phase='FREE';
  s.route.flights[1]={...s.route.flights[1],phase:'WORK',date:s.days[11].date};
  s.days[0].plan=s.days[11].plan='ДП';
  for (const d of s.days.slice(1,11)) { d.plan='В'; d.rvdWork=true; }
  const r=simulate(withBalance(s,-8));
  assert.deepEqual(r.issues,['ACTUAL_REVIEW']);
  assert.equal(r.options.length,0);
});
test('Через границу года ДП не заменяет В',()=>{
  const s=sample(3,'2027-01-01');
  s.previousShift='1'; s.previousPlan='ДП'; s.days[0].plan='2/11';
  assert.deepEqual(diagnose(s),['SHIFT_FLIGHT']);
  s.days[0].plan='В'; s.days[1].plan='2/11';
  assert.deepEqual(diagnose(s),['SHIFT_FLIGHT']);
  s.previousPlan='1/11';
  assert.deepEqual(diagnose(s),[]);
});
test('Вахта с разрешением, границы и редакция строго совпадают',()=>{
  for (const days of [61,90,91,120]) {
    const s=sample(days,'2026-11-02'), first=s.from,last=s.to;
    const a={employee:s.employee,revision:s.revision,first,last,days,confirmed:true};
    s.approvals=[a];
    assert.equal(phaseCheck(s,first,last),days>90?'TECHNICIAN_REASON':null);
    a.reason='Основание в учебном примере';
    assert.equal(phaseCheck(s,first,last),null);
    for (const field of ['employee','revision','days','first','last','confirmed']) {
      assert.ok(phaseCheck({...s,approvals:[{...a,[field]:null}]},first,last));
    }
  }
});
test('Переход 7 + 4 остаётся на рассмотрении',()=>{
  const d={date:'2026-12-01',plan:'7',column:'B'};
  assert.equal(overtime(d,{...d,hours:4,approved:true,basis:'TEST'}),'REVIEW');
  assert.equal(d.plan,'7');
});
test('Квартал, седьмой рабочий день и предел 10 ч',()=>{
  const s=sample(7);
  s.quarter=true;
  s.days.forEach(d=>d.plan='10');
  assert.ok(diagnose(s).includes('QUARTER'));
  s.days[6].plan='В'; s.days[0].plan='11';
  assert.ok(diagnose(s).includes('QUARTER'));
  s.days[0].plan='10';
  assert.deepEqual(diagnose(s),[]);
});
test('Без подмены сменности и округления через ноль',()=>{
  const s=sample(1);
  s.days[0].plan='2/8.125';
  const r=simulate(withBalance(s,-0.255));
  assert.equal(r.options[0].changes[0].after,'2/8.325');
  assert.equal(r.residual,-0.055);
  assert.equal(r.reason,'STEP');
  s.step=0.001;
  assert.equal(simulate(s).residual,0);
  s.step=1;
  assert.deepEqual(simulate(s).issues,['STEP']);
});
test('Оптимальность обеих стратегий на всех малых наборах',()=>{
  // Brute force gives an independent attainable set including tied options.
  for (const a of [0,1,2,3]) for (const b of [0,1,2,3]) for (const c of [0,1,2,3]) {
    for (const sign of [-1,1]) for (let need=1;need<=10;need++) {
      const s=sample(3);
      s.step=1;
      [a,b,c].forEach((cap,i)=>{s.days[i].limits=limits(8-cap,8+cap)});
      const r=simulate(withBalance(s,sign*need));
      const possible=[];
      for(let x=0;x<=a;x++) for(let y=0;y<=b;y++) for(let z=0;z<=c;z++) {
        if(x+y+z<=need) possible.push([need-x-y-z,[x,y,z].filter(Boolean).length,Math.max(x,y,z)]);
      }
      const best=Math.min(...possible.map(p=>p[0]));
      const tied=possible.filter(p=>p[0]===best);
      assert.equal(Math.abs(r.residual),best);
      if (best===need) { assert.equal(r.options.length,0); continue; }
      assert.equal(r.options[0].changes.length,Math.min(...tied.map(p=>p[1])));
      assert.equal(Math.max(...r.options.at(-1).changes.map(c=>Math.abs(8-Number(c.after)))),
        Math.min(...tied.map(p=>p[2])));
    }
  }
});
test('Повторная проверка отсекает поздний факт, отпуск, РВД, изменение версии и подмену часов',()=>{
  const s=numeric(-8), p=simulate(s).options[0];
  const i=s.days.findIndex(d=>d.date===p.changes[0].date);
  for (const patch of [{factHours:0},{fact:'В'},{shift:'1'},{closed:true},{locked:true},
    {event:true},{rvd:true},{overtime:1},{holiday:true},{archived:true},{flight:true},
    {absences:[{type:'VACATION',basis:'TEST'}]},{limits:null},{calendar:false}]) {
    const changed=structuredClone(s);
    Object.assign(changed.days[i],patch);
    assert.throws(()=>verify(changed,p));
    assert.ok(simulate(changed).options.every(q=>q.changes.every(c=>c.date!==s.days[i].date)));
  }
  assert.throws(()=>verify({...s,currentVersion:10},p));
  for (const patch of [{employee:'X'},{revision:'Z'},{version:2},{balance:1},{initial:1},{changes:[]},
    {changes:[...p.changes,p.changes[0]]}]) assert.throws(()=>verify(s,{...p,...patch}));
  for (const patch of [{after:'2/11'},{before:'11'},{after:'12'},{after:'В'},{fact:'11'},
    {date:'2026-08-03'},{after:'8.001'}]) {
    const other=structuredClone(p);
    Object.assign(other.changes[0],patch);
    assert.throws(()=>verify(s,other));
  }
});
test('Перенос, исходные смены под ОТ и чужие дни из данных R11',()=>{
  const start='2026-12-01',from='2026-12-18',to='2026-12-22';
  const rows=Array.from({length:5},(_,i)=>({date:add(from,i),employee_id:1,plan:'11',plan_hours:11}));
  const args={employee:{id:1,tab_no:'TEST',hire_date:start},revision:2,version:4,currentVersion:4,
    rows:[...rows,{...rows[4],employee_id:2},{...rows[0],date:start,fact:'8'}],
    calendar:rows.map((d,i)=>({date:d.date,norm_hours:[8,0,0,8,8][i]})),
    metrics:{p:{start,end:to},from,to,plan:22,norm:30,carry:10,bal:2,
      ci:{control:'2026-12-17'},carryConfirmed:true},
    events:[{id:7,event_type:'VACATION',employee_id:1,date_from:from,date_to:'2026-12-20'}],
    activeRVD:[{employee_id:1,rest_date:to}],editFrom:from,step:0.1,
    allowed:Object.fromEntries(rows.map(d=>[d.date,limits(8,11)]))};
  const before=structuredClone(args), s=snapshot(args), r=simulate(s);
  assert.deepEqual(args,before);
  assert.equal(s.days[0].plan,'11');
  assert.equal(r.plan,22);
  assert.deepEqual(r.options[0].changes,[{date:'2026-12-21',before:'11',after:'9'}]);
  assert.throws(()=>snapshot({...args,metrics:{...args.metrics,plan:55}}),/METRICS/);
  assert.throws(()=>snapshot({...args,employee:{...args.employee,fire_date:from}}),/EMPLOYMENT/);
  assert.throws(()=>snapshot({...args,employee:{...args.employee,probation:true,probation_end:from}}),/EMPLOYMENT/);
  assert.throws(()=>snapshot({...args,rows:[{...rows[0],revision_id:1}]}),/REVISION/);
  args.allowed[to].min=1;
  assert.equal(s.days[4].limits.min,8);
});

test('Отпуск на весь месяц, исходные выходные известны или скрыты',()=>{
  const s=sample(31,'2026-08-01');
  for(const d of s.days) d.absences=[{type:'VACATION',basis:'TEST'}];
  assert.deepEqual(diagnose(s),[]);
  for(const d of s.days) d.plan='ОТ';
  assert.deepEqual(diagnose(s),['REST_UNKNOWN']);
  for(const d of s.days) d.plan='11';
  assert.deepEqual(diagnose(s),['REST4']);
});

test('Две рабочие фазы без свободной не обнуляют счётчик на границе запроса',()=>{
  const s=sample(15,'2027-01-11');
  s.route=route(s.from);
  const f=s.route.flights[0];
  s.route.flights=['2026-10-28','2026-12-10',s.from].map(date=>({...f,date}));
  s.days[0].plan='ДП';
  assert.ok(diagnose(s).includes('TECHNICIAN_REASON'));
});
test('Нельзя дорисовывать рейсы до первой привязанной даты или после покрытия',()=>{
  const s=sample(90,'2026-01-01');
  s.route=route('2026-01-09');
  const r=simulate(withBalance(s,8));
  assert.ok(r.issues.includes('COVERAGE'));
  assert.equal(r.options.length,0);
});

test('Отказ называет обе непокрытые части, без расширения до всего периода',()=>{
  const {explain}=require('./preview.cjs');
  const s=sample(90,'2026-01-01');
  s.route=route('2026-01-09');
  const output=explain(simulate(withBalance(s,8)));
  assert.match(output,/01\.01\.2026 – 08\.01\.2026/);
  assert.match(output,/06\.03\.2026 – 31\.03\.2026/);
  assert.match(output,/Остаток 8 ч/);
});
