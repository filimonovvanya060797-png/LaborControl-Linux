'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {example}=require('./demo.cjs');
const {readScope,fromR11}=require('./read-r11.cjs');
const {r11}=require('./r11-check.cjs');
const {formulas}=require('./source.cjs');
const {compareOptions,validateOption}=require('./rotations.cjs');
const {coverage,boundFlights}=require('./rules.cjs');
const file=process.env.AG2_CORE_HTML;
const ready=r11(file)("typeof agShiftChecks==='function' && typeof agNetHours==='function'");
if(file&&!ready) throw Error('Нужен AG2_CORE_HTML из АГ-24.1');
const integration=ready?test:(name,fn)=>test(name,{skip:'Нужен AG2_CORE_HTML из АГ-24.1'},fn);
const core=ready && vm.runInNewContext('('+formulas(file)+')');
const card=db=>db.employees.find(e=>e.id===7);
function load(db,args={}) {
  return fromR11(db,readScope(db,core,'Т-007',2026,7),{editFrom:'2026-07-01',version:7,
    newShift:'auto',range:{min:9,max:11},...args});
}
function copyCycle(db,point,name) {
  db.flight_cycles.push({id:400,collection_point:point,year:2026});
  const clone=x=>({...x,collection_point:point,cycle_id:400});
  for(const t of db.schedule_types.filter(x=>x.cycle_id===10))
    db.schedule_types.push({...clone(t),name:name+(t.phase==='A'?'':'.')});
  for(const f of db.flight_dates.filter(x=>x.cycle_id===10)) db.flight_dates.push(clone(f));
}
function active(db) {
  db.graph_revisions.push({employee_id:7,id:73,year:2026,status:'ACTIVE',number:1,
    effective_date:'2026-01-01',schedule_type:'Годовой 1.'});
}
integration('Меняется только карточка. Исходная редакция, мартовский отпуск и старые ДП сохраняются',()=>{
  const db=example(),before=JSON.stringify(db);
  const s=load(db),r=compareOptions(s);
  assert.deepEqual(s.transfer,{from:'Сургут',to:'Тюмень'});
  assert.equal(s.revision,'base');
  assert.equal(s.days.filter(d=>d.absences.length).length,7);
  assert.ok(s.alternatives.every(t=>t.point===card(db).collection_point));
  assert.equal(r.options[0].join,'2026-07-23');
  assert.equal(r.options[0].balance,0);
  assert.equal(r.local.options.length,0);
  for(const q of r.options) {
    assert.equal(q.leave,'2026-07-16');
    assert.equal(q.toPoint,'Тюмень');
    assert.ok(q.changes.every(c=>c.date>=s.editFrom));
    const target=s.alternatives.find(t=>t.name===q.schedule);
    const flights=boundFlights(target).filter(f=>f.date>=q.join && f.date<=s.to);
    assert.equal(flights[0].phase,'WORK');
    assert.deepEqual(q.changes.filter(c=>c.after==='ДП').map(c=>c.date),flights.map(f=>f.date));
    assert.ok(validateOption(s,q));
  }
  assert.equal(JSON.stringify(db),before);
});
integration('Дата включает саму ДП. Следующий день закрепляет этот рейс',()=>{
  const db=example();
  card(db).updated_at='2026-12-01';
  for(const [date,first] of [['07-16','07-16'],['07-17','08-13']]) {
    const s=load(db,{editFrom:'2026-'+date,range:null});
    const {options}=compareOptions(s);
    assert.ok(options.length);
    assert.ok(options.every(q=>q.leave==='2026-'+first && q.join>=s.editFrom &&
      q.changes.every(c=>c.date>=s.editFrom)));
  }
});
integration('При назначенном новом виде прежний цикл берётся из действующей редакции',()=>{
  const db=example();
  active(db);
  card(db).schedule_type='Тюмень 8.';
  copyCycle(db,'Запасной','Совпадение');
  const s=load(db);
  assert.equal(s.revision,73);
  assert.equal(s.route.point,'Сургут');
  assert.equal(compareOptions(s).options[0].toPoint,'Тюмень');
  assert.equal(db.graph_revisions.length,1);
});
integration('По совпадающим датам двух прежних пунктов без привязки нельзя выбирать город',()=>{
  const db=example();
  copyCycle(db,'Запасной','Совпадение');
  assert.throws(()=>load(db),/POINT_HISTORY/);
});
integration('Для распознавания прежнего графика важны все даты и направления ДП',()=>{
  for(const mode of ['date','phase','missing']) {
    const db=example(),d=db.days.find(d=>d.employee_id===7 && d.plan==='ДП');
    if(mode==='date') d.plan='В';
    else d.state=mode==='phase'?'WORK':undefined;
    assert.throws(()=>load(db),/POINT_HISTORY/);
  }
});
integration('Смена пункта не зависит от отклонения баланса. Ухудшение видно в итогах',()=>{
  const db=example(),s=load(db,{range:null});
  s.norm=compareOptions(s).plan;
  const r=compareOptions(s);
  assert.equal(r.initial,0);
  assert.ok(r.options.some(q=>q.balance!==0));
  assert.ok(r.options.every(q=>q.toPoint==='Тюмень' && validateOption(s,q)));
});
integration('Не подбирать новый город ради баланса, когда пункт остался прежним',()=>{
  const db=example();
  card(db).collection_point='Сургут';
  for(const name of ['Годовой 1.','']) {
    card(db).schedule_type=name;
    const s=load(db);
    assert.ok(!s.transfer);
    assert.ok(s.alternatives.every(t=>t.point==='Сургут'));
    assert.ok(compareOptions(s).options.every(q=>!q.toPoint));
  }
});
integration('Нет пункта, рейсов или подтверждённого цикла — нет подстановки старого города',()=>{
  const db=example();
  card(db).collection_point='';
  assert.throws(()=>load(db),/POINT_MISSING/);
  card(db).collection_point='Неизвестный';
  assert.throws(()=>load(db),/POINT_FLIGHTS/);
  for(const [key,prop] of [['flight_dates',{approved:false}],['flight_cycles',{draft:true}],
      ['flight_cycles',{year:2027}],['schedule_types',{active:false}]]) {
    const x=example();
    x[key].filter(t=>t.collection_point==='Тюмень').forEach(t=>Object.assign(t,prop));
    assert.throws(()=>load(x),/POINT_FLIGHTS/);
  }
});
integration('Другая дата, карточка, направление или пропуск первой ДП отменяют предложение',()=>{
  const s=load(example(),{range:null}),q=compareOptions(s).options[0];
  for(const change of [{editFrom:'2026-07-02'},{cardPoint:'Омск'},{currentVersion:8}])
    assert.throws(()=>validateOption({...s,...change},q),/INVALID_ROTATION/);
  for(const change of [{toPoint:'Омск'},{fromPoint:'Омск'},{leave:'2026-09-10'},{toPoint:undefined}])
    assert.throws(()=>validateOption(s,{...q,...change}),/INVALID_ROTATION/);
  const t=s.alternatives.find(t=>t.name===q.schedule);
  for(const [leave,join] of [['2026-09-10','2026-09-17'],['2026-07-16','2026-08-20']]) {
    const route={...t,handover:{old:s.route,leave,join}};
    assert.ok(coverage({...s,route}).errors.includes('HANDOVER'));
  }
});
integration('Смена города при той же дате и направлении ДП видна и требует свободной даты',()=>{
  const db=example();
  active(db);
  copyCycle(db,'Тюмень','Одновременный');
  const s=load(db,{range:null}),q=compareOptions(s).options.find(q=>q.cycle===400);
  assert.equal(q.leave,q.join);
  assert.ok(q.changes.length && q.changes.every(c=>c.before==='ДП' && c.after==='ДП' && c.was===c.now));
  assert.ok(validateOption(s,q));
  const d=s.days.find(d=>d.date===q.join);
  for(const k of ['closed','locked','fact','rvd','event']) {
    d[k]=true;
    assert.throws(()=>validateOption(s,q));
    assert.equal(compareOptions(s).options.length,0);
    delete d[k];
  }
});
integration('Отпуск и СЗ РВД на затронутых датах сохраняются',()=>{
  const db=example();
  db.events.push({employee_id:7,id:77,event_type:'VACATION',date_from:'2026-07-16',date_to:'2026-07-17'});
  assert.equal(compareOptions(load(db)).options.length,0);
  db.events.pop();
  db.rvd.push({employee_id:7,id:78,date_from:'2026-07-16',date_to:'2026-07-16'});
  const r=compareOptions(load(db));
  assert.equal(r.options.length,0);
  assert.ok(r.local.issues.includes('ACTUAL_REVIEW'));
});
integration('Выбран период без предыдущего или следующего рейса',()=>{
  const db=example();
  assert.ok(compareOptions(load(db,{editFrom:'2026-01-01'})).rejected.POINT_ANCHOR);
  card(db).fire_date='2026-12-30';
  assert.ok(compareOptions(load(db,{editFrom:'2026-12-30'})).rejected.POINT_NO_NEXT);
});
integration('Личные рейсы другого пункта требуют проверки даже при разрешении переноса',()=>{
  const db=example();
  db.employees.find(e=>e.id===4).collection_point='Тюмень';
  assert.throws(()=>fromR11(db,readScope(db,core,'Т-004',2026,11),
    {editFrom:'2026-11-15',version:2,moveIndividual:true}),/PERSONAL_POINT/);
});
