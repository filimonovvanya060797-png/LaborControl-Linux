'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {diagnose}=require('./rules.cjs');
const {simulate}=require('./engine.cjs');
const {verify}=require('./verify.cjs');
const {sample,withBalance,route}=require('./fixtures.cjs');

function roster(plans) {
  const s=sample(plans.length,'2026-12-29');
  s.days.forEach((d,i)=>{ d.plan=plans[i]; });
  if (plans.includes('ДП')) {
    // All marked flights have a matching date. No FREE phase here.
    s.route=route(s.from);
    const f=s.route.flights[0];
    s.route.flights=[{...f,date:'2026-12-14'},...s.days.filter(d=>d.plan==='ДП').map(d=>({...f,date:d.date}))];
  }
  return withBalance(s,1);
}

for (const plans of [
  ['1/11','ДП','2/11'],
  ['1/11','ДП','В','2/11'],
  ['1/11','В','ДП','2/11'],
  ['1/10','В','ДП','В','2/10'],
  ['2/11','ДП','1/11'],
  ['2/11','В','ДП','1/11']
]) {
  test('Перелёт внутри перехода запрещён · '+plans.join(' → '),()=>{
    const s=roster(plans);
    const r=simulate(s);
    assert.deepEqual(r.issues,['SHIFT_FLIGHT']);
    assert.deepEqual(r.details,[{code:'SHIFT_FLIGHT',first:s.from,last:s.to}]);
    assert.deepEqual(r.options,[]);
  });
}

test('В разделяет день и ночь, обратный переход возможен сразу',()=>{
  const s=roster(['1/11','В','2/11','1/11']);
  assert.deepEqual(diagnose(s),[]);
  assert.ok(simulate(s).options.length);
  assert.deepEqual(diagnose(roster(['1/11','2/11'])),['DAY_NIGHT']);
});

test('Настоящий вылет с вахты и возврат разделяют две разные вахты',()=>{
  const s=roster(['1/11','ДП','В','В','В','В','ДП','2/11']);
  s.route.flights[1].phase='FREE';
  assert.deepEqual(diagnose(s),[]);
  s.days[2].rvdWork=true;
  assert.ok(diagnose(s).includes('ACTUAL_REVIEW'));
  assert.equal(simulate(s).options.length,0);
});

test('Перелёт до проверки и В на границе редакции не открывают смену в ночь',()=>{
  const s=roster(['2/11']);
  s.previousShift='1'; s.previousPlan='В';
  s.previousShiftDate='2026-12-26'; s.previousFlightSinceShift=true;
  assert.deepEqual(diagnose(s),['SHIFT_FLIGHT']);
  s.previousFlightSinceShift=false;
  assert.deepEqual(diagnose(s),[]);
});

test('Валидатор повторно проверяет переход перед показом старого варианта',()=>{
  const clean=roster(['1/11','В','В','2/11']);
  const p=simulate(clean).options[0];
  assert.ok(verify(clean,p));
  assert.throws(()=>verify(roster(['1/11','ДП','В','2/11']),p),/SOURCE/);
});

test('Возврат с межвахтового отдыха в первый день новой редакции',()=>{
  const s=roster(['ДП','2/11']);
  s.previousShift='1'; s.previousPlan='В';
  s.previousShiftDate='2026-12-13'; s.previousFlightSinceShift=true;
  s.route.flights[0].phase='FREE';
  assert.deepEqual(diagnose(s),[]);
  s.route.flights[0].cycle='OTHER';
  assert.ok(diagnose(s).includes('SHIFT_FLIGHT'));
});

test('Несогласованный ДП не создаёт перерыв и не разрешает переход',()=>{
  const s=roster(['1/11','В','ДП','2/11']);
  s.route.flights[1].approved=false;
  const r=simulate(s);
  assert.ok(r.issues.includes('UNVERIFIED_DP'));
  assert.ok(r.issues.includes('SHIFT_FLIGHT'));
  assert.equal(r.options.length,0);
});
