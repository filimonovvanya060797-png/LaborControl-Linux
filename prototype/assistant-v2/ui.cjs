'use strict';
const {readData,readScope,fromR11}=require('./read-r11.cjs');
const {compareOptions,validateOption}=require('./rotations.cjs');
const {decode}=require('./rules.cjs');
const {example}=require('./demo.cjs');
const {reasons}=require('./preview.cjs');
const $=id=>document.getElementById(id);
const msg={
  ...reasons,FILE:'Выберите файл .lcbackup с базой R11 или исходный labor_control.json.',
  METRICS:'Часы графика расходятся с итогом R11. Проверьте редакцию и перенос.',
  REVISION:'Не удалось однозначно определить действующую редакцию.',
  INDIVIDUAL:'Обнаружены индивидуальные полёты. Автоматический подбор по общему циклу остановлен.',
  EMPLOYMENT:'Границы редакции выходят за допустимый период работы.',
  PLAN_MISMATCH:'Часы в записи не совпадают с кодом смены.',
  GAPS:'В выбранном периоде есть пустые или повторяющиеся даты. Проверьте заполнение графика.',
  PIVOT:'Дата начала изменений должна входить в выбранный период.',
  DUPLICATE_CALENDAR:'В календаре есть повторяющиеся даты.',
  INPUT:'Проверьте границы периода и исходные данные.'
};
const date=d=>d.split('-').reverse().join('.');
const hours=(n,sign=false)=>n==null?'—':(sign&&n>0?'+':'')+n.toLocaleString('ru-RU',{maximumFractionDigits:3})+' ч';
const word=n=>n%10===1 && n%100!==11?'дата':n%10>=2&&n%10<=4&&!(n%100>=12&&n%100<=14)?'даты':'дат';
const node=(tag,text,cls='')=>{
  const e=document.createElement(tag);e.className=cls;e.textContent=text;return e;
};
const kind=q=>q.kind==='HOURS'?(q.method==='DISTRIBUTE'?'Распределить часы':'Минимум правок часов'):
  q.kind==='COMBINED'?'Рейсы и часы':'Только рейсы';
const color=n=>n===0?'green':'amber';
const why=e=>msg[e.message]||'Данные не удалось проверить. Выберите другую копию или период.';
let db,training=true,version=0,loadId=0;

