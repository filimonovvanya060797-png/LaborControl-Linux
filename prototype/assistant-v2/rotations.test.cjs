'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {example}=require('./demo.cjs');
const {r11}=require('./r11-check.cjs');
const {formulas}=require('./source.cjs');
const {readData,readScope,fromR11}=require('./read-r11.cjs');
const {compareOptions,validateOption}=require('./rotations.cjs');
const {build}=require('./build-offline.cjs');
const {coverage}=require('./rules.cjs');

const file=process.env.AG2_CORE_HTML;
const native=r11(file);
const ready=native("typeof agNetHours==='function' && typeof agShiftChecks==='function'");
if (file && !ready) throw Error('AG2_CORE_HTML должен указывать на АГ-24.1');
const integration=ready?test:(name,fn)=>test(name,{skip:'Нужен AG2_CORE_HTML из АГ-24.1'},fn);
const core=ready && vm.runInNewContext('('+formulas(file)+')');
function load(db=example(),tab='Т-001',hours=true,date) {
  const scope=readScope(db,core,tab,2026,11);
  const range=hours?(tab==='Т-003'?{min:4,max:8}:{min:9,max:11}):null;
  return fromR11(db,scope,{editFrom:date || (tab==='Т-003'?'2026-12-01':'2026-11-15'),version:7,range});
}
const find=(db,date,id=1)=>db.days.find(d=>d.employee_id===id&&d.date===date);
const cancel=db=>db.events.push({employee_id:2,event_type:'RVD_CANCEL',source_code:'RVD_CANCEL:2'});

