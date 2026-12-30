'use strict';
// Synthetic employees only. The test launcher seeds an empty, isolated profile.
const {example}=require('./demo.cjs');
function training(){
  const db=example();
  const labels=['Вахта и рейсы','СЗ РВД между перелётами','Пятидневка',
    'Личные рейсы и смены','Годовой график с переработкой','Годовой график с недоработкой',
    'Смена пункта сбора'];
  for(const e of db.employees) {
    e.full_name=labels[e.id-1];
    e.position='Учебный пример';
    e.gender=e.week_hours===36?'F':'M';
  }
  db.days.forEach((d,i)=>{d.id=i+1;});
  for(const key of ['journal','flight_routes','schedule_changes','graph_versions','manual_colors'])
    db[key]=[];
  return db;
}
if(require.main===module) process.stdout.write(JSON.stringify(training())+'\n');
module.exports={training};