function info(text='') {
  $('notice').textContent=text;
  $('notice').hidden=!text;
}
function clear() {
  version++;
  $('output').hidden=true;
  $('results').hidden=true;
  for(const id of ['stats','options','changes','notes','summary','effect','title','description','residual']) $(id).replaceChildren();
  info();
}
function scope() {
  return readScope(db,core,$('employee').value,+$('year').value,+$('period').value);
}
function toggleRange() {
  $('low').disabled=$('high').disabled=!$('allow').checked;
}
function selectEmployee() {
  const who=db.employees.find(x=>String(x.tab_no)===$('employee').value);
  if (!who) throw Error('SCOPE');
  const years=Array.from(new Set(db.days.filter(d=>d.employee_id===who.id).map(d=>d.date.slice(0,4)))).sort();
  $('year').replaceChildren(...years.map(y=>new Option(y,y)));
  $('year').value=years.at(-1)||'';
  $('period').replaceChildren(...(who.is_quarter?[1,2,3,4].map(q=>new Option(q+' квартал',(q-1)*3+1)):[new Option('Год',1)]));
  $('period').disabled=!who.is_quarter;
  $('allow').checked=training;
  $('low').value=training && who.id===3?4:9;
  $('high').value=training && who.id===3?8:who.is_quarter?10:11;
  toggleRange();
}
function choosePeriod() {
  clear();
  $('start').value='';
  try {
    const {m}=scope();
    $('start').min=m.from;
    $('start').max=m.to;
    const now=new Date(),today=new Date(now-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
    const pivot=training?'2026-11-15':today;
    $('start').value=pivot<m.from||pivot>m.to?m.from:pivot;
    calculate();
  } catch(e) { info(why(e)); }
}
function selectData(data,demo) {
  clear();
  const tabs=new Set(data.days.map(d=>d.employee_id));
  const people=data.employees.filter(e=>tabs.has(e.id)).sort((a,b)=>String(a.tab_no).localeCompare(String(b.tab_no),'ru',{numeric:true}));
  if (!people.length) throw Error('GAPS');
  const samples=['Вахта и рейсы','Проверка РВД','Пятидневка'];
  db=data; training=demo;
  $('source').textContent=demo?'Учебные графики':'Локальная копия R11';
  $('reset').hidden=demo;
  $('employee').replaceChildren(...people.map(e=>new Option(String(e.tab_no)+' · '+(demo?samples[e.id-1]:e.full_name||'Сотрудник'),String(e.tab_no))));
  selectEmployee();choosePeriod();
}

function showOption(s,q,button) {
  if(s.version!==version) {clear();info(msg.STALE);return;}
  validateOption(s,q);
  for(const b of $('options').children) {
    b.classList.toggle('active',b===button);
    b.setAttribute('aria-pressed',String(b===button));
  }
  $('title').textContent=kind(q);
  $('residual').className='number '+color(q.balance);
  $('residual').textContent='Баланс '+hours(q.balance,true);
  $('description').textContent=q.kind==='HOURS'?
    'Даты перелётов и вид графика сохраняются. Меняется только длительность смен.':
    '«'+s.schedule+'» → «'+q.schedule+'». Для сотрудника первый перенос рейса с '+date(q.leave)+' на '+date(q.join)+'. Дальше действует выбранный цикл.';
  const math=q.kind==='COMBINED'?'После смены рейсов '+hours(q.rotation.balance,true)+', после правки часов '+hours(q.balance,true)+'.':
    'Изменение плана '+hours(q.balance-q.initial,true)+'.';
  const outcome=q.balance===0?' Норма соблюдена.':q.balance*q.initial<0?
    ' Баланс переходит через ноль. Проверьте остаток.':' До нормы остаётся '+hours(Math.abs(q.balance))+'.';
  $('effect').textContent=math+outcome;
  const rows=$('changes');rows.replaceChildren();
  for(const c of q.changes) {
    const t=rows.insertRow();
    const label=c.after==='ДП'?(c.now==='WORK'?'Заезд':'Выезд'):c.before==='ДП'?'Рейс перенесён':
      c.after==='В'?'Выходной':c.before==='В'?'Рабочая смена':'Длина смены';
    const delta=decode(c.after).hours-decode(c.before).hours;
    for(const text of [date(c.date),c.before,c.after,label,hours(delta,true)]) {
      const td=t.insertCell();td.textContent=text;if(text==='ДП') td.classList.add('trip');
    }
  }
  rows.closest('.scroll').scrollTop=0;
}

function explainReview(review) {
  if(!review?.length) return '';
  const lines=review.map(d=>date(d.date)+' · по плану '+d.plan+' · '+d.sources.join(' и ')+
    (d.first!==d.last?' · между ДП '+date(d.first)+' и '+date(d.last):''));
  return 'Нужна проверка техника. Подбор остановлен.\n'+lines.join('\n');
}

function render(s,r) {
  $('output').hidden=false;
  $('summary').textContent=[s.schedule||'Текущий график',date(s.from)+' – '+date(s.to),
    'Перенос '+hours(s.carry),s.fixedBefore?'До '+date(s.fixedBefore)+' сохранены исходные В':''].filter(Boolean).join(' · ');
  const best=r.options[0]?.balance ?? r.initial;
  for(const [label,n,sign] of [['Норма',r.norm],['План редакции',r.plan],['Сейчас',r.initial,true],
      [r.options.length?'Лучший остаток':'Без изменений',best,true]]) {
    const el=node('div','','card'+(n===0 && label==='Лучший остаток'?' best':''));
    el.append(node('small',label),node('strong',hours(n,sign),sign?color(n):''));$('stats').append(el);
  }
  const lines=[];
  for(const code of r.local.issues) {
    if (code==='ACTUAL_REVIEW' && s.review?.length) {
      info([$('notice').textContent,explainReview(s.review)].filter(Boolean).join('\n'));
      continue;
    }
    const details=r.local.details.filter(p=>p.code===code).map(p=>date(p.first)+(p.last!==p.first?' – '+date(p.last):''));
    const line=(msg[code]||code)+(details.length?' · '+details.slice(0,5).join(', ')+(details.length>5?'…':''):'');
    if(code==='NO_CAPACITY' && !$('allow').checked) lines.push('Подбор часов отключён. Если правки допустимы, укажите диапазон часов и повторите расчёт.');
    else if(code==='NO_CAPACITY' || code==='STEP') lines.push(line);
    else info([$('notice').textContent,line].filter(Boolean).join('\n'));
  }
  if (r.local.issues.includes('COVERAGE') && s.route?.flights[0]?.date>s.editFrom)
    lines.push('Проверьте начало графика. Если до первого рейса стоят только В, укажите дату изменений с '+date(s.route.flights[0].date)+' или позднее.');
  if (r.local.reason) lines.push(msg[r.local.reason]);
  if(r.local.initial && r.local.capacity>0) lines.push('Допустимое изменение часов в исходных сменах до '+hours(r.local.capacity)+'.');
  if (s.route && r.examined) lines.push('Рассмотрено переходов на другие графики по согласованным рейсам — '+r.examined+'.');
  for(const [code,{count,date:d}] of Object.entries(r.rejected))
    lines.push((msg[code]||code)+(d?' · '+date(d):'')+' · '+count);
  for(const [code,n] of Object.entries(r.local.excluded)) lines.push((msg[code]||code)+' · '+n);
  if (s.route) lines.push('Допускается один переход на другой график. Для каждого рейса проверяются дата, пункт сбора и направление вахты.');
  lines.push('В и ДП засчитываются в минимум четырёх выходных. Для перехода из дня в ночь нужен В, без ДП. Из ночи в день можно сразу.');
  lines.push('Сведения о работе на В или ДП требуют проверки техника. Отсутствие записи не подтверждает отдых.');
  $('audit').open=!r.options.length;
  const ul=node('ul','');for(const line of lines)ul.append(node('li',line));$('notes').append(ul);
  if (!r.options.length) {
    if ($('notice').hidden) info(!r.initial?'Баланс уже равен нулю. Изменения не нужны.':
      'В заданных пределах улучшить баланс не удалось. '+(lines[0]||'Проверьте рейсы и диапазон часов.'));
    return;
  }
  $('results').hidden=false;$('count').textContent=String(r.options.length);
  for (const q of r.options) {
    const b=node('button',''),row=node('span', '');
    row.append(node('span',kind(q)),node('b',hours(q.balance,true),color(q.balance)));
    b.append(row,node('small',(q.join?date(q.join)+' · ':'')+q.changes.length+' '+word(q.changes.length)));
    b.onclick=()=>showOption(s,q,b);$('options').append(b);
  }
  showOption(s,r.options[0],$('options').firstChild);
}

function calculate() {
  clear();
  let selected;
  try {
    const range=$('allow').checked?{min:+$('low').value,max:+$('high').value}:null;
    selected=scope();
    const s=fromR11(db,selected,{version,range,editFrom:$('start').value});
    render(s,compareOptions(s));
  } catch(e) { clear();info([explainReview(selected?.review),why(e)].filter(Boolean).join('\n')); }
}
$('settings').onsubmit=e=>{e.preventDefault();calculate()};
$('employee').onchange=()=>{clear();try{selectEmployee();choosePeriod()}catch(e){info(why(e))}};
$('year').onchange=$('period').onchange=choosePeriod;
for(const id of ['start','allow','low','high']) $(id).oninput=()=>{clear();toggleRange();info('Условия изменены. Нажмите «Рассчитать варианты».')};
$('open').onclick=()=>$('file').click();
$('reset').onclick=()=>{loadId++;selectData(example(),true)};
$('file').onchange=async()=>{
  const file=$('file').files[0];if(!file)return;
  const id=++loadId;$('file').value='';
  clear();
  try {
    const text=await file.text();
    if(id===loadId)selectData(readData(text),false);
  } catch(e) {
    if(id===loadId) {selectData(example(),true);clear();info((msg[e.message]||msg.FILE)+' Открыты учебные данные.');}
  }
};
selectData(example(),true);
