'use strict';
const {readData,readScope}=require('./read-r11.cjs');
const {searchScope,prepare,checkSelected,search}=require('./automatic.cjs');
const {decode,length}=require('./rules.cjs');
const {checkSwitch}=require('./switch.cjs');
const {reasons}=require('./preview.cjs');
function mount(root,core,live) {
const $=id=>root.getElementById(id);
function valid() {
  if(!live || live.valid()) return true;
  clear();
  info(msg.STALE);
  return false;
}
const msg={
  ...reasons,FILE:'Выберите файл .lcbackup с базой R11 или исходный labor_control.json.',
  POINT_MISSING:'В карточке сотрудника не указан пункт сбора. Проверьте карточку.',
  POINT_HISTORY:'Не удалось однозначно определить прежний график по датам ДП и направлениям. Проверьте исходный график и согласованные полёты.',
  POINT_FLIGHTS:'Для пункта сбора из карточки нет подходящих согласованных рейсов. Проверьте циклы, направления и дату начала изменений.',
  POINT_ANCHOR:'До выбранной даты нет опорного рейса. Проверьте начало графика и дату перехода.',
  POINT_NO_NEXT:'До конца периода больше нет ДП для замены. Проверьте дату начала изменений.',
  PERSONAL_POINT:'Пункт сбора в личных рейсах отличается от карточки. Проверьте назначения сотрудника. Личные рейсы сохранены без изменений.',
  METRICS:'Часы графика расходятся с итогом R11. Проверьте редакцию и перенос.',
  REVISION:'Не удалось однозначно определить действующую редакцию.',
  INDIVIDUAL:'В этом году нужно минимум два личных рейса. Общий цикл вместо них не подставляется.',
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
  q.toPoint?(q.kind==='COMBINED'?'Новый пункт и часы':'Новый пункт сбора'):
  q.individual?(q.kind==='COMBINED'?'Личный рейс и часы':'Личный рейс'):
  q.kind==='COMBINED'?'Рейсы и часы':'Только рейсы';
const color=n=>n===0?'green':'amber';
const why=e=>msg[e.message]||'Данные не удалось проверить. Выберите другую копию или период.';
let db,version=0,loadId=0;

function info(text='') {
  $('notice').textContent=text;
  $('notice').hidden=!text;
}
function clear() {
  version++;
  $('switchPanel').hidden=true;
  $('switchPanel').open=false;
  $('switchForm').onsubmit=e=>e.preventDefault();
  $('switchResult').replaceChildren();
  $('output').hidden=true;
  $('results').hidden=true;
  for(const id of ['stats','options','changes','notes','summary','effect','title','description','residual']) $(id).replaceChildren();
  info();
}
function scope() {
  if(live) return readScope(db,core,live.tab,live.year,live.month);
  return readScope(db,core,$('employee').value,+$('year').value,+$('period').value);
}
function toggleRange() {
  $('low').disabled=$('high').disabled=!$('allow').checked;
}
function selectEmployee() {
  const who=db.employees.find(x=>String(x.tab_no)===$('employee').value);
  if (!who) throw Error('SCOPE');
  const years=Array.from(new Set(db.days.filter(d=>d.employee_id===who.id).map(d=>d.date.slice(0,4)))).sort();
  $('year').replaceChildren(...years.map(y=>new window.Option(y,y)));
  $('year').value=years.at(-1)||'';
  $('period').replaceChildren(...(who.is_quarter?[1,2,3,4].map(q=>new window.Option(q+' квартал',(q-1)*3+1)):[new window.Option('Год',1)]));
  $('period').disabled=!who.is_quarter;
}

function choosePeriod() {
  clear();
  $('params').open=false;
  $('start').value='';
  $('flightControls').hidden=true;
  $('moveIndividual').checked=false;
  $('newShift').value='auto';
  try {
    const selected=scope(),bounds=searchScope(db,selected);
    $('moveLabel').hidden=$('personalTip').hidden=!bounds.personal;
    $('flightControls').hidden=!!selected.e.is_quarter || !bounds.flights;
    $('start').min=bounds.exhausted?bounds.to:bounds.from;
    $('start').max=bounds.to;
    $('start').disabled=bounds.exhausted;
    $('allow').checked=!!bounds.range;
    $('low').value=bounds.range?.min??(bounds.flights?9:4);
    $('high').value=bounds.range?.max??(selected.e.is_quarter?10:bounds.flights?11:8);
    $('high').max=$('low').max=selected.e.is_quarter?10:11;
    toggleRange();
    calculate(selected);
  } catch(e) { info(why(e)); }
}
function selectData(data,demo) {
  clear();
  const tabs=new Set(data.days.map(d=>d.employee_id));
  const people=data.employees.filter(e=>tabs.has(e.id)).sort((a,b)=>String(a.tab_no).localeCompare(String(b.tab_no),'ru',{numeric:true}));
  if (!people.length) throw Error('GAPS');
  const samples=['Вахта и рейсы','Проверка РВД','Пятидневка','Личные рейсы и смены',
    'Год · переработка и 4 отпуска','Год · недоработка и 4 отпуска','Смена пункта · Сургут → Тюмень'];
  db=data;
  $('source').textContent=demo?'Учебные графики':'Локальная копия R11';
  $('reset').hidden=demo;
  $('employee').replaceChildren(...people.map(e=>new window.Option(String(e.tab_no)+' · '+(demo?samples[e.id-1]:e.full_name||'Сотрудник'),String(e.tab_no))));
  selectEmployee();choosePeriod();
}

function direction(s,q) {
  return s.route.flights.find(f=>f.date===q.leave)?.phase==='WORK'?'Заезд':'Выезд';
}
function showOption(s,q,button) {
  if(!valid()) return;
  if(s.version!==version) {clear();info(msg.STALE);return;}
  checkSelected(s,q);
  for(const b of $('options').children) {
    b.classList.toggle('active',b===button);
    b.setAttribute('aria-pressed',String(b===button));
  }
  $('title').textContent=kind(q);
  $('residual').className='number '+color(q.balance);
  $('residual').textContent='Баланс '+hours(q.balance,true);
  $('description').textContent=q.kind==='HOURS'?
    'Даты перелётов и вид графика сохраняются. Меняется только длительность смен.':
    q.toPoint?direction(s,q)+' · '+q.fromPoint+' '+date(q.leave)+' → '+q.toPoint+' '+date(q.join)+
      '. Далее действует график «'+q.schedule+'». Даты до '+date(q.editFrom)+' остаются без изменений.':
    q.individual?direction(s,q)+
      ' с '+date(q.leave)+' на '+date(q.join)+'. Рейс из графика «'+q.schedule+'», пункт сбора «'+s.route.point+
      '». Остальные рейсы сохраняются. Перенос нужно согласовать.':
    '«'+s.schedule+'» → «'+q.schedule+'». Для сотрудника первый перенос рейса с '+date(q.leave)+' на '+date(q.join)+'. Дальше действует выбранный цикл.';
  if(q.leave && direction(s,q)==='Выезд') {
    const k=s.route.flights.findIndex(f=>f.date===q.leave);
    const arrival=s.route.flights[k-1];
    if(arrival?.phase==='WORK' && (k===1 || s.route.flights[k-2]?.phase==='FREE'))
      $('description').textContent+=' Вахта с '+date(arrival.date)+' изменится с '+
        (length(arrival.date,q.leave)-1)+' до '+(length(arrival.date,q.join)-1)+' дн.';
  }
  const math=q.kind==='COMBINED'?'После смены рейсов '+hours(q.rotation.balance,true)+', после правки часов '+hours(q.balance,true)+'.':
    'Изменение плана '+hours(q.balance-q.initial,true)+'.';
  const outcome=q.balance===0?' Норма соблюдена.':q.toPoint && Math.abs(q.balance)>Math.abs(q.initial)?
    ' После смены пункта отклонение от нормы увеличится на '+hours(Math.abs(q.balance)-Math.abs(q.initial))+'.':q.balance*q.initial<0?
    ' Баланс переходит через ноль. Проверьте остаток.':' До нормы остаётся '+hours(Math.abs(q.balance))+'.';
  const agreement=q.kind==='FLIGHTS'?'':' Изменение часов требует согласования техника.';
  $('effect').textContent=math+outcome+agreement;
  const rows=$('changes');rows.replaceChildren();
  for(const c of q.changes) {
    const t=rows.insertRow();
    const label=q.toPoint && c.before==='ДП' && c.after==='ДП' && c.was===c.now?
      (c.now==='WORK'?'Заезд':'Выезд')+' · '+q.fromPoint+' → '+q.toPoint:
      c.before==='ДП'&&c.after==='ДП'?(c.now==='WORK'?'Выезд → заезд':'Заезд → выезд'):
      c.after==='ДП'?(c.now==='WORK'?'Заезд':'Выезд'):c.before==='ДП'?'Рейс перенесён':
      c.after==='В'?'Выходной':c.before==='В'?(c.after.startsWith('1/')?'Дневная смена':c.after.startsWith('2/')?'Ночная смена':'Рабочая смена'):'Длина смены';
    const delta=decode(c.after).hours-decode(c.before).hours;
    const point=q.toPoint && c.after==='ДП' && c.before!=='ДП'?' · '+q.toPoint:'';
    for(const text of [date(c.date),c.before,c.after,label+point,hours(delta,true)]) {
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

function switchPanel(s) {
  const dates=s.days.filter(d=>d.date>=s.editFrom && /^[12]\//.test(d.plan));
  if(!dates.length || s.review?.length) return;
  $('switchPanel').hidden=false;
  for(const id of ['switchFirst','switchLast']) {
    $(id).min=s.editFrom;$(id).max=s.to;
    $(id).value=dates[0].date;
  }
  $('switchMode').value=dates[0].plan[0]==='1'?'2':'1';
  $('switchForm').onsubmit=e=>{
    e.preventDefault();
    if(!valid()) return;
    if(s.version!==version) {clear();info(msg.STALE);return;}
    const res=checkSwitch(s,{first:$('switchFirst').value,last:$('switchLast').value,shift:$('switchMode').value});
    const out=$('switchResult');
    out.className=res.code?'warn':'good';
    if(res.code) {
      out.textContent=[msg[res.code]||res.code,res.first&&date(res.first)+
        (res.last && res.first!==res.last?' – '+date(res.last):'')].filter(Boolean).join(' · ');
      return;
    }
    out.textContent='Переход допустим по проверенным правилам. Баланс остаётся '+hours(res.balance,true)+'.\n'+
      res.changes.map(c=>date(c.date)+'   '+c.before+' → '+c.after).join('\n');
  };
}
$('switchForm').oninput=()=>$('switchResult').replaceChildren();
$('switchFirst').onchange=()=>{if($('switchFirst').value>$('switchLast').value) $('switchLast').value=$('switchFirst').value};
function render(s,r) {
  if(!s.transfer && !s.exhausted) switchPanel(s);
  $('output').hidden=false;
  const origin=s.transfer?'Пункт сбора в карточке — '+s.cardPoint+'. По прежнему графику — '+s.transfer.from:s.schedule||'Текущий график';
  const period=s.exhausted?'Период закрыт или заполнен фактом':
    (s.automatic?'Автоподбор ':'Поиск с ')+date(s.editFrom)+' – '+date(s.to);
  $('summary').textContent=[origin,period,s.route?.individual?'Личных рейсов за год — '+s.route.flights.length:'',
    s.carry?'Перенос '+hours(s.carry):'',s.fixedBefore?'До '+date(s.fixedBefore)+' сохранены исходные В':''].filter(Boolean).join(' · ');
  const best=r.options[0]?.balance ?? r.initial;
  for(const [label,n,sign] of [['Норма',r.norm],['План редакции',r.plan],['Сейчас',r.initial,true],
      [r.options.length?'Лучший остаток':'Без изменений',best,true]]) {
    const el=node('div','','card'+(n===0 && label==='Лучший остаток'?' best':''));
    el.append(node('small',label),node('strong',hours(n,sign),sign?color(n):''));$('stats').append(el);
  }
  const lines=[s.automatic
    ?'Поиск начинается с открытой части действующей редакции после последнего факта или закрытого дня. При отсутствии таких записей рассматривается весь период графика.'
    :'Начало поиска задано в настройках. Для сравнения по всему открытому периоду верните автоподбор.'];
  for(const code of r.local.issues) {
    if (code==='ACTUAL_REVIEW' && s.review?.length) {
      info([$('notice').textContent,explainReview(s.review)].filter(Boolean).join('\n'));
      continue;
    }
    const details=r.local.details.filter(p=>p.code===code).map(p=>date(p.first)+(p.last!==p.first?' – '+date(p.last):''));
    const line=(msg[code]||code)+(details.length?' · '+details.slice(0,5).join(', ')+(details.length>5?'…':''):'');
    if(code==='NO_CAPACITY' && !$('allow').checked) lines.push('Подбор часов отключён. В настройках можно сравнить варианты с изменением часов.');
    else if(code==='NO_CAPACITY' || code==='STEP') lines.push(line);
    else info([$('notice').textContent,line].filter(Boolean).join('\n'));
  }
  if (!s.automatic && r.local.issues.includes('COVERAGE') && s.route?.flights[0]?.date>s.editFrom)
    lines.push('Проверьте начало графика. Если до первого рейса стоят только В, укажите дату изменений с '+date(s.route.flights[0].date)+' или позднее.');
  if (r.local.reason) lines.push(msg[r.local.reason]);
  if(r.local.initial && r.local.capacity>0) lines.push('Допустимое изменение часов в исходных сменах до '+hours(r.local.capacity)+'.');
  if (s.route && r.examined) lines.push((s.route.individual?'Проверено переносов личного рейса — ':'Проверено переходов на другие графики — ')+r.examined+'.');
  for(const [code,{count,date:d,last}] of Object.entries(r.rejected))
    lines.push((msg[code]||code)+(d?' · '+date(d):'')+
      (last?' – '+date(last)+' ('+length(d,last)+' дн.)':'')+(count>1?' · вариантов '+count:''));
  for(const [code,n] of Object.entries(r.local.excluded)) lines.push((msg[code]||code)+' · '+n);
  if (s.transfer) lines.push(s.automatic?
    'Проверены возможные даты перехода на пункт из карточки. Каждый вариант сохраняет предыдущие рейсы. Показаны и варианты без улучшения баланса.':
    'Проверена первая ДП с указанной даты. Показаны и варианты без улучшения баланса.');
  else if (s.route?.individual) lines.push('Проверены даты личных рейсов, пункт сбора и чередование заездов и выездов. Первый рейс закреплён. Остальные можно сравнивать по одному.');
  else if (s.route) lines.push('Допускается один переход на другой график. Для каждого рейса проверяются дата, пункт сбора и направление вахты.');
  lines.push('В и ДП засчитываются в минимум четырёх выходных. Для перехода из дня в ночь нужен В, без ДП. Из ночи в день можно сразу.');
  lines.push('Сведения о работе на В или ДП требуют проверки техника. Отсутствие записи не подтверждает отдых.');
  $('audit').open=!r.options.length;
  const ul=node('ul','');for(const line of lines)ul.append(node('li',line));$('notes').append(ul);
  if (!r.options.length) {
    if ($('notice').hidden && s.exhausted) {
      info('В этом периоде не осталось дат для подбора после последнего факта или закрытого дня.');
    } else if ($('notice').hidden && s.transfer) {
      const reason=Object.keys(r.rejected)[0];
      info('Переход на пункт «'+s.cardPoint+'» не подобран. '+(msg[reason]||'Проверьте ограничения ниже.'));
    } else if ($('notice').hidden) info(!r.initial?'Баланс уже равен нулю. Изменения не нужны.':
      'В заданных пределах улучшить баланс не удалось. '+(r.rejected.PERSONAL_FIXED?'Личные рейсы закреплены. В настройках можно сравнить перенос одного рейса.':lines[1]||'Проверьте рейсы и диапазон часов.'));
    return;
  }
  $('results').hidden=false;$('count').textContent=String(r.options.length);
  for (const q of r.options) {
    const b=node('button',''),row=node('span', '');
    row.append(node('span',kind(q)),node('b',hours(q.balance,true),color(q.balance)));
    const transfer=q.join?direction(s,q)+' '+date(q.leave).slice(0,5)+' → '+date(q.join).slice(0,5)+' · ':'';
    b.append(row,node('small',transfer+q.changes.length+' '+word(q.changes.length)));
    b.onclick=()=>showOption(s,q,b);$('options').append(b);
  }
  const more=$('more'),options=$('options');
  more.hidden=r.options.length<=5;
  const expand=all=>{
    for(const [i,b] of Array.from(options.children).entries()) b.hidden=!all&&i>=5;
    more.textContent=all?'Свернуть список':'Все варианты ('+r.options.length+')';
    more.setAttribute('aria-expanded',String(all));
    if(!all && options.querySelector('.active[hidden]')) options.firstChild.click();
    options.scrollTop=0;
  };
  more.onclick=()=>expand(more.getAttribute('aria-expanded')!=='true');
  expand(false);
  showOption(s,r.options[0],options.firstChild);
}

function calculate(selected) {
  if(!valid()) return;
  clear();
  try {
    const range=$('allow').checked?{min:+$('low').value,max:+$('high').value}:null;
    selected=selected||scope();
    const s=prepare(db,selected,{version,range,editFrom:$('start').value,
      moveIndividual:$('moveIndividual').checked,newShift:$('newShift').value});
    render(s,search(s));
  } catch(e) { clear();info([explainReview(selected?.review),why(e)].filter(Boolean).join('\n')); }
}
$('settings').onsubmit=e=>{e.preventDefault();calculate()};
$('autoReset').onclick=()=>{if(valid()) choosePeriod()};
for(const id of ['start','allow','low','high','moveIndividual','newShift']) $(id).oninput=()=>{
  clear();toggleRange();info('Условия изменены. Нажмите «Пересчитать» или верните автоподбор.');
};
if(live) {
  db=live.data;
  choosePeriod();
  return;
}

const {example}=require('./demo.cjs');
$('employee').onchange=()=>{clear();try{selectEmployee();choosePeriod()}catch(e){info(why(e))}};
$('year').onchange=$('period').onchange=choosePeriod;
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
}
module.exports={mount};
