'use strict';
// Export just the calculation functions from a trusted AG-24.1 checkout.
// The offline page contains neither a controller nor the original application UI.
const {r11}=require('./r11-check.cjs');
const names=('cAdd cD cDays cISO cEach iso daysInMonth calRows calendarDay official2026Rows '+
  'employeeWeekHours employeeGenderCode employeeShiftHours employeeNormHour employeeNormRange '+
  'graphPeriod accPeriod accNorm revisionBoundsFor revisionCutDate revisionDeleteMarkerId '+
  'revisionCutMarker revisionUncutMarker deletedRevisionIds isMigrationRevision officialRevisionList '+
  'officialActiveRevision revisionDisplayNumber revisionCarryInfo revisionMetrics terminationDuringProbation '+
  'summaryDays sumPlan roundedBalance agOnLeave vacEvents vacReduction agNetHours activeRVD rvdKey '+
  'flightSeq resolvedSchedulePhase scheduleObjFor flightRole flightMassVerify checkIndividualFlights').split(' ');
function formulas(file) {
  const run=r11(file);
  if (!run("typeof agNetHours==='function' && typeof agShiftChecks==='function'"))
    throw Error('Для сборки нужен r11_original.html из АГ-24.1. См. README.');
  const definitions=names.map(n=>'const '+n+'='+run(n+'.toString()')+';').join('\n');
  return 'function core(data,agYear,agMonth){\n'+
    'const state={data},summaryDayLookup=null;let agCalendarCache=null,o26=null;\n'+
    definitions+'\nreturn {calRows,accPeriod,accNorm,sumPlan,employeeShiftHours,officialRevisionList,'+
    'revisionMetrics,activeRVD,rvdKey,flightSeq,scheduleObjFor,flightRole,checkIndividualFlights};\n}';
}
module.exports={formulas};
