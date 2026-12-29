'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {example}=require('./demo.cjs');
const {add,diagnose,decode}=require('./rules.cjs');
const {readScope,fromR11}=require('./read-r11.cjs');
const {r11}=require('./r11-check.cjs');
const {formulas}=require('./source.cjs');
const {compareOptions,validateOption}=require('./rotations.cjs');
const {checkSwitch}=require('./switch.cjs');
const file=process.env.AG2_CORE_HTML,run=r11(file);
const ready=run("typeof agShiftChecks==='function' && typeof agNetHours==='function'");
if(file&&!ready) throw Error('Нужен AG2_CORE_HTML из АГ-24.1');
const integration=ready?test:(name,fn)=>test(name,{skip:'Нужен AG2_CORE_HTML из АГ-24.1'},fn);
const core=ready && vm.runInNewContext('('+formulas(file)+')');
function sample(db=example(),args={},id=4) {
  const scope=readScope(db,core,'Т-00'+id,2026,11);
  return fromR11(db,scope,{editFrom:id>4?'2026-07-01':'2026-11-15',version:3,
    newShift:'auto',moveIndividual:true,range:{min:9,max:11},...args});
}
const day=(db,date)=>db.days.find(d=>d.employee_id===4 && d.date===date);
const change=(s,a,b,shift)=>checkSwitch(s,{first:'2026-'+a,last:'2026-'+b,shift});
integration('По умолчанию личный маршрут закреплён, доступны только разрешённые часы',()=>{
  const db=example(),scope=readScope(db,core,'Т-004',2026,11);
  const s=fromR11(db,scope,{editFrom:'2026-11-15',version:3});
  const r=compareOptions(s);
  assert.equal(s.moveIndividual,false);
  assert.equal(r.options.length,0);
  assert.equal(r.rejected.PERSONAL_FIXED.count,1);
  day(db,'2026-11-18').plan='2/9';
  day(db,'2026-11-18').plan_hours=9;
  const q=compareOptions(sample(db,{moveIndividual:false})).options[0];
  assert.equal(q.kind,'HOURS');
  assert.equal(q.changes[0].after,'2/11');
});
integration('Один перенос даёт два равноценных решения и сохраняет остальные рейсы',()=>{
  const db=example(),initial=JSON.stringify(db),s=sample(db);
  const r=compareOptions(s);
  assert.deepEqual([r.plan,r.norm,r.initial],[594,639,-45]);
  assert.deepEqual(r.options.map(q=>[q.leave,q.join,q.balance,q.changes.length]),
    [['2026-12-02','2026-12-06',-1,5],['2026-12-30','2026-12-26',-1,5]]);
  for(const [i,q] of r.options.entries()) {
    assert.ok(validateOption(s,q));
    assert.equal(q.individual,true);
    assert.equal(q.changes.filter(d=>d.after===(i?'2/11':'1/11')).length,4);
    assert.deepEqual(q.changes.filter(c=>c.before==='ДП').map(c=>c.date),[q.leave]);
    assert.deepEqual(q.changes.filter(c=>c.after==='ДП').map(c=>c.date),[q.join]);
  }
  assert.equal(JSON.stringify(db),initial);
});
for (const [reason,alter] of [
  ['INDIVIDUAL',db=>db.employee_flights.splice(1)],
  ['PERSONAL_POINT',db=>db.employee_flights[1].collection_point='Другой город'],
  ['PERSONAL_DATE',db=>db.employee_flights[2].date='2026-11-99'],
  ['PERSONAL_DATE',db=>db.employee_flights[2].date='2026-11-03'],
  ['PERSONAL_DATE',db=>db.employee_flights[2].approved=false],
  ['PERSONAL_DATE',db=>db.flight_dates.find(f=>f.cycle_id===1&&f.date==='2026-12-02').cancelled=true],
  ['PERSONAL_ORDER',db=>db.employee_flights[1].kind='Заезд'],
  ['PERSONAL_ORDER',db=>db.employee_flights[2].kind='?'],
  ['PERSONAL_ORDER',db=>db.employee_flights[3].date=db.employee_flights[2].date]
]) integration('Нет подмены личного маршрута общим · '+String(alter).split('=>')[1],()=>{
  const db=example();alter(db);
  assert.throws(()=>sample(db),e=>e.message===reason);
});
integration('Расхождение ДП и личной даты блокирует даже локальные правки',()=>{
  const db=example();
  db.employee_flights[3].date='2026-12-06';
  const r=compareOptions(sample(db));
  assert.ok(r.local.issues.includes('UNVERIFIED_DP') && r.local.issues.includes('FLIGHT_PLAN'));
  assert.equal(r.options.length,0);
});
integration('Чужая дата и другой год не меняют путь сотрудника',()=>{
  const db=example();
  db.employee_flights.push({employee_id:8,date:'2026-12-01',kind:'?'},{employee_id:4,date:'2027-01-10',kind:'Заезд'});
  assert.equal(sample(db).route.flights.length,5);
});
integration('После выбора изменились разрешение, дата, направление или доступность',()=>{
  const q=compareOptions(sample()).options[0];
  for(const mutate of [
    s=>s.moveIndividual=false,s=>s.newShift='2',s=>s.route.employee='Т-005',
    s=>s.days.find(d=>d.date===q.join).factHours=0,
    s=>s.alternatives.find(t=>t.name===q.schedule).flights.find(f=>f.date===q.join).approved=false
  ]) {
    const s=sample();mutate(s);
    assert.throws(()=>validateOption(s,q));
  }
  for(const patch of [{individual:false},{join:'2026-12-07'},{leave:'2026-12-30'},{balance:0}])
    assert.throws(()=>validateOption(sample(),{...q,...patch}));
  const forged=structuredClone(q);
  forged.changes[0].after='2/11';
  assert.throws(()=>validateOption(sample(),forged));
});
integration('Защищённая дата закрывает только затрагивающий её вариант',()=>{
  const db=example();
  day(db,'2026-12-06').locked=true;
  assert.deepEqual(compareOptions(sample(db)).options.map(x=>x.join),['2026-12-26']);
  db.events.push({id:87,employee_id:4,event_type:'VACATION',date_from:'2026-12-26',date_to:'2026-12-26'});
  assert.equal(compareOptions(sample(db)).options.length,0);
});
integration('РВД между личными рейсами требует проверки и не даёт правок',()=>{
  const db=example();
  db.rvd.push({employee_id:4,id:5,date_from:'2026-12-11',date_to:'2026-12-12'});
  const s=sample(db);
  assert.equal(s.review.length,2);
  assert.deepEqual([s.review[0].first,s.review[0].last],['2026-12-02','2026-12-30']);
  assert.equal(compareOptions(s).options.length,0);
});
integration('Дневные и ночные назначения проверяются также на правой границе вставки',()=>{
  for(const newShift of ['1','2']) {
    const r=compareOptions(sample(example(),{newShift}));
    assert.ok(r.rejected.DAY_NIGHT);
    assert.deepEqual(r.options.map(q=>q.join),[newShift==='1'?'2026-12-06':'2026-12-26']);
  }
});
integration('Без примера внутри этой же вахты помощник не угадывает сменность',()=>{
  const db=example();day(db,'2026-12-31').plan='11';
  const r=compareOptions(sample(db));
  assert.ok(r.rejected.NEED_SHIFT);
  assert.ok(!r.options.some(q=>q.join==='2026-12-26'));
});
integration('Переход из ночи в день сразу, в ночь через В, префикс не меняет часы',()=>{
  const s=sample(),before=JSON.stringify(s);
  assert.equal(change(s,'11-16','11-22','1').balance,-45);
  assert.equal(change(s,'11-20','11-22','1').changes.length,3);
  assert.equal(change(s,'11-16','11-16','1').code,'DAY_NIGHT');
  assert.equal(change(s,'11-24','11-25','2').code,'DAY_NIGHT');
  assert.equal(change(s,'11-23','11-27','2').balance,-45);
  assert.equal(change(s,'12-02','12-02','2').code,'SWITCH_DP');
  assert.equal(change(s,'11-15','11-16','2').code,'SWITCH_LABEL');
  assert.equal(change(s,'11-14','11-14','2').code,'SWITCH_RANGE');
  assert.equal(JSON.stringify(s),before);
  const db=example();
  for(const d of db.days.filter(x=>x.employee_id===4&&x.date>='2026-11-16'&&x.date<='2026-11-22')) d.plan='1/11';
  assert.equal(change(sample(db),'11-16','11-22','2').balance,-45);
});
integration('Даже частичная разметка смен не проходит поверх факта, ОТ, РВД и закрытых дат',()=>{
  for(const patch of [{fact:'2/11'},{factHours:0},{rvd:true},{event:true},{closed:true},{archived:true},
    {absences:[{type:'VACATION',basis:'1'}]}]) {
    const s=sample();
    Object.assign(s.days.find(d=>d.date==='2026-11-20'),patch);
    assert.equal(change(s,'11-16','11-22','1').code,'PROTECTED_DATE');
  }
});
function longRotation(n,approved,reason='') {
  const db=example(),e=db.employees.find(x=>x.id===4);
  const first=e.hire_date='2026-01-01',last=add(first,n-1);
  e.fire_date=add(last,10);
  db.days=db.days.filter(d=>d.employee_id!==4);
  db.flight_dates=db.flight_dates.filter(f=>f.cycle_id!==1);
  db.employee_flights=[];
  for (let i=0;i<n+10;i++) {
    const date=add(first,i),trip=i===0||i===n;
    const hours=!trip && i<n && i%7 ?11:0;
    db.days.push({employee_id:4,date,plan:trip?'ДП':hours?'1/11':'В',plan_hours:hours,state:i<n?'WORK':'FREE'});
    if(trip){
      db.flight_dates.push({date,cycle_id:1,collection_point:e.collection_point,sequence:i?2:1});
      db.employee_flights.push({employee_id:4,date,collection_point:e.collection_point,kind:i?'Выезд':'Заезд'});
    }
  }
  if(approved) db.ag_phase_approvals.push({employee_id:4,revision_id:0,date_from:first,date_to:last,days:n,reason});
  return sample(db,{editFrom:first});
}
for(const [n,approved,reason,expected] of [
  [60,false,'',null],[61,false,'','TECHNICIAN'],[61,true,'',null],
  [90,false,'','TECHNICIAN'],[90,true,'',null],
  [91,false,'','TECHNICIAN_REASON'],[91,true,'   ','TECHNICIAN_REASON'],[91,true,'разрешено техником',null]
]) integration('Личная вахта · '+n+' дн. · согласование '+approved+' · '+reason.trim(),()=>{
  const s=longRotation(n,approved,reason),details=[];
  assert.deepEqual(diagnose(s,details),expected?[expected]:[]);
  if(expected) {
    assert.deepEqual(details[0],{code:expected,first:s.from,last:add(s.from,n-1)});
    assert.equal(compareOptions(s).options.length,0);
  }
});
integration('Решение техника относится к точным датам и редакции',()=>{
  const s=longRotation(91,true,'Подтверждено');
  for(const patch of [{employee:'Т-005'},{last:add(s.from,89)},{revision:2},{days:90}])
    assert.deepEqual(diagnose({...s,approvals:[{...s.approvals[0],...patch}]}),['TECHNICIAN_REASON']);
});

