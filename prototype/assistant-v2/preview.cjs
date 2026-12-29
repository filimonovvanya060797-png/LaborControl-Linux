'use strict';
const {simulate}=require('./engine.cjs');
const {numeric}=require('./fixtures.cjs');

const reasons={
  SCOPE:'Проверьте табельный номер, редакцию и версию',
  PERIOD:'Проверьте границы периода, пропуски и повторы дат',
  PLAN:'Нет исходной смены или не распознан код',
  CARRY:'Проверьте основание переноса и контрольную дату',
  STALE:'График изменился. Повторите расчёт',
  CALENDAR:'Нет производственного календаря',
  OVERLAP:'Отсутствия пересекаются',
  BASIS:'Не указано основание отсутствия',
  FORMULA:'Правило перерасчёта для этого отсутствия требует проверки',
  HANDOVER:'Не удалось подтвердить переход между циклами',
  PROTECTED_DATE:'На изменяемых датах есть защищённые записи',
  NO_OTHER_TYPE:'Для этого пункта сбора нет другого привязанного вида графика',
  QUARTER_ROUTES:'В квартальном режиме доступен только подбор часов',
  PERSONAL_FIXED:'Личные рейсы закреплены. Для проверки других дат включите сравнение переноса одного рейса',
  PERSONAL_POINT:'Пункт сбора в личных рейсах не совпадает с карточкой сотрудника',
  PERSONAL_ORDER:'Проверьте направление, повторы дат и чередование заездов и выездов',
  PERSONAL_DATE:'Не удалось подтвердить дату личного рейса по согласованным полётам пункта сбора',
  NEED_SHIFT:'Нет подходящей смены для образца внутри вахты. Выберите дневные или ночные смены вручную',
  SWITCH_RANGE:'Проверьте начало и конец смен в пределах доступного периода',
  SWITCH_DP:'В выбранном отрезке есть ДП. Переход внутри вахты через перелёт недопустим',
  SWITCH_LABEL:'Выберите подряд идущие рабочие смены с обозначениями 1/ или 2/',
  SWITCH_SAME:'В выбранные дни уже стоит такая сменность',
  LABELLED:'Нужен выбор дневных и ночных смен техником',
  NO_GAIN:'Остаток не уменьшается',
  SHORT_BREAK:'На отдых не остаётся ни одного дня между рейсами',
  OTHER_POINT:'Другой пункт сбора',
  CYCLE:'Нет привязки к пункту сбора и циклу',
  FLIGHTS:'Нет согласованных рейсов этого цикла',
  FLIGHT_DATA:'Проверьте фазы и даты рейсов',
  COVERAGE:'Даты вне подтверждённого периода рейсов',
  UNVERIFIED_DP:'Для ДП не найден согласованный рейс',
  FLIGHT_PLAN:'Дата рейса расходится с графиком',
  FREE_WORK:'Рабочая смена в свободной фазе',
  ACTUAL_REVIEW:'На В или ДП есть работа по факту или РВД. Технику нужно проверить перерыв',
  DAY_NIGHT:'Между дневной и ночной сменами нужен выходной В',
  SHIFT_FLIGHT:'ДП означает день перелёта. Внутри одной вахты менять сменность через ДП нельзя, даже если рядом стоит В. Проверьте границы вахт',
  REST4:'В полном месяце меньше четырёх В и ДП',
  REST_UNKNOWN:'Под ОТ не виден исходный график. Число выходных требует проверки',
  QUARTER:'Проверьте часы смены и дни работы подряд в квартальном режиме',
  PHASE_DATES:'Проверьте границы вахты',
  SHORT_PHASE:'Вахта короче четырёх дней',
  TECHNICIAN:'Требуется подтверждение техника',
  TECHNICIAN_REASON:'Для вахты свыше 90 дней нужно разрешение техника с причиной',
  LIMITS:'Диапазон часов противоречит исходной смене',
  NO_CAPACITY:'Нет доступных смен с разрешённым запасом часов',
  CAPACITY:'Доступного изменения часов недостаточно',
  STEP:'Остаток меньше разрешённого шага',
  PAST:'Прошедшие или архивные дни',FACT:'Дни с фактом',CLOSED:'Закрытые дни',
  ABSENCE:'Отсутствия',PROTECTED:'Защищённые даты',REST:'Выходные и ДП',
  NO_LIMITS:'Нет разрешённого диапазона',AT_LIMIT:'Смена уже на пределе'
};
const date=d=>d.split('-').reverse().join('.');
const hours=n=>String(n).replace('.',',')+' ч';
function explain(r) {
  const lines=['Предпросмотр. График не изменён.'];
  if (r.initial!=null) lines.push('Исходный баланс '+hours(r.initial));
  for (const key of r.issues) {
    const dates=r.details.filter(d=>d.code===key)
      .map(d=>date(d.first)+(d.first===d.last?'':' – '+date(d.last)));
    lines.push([reasons[key]||key,...dates].join(' · '));
  }
  if (r.reason) lines.push(reasons[r.reason]);
  if (r.residual!=null) lines.push('Остаток '+hours(r.residual));
  for (const p of r.options) {
    const title=p.method==='DISTRIBUTE'?'Распределить часы':'Минимум правок';
    lines.push('',title+' · изменённых дней '+p.changes.length);
    for(const c of p.changes) lines.push(date(c.date)+'  '+c.before+' → '+c.after);
  }
  for(const [key,n] of Object.entries(r.excluded)) lines.push(reasons[key]+' · '+n);
  return lines.join('\n');
}
module.exports={explain,reasons};
if(require.main===module) {
  const balance=Number((process.argv[2]||'-33').replace(',','.'));
  if (!Number.isFinite(balance) || balance>330 || balance< -1000) throw Error('Проверьте баланс');
  console.log('Учебная модель. Шаг 0,1 ч. '+(balance>0?'30 смен по 11 ч. Минимум 1 ч.':'10 смен по 8 ч. Максимум 11 ч.'));
  console.log(explain(simulate(numeric(balance))));
}
