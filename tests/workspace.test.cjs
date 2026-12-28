// Run from the repository root with node --test tests/workspace.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const {randomUUID}=require('node:crypto');
function fixture(){
  const tables={},employee={id:'a',active:true,name:'Test Employee',hours:'08:00-16:00'};
  function sheet(rows){
    return {rows,getLastRow:()=>rows.length,appendRow:r=>rows.push(r),deleteRow:i=>rows.splice(i-1,1),
      getDataRange(){return this.getRange(1,1,rows.length,3);},
      getRange(r,c,h=1,w=1){
        const values=()=>rows.slice(r-1,r-1+h).map(x=>x.slice(c-1,c-1+w));
        return {getValues:values,getDisplayValues:values,getFormula:()=>'',setNumberFormat(){return this;},setWrap(){return this;},
          setValue(v){return this.setValues([[v]]);},
          setValues(data){data.forEach((v,i)=>{rows[r-1+i]??=[];rows[r-1+i].splice(c-1,w,...v);});return this;}};
      }};
  }
  const ss={getSheetByName:n=>tables[n],insertSheet:n=>tables[n]=sheet([])};
  tables.Attendance=sheet([['Timestamp','Date','Guard','Name','Action','Time','Signature','ID']]);
  tables.Staff=sheet([['Name','Position','Working hours'],[employee.name,'Teacher',employee.hours]]);
  const api={Date,PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})},
    LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
    SpreadsheetApp:{flush(){}},Utilities:{getUuid:randomUUID,
      parseDate:s=>new Date(s.replace(' ','T')+'Z'),
      formatDate:(d,z,f)=>f==='yyyy-MM-dd'?d.toISOString().slice(0,10):d.toISOString().slice(11,19)}};
  vm.runInNewContext(fs.readFileSync('code.gs','utf8'),api);
  Object.assign(api,{employeesRaw:()=>[employee],employees:()=>[employee],getSpreadsheet:()=>ss,getSettings:()=>({lateTime:'08:35',earlyTime:'16:00'})});
  return {api,employee,tables};
}
test('weekly, dated, split and inherited shifts',()=>{
  const {api,employee}=fixture(),date='2024-06-03';
  const base={date,id:'a',scope:'weekly',version:'',mode:'work',shifts:[['08:00','12:00'],['13:00','16:00']]};
  const get=()=>api.shiftOn(employee,date,api.shiftMap());
  assert.throws(()=>api.changeShift({...base,shifts:[['10:00','08:00']]}));
  api.changeShift(base);assert.equal(get().origin,'Weekly');assert.throws(()=>api.changeShift(base));
  api.changeShift({...base,scope:'date',mode:'off'});assert.equal(get().hours,'Off');
  api.changeShift({...base,scope:'date',mode:'reset',version:api.shiftMap().get('a|date:'+date).version});
  assert.equal(get().hours,'08:00-12:00\n13:00-16:00');
  const punches=['08:05','11:30','13:00'].map((time,i)=>({name:employee.name,time,action:i===1?'Out':'In',row:i+2}));
  const row=api.monitorDay({date,punches,settings:{}},[get()],new Date('2024-06-03T17:00Z')).rows[0];
  assert(row.early&&row.late&&row.missingOut);
});
test('date and time corrections, stale edits, profile history and previous missed departures',()=>{
  const {api}=fixture(),date='2024-06-03';
  const entry=api.correctPunch({id:'a',action:'In',date,time:'08:02'}).punch;
  let report=api.opsReport({...api.getPunchesByDate('2024-06-04',true),settings:{}});
  assert.equal(report.previousMisses.length,1);assert.equal(report.trend.length,7);
  const updated=api.correctPunch({previous:entry,date,time:'08:00'}).punch;
  assert.throws(()=>api.correctPunch({previous:entry,date,time:'07:59'}));
  const exit=api.correctPunch({id:'a',action:'Out',date,time:'16:00'}).punch;
  const profile=api.employeeProfile('a',date);
  assert.equal(profile.days[2].minutes,480);assert.equal(profile.days[2].missing,false);
  api.correctPunch({previous:exit,date:'2024-06-04',time:'16:01'});
  api.correctPunch({previous:updated,date:'2024-06-04',time:'08:00'});
  assert.equal(api.employeeProfile('a',date).days[3].minutes,481);
  assert.throws(()=>api.correctPunch({id:'a',action:'In',date:'2024-02-31',time:'10:00'}));
});
test('imported Staff hours are editable, formula input rejected',()=>{
  const {api,employee,tables}=fixture();
  const v={id:'a',previous:employee.hours,hours:'09:00-15:30'};
  assert.throws(()=>api.editImportedHours({...v,hours:'=1'}));
  api.editImportedHours(v);assert.equal(tables.Staff.rows[1][2],v.hours);assert.throws(()=>api.editImportedHours(v));
});
test('bulk reporting separates active staff and reads the journal once',()=>{
  const {api,tables,employee}=fixture();
  api.employees=()=>[employee,{...employee,id:'b',name:'Second'},{...employee,id:'c',name:'Archived',active:false}];
  tables.Attendance.rows.push(['','2024-02-01','ADMIN',employee.name,'In','08:00:00',''],
    ['','2024-02-01','ADMIN',employee.name,'Out','15:30:00','']);
  let reads=0;
  const read=api.readAll;
  api.readAll=sheet=>{reads++;return read(sheet);};
  const {reports}=api.monthlyReports('2024-02-01');
  assert.equal(reads,1);
  assert.equal(reports.length,2);
  assert.equal(reports[0].days.length,29);
  assert.equal(reports[0].days[0].minutes,450);
  assert.equal(reports[0].days[0].early,true);
  assert.equal(reports[1].days[0].events.length,0);
});