// Rebuild personal or common flights with the original desktop controller in
// a disposable JS context. Compare totals and the entire affected suffix.
// The constructor assigns default hours, so retained rests and shortened
// shifts are checked against the source plan, not re-generated.
function replay(db,s,options) {
  run('state={data:'+JSON.stringify(db)+',discrepancies:[]};normalize();agYear=2026;agMonth=11;agTab='+JSON.stringify(s.employee)+';');
  const scores=run('('+function(options){
    const saved=JSON.stringify(state.data),answers=[];
    for(const q of options) {
      state.data=JSON.parse(saved);
      const e=agEmployee(),p=accPeriod(e,2026),map=new Map(state.data.days.filter(d=>d.employee_id===e.id).map(d=>[d.date,d]));
      if(q.join) {
        if(q.individual) {
          const item=state.data.employee_flights.find(f=>f.employee_id===e.id&&f.date===q.leave);
          item.date=q.join;
        }
        const start=q.individual?q.from:q.join;
        const a=buildByFlights(q.individual?e:{...e,schedule_type:q.schedule},start,q.to);
        if(a.actual_start!==start||a.actual_end!==q.to)throw Error('coverage');
        const changed=new Map((q.rotation||q).changes.map(x=>[x.date,x]));
        for(const d of Object.values(a.days)) {
          const c=changed.get(d.date),plan=c?.after||map.get(d.date).plan;
          if((plan==='ДП')!==(d.plan==='ДП'))throw Error(d.date+' flight');
          if(d.state==='FREE' && !['ДП','В'].includes(plan))throw Error(d.date+' free');
          if(c && planInfo(plan).hours!==d.hours)throw Error(d.date+' hours');
        }
      }
      for(const c of q.changes) {
        const d=map.get(c.date);
        if(d.plan!==c.before)throw Error(c.date+' before');
        d.plan=c.after; d.plan_hours=planInfo(c.after).hours;
      }
      answers.push(roundedBalance(sumPlan(e,2026,p.start,p.end)-accNorm(e,2026,p)));
    }
    return JSON.stringify(answers);
  }.toString()+')('+JSON.stringify(options)+')');
  assert.deepEqual(JSON.parse(scores),options.map(q=>q.balance));
}
for(const limited of [true,false]) integration('Сверка перехода Сургут → Тюмень с АГ-24.1 · подбор часов '+limited,()=>{
  const db=example(),s=sample(db,limited?{}:{range:null},7),r=compareOptions(s);
  assert.equal(r.options.length,limited?12:6);
  assert.equal(r.initial,10.6);
  assert.equal(r.options[0].balance,limited?0:10.6);
  replay(db,s,r.options);
});
for(const [id,bal] of [[4,-45],[5,294.6],[6,-217]]) {
  for(const limited of [true,false]) integration('Пересчёт всех решений в АГ-24.1 · Т-00'+id+' · диапазон '+limited,()=>{
    const db=example(),s=sample(db,limited?{}:{range:null},id),source=JSON.stringify(s);
    const r=compareOptions(s);
    assert.equal(r.initial,bal);
    assert.ok(r.options.length>=2);
    if(id>4) {
      assert.equal(s.days.filter(d=>d.absences.length).length,28);
      assert.equal(r.options[0].balance,limited?0:id===5?-2.4:3);
    }
    for(const q of r.options) {
      assert.ok(validateOption(s,q));
      assert.ok(Math.abs(q.balance)<Math.abs(r.initial));
      assert.ok(q.changes.every(c=>c.date>=s.editFrom && !s.days.find(d=>d.date===c.date).absences.length));
    }
    replay(db,s,r.options);
    assert.equal(JSON.stringify(s),source);
  });
}