test('JSON и переносимая копия дают одни и те же исходные данные',()=>{
  const text=JSON.stringify(example()),data=Buffer.from(text).toString('base64');
  const files=[{name:'other',data:'_'},{name:'labor_control.json',data}];
  assert.deepEqual(readData(JSON.stringify({files})),readData(text));
  assert.throws(()=>readData(JSON.stringify({files:[...files,files[1]]})),/FILE/);
  assert.throws(()=>readData('{"employees":[],"days":[],"rvd":{}}'),/FILE/);
  assert.throws(()=>readData('{"files":[]}'),/FILE/);
});
test('Закрепить начало до первого рейса можно только при исходных В',()=>{
  const s={from:'2026-12-01',to:'2026-12-05',fixedBefore:'2026-12-03',editFrom:'2026-12-03',
    days:[{date:'2026-12-01',plan:'В'},{date:'2026-12-02',plan:'В'}],
    route:{point:'А',cycle:1,flights:[{point:'А',cycle:1,date:'2026-12-03',approved:true,phase:'WORK'}]}};
  assert.deepEqual(coverage(s).errors,[]);
  s.days[1].plan='11';
  assert.ok(coverage(s).errors.includes('COVERAGE'));
});
integration('При отключённой правке часов сравниваются только рейсы',()=>{
  const s=load(example(),'Т-001',false);
  const r=compareOptions(s);
  assert.deepEqual([r.plan,r.norm,r.initial],[605,639,-34]);
  assert.deepEqual(r.options.map(p=>[p.kind,p.balance,p.changes.length]),[['FLIGHTS',-1,7],['FLIGHTS',10,5]]);
  assert.ok(r.rejected.REST4);
  for(const p of r.options) assert.ok(validateOption(s,p));
});
integration('Рейсы плюс часы, без затрагивания новых смен и исходных записей',()=>{
  const db=example(),raw=JSON.stringify(db),s=load(db),before=JSON.stringify(s);
  const q=compareOptions(s).options[0];
  assert.deepEqual([q.kind,q.leave,q.join,q.rotation.balance,q.balance,q.changes.length],
    ['COMBINED','2026-12-30','2026-12-26',10,0,10]);
  assert.ok(q.hours.changes.every(c=>c.before==='11' && c.after==='9' && c.date>=s.editFrom));
  assert.equal(new Set(q.changes.map(c=>c.date)).size,10);
  assert.ok(validateOption(s,q));
  assert.equal(JSON.stringify(s),before);
  assert.equal(JSON.stringify(db),raw);
});
integration('Итог каждого варианта и календарь после перехода совпадают с самой R11',()=>{
  const db=example(),s=load(db);
  native('state={data:'+JSON.stringify(db)+',discrepancies:[]};normalize();agYear=2026;agMonth=11;agTab="Т-001";');
  for(const q of compareOptions(s).options) {
    const actual=native('((q)=>{'+
      'const e=agEmployee(),p=accPeriod(e,2026),prior=state.data.days;try{'+
      'state.data.days=JSON.parse(JSON.stringify(prior));'+
      'const map=new Map(state.data.days.filter(x=>x.employee_id===e.id).map(x=>[x.date,x]));'+
      'const put=c=>{const d=map.get(c.date);d.plan=c.after;d.plan_hours=planInfo(c.after).hours};'+
      '(q.rotation||q).changes.forEach(put);'+
      'const rebuilt=buildByFlights({...e,schedule_type:q.schedule},q.join,q.to);'+
      'for(const d of Object.values(rebuilt.days))if(map.get(d.date).plan!==d.plan)return d.date;'+
      'q.changes.forEach(put);'+
      'return roundedBalance(sumPlan(e,2026,p.start,p.end)-accNorm(e,2026,p));'+
      '}finally{state.data.days=prior}})('+JSON.stringify(q)+')');
    assert.equal(actual,q.balance);
  }
});
integration('СЗ РВД на одном из десяти В останавливает расчёт и показывает границы ДП',()=>{
  const db=example();
  delete db.rvd[0].date_to;
  const s=load(db,'Т-002');
  assert.deepEqual(s.review,[{first:'2026-10-07',last:'2026-10-18',date:'2026-10-10',plan:'В',sources:['СЗ РВД']}]);
  assert.equal(s.days.find(d=>d.date==='2026-11-16').rvdWork,false);
  assert.equal(s.days.find(d=>d.date==='2026-11-16').rvd,true);
  const r=compareOptions(s);
  assert.deepEqual(r.local.issues,['ACTUAL_REVIEW']);
  assert.equal(r.options.length,0);
});
integration('После отмены РВД связанные события и отгул не дают ложного сигнала',()=>{
  const db=example();
  db.events.push({employee_id:2,event_type:'RVD1',date_from:'2026-10-10',date_to:'2026-10-10'},
    {employee_id:2,event_type:'REST_RVD1',date_from:'2026-11-16',date_to:'2026-11-16'});
  cancel(db);
  const s=load(db,'Т-002');
  assert.deepEqual(s.review,[]);
  assert.ok(!s.days.some(d=>d.rvd || d.rvdWork));
  assert.ok(!s.days.find(d=>d.date==='2026-11-16').event);
  assert.ok(compareOptions(s).options.length>0);
});
integration('Отмена РВД не снимает сигнал о фактической работе в ДП',()=>{
  const db=example();cancel(db);
  find(db,'2026-10-07',2).fact='2/11';
  const s=load(db,'Т-002');
  assert.deepEqual(s.review[0].sources,['факт в копии']);
  assert.equal(s.review[0].plan,'ДП');
  assert.equal(compareOptions(s).options.length,0);
});
integration('Событие РВД без строки в реестре тоже нужно проверить',()=>{
  const db=example();db.rvd=[];
  db.events.push({employee_id:2,event_type:'RVD2',date_from:'2026-10-10',date_to:'2026-10-11'});
  const s=load(db,'Т-002');
  assert.deepEqual(s.review.map(r=>r.date),['2026-10-10','2026-10-11']);
  assert.equal(compareOptions(s).options.length,0);
});
integration('Табельный номер, редакция, дата начала и версия не взаимозаменяемы',()=>{
  const s=load(),q=compareOptions(s).options[0];
  for(const k of ['employee','revision','version','editFrom','from','to']) {
    assert.throws(()=>validateOption(s,{...q,[k]:'other'}));
  }
  s.currentVersion++;
  assert.throws(()=>validateOption(s,q));
});
integration('Повторная проверка отсекает замену направления, баланса или даты',()=>{
  const s=load(),opts=compareOptions(s).options;
  for(const [k,v] of [['join','2026-12-25'],['leave','2026-12-02'],['balance',0],['cycle',999]])
    assert.throws(()=>validateOption(s,{...opts[2],[k]:v}));
  const q=structuredClone(opts[0]);q.changes[0].after='10';
  assert.throws(()=>validateOption(s,q));
  assert.throws(()=>validateOption(s,{...opts[1],changes:opts[1].changes.slice(1)}));
});
integration('Чужой пункт, отменённый рейс, ложная привязка и повтор даты исключены',()=>{
  for (const change of [{point:'Б'},{approved:false},{cycle:909},{phase:'FREE'}]) {
    const s=load(),t=s.alternatives.find(t=>t.name==='Цикл 4.');
    const f=t.flights.find(f=>f.date==='2026-12-26');
    Object.assign(f,change);
    assert.ok(!compareOptions(s).options.some(q=>q.schedule===t.name));
  }
  const s=load(),t=s.alternatives.find(t=>t.name==='Цикл 4.');
  t.flights.push(t.flights.at(-1));
  assert.ok(compareOptions(s).rejected.FLIGHT_DATA);
});
integration('Реальный реестр рейсов фильтруется по пункту и согласованным датам',()=>{
  for(const change of [{draft:true},{cancelled:true},{approved:false},{active:false}]) {
    const db=example();
    Object.assign(db.flight_dates.find(f=>f.cycle_id===4 && f.date==='2026-12-26'),change);
    const s=load(db);
    assert.ok(!s.alternatives.some(t=>t.point!==s.route.point));
    assert.ok(!compareOptions(s).options.some(q=>q.join==='2026-12-26'));
  }
});
integration('Изменение защищённого дня запрещено и при построении, и при повторной проверке',()=>{
  const proposal=compareOptions(load()).options[0];
  for(const patch of [{fact_hours:0},{locked:true},{closed:true},{shift:1},{archived:true},{overtime:2}]) {
    const db=example();
    Object.assign(find(db,'2026-12-26'),patch);
    const s=load(db),r=compareOptions(s);
    assert.ok(!r.options.some(q=>q.join==='2026-12-26'));
    assert.ok(r.rejected.PROTECTED_DATE);
    assert.throws(()=>validateOption(s,proposal));
  }
});
integration('Отпуск защищает дату перелёта и исключается из плана только один раз',()=>{
  const db=example();
  db.events.push({employee_id:1,id:31,event_type:'VACATION',date_from:'2026-12-26',date_to:'2026-12-26'});
  assert.ok(!compareOptions(load(db)).options.some(q=>q.join==='2026-12-26'));
  const r=compareOptions(load(db,'Т-002'));
  assert.equal(r.plan,715);
  assert.equal(r.norm,608);
});
integration('Нет согласованной ДП или недостаточен горизонт рейсов',()=>{
  const db=example();
  db.flight_dates=db.flight_dates.filter(f=>f.date!=='2026-12-30');
  const r=compareOptions(load(db));
  assert.ok(r.local.issues.includes('UNVERIFIED_DP'));
  assert.ok(r.local.issues.includes('COVERAGE'));
  assert.equal(r.options.length,0);
});
integration('Перенос принят только из действующей редакции с подтверждением',()=>{
  const db=example();
  db.graph_revisions=[{id:10,employee_id:1,number:1,status:'ARCHIVED',effective_date:'2026-09-09'},
    {id:11,employee_id:1,number:2,status:'ACTIVE',effective_date:'2026-11-01',control_date:'2026-10-31',
      hours_source:'MANUAL_CONFIRMED',fixed_hours:297}];
  const s=load(db),r=compareOptions(s);
  assert.deepEqual([s.revision,s.from,s.carry,r.plan,r.initial],[11,'2026-11-01',297,308,-34]);
  assert.equal(r.options[0].balance,0);
  db.graph_revisions[1].hours_source='';
  assert.deepEqual(compareOptions(load(db)).local.issues,['CARRY']);
  db.graph_revisions[0].status='ACTIVE';
  assert.throws(()=>load(db),/REVISION/);
});
integration('Индивидуальные рейсы нельзя заменить общим циклом',()=>{
  const db=example();db.employee_flights.push({employee_id:1,date:'2026-12-26'});
  assert.throws(()=>load(db),/INDIVIDUAL/);
});
integration('Пропуски, неоднозначный табельный и несуществующая дата останавливают расчёт',()=>{
  const db=example();
  assert.throws(()=>load(db,'Т-001',true,'2026-02-31'),/PIVOT/);
  db.employees.push({...db.employees[0],id:5});
  assert.throws(()=>load(db),/SCOPE/);
  db.employees.pop();
  db.days.shift();
  assert.throws(()=>load(db),/GAPS/);
});
integration('На пятидневке доступна только явная корректировка часов',()=>{
  const db=example();
  const r=compareOptions(load(db,'Т-003',false));
  assert.equal(r.options.length,0);
  assert.equal(r.initial,-8);
  const q=compareOptions(load(db,'Т-003')).options[0];
  assert.deepEqual([q.kind,q.changes.length,q.balance],['HOURS',2,0]);
  assert.throws(()=>fromR11(db,readScope(db,core,'Т-003',2026,1),
    {range:{min:4,max:12},editFrom:'2026-12-01',version:7}),/LIMITS/);
});
integration('На сменах с разметкой 1/ и 2/ помощник сохраняет сменность',()=>{
  const db=example();
  find(db,'2026-11-16').plan='1/11';
  const r=compareOptions(load(db));
  assert.ok(r.rejected.LABELLED);
  assert.ok(!r.options.some(q=>q.kind!=='HOURS'));
});
integration('Пропуски календаря и две поправки к одной дате требуют проверки',()=>{
  const db=example();
  assert.throws(()=>readScope(db,core,'Т-003',2027,1),/CALENDAR/);
  db.calendar=[{date:'2026-12-01',norm_hours:4},{date:'2026-12-01',norm_hours:8}];
  assert.throws(()=>load(db,'Т-003'),/DUPLICATE_CALENDAR/);
});
integration('Автономная сборка не подключает сеть, хранилища и контроллер',()=>{
  const html=build(file);
  assert.ok(html.includes("default-src 'none'"));
  assert.doesNotMatch(html,/\bfetch\(|localStorage|indexedDB|XMLHttpRequest|<script\s+src=/);
  assert.equal(html.match(/<script>/g).length,1);
  assert.doesNotThrow(()=>new vm.Script(html.split('<script>')[1].split('</script>')[0]));
});
