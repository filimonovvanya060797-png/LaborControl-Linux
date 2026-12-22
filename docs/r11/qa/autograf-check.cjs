// АвтоГраф R11. Быстрая проверка расчётов прямо из исходного HTML.
// Node 22+. Никаких записей в приложение и соединений с запущенной программой.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const html = fs.readFileSync(path.resolve(__dirname, '../../../port/controller/r11_original.html'), 'utf8');
const js = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g), m => m[1])
  .find(source => source.includes('function vacationCalc('));
assert(js, 'Не найден встроенный код АвтоГрафа');
const context = vm.createContext({
  console, URL, Blob, TextEncoder, TextDecoder,
  window: {}, document: {}, localStorage: {},
  setTimeout() {}, clearTimeout() {},
  fetch() { throw Error('Сетевой запрос в расчётном тесте'); }
});
const run = code => vm.runInContext(code, context, { timeout: 45000 });
run(js.replace(/\bload\(\);\s*$/, ''));
run(`
  state = {data: {}, discrepancies: []};
  normalize();
  agYear = 2026;
  agMonth = 12;
  agTab = '8101';
  current = 'autograf';
  agSection = 'graph';
  selectedDate = '2026-12-01';
  render = () => {};
  toast = () => {};
  state.data.employees = [40, 36, 35, 24].map((week_hours, i) => ({
    id: 1+i, tab_no: String(8101+i), full_name: 'Учебный ' + i,
    week_hours, shift_hours: 11, hire_date: '2026-01-01'
  }));
`);
const rows = Array.from(run('calRows(2026)'), r => ({...r}));
assert.equal(rows.length, 365);
const results = [];
function check(name, expected, actual) {
  const ok = JSON.stringify(expected) === JSON.stringify(actual);
  results.push({name, ok, expected, actual});
}
const cases = [];
for (const [week, norm] of [[40,1972],[36,1774.4],[35,1725],[24,1181.6]]) {
  context.week = week;
  const computed = run(`(() => {
    const e = state.data.employees.find(x => x.week_hours === week);
    const g = buildFiveDay(e, '2026-01-01','2026-12-31');
    return [employeeNorm(e, 2026), Math.round(10 * Object.values(g.days)
      .reduce((n,d) => n+d.hours, 0)) / 10];
  })()`);
  check('Пятидневка ' + week, [norm,norm], computed);
  // Самостоятельный подсчёт целыми десятыми часа, без вызова vacationCalc.
  for (let i=0; i<rows.length; i++) {
    let days=0, holidays=0, tenths=0;
    for (let j=i; j<rows.length && days<28; j++) {
      const row = rows[j];
      if (row.day_type === 'HOLIDAY') { holidays++; continue; }
      days++;
      if (row.norm_hours > 0) tenths += 2*week - (row.norm_hours === 7 ? 10 : 0);
      if ([1,3,7,14,28].includes(days)) {
        cases.push([week,rows[i].date,days,row.date,holidays,tenths/10]);
      }
    }
  }
}
context.cases = cases;
const different = run(`cases.filter(([w,start,d,end,h,r]) => {
  const e = state.data.employees.find(x => x.week_hours === w);
  const p = vacationCalc(start,d,e);
  return p.end !== end || p.holidays !== h || Math.abs(p.reduction-r)>1e-6;
})`);
check('Одиночные отпуска, число примеров',7108,cases.length);
check('Примеры расхождений по отпускам',[],different.slice(0,5));
run("vm={t:'0',a:'1',b:'2',d:'3',f:''}");
for (const [format, end, days] of [['по датам','2026-11-06',''],['по длительности','','3']]) {
  context.batch = [[ '8102', '2026-11-03', end, days ]];
  const v = run('vi={r:batch}; vrows()[0]');
  check('Импорт ' + format + ', открыто 40 ч, строка 36 ч',20.6,v.p?.reduction);
}
context.batch = [['8102','2026-11-03','2026-11-06',''],['8102','2026-11-05','2026-11-10','']];
check('Пара пересекающихся отпусков не готова целиком',false,
  run("vi={r:batch}; vrows().every(x=>x.s==='ok')"));
run(`
  const agTestPlan = buildFiveDay(agEmployee(),'2026-01-01','2026-12-31');
  state.data.days = Object.values(agTestPlan.days).map((d,i) => ({
    id:100+i, employee_id:1, date:d.date, plan:d.plan, plan_hours:d.hours,
    state:d.state, construction_mode:'FIVE_DAY'
  }));
`);
for (const excess of [3,1.2,0.4]) {
  context.excess = excess;
  const residual = run(`(() => {
    const work = state.data.days.filter(x => x.date >= '2026-12-01' && x.plan_hours > 0);
    for (const x of work.slice(0,3)) { x.plan='11'; x.plan_hours=11; }
    for (const x of work.slice(3,5)) {
      x.plan_hours = 8-(9-excess)/2;
      x.plan = String(x.plan_hours);
    }
    assistantProposal = null;
    makeAssistantProposal();
    const delta = assistantProposal?.changes.reduce((s,c)=>s+c.delta,0);
    return delta == null ? null : Math.round((excess+delta)*100)/100;
  })()`);
  // При недостижимости нуля допустим явный отказ от точечного варианта.
  check('Помощник, +' + excess + ' ч',true,residual === 0 || (excess !== 3 && residual === null));
  results.at(-1).residualHours = residual;
}
// Изменение одной даты не отменяет встроенные данные остального года.
run(`state.data.calendar=[{date:'2026-11-03',day_type:'OFF',norm_hours:0,source:'Ручная правка'}]`);
check('Правка календаря на ноль', [0,1965,16], Array.from(run(`[
  calendarDay('2026-11-03').norm_hours,employeeNorm(agEmployee(),2026),
  vacationCalc('2026-11-03',3).reduction]`)));
run(`state.data.calendar=[{date:'2026-11-03',day_type:'WORK',norm_hours:8,source:'Черновик'}]`);
check('Черновик сохраняет встроенный сокращённый день', 7,run("calendarDay('2026-11-03').norm_hours"));
run(`state.data.calendar=[];state.ag_tag='test';agSetTab('8101');selectedDate='2026-12-01';
  state.data.days.find(x=>x.date===selectedDate).fact='1/11';makeAssistantProposal()`);
check('Помощник обходит день с фактом',false,
  run("assistantProposal?.changes.some(x=>x.date==='2026-12-01')"));
check('Баланс +0,4 закрывается одним сокращением до 10,6', '10.6',run("assistantProposal?.changes[0].to"));
run(`vacationPreview={...vacationCalc('2026-11-03',3),scope:agScope(agEmployee())};agSetTab('8102')`);
check('Смена сотрудника сбрасывает расчёты',true,run("vacationPreview===null&&assistantProposal===null"));
run(`vi={r:[['8102','2026-11-06','2026-11-03','']]};`);
check('Перевёрнутый период не записывается','err',run('vrows()[0].s'));
run(`vi={r:[['8102','2026-11-03','2026-11-06',''],['8102','2026-11-05','2026-11-10','']]};`);
check('Обе конфликтующие строки отмечены',['over','over'],Array.from(run('vrows().map(x=>x.s)')));
run(`vi={r:[['8102','2026-11-03','2026-11-06',''],['8101','2026-11-03','2026-11-06','']]};`);
check('Два сотрудника на одни даты', ['ok','ok'],Array.from(run('vrows().map(x=>x.s)')));
console.log(JSON.stringify(results,null,2));
if (results.some(x=>!x.ok)) process.exitCode=1;
