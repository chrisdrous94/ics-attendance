/**
 * ============================================================
 *  ICAN SCHOOL — STAFF ATTENDANCE BACKEND  (v4.0)
 *  Host index.html separately on GitHub Pages.
 * ============================================================
 *
 *  SETUP — do these 3 things:
 *
 *  1) SHEET_ID: paste your spreadsheet ID between the quotes.
 *     It is the long part of the sheet URL:
 *     https://docs.google.com/spreadsheets/d/ <THIS PART> /edit
 *     (If this script lives INSIDE the sheet via Extensions → Apps
 *     Script, you can leave it blank and it will still work.)
 *
 *  2) SHEET_NAME / STAFF_SHEET: must match the tab names at the bottom
 *     of the spreadsheet EXACTLY (capitals matter). SHEET_NAME is the
 *     punch-log tab; STAFF_SHEET is the roster tab (names in column A,
 *     one per row, section-header rows may be bold and are skipped).
 *
 *  3) Deploy: Deploy → New deployment → Web app
 *        Execute as:  Me
 *        Who has access:  Anyone        ← must be "Anyone"
 *     Copy the /exec URL to DEFAULT_SCRIPT_URL in index.html.
 *
 *  IMPORTANT — every time you edit this file you must publish a
 *  NEW VERSION:  Deploy → Manage deployments → ✏️ → Version:
 *  "New version" → Deploy.  Saving alone does NOT update the URL.
 *
 *  Test in a browser tab:   <your /exec URL>?action=debug
 * ============================================================
 */

var SHEET_ID = ''; // Bound spreadsheet, or enter ID here
var SHEET_NAME  = 'Attendance';   // ← punch log tab name, exact match
var STAFF_SHEET = 'Staff';       // ← roster tab name, exact match (column A = names)
var ADMIN_PIN = PropertiesService.getScriptProperties().getProperty('ADMIN_PIN');

// Sheet columns:
// A Timestamp | B Date | C Guard | D Staff Name | E Action | F Time | G Signature

// ---------------------------------------------------------- sheet access
var executionSpreadsheet;
function getSpreadsheet() {
  if(executionSpreadsheet) return executionSpreadsheet;
  var ss = SHEET_ID
    ? SpreadsheetApp.openById(SHEET_ID)
    : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Spreadsheet not found — paste your SHEET_ID at the top of Code.gs');
  return executionSpreadsheet=ss;
}

function getSheet() {
  var ss = getSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) throw new Error('Tab "' + SHEET_NAME + '" not found — check SHEET_NAME in Code.gs');
  return sheet;
}

function getStaffSheet() {
  var ss = getSpreadsheet();
  var sheet = ss.getSheetByName(STAFF_SHEET);
  if (!sheet) throw new Error('Tab "' + STAFF_SHEET + '" not found — check STAFF_SHEET in Code.gs');
  return sheet;
}

// ---------------------------------------------------------- entry points
function doPost(e) {
  var out;
  try {
    var req    = JSON.parse(e.postData.contents);
    var fn     = req.function;
    var p      = req.parameters || [];

    switch (fn) {
      case 'getKioskData':    requireAdmin(p[0]); out = getKioskData();                       break;
      case 'syncPunches':     requireAdmin(p[1]); out = v7Mutation(function(){return appendPunches(p[0]);});                    break;
      case 'getPunchesByDate':requireAdmin(p[1]); out = getPunchesByDate(p[0]);               break;
      case 'tabletSettings':
        requireAdmin(p[0]);
        out=tabletSettings(p[1],p[2],p[3],p[4]);
        break;
      case 'stationCode': out = stationCode(p[0],p[1]); break;
      case 'beginScan': out=beginScan(p[0],p[1]); break;
      case 'quickLogin': out=quickLogin(p[0],p[1]); break;
      
      case 'previewRegister': requireAdmin(p[0]); out=importRegister(undefined,p[1]); break;
      case 'applyRegister': requireAdmin(p[0]); if(!p[1])throw Error('Preview required'); out=importRegister(p[1],p[2]); break;
      case 'listEmployees': requireAdmin(p[0]); out=staffDirectory(); break;
      case 'previewDeleteEmployee': requireAdmin(p[0]); out=removeEmployee(p[1]); break;
      case 'deleteEmployee': requireAdmin(p[0]); if(!p[2])throw Error('Confirmation required'); out=removeEmployee(p[1],p[2]); break;
      case 'saveEmployee': requireAdmin(p[0]); out=saveEmployee(p[1]); break;
      case 'issuePins': requireAdmin(p[0]); out=issuePins(p[1],p[2]); break;
      case 'employeeLogout': out = employeeLogout(p[0]); break;
      case 'employeeStatus': out = employeeStatus(p[0],p[1]); break;
      case 'schoolSite':
        requireAdmin(p[0]);
        out={ok:true,site:schoolSite(p[1])};
        break;
      case 'employeePunch': out = employeePunch(p[0],p[1],p[2],p[3],p[4]); break;
      case 'verifyPin':       out = { ok: adminOK(p[0]) };           break;
      case 'monthlyReports': requireAdmin(p[0]); out=monthlyReports(p[1]); break;
      case 'employeeProfile': requireAdmin(p[0]); out=employeeProfile(p[1],p[2]); break;
      case 'changeShift': requireAdmin(p[0]); out=changeShift(p[1]); break;
      case 'editImportedHours': requireAdmin(p[0]); out=editImportedHours(p[1]); break;
      case 'correctPunch': requireAdmin(p[0]); out=v7Mutation(function(){return correctPunch(p[1]);}); break;
      case 'removePunch': requireAdmin(p[0]); out=v7Mutation(function(){return deletePunch(p[0],checkedPunch(p[1]).row);}); break;
      case 'getDashboard':    out = getDashboard(p[0], p[1], p[2]);             break;
      case 'updatePunchTime': requireAdmin(p[0]); out = v7Mutation(function(){return updatePunchTime(p[0], p[1], p[2]);});    break;
      case 'deletePunch':     requireAdmin(p[0]); out = v7Mutation(function(){return deletePunch(p[0], p[1]);});              break;
      case 'saveSettings':    out = saveSettings(p[0], p[1]);             break;
      default:                out = { ok: false, error: 'Unknown function: ' + fn };
    }
  } catch (err) {
    out = { ok: false, error: String(err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) || '';
  try {
    if (action === 'debug') return jsonOut({ok:true});
    // Serve the frontend separately. HTML Service would expose server functions via google.script.run.
    return jsonOut({ok:false,error:'Use the attendance site.'});
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ---------------------------------------------------------- settings
var DEFAULT_SETTINGS = {
  lateTime:  '08:35',   // an "In" after this counts as late
  earlyTime: '16:00',   // an "Out" before this counts as early leave
  kioskTitle: 'ICAN Attendance',
  kioskSubtitle: 'Tap your name to sign in or out'
};

function getSettings() {
  var raw = PropertiesService.getScriptProperties().getProperty('ICAN_SETTINGS');
  var stored = raw ? JSON.parse(raw) : {};
  var merged = {};
  for (var k in DEFAULT_SETTINGS) merged[k] = stored[k] || DEFAULT_SETTINGS[k];
  return merged;
}

function saveSettings(pin, settings) {
  if (!adminOK(pin)) return { ok: false, error: 'Invalid PIN' };
  var clean = {};
  for (var k in DEFAULT_SETTINGS) {
    if (settings && settings[k] != null && settings[k] !== '') clean[k] = String(settings[k]);
  }
  PropertiesService.getScriptProperties().setProperty('ICAN_SETTINGS', JSON.stringify(clean));
  return { ok: true, settings: getSettings() };
}

// ---------------------------------------------------------- kiosk data
// Reads names from column A of the STAFF_SHEET roster tab, skipping the
// header row, blank rows, and bold section-header rows (e.g. "Administration").
function legacyKioskData() {
  var sheet = getStaffSheet();
  var last  = sheet.getLastRow();
  var staff = [];
  if (last >= 2) {
    var range   = sheet.getRange(2, 1, last - 1, 1);
    var values  = range.getValues();
    var weights = range.getFontWeights();
    var seen = {};
    for (var i = 0; i < values.length; i++) {
      var name = String(values[i][0] || '').trim();
      if (!name || weights[i][0] === 'bold') continue;
      if (!seen[name]) { seen[name] = true; staff.push(name); }
    }
    staff.sort(function (a, b) { return a.localeCompare(b); });
  }
  return { ok: true, staff: staff, settings: getSettings() };
}

// ---------------------------------------------------------- write punches
function syncPunches(punches) {
  var lock=LockService.getScriptLock(); lock.waitLock(20000);
  try { return appendPunches(punches); } finally { lock.releaseLock(); }
}
function appendPunches(punches) {
  if (!Array.isArray(punches) || punches.length>500) throw Error('Invalid batch');
  var sheet=getSheet(), last=sheet.getLastRow();
  var ids=new Set(last>1?sheet.getRange(2,8,last-1,1).getValues().flat().map(String):[]);
  var roster=new Set(getKioskData().staff), rows=[];
  punches.forEach(function(p){
    if (!p.id || !/^[a-zA-Z0-9-]{16,100}$/.test(p.id) || !roster.has(p.name) || !['In','Out'].includes(p.action) || !Number.isFinite(p.timestamp)) throw Error('Invalid attendance record');
    if(ids.has(p.id)) return; ids.add(p.id);
    var d=new Date(p.timestamp);
    rows.push([d, dateKey(d), p.guard==='QR'?'QR':'MANUAL',p.name,p.action,timeKey(d),'',p.id]);
  });
  if(rows.length) sheet.getRange(last+1,1,rows.length,8).setValues(rows);
  return {ok:true,added:rows.length};
}

// ---------------------------------------------------------- read punches
function readAll(sheet) {
  var last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, 7).getValues();
}

function getPunchesByDate(dateStr,history) {
  var sheet  = getSheet();
  var target = normDate(dateStr) || dateKey(new Date());
  var out = [];
  var week=new Map();
  if(history){
    var end=validSchoolDate(target);
    for(var i=6;i>=0;i--)week.set(new Date(end.getTime()-i*86400000).toISOString().slice(0,10),[]);
  }
  readAll(sheet).forEach(function (row, i) {
    var name = String(row[3] || '').trim();
    if (!name) return;
    var date=normDate(row[1]);
    if(date!==target&&!week.has(date))return;
    var event=punchFromRow(row,i+2);
    if(date===target)out.push(event);
    if(week.has(date))week.get(date).push(event);
  });
  var result={ok:true,date:target,punches:out,asOf:Date.now()};
  if(history)result.week=week;
  return result;
}

// Evaluate the current Staff sheet against a selected school day, without changing punches.
// Roster overrides are separate from imported hours. Date overrides precede weekly rules.
function validSchoolDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d\d-\d\d$/.test(value))throw Error('Choose a date.');
  var d=new Date(value+'T12:00:00Z');
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==value)throw Error('Invalid date.');
  return d;
}
function shiftMap(){
  var sheet=getSpreadsheet().getSheetByName('ShiftOverrides'),map=new Map();
  if(sheet&&sheet.getLastRow()>1)sheet.getRange(2,1,sheet.getLastRow()-1,4).getValues().forEach((r,i)=>{
    if(r[0])map.set(r[0]+'|'+r[1],{row:i+2,hours:String(r[2]),version:String(r[3])});
  });
  return map;
}
function shiftOn(person,date,map){
  var prefix=person.id+'|',day=validSchoolDate(date).getUTCDay();
  var once=map.get(prefix+'date:'+date),weekly=map.get(prefix+'day:'+day);
  var rule=once||weekly;
  return Object.assign({},person,{hours:rule?rule.hours:person.hours,override:!!rule,
    origin:once?'Date':weekly?'Weekly':'Register'});
}
function validClock(t){return typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t);}
function changeShift(v){
  var day=validSchoolDate(v.date).getUTCDay();
  if(!['weekly','date'].includes(v.scope))throw Error('Choose a shift type.');
  var lock=LockService.getScriptLock();lock.waitLock(15000);
  try{
    if(!employeesRaw().some(e=>e.id===v.id))throw Error('Employee no longer available.');
    var key=v.scope==='date'?'date:'+v.date:'day:'+day;
    var old=shiftMap().get(v.id+'|'+key);
    if((old?old.version:'')!==v.version)throw Error('Schedule changed. Reopen this profile.');
    var ss=getSpreadsheet(),sh=ss.getSheetByName('ShiftOverrides');
    if(v.mode==='reset'){
      if(old)sh.deleteRow(old.row);
    }else{
      var hours='Off';
      if(v.mode!=='off'){
        if(v.mode!=='work'||!Array.isArray(v.shifts)||!v.shifts.length||v.shifts.length>4)throw Error('Choose one to four shifts.');
        var last='';
        hours=v.shifts.map(pair=>{
          if(!Array.isArray(pair)||!validClock(pair[0])||!validClock(pair[1])||pair[1]<=pair[0]||pair[0]<last)
            throw Error('Enter same-day shifts in time order without overlap.');
          last=pair[1];return pair.join('-');
        }).join('\n');
      }
      if(!sh){sh=ss.insertSheet('ShiftOverrides');sh.appendRow(['Employee ID','Rule','Hours','Revision']);}
      sh.getRange(old?old.row:sh.getLastRow()+1,1,1,4).setValues([[v.id,key,hours,Utilities.getUuid()]]);
    }
    SpreadsheetApp.flush();return {ok:true};
  }finally{lock.releaseLock();}
}
function pairedMinutes(events){
  var inAt=null,total=0;
  events.forEach(p=>{
    var m=Number(p.time.slice(0,2))*60+Number(p.time.slice(3,5));
    if(p.action==='In')inAt=m;
    else if(p.action==='Out'&&inAt!==null){total+=Math.max(0,m-inAt);inAt=null;}
  });
  return total;
}
function employeeProfile(id,date){
  validSchoolDate(date);
  var e=staffDirectory().staff.find(s=>s.id===id);
  if(!e)throw Error('Employee unavailable. Refresh the directory.');
  return buildMonth([e],date,true)[0];
}
function monthlyReports(date){
  validSchoolDate(date);
  var staff=staffDirectory().staff.filter(e=>e.active);
  return {ok:true,reports:buildMonth(staff,date,false)};
}
// Index the month's punches once for the whole print run.
function buildMonth(people,date,interactive){
  var month=date.slice(0,7),map=shiftMap(),settings=getSettings(),now=new Date();
  var today=dateKey(now),clock=timeKey(now).slice(0,5);
  var groups=new Map(people.map(e=>[e.name,new Map()]));
  readAll(getSheet()).forEach((r,i)=>{
    var group=groups.get(String(r[3]).trim());
    if(!group)return;
    var d=normDate(r[1]);
    if(!d||d.slice(0,7)!==month)return;
    if(!group.has(d))group.set(d,[]);
    group.get(d).push(punchFromRow(r,i+2));
  });
  var count=new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).getUTCDate();
  return people.map(e=>{
    var days=[],group=groups.get(e.name);
    for(var i=1;i<=count;i++){
      var d=month+'-'+pad(i),person=shiftOn(e,d,map);
      var punches=(group.get(d)||[]).sort((a,b)=>a.time.localeCompare(b.time)||a.row-b.row);
      var row=monitorDay({date:d,punches:punches,settings:settings,today:today,clock:clock},[person],now).rows[0];
      days.push({date:d,hours:row?row.hours:person.hours,origin:person.origin,minutes:pairedMinutes(punches),
        events:interactive?punches:punches.map(p=>({action:p.action,time:p.time})),
        notes:row?row.notes:[e.active?'Off':'Archived'],late:!!(row&&row.late),
        early:!!(row&&row.early),missing:!!(row&&row.missingOut)});
    }
    var rules={};
    if(interactive)map.forEach((value,k)=>{if(k.startsWith(e.id+'|'))rules[k.slice(e.id.length+1)]={hours:value.hours,version:value.version};});
    return {ok:true,employee:e,days:days,rules:rules};
  });
}
function editImportedHours(v){
  var lock=LockService.getScriptLock();lock.waitLock(15000);
  try{
    var e=employeesRaw().find(x=>x.id===v.id);
    if(!e)throw Error('Employee unavailable.');
    function key(n){return String(n).trim().replace(/\s+/g,' ').toLowerCase();}
    var text=String(v.hours||'').trim();
    if(!text||text.length>2000||/^[=+@-]/.test(text))throw Error('Enter working hours.');
    var sh=getStaffSheet(),data=sh.getDataRange().getDisplayValues();
    var matches=data.map((r,i)=>({r:r,i:i})).filter(x=>x.i&&key(x.r[0])===key(e.name));
    if(matches.length>1)throw Error('Duplicate Staff names. Check the register.');
    var old=matches[0];
    if((old&&old.r[2]||'')!==v.previous)throw Error('Hours changed. Reopen this profile.');
    if(old){
      var cell=sh.getRange(old.i+1,3);
      if(cell.getFormula())throw Error('Working hours are controlled by a formula.');
      cell.setNumberFormat('@').setValue(text).setWrap(true);
    }else sh.appendRow([e.name,'',text]);
    SpreadsheetApp.flush();return {ok:true};
  }finally{lock.releaseLock();}
}
function checkedPunch(expected){
  if(!expected||!Number.isInteger(expected.row)||expected.row<2||expected.row>getSheet().getLastRow())throw Error('Refresh the attendance log.');
  var p=punchFromRow(getSheet().getRange(expected.row,1,1,8).getValues()[0],expected.row);
  if(!p.name||['name','action','date','time','timestamp'].some(k=>p[k]!==expected[k]))throw Error('Punch changed. Refresh and retry.');
  return p;
}
function correctPunch(v){
  validSchoolDate(v.date);
  var now=new Date(),today=dateKey(now);
  if(!validClock(v.time)||v.date>today||(v.date===today&&v.time>timeKey(now).slice(0,5)))throw Error('Enter a valid time that is not in the future.');
  var old=v.previous?checkedPunch(v.previous):null;
  var name=old?old.name:(employeesRaw().find(e=>e.id===v.id)||{}).name;
  var action=old?old.action:v.action;
  if(!name||!['In','Out'].includes(action))throw Error('Choose an arrival or departure.');
  var sheet=getSheet(),events=getPunchesByDate(v.date).punches.filter(p=>p.name===name&&(!old||p.row!==old.row));
  if(events.some(p=>p.time.slice(0,5)===v.time&&p.action===action))throw Error('This punch is already recorded.');
  if(!old){
    events.sort((a,b)=>a.time.localeCompare(b.time)||a.row-b.row);
    var prior=events.filter(p=>p.time.slice(0,5)<=v.time).pop();
    var next=events.find(p=>p.time.slice(0,5)>v.time);
    if((prior&&prior.action===action)||(next&&next.action===action))throw Error('Check the existing punches. This would repeat the same action.');
  }
  var seconds=v.seconds&&/^\d\d$/.test(v.seconds)&&+v.seconds<60?v.seconds:'00';
  var time=v.time+':'+seconds;
  var stamp=Utilities.parseDate(v.date+' '+time,'Asia/Nicosia','yyyy-MM-dd HH:mm:ss');
  if(dateKey(stamp)!==v.date||timeKey(stamp)!==time)throw Error('That local time is invalid.');
  var row=old?old.row:sheet.getLastRow()+1;
  if(old){
    sheet.getRange(row,1,1,2).setValues([[stamp,v.date]]);
    sheet.getRange(row,6).setNumberFormat('@').setValue(time);
  }else sheet.appendRow([stamp,v.date,'ADMIN',name,action,time,'',Utilities.getUuid()]);
  SpreadsheetApp.flush();
  return {ok:true,punch:punchFromRow(sheet.getRange(row,1,1,8).getValues()[0],row)};
}
function opsReport(res){
  var people=staffDirectory().staff,map=shiftMap(),now=new Date();
  res.monitor=monitorDay(res,people.map(e=>shiftOn(e,res.date,map)),now);
  res.directory=people.filter(e=>e.active).map(e=>({id:e.id,name:e.name,department:e.department,position:e.position}));
  res.trend=[];res.previousMisses=[];
  res.week.forEach((punches,date)=>{
    var arrivals=new Set(punches.filter(p=>p.action==='In').map(p=>p.name));
    res.trend.push({date:date,count:arrivals.size});
    if(date>=res.date||date>=dateKey(now)||!arrivals.size)return;
    var prior=monitorDay({punches:punches,date:date,settings:res.settings},
      people.filter(e=>arrivals.has(e.name)).map(e=>shiftOn(e,date,map)),now);
    prior.rows.filter(r=>r.missingOut).forEach(r=>res.previousMisses.push({date:date,id:r.id,name:r.name}));
  });
  delete res.week;
  res.asOf=now.getTime();
  return res;
}

function scheduleFor(hours,day,settings){
  var raw=String(hours||'').trim();
  if(!raw) return {fallback:true,shifts:[[settings.lateTime,settings.earlyTime]]};
  var days=raw.match(/\(([a-z]{3}(?:,\s*[a-z]{3})*)\)$/i);
  if(days)raw=raw.slice(0,days.index).trim();
  var shifts=[], pattern=/\b([01]?\d|2[0-3])[:.]([0-5]\d)\s*[-\u2013\u2014]\s*([01]?\d|2[0-3])[:.]([0-5]\d)\b/g;
  var rest=raw.replace(pattern,function(_,h,m,H,M){
    var start=pad(h)+':'+m,end=pad(H)+':'+M;
    if(!shifts.some(s=>s[0]===start&&s[1]===end))shifts.push([start,end]);
    return ' ';
  });
  shifts.sort((a,b)=>a[0].localeCompare(b[0]));
  if(rest.trim()||!shifts.length||shifts.some((s,i)=>s[0]>=s[1]||(i&&shifts[i-1][1]>s[0])))
    return {review:true};
  var weekdays=['sun','mon','tue','wed','thu','fri','sat'];
  if(days){
    var allowed=days[1].toLowerCase().split(/,\s*/);
    if(allowed.some(d=>!weekdays.includes(d)))return {review:true};
    if(!allowed.includes(weekdays[day]))return {off:true};
  }else if(day===0||day===6)return {off:true};
  return {shifts:shifts};
}

function monitorDay(res,people,now){
  var day=new Date(res.date+'T12:00:00Z').getUTCDay(),today=res.today||dateKey(now);
  var clock=res.date<today?'24:00':res.date>today?'00:00':res.clock||timeKey(now).slice(0,5);
  var grouped=new Map(),rows=[],flags={},late=0,early=0,missing=0,review=0;
  function minutes(t){return Number(t.slice(0,2))*60+Number(t.slice(3,5));}
  function mark(p,label){flags[p.row]=label;}
  res.punches.forEach(p=>{
    if(!grouped.has(p.name))grouped.set(p.name,[]);
    grouped.get(p.name).push(p);
  });
  people.filter(e=>e.active).forEach(e=>{
    var punches=(grouped.get(e.name)||[]).slice().sort((a,b)=>a.time.localeCompare(b.time)||a.row-b.row);
    var plan=e.override&&e.hours==='Off'?{off:true}:scheduleFor(e.hours,e.override?1:day,res.settings);
    var result={id:e.id,department:e.department,origin:e.origin,name:e.name,hours:e.hours||'',notes:[],arrival:'',departure:''};
    var first=punches.find(p=>p.action==='In'),last=punches[punches.length-1];
    if(first)result.arrival=first.time.slice(0,5);
    if(last&&last.action==='Out')result.departure=last.time.slice(0,5);
    result.present=!!last&&last.action==='In';
    if(plan.off&&!punches.length)return;
    rows.push(result);
    if(plan.review||plan.off){
      review++;result.review=true;
      if(result.present&&res.date<today){result.missingOut=true;result.issue=true;missing++;result.notes.push('Missing out');}
      result.notes.push(plan.off?'Unscheduled punches':'Review shift options');
      return;
    }
    if(plan.fallback)result.hours='Default '+plan.shifts[0].join('\u2013');
    var wasLate=false,leftEarly=false,missed=false;
    plan.shifts.forEach(function(shift,i){
      var start=shift[0],end=shift[1],prefix=plan.shifts.length>1?start+' - ':'';
      var from=i?(minutes(plan.shifts[i-1][1])+minutes(start))/2:0;
      var to=i+1<plan.shifts.length?(minutes(end)+minutes(plan.shifts[i+1][0]))/2:1440;
      var list=punches.filter(p=>minutes(p.time)>=from&&minutes(p.time)<to);
      var entry=list.find(p=>p.action==='In'),exit=list[list.length-1];
      if(!entry){
        if(exit||(!plan.fallback&&clock>start)){result.notes.push(prefix+'Missing in');result.missingIn=true;missed=true;}
        else if(!plan.fallback)result.notes.push(prefix+'Not due');
        return;
      }
      var delay=minutes(entry.time)-minutes(start);
      if(delay>0){
        wasLate=true;
        mark(entry,'Late '+delay+' min');
        result.notes.push(prefix+flags[entry.row]);
      }
      if(exit.action==='In'){
        if(clock>=end){result.notes.push(prefix+'Missing out');missed=true;result.missingOut=true;}
        return;
      }
      var diff=minutes(exit.time)-minutes(end);
      if(diff<0&&clock>=end){
        leftEarly=true;
        mark(exit,'Early '+(-diff)+' min');
        result.notes.push(prefix+flags[exit.row]);
      }else if(diff<0)result.notes.push(prefix+'Out before end - pending');
      else if(diff>0)result.notes.push(prefix+diff+' min past end');
    });
    if(!result.missingOut&&punches.some((p,i)=>p.action==='In'&&punches[i+1]?.action==='In')){
      result.missingOut=true;missed=true;result.notes.push('Unpaired arrival');
    }
    if(wasLate)late++;
    if(leftEarly)early++;
    if(missed)missing++;
    result.late=wasLate;result.early=leftEarly;result.missing=missed;
    result.issue=wasLate||leftEarly||missed;
    if(!result.notes.length)result.notes.push(!last?'No punches':last.action==='In'?'On site':'On time');
  });
  rows.sort((a,b)=>Number(!!b.issue)-Number(!!a.issue)||a.name.localeCompare(b.name));
  return {rows:rows,flags:flags,late:late,early:early,missing:missing,review:review};
}

function getDashboard(pin, dateStr, monitor) {
  if (!adminOK(pin)) return { ok: false, error: 'Invalid PIN' };
  var res = getPunchesByDate(dateStr,monitor===true);
  res.settings = getSettings();
  res.staff = getKioskData().staff;
  if(monitor===true)opsReport(res);
  else {res.asOf=Date.now();res.directory=employees().filter(e=>e.active).map(e=>({id:e.id,name:e.name,department:e.department}));}
  res.site = schoolSite();
  return res;
}

function punchFromRow(row, rowNumber) {
  var ts = row[0];
  return {
    row: rowNumber,
    timestamp: (ts instanceof Date) ? ts.getTime() : null,
    date:   normDate(row[1]),
    guard:  String(row[2] || ''),
    name:   String(row[3] || '').trim(),
    action: String(row[4] || 'In'),
    time:   normTime(row[5])
  };
}

// ---------------------------------------------------------- edit / delete
function updatePunchTime(pin, rowNumber, newTime) {
  if (!adminOK(pin)) return { ok: false, error: 'Invalid PIN' };
  if (!/^\d{1,2}:\d{2}(:\d{2})?$/.test(String(newTime))) {
    return { ok: false, error: 'Time must look like 08:30' };
  }
  var sheet = getSheet();
  var r = Number(rowNumber);
  if (!r || r < 2 || r > sheet.getLastRow()) return { ok: false, error: 'Row not found' };
  var t = String(newTime).split(':');
  var hh = ('0' + t[0]).slice(-2), mm = t[1], ss = t[2] || '00';
  sheet.getRange(r, 6).setNumberFormat('@').setValue(hh + ':' + mm + ':' + ss);
  return { ok: true };
}

function deletePunch(pin, rowNumber) {
  if (!adminOK(pin)) return { ok: false, error: 'Invalid PIN' };
  var sheet = getSheet();
  var r = Number(rowNumber);
  if (!r || r < 2 || r > sheet.getLastRow()) return { ok: false, error: 'Row not found' };
  sheet.deleteRow(r);
  return { ok: true };
}

// ---------------------------------------------------------- date/time utils
// Accepts a Date object, "yyyy-MM-dd", or "dd/MM/yyyy" — returns "yyyy-MM-dd".
// Spreadsheet date cells repeat across staff. Format each distinct value once per execution.
var formattedDates=new Map();
function normDate(v) {
  if (v instanceof Date) {
    var ms=v.getTime();
    if(!formattedDates.has(ms))formattedDates.set(ms,dateKey(v));
    return formattedDates.get(ms);
  }
  var s = String(v || '').trim();
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return m[3] + '-' + pad(m[2]) + '-' + pad(m[1]);
  return s || null;
}

// Accepts a Date object or "H:mm[:ss]" text — returns "HH:mm:ss".
function normTime(v) {
  if (v instanceof Date) return timeKey(v);
  var s = String(v || '').trim();
  var m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (m) return pad(m[1]) + ':' + m[2] + ':' + (m[3] || '00');
  return s;
}

function dateKey(d) { return Utilities.formatDate(d,'Asia/Nicosia','yyyy-MM-dd'); }
function timeKey(d) { return Utilities.formatDate(d,'Asia/Nicosia','HH:mm:ss'); }
function pad(n) { return ('0' + n).slice(-2); }
// V5: run setupV5 from editor after setting ADMIN_PIN and QR_SECRET in Script Properties.
function adminOK(pin){ return !!ADMIN_PIN && typeof pin==='string' && pin===ADMIN_PIN; }
function requireAdmin(pin){ if(!adminOK(pin)) throw Error('Invalid PIN'); }
var executionSecret;
function secret(){ if(executionSecret)return executionSecret; var s=PropertiesService.getScriptProperties().getProperty('QR_SECRET'); if(!s || s.length<32) throw Error('Server not configured'); return executionSecret=s; }
function sign(s){ return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(s,secret())).replace(/=+$/,''); }
function setupV5(){
  secret(); if(!ADMIN_PIN || ADMIN_PIN.length<12) throw Error('Set a strong ADMIN_PIN (12+ characters)');
  var ss=getSpreadsheet(), sh=ss.getSheetByName('Credentials')||ss.insertSheet('Credentials');
  if(!sh.getLastRow()) sh.appendRow(['Staff name','Access code hash','Active']);
  if(getSheet().getRange(1,8).getValue() && getSheet().getRange(1,8).getValue()!=='Event ID') throw Error('Column H already in use');
  getSheet().getRange(1,8).setValue('Event ID');
}
// Editor only: enter a roster name, run issueEmployeeCode, distribute code privately.
function issueEmployeeCode(){
  var name='REPLACE WITH EXACT STAFF NAME';
  if(!getKioskData().staff.includes(name)) throw Error('Unknown staff name');
  var sh=getSpreadsheet().getSheetByName('Credentials'), code=Utilities.getUuid()+Utilities.getUuid();
  var rows=sh.getDataRange().getValues();
  for(var i=1;i<rows.length;i++) if(rows[i][0]===name) sh.getRange(i+1,3).setValue(false);
  sh.appendRow([name,sign('employee:'+code),true]); Logger.log(code);
}
// Keep the original display credential in slot 1 so existing reception tablets stay paired.
var tabletProperties=['RECEPTION_HASH','RECEPTION_HASH_2'];
function tabletSettings(key,action,slot,version){
  var lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try{
    var props=PropertiesService.getScriptProperties();
    var hashes=tabletProperties.map(p=>props.getProperty(p));
    var current=key?hashes.indexOf(sign('station:'+key))+1:0;
    var revision=sign('tablets:'+JSON.stringify(hashes));
    if(action==='list')return {ok:true,current:current,paired:hashes.map(Boolean),version:revision,
      seen:hashes.map(h=>h?Number(CacheService.getScriptCache().get('seen:'+h))||null:null)};
    if(version!==revision)throw Error('Tablet settings changed. Close and reopen QR tablets.');
    if(slot!==1&&slot!==2)throw Error('Select tablet 1 or 2.');
    var property=tabletProperties[slot-1];
    if(action==='disable'){
      props.deleteProperty(property);
      return {ok:true};
    }
    if(action!=='pair'||current)throw Error('Disable this browser before pairing it again.');
    var newKey=Utilities.getUuid()+Utilities.getUuid();
    props.setProperty(property,sign('station:'+newKey));
    return {ok:true,key:newKey};
  }finally{lock.releaseLock();}
}
function stationCode(key,station){
  if(station!=='reception'||typeof key!=='string'||!key)throw Error('Station disabled');
  var props=PropertiesService.getScriptProperties(),hash=sign('station:'+key);
  var slot=tabletProperties.findIndex(p=>props.getProperty(p)===hash)+1;
  if(!slot)throw Error('Station disabled');
  try{CacheService.getScriptCache().put('seen:'+hash,String(Date.now()),21600);}catch(e){/* Health reporting must not stop QR rotation. */}
  var now=Date.now(),expires=now+30000,payload=(slot===1?'reception':'reception2')+'.'+expires;
  return {ok:true,slot:slot,token:payload+'.'+sign(payload),expires:expires,now:now};
}
function checkQR(token){
  var a=String(token||'').split('.'), exp=Number(a[1]);
  if(a.length!==3||!['reception','reception2'].includes(a[0])||!Number.isFinite(exp)||exp+15000<=Date.now()||exp>Date.now()+30000||sign(a[0]+'.'+a[1])!==a[2]) throw Error('QR expired or invalid. Scan again.');
}

function empSheet(){var s=getSpreadsheet().getSheetByName('EmployeesV52');if(!s)throw Error('Run setupV52');return s;}
function employeesRaw(){return empSheet().getDataRange().getValues().slice(1).map((r,i)=>({row:i+2,id:String(r[0]),name:String(r[1]),department:String(r[2]),active:r[3]===true,hash:String(r[4]),version:String(r[5]),fails:Number(r[6])||0,until:Number(r[7])||0}));}
function setupV52(){setupV5();var ss=getSpreadsheet(),sh=ss.getSheetByName('EmployeesV52')||ss.insertSheet('EmployeesV52');if(!sh.getLastRow()){sh.appendRow(['ID','Name','Department','Active','PIN hash','Credential version','Failures','Locked until']);legacyKioskData().staff.forEach(n=>sh.appendRow([Utilities.getUuid(),n,'',true,'',Utilities.getUuid(),0,0]));}var se=ss.getSheetByName('PinSessions')||ss.insertSheet('PinSessions');if(!se.getLastRow())se.appendRow(['Hash','Employee ID','Version','Expires']);}
function getKioskData(){return {ok:true,staff:employees().filter(x=>x.active).map(x=>x.name).sort(),settings:getSettings()};}
function saveEmployee(v){var lock=LockService.getScriptLock();lock.waitLock(20000);try{var all=employeesRaw(),old=all.find(x=>x.id===v.id),name=String(v.name||'').trim(),dept=String(v.department||'').trim(),pin=String(v.pin||'');if(v.id&&!old)throw Error('Employee not found');if(!name||name.length>120||dept.length>120||/^[=+@-]/.test(name)||/^[=+@-]/.test(dept))throw Error('Invalid name or department');if(all.some(x=>x.id!==v.id&&x.name.toLowerCase()===name.toLowerCase()))throw Error('Name already exists');if(pin&&!/^\d{4}$/.test(pin))throw Error('Enter exactly four digits');if(pin&&all.some(x=>x.id!==v.id&&x.hash===sign('pin:'+x.id+':'+pin)))throw Error('PIN already assigned. Choose another.');var id=old?old.id:Utilities.getUuid(),hash=pin?sign('pin:'+id+':'+pin):old?old.hash:'',version=(!old||pin)?Utilities.getUuid():(!v.active||v.revoke)?renewVersion(old.version):old.version;var sh=empSheet();v7Dirty();CacheService.getScriptCache().remove("v7-roster");if(old&&old.name!==name){var a=getSheet(),last=a.getLastRow();if(last>1){var range=a.getRange(2,4,last-1,1),vals=range.getValues();vals.forEach(r=>{if(r[0]===old.name)r[0]=name;});range.setValues(vals);}}var row=[id,name,dept,v.active===true,hash,version,pin?0:old?old.fails:0,pin?0:old?old.until:0];if(old)sh.getRange(old.row,1,1,8).setValues([row]);else sh.appendRow(row);SpreadsheetApp.flush();v7Rebuild();return {ok:true};}finally{lock.releaseLock();}}
function pinLogin(id,pin,qr){checkQR(qr);var lock=LockService.getScriptLock();lock.waitLock(20000);try{var e=employees().find(x=>x.id===id&&x.active&&x.hash);if(!e)throw Error('Invalid employee or PIN');if(e.until>Date.now())throw Error('Too many attempts. Try again in 15 minutes.');if(!/^\d{4}$/.test(String(pin))||sign('pin:'+id+':'+pin)!==e.hash){var n=e.until?1:e.fails+1;empSheet().getRange(e.row,7,1,2).setValues([[n,n>=5?Date.now()+900000:0]]);throw Error('Invalid employee or PIN');}empSheet().getRange(e.row,7,1,2).setValues([[0,0]]);var token=Utilities.getUuid()+Utilities.getUuid();getSpreadsheet().getSheetByName('PinSessions').appendRow([sign('session:'+token),id,e.version,Date.now()+7*86400000]);return {ok:true,session:token};}finally{lock.releaseLock();}}
function employeeName(token){
 if(typeof token!=='string'||!token||token.length>150)throw Error('Session expired');
 var key='v7s:'+sign('session:'+token),cache=CacheService.getScriptCache(),raw=cache.get(key),r;
 if(raw){r=JSON.parse(raw);}else{var sh=getSpreadsheet().getSheetByName('PinSessions'),last=sh.getLastRow();var cell=last>1?sh.getRange(2,1,last-1,1).createTextFinder(sign('session:'+token)).matchEntireCell(true).findNext():null;if(!cell)throw Error('Session expired');r=sh.getRange(cell.getRow(),1,1,4).getValues()[0];cache.put(key,JSON.stringify(r),600);}
 if(Number(r[3])<=Date.now())throw Error('Session expired');
 var e=employees().find(x=>x.id===r[1]&&x.active&&x.version===r[2]);if(!e)throw Error('Session revoked');return e.name;
}
function employeeLogout(token){var l=LockService.getScriptLock();l.waitLock(20000);try{CacheService.getScriptCache().remove("v7s:"+sign("session:"+token));var sh=getSpreadsheet().getSheetByName('PinSessions'),rows=sh.getDataRange().getValues();for(var i=rows.length-1;i>0;i--)if(rows[i][0]===sign('session:'+token))sh.deleteRow(i+1);return {ok:true};}finally{l.releaseLock();}}
// One batched read, no conversion of unrelated employees' timestamps.
function attendanceSnapshot(sheet,name,useId){
 var last=sheet.getLastRow(), rows=last>1?sheet.getRange(2,1,last-1,8).getValues():[], today=dateKey(new Date()), state='Out', latest='', prior=null;
 for(var i=rows.length-1;i>=0;i--){var r=rows[i];if(useId&&r[7]===useId)prior=r;
 if(String(r[3]).trim()!==name||normDate(r[1])!==today)continue;
 var t=normTime(r[5]);if(t>latest){latest=t;state=r[4];}}
 return {state:state,prior:prior};
}
function lastState(name){return v7State(name).state;}
// A short signed scan grant is independent of the rotating display.
function beginScan(qr,session){
 // A fresh scan only signs a grant. No shared session or attendance state is read.
 if(!session)return beginScanLocked(qr,session);
 var l=LockService.getScriptLock();l.waitLock(20000);try{return beginScanLocked(qr,session);}finally{l.releaseLock();}}
function beginScanLocked(qr,session){
 checkQR(qr); var exp=Date.now()+60000, payload='scan.'+exp+'.'+Utilities.getUuid();
 var result={ok:true,grant:payload+'.'+sign(payload),expires:exp};
 if(session){try{var name=employeeName(session);result.name=name;result.state=lastState(name);}catch(e){if(!/Session expired|Session revoked/.test(String(e)))throw e;}}
 return result;
}
function checkGrant(grant){var a=String(grant||'').split('.'),exp=Number(a[1]);if(a.length!==4||a[0]!=='scan'||!Number.isFinite(exp)||exp<=Date.now()||exp>Date.now()+60000||sign(a.slice(0,3).join('.'))!==a[3])throw Error('Attendance window expired. Scan a new QR code.');}
function employeeStatus(session,grant){var l=LockService.getScriptLock();l.waitLock(20000);try{checkGrant(grant);var name=employeeName(session);return {ok:true,name:name,state:lastState(name)};}finally{l.releaseLock();}}
function validPoint(p){
  return p && Number.isFinite(p.lat) && Math.abs(p.lat)<=90 &&
    Number.isFinite(p.lng) && Math.abs(p.lng)<=180;
}
function schoolSite(p){
  var props=PropertiesService.getScriptProperties();
  if(p===undefined)return JSON.parse(props.getProperty('SCHOOL_LOCATION')||'null');
  if(!validPoint(p)||!Number.isInteger(p.radius)||p.radius<25||p.radius>500)
    throw Error('Enter valid coordinates and a radius from 25 to 500 metres.');
  var site={lat:p.lat,lng:p.lng,radius:p.radius};
  props.setProperty('SCHOOL_LOCATION',JSON.stringify(site));
  return site;
}
function verifyLocation(p){
  var site=schoolSite();
  if(!site)throw Error('School location is not configured. Please contact reception.');
  if(!validPoint(p)||!Number.isFinite(p.accuracy)||p.accuracy<=0||p.accuracy>50)
    throw Error('A more accurate location is needed. Move near a window and retry.');
  var rad=Math.PI/180;
  var a=Math.sin((p.lat-site.lat)*rad/2)**2+
    Math.cos(site.lat*rad)*Math.cos(p.lat*rad)*Math.sin((p.lng-site.lng)*rad/2)**2;
  var metres=12742000*Math.asin(Math.sqrt(Math.min(1,a)));
  if(metres+p.accuracy>site.radius)
    throw Error('Location could not be confirmed inside the school area. Move closer to reception and retry.');
}
function employeePunch(session,grant,action,id,position){
 checkGrant(grant);if(!['In','Out'].includes(action)||!/^[a-zA-Z0-9-]{16,100}$/.test(id))throw Error('Invalid attendance request');
 var lock=LockService.getScriptLock();lock.waitLock(20000);
 try{checkGrant(grant);var name=employeeName(session),st=v7State(name),useId='scan-'+sign(grant+':'+name).replace(/_/g,'-'),old=st.recent.find(x=>x.id===useId);
 if(old){if(old.action!==action)throw Error('Scan a new QR code for another action.');return {ok:true,time:old.time,action:action};}
 verifyLocation(position);
 if(st.state===action)throw Error('Already clocked '+action.toLowerCase());
 var now=new Date(),time=timeKey(now),props=PropertiesService.getScriptProperties();v7Dirty();
 getSheet().appendRow([now,dateKey(now),'QR',name,action,time,'',useId]);SpreadsheetApp.flush();
 st.state=action;st.time=time;st.recent.push({id:useId,action:action,time:time,at:now.getTime()});
 var update={'V7_DIRTY':'0'};update[v7Key(name)]=JSON.stringify(st);props.setProperties(update);return {ok:true,time:time,action:action};
 }finally{lock.releaseLock();}
}
// Read roster details only for the authenticated directory, never during a punch.
// Read only the register's name, position and hours. Never accept a client-supplied sheet ID.
function registerPlan(source,current,accounts){
  function clean(s){return String(s||'').trim().replace(/\s+/g,' ');}
  function key(s){return clean(s).toLowerCase();}
  if(!source.length||key(source[0][0])!=='name'||!/^posi?tion( in the school)?$/.test(key(source[0][1]))||key(source[0][2])!=='working hours')
    throw Error('Check register headers in A2, B2 and D2.');
  if(!current.length||key(current[0][0])!=='name'||!/^posi?tion( in the school)?$/.test(key(current[0][1]))||key(current[0][2])!=='working hours')
    throw Error('Expected Name, Position and Working hours in Staff A1:C1.');
  var people=new Map(), existing=new Map(), accountNames=new Set(accounts.map(e=>key(e.name)));
  var changes=[],missing=[],unlinked=[],incomplete=[],unchanged=0;
  source.slice(1).forEach(function(row,i){
    var [name,position,hours]=row.map(clean);
    if(!position&&!hours)return; // Section headings and notes.
    if(!name||!position||!hours){
      incomplete.push('Row '+(i+3)+(name?' - '+name:''));
      if(name)people.set(key(name),null);
      return;
    }
    if([name,position,hours].some(v=>/^[=+@-]/.test(v)))throw Error('Check unexpected text on register row '+(i+3));
    var k=key(name);
    if(!people.has(k))people.set(k,{name:name,pairs:[]});
    var person=people.get(k);
    if(person&&!person.pairs.some(p=>p[0]===position&&p[1]===hours))person.pairs.push([position,hours]);
  });
  if(!Array.from(people.values()).some(Boolean))throw Error('No complete register rows found.');
  current.slice(1).forEach(function(row,i){
    var k=key(row[0]);
    if(!k||(!people.has(k)&&!row[1]&&!row[2]))return;
    if(existing.has(k))throw Error('Duplicate Staff name. Check rows '+existing.get(k).row+' and '+(i+2)+'.');
    existing.set(k,{row:i+2,values:row});
    if(!people.has(k))missing.push(row[0]);
  });
  accounts.forEach(e=>{
    if(e.active&&!people.has(key(e.name))&&!existing.has(key(e.name)))missing.push(e.name);
  });
  var next=current.length;
  people.forEach(function(person,k){
    if(!person)return;
    var old=existing.get(k), name=old?old.values[0]:person.name;
    var values=[name,person.pairs.map(p=>p[0]).join('\n'),person.pairs.map(p=>p[1]).join('\n')];
    if(!accountNames.has(k))unlinked.push(name);
    if(old&&old.values[1]===values[1]&&old.values[2]===values[2]){unchanged++;return;}
    changes.push({row:old?old.row:++next,before:old?old.values:null,after:values});
  });
  changes.sort((a,b)=>a.row-b.row);
  return {changes:changes,missing:missing,unlinked:unlinked,incomplete:incomplete,unchanged:unchanged};
}

function importRegister(token,manual){
  var lock=LockService.getScriptLock();
  lock.waitLock(20000);
  try{
    var input,tab;
    if(manual!==undefined){
      if(!Array.isArray(manual)||manual.length>5000||manual.some(row=>!Array.isArray(row)||row.length!==3||row.some(v=>typeof v!=='string'||v.length>2000)))
        throw Error('Invalid register. Use up to 4999 staff rows.');
      input=manual;
      tab='Manual import';
    }else{
    var source=SpreadsheetApp.openById('12pn2ZvhKDvcavT-ngo5Mc_q_t7GhuyYrgncPzbtlW6M')
      .getSheets().find(s=>s.getSheetId()===0);
    if(!source||source.getLastRow()<3)throw Error('School Staff Register tab unavailable.');
    var count=source.getLastRow()-1;
    var names=source.getRange(2,1,count,2).getDisplayValues();
    var hours=source.getRange(2,4,count,1).getDisplayValues();
    input=names.map((r,i)=>r.concat(hours[i]));
    tab=source.getName();
    }
    var staff=getStaffSheet(),range=staff.getRange(1,1,Math.max(1,staff.getLastRow()),3);
    var values=range.getDisplayValues(), formulas=range.getFormulas();
    var plan=registerPlan(input,values,employeesRaw());
    plan.tab=tab;
    if(plan.changes.some(c=>c.before&&formulas[c.row-1].slice(1).some(Boolean)))
      throw Error('An affected Staff position or hours cell contains a formula. Review it before importing.');
    var version=sign('register:'+JSON.stringify([plan,values,input]));
    if(token===undefined)return {ok:true,plan:plan,version:version};
    if(!token||token!==version)throw Error('The register or roster changed. Preview the import again.');
    // Batch adjacent changes. Leave headings, unrelated cells and existing name spellings alone.
    var blocks=[];
    plan.changes.forEach(c=>{
      var col=c.before?2:1, block=blocks[blocks.length-1];
      if(!block||block.col!==col||block.row+block.rows.length!==c.row){
        block={row:c.row,col:col,rows:[]};blocks.push(block);
      }
      block.rows.push(c.after.slice(col-1));
    });
    var required=values.length+plan.changes.filter(c=>!c.before).length;
    if(required>staff.getMaxRows())staff.insertRowsAfter(staff.getMaxRows(),required-staff.getMaxRows());
    blocks.forEach(b=>{
      staff.getRange(b.row,b.col,b.rows.length,4-b.col).setValues(b.rows).setWrap(true);
      staff.autoResizeRows(b.row,b.rows.length);
    });
    SpreadsheetApp.flush();
    return {ok:true,count:plan.changes.length};
  }finally{lock.releaseLock();}
}

function staffDirectory(){
  var sheet=getStaffSheet(), last=sheet.getLastRow(), profiles=new Map();
  function key(name){return String(name).trim().replace(/\s+/g,' ').toLowerCase();}
  if(last>1)sheet.getRange(2,1,last-1,3).getDisplayValues().forEach(function(row){
    var name=row[0].trim();
    if(name&&(row[1]||row[2]))profiles.set(key(name),{name:name,position:row[1],hours:row[2]});
  });
  var staff=employees().map(function(e){
    var k=key(e.name), p=profiles.get(k)||{};
    profiles.delete(k);
    return {id:e.id,name:e.name,department:e.department,active:e.active,hasPin:!!e.hash,
      position:p.position||'',hours:p.hours||'',printable:!!e.hash&&!!pinSeed(e.version)};
  });
  return {ok:true,staff:staff,unmatched:Array.from(profiles.values())};
}
// Preview and recheck under the same lock used for punches, edits and imports.
function removeEmployee(target,confirmation){
  if(!target||typeof target.name!=='string'||!target.name.trim()||typeof target.id!=='string')
    throw Error('Select an employee again.');
  var lock=LockService.getScriptLock();
  lock.waitLock(20000);
  try{
    function key(s){return String(s).trim().replace(/\s+/g,' ').toLowerCase();}
    var name=target.name, k=key(name), accounts=employeesRaw().filter(e=>key(e.name)===k);
    var employee=accounts[0];
    if(target.id ? accounts.length!==1||employee.id!==target.id||employee.name!==name : accounts.length!==0)
      throw Error('Account changed or name is ambiguous. Reload the directory.');
    var ss=getSpreadsheet(),staff=getStaffSheet(),log=getSheet();
    var sessions=ss.getSheetByName('PinSessions'),credentials=ss.getSheetByName('Credentials');
    function matching(sheet,width,test){
      if(!sheet||sheet.getLastRow()<2)return [];
      return sheet.getRange(2,1,sheet.getLastRow()-1,width).getValues()
        .map((values,i)=>({row:i+2,values:values})).filter(x=>test(x.values));
    }
    var profiles=matching(staff,3,r=>key(r[0])===k);
    if(profiles.length>1||(!employee&&profiles.length!==1)||profiles.some(p=>!p.values[1]&&!p.values[2]&&staff.getRange(p.row,1).getFontWeight()==='bold'))
      throw Error('Check the matching Staff rows before deleting.');
    var events=matching(log,8,r=>key(r[3])===k);
    var codes=matching(credentials,3,r=>key(r[0])===k);
    var tokens=employee?matching(sessions,4,r=>r[1]===employee.id):[];
    var digest=sign('remove:'+JSON.stringify([target.id,name,employee,profiles,events,codes,tokens]));
    if(!confirmation){
      var expires=Date.now()+120000;
      return {ok:true,count:events.length,profiles:profiles.length,sessions:tokens.length,
        expires:expires,token:sign(digest+':'+expires)};
    }
    if(confirmation.name!==name||!Number.isFinite(confirmation.expires)||confirmation.expires<=Date.now()||
       confirmation.token!==sign(digest+':'+confirmation.expires))
      throw Error('Preview expired or records changed. Review the deletion again.');
    // Clear only app-owned cells. Other employees' attendance row numbers must stay stable.
    function clear(sheet,rows,end){
      if(rows.length)sheet.getRangeList(rows.map(x=>'A'+x.row+':'+end+x.row)).clearContent();
    }
    var cache=CacheService.getScriptCache();
    v7Dirty();
    cache.remove('v7-roster');
    try{
      clear(sessions,tokens,'D');
      tokens.forEach(t=>cache.remove('v7s:'+t.values[0]));
      clear(credentials,codes,'C');
      clear(log,events,'H');
      clear(staff,profiles,'C');
      if(employee){
        var overrides=ss.getSheetByName('ShiftOverrides');
        clear(overrides,matching(overrides,4,r=>r[0]===employee.id),'D');
        empSheet().deleteRow(employee.row);
      }
      SpreadsheetApp.flush();
    }finally{cache.remove('v7-roster');}
    // Leave the index dirty so the next state lookup rebuilds it from the journal.
    PropertiesService.getScriptProperties().deleteProperty(v7Key(name));
    return {ok:true};
  }finally{lock.releaseLock();}
}

// Generated PINs use a random seed and a server-only secret. The session
// revision rotates independently, so signing out a device keeps the PIN.
function pinSeed(version){
  var parts=String(version).split('.');
  return parts.length===3&&parts[0]==='print1'?parts[1]:'';
}
function renewVersion(version){
  var seed=pinSeed(version);
  return (seed?'print1.'+seed+'.':'')+Utilities.getUuid();
}
function generatedPin(id,seed){
  var bytes=Utilities.computeHmacSha256Signature('staff-slip:'+id+':'+seed,secret());
  var n=0;
  for(var i=0;i<4;i++)n=n*256+(bytes[i]&255);
  return n>=4294960000?null:String(n%10000).padStart(4,'0');
}
function issuePins(mode,ids){
  var selected=mode==='selected'||mode==='reprint';
  if(!selected&&mode!=='all' && mode!=='missing')throw Error('Choose a PIN group.');
  var lock=LockService.getScriptLock();
  lock.waitLock(20000);
  try{
    var staff=employeesRaw(), existing=staff.filter(e=>e.hash);
    if(selected&&(!Array.isArray(ids)||!ids.length||ids.some(id=>typeof id!=='string'||!id)))
      throw Error('Select at least one active employee.');
    var targets=staff.filter(e=>e.active && (selected?ids.includes(e.id):mode==='all'||!e.hash));
    if(selected&&(targets.length!==ids.length||new Set(ids).size!==ids.length))
      throw Error('Selection changed. Reopen the directory and select active employees.');
    if(mode==='reprint'){
      return {ok:true,slips:targets.map(e=>{
        var seed=pinSeed(e.version),pin=seed&&generatedPin(e.id,seed);
        if(!pin||sign('pin:'+e.id+':'+pin)!==e.hash)
          throw Error('A selected PIN cannot be reprinted. No PINs changed.');
        return {name:e.name,department:e.department,pin:pin};
      })};
    }
    if(!targets.length)return {ok:true,slips:[]};
    if(existing.length+targets.length>10000)throw Error('Not enough unused four-digit PINs.');
    var assigned=new Set(), slips=[];
    targets.forEach(function(e){
      var pin,seed;
      do{
        seed=Utilities.getUuid();
        pin=generatedPin(e.id,seed);
      }while(!pin||assigned.has(pin)||existing.some(x=>x.hash===sign('pin:'+x.id+':'+pin)));
      assigned.add(pin);
      e.next=[sign('pin:'+e.id+':'+pin),'print1.'+seed+'.'+Utilities.getUuid(),0,0];
      slips.push({name:e.name,department:e.department,pin:pin});
    });
    // Commit credentials together. Only hashes and new session versions go into the sheet.
    var cache=CacheService.getScriptCache();
    cache.remove('v7-roster');
    empSheet().getRange(2,5,staff.length,4).setValues(
      staff.map(e=>e.next||[e.hash,e.version,e.fails,e.until]));
    SpreadsheetApp.flush();
    cache.remove('v7-roster');
    return {ok:true,slips:slips};
  }finally{lock.releaseLock();}
}
function quickLogin(pin,qr){
 checkGrant(qr); if(typeof pin!=='string'||!/^\d{4}$/.test(pin))throw Error('Enter four digits');
 var lock=LockService.getScriptLock();lock.waitLock(20000);
 try{
 var props=PropertiesService.getScriptProperties(), now=Date.now(), rate=JSON.parse(props.getProperty('QUICK_RATE')||'{"start":0,"count":0}');
 if(now-rate.start>=900000)rate={start:now,count:0};
 if(rate.count>=10)throw Error('Too many incorrect PIN attempts. Use reception or try later.');
 var matches=employees().filter(e=>e.hash&&e.hash===sign('pin:'+e.id+':'+pin));
 if(matches.length!==1||!matches[0].active){rate.count++;props.setProperty('QUICK_RATE',JSON.stringify(rate));throw Error('PIN not recognised. Ask reception if needed.');}
 var e=matches[0];if(e.until>now)throw Error('PIN locked. Ask reception.');
 var token=Utilities.getUuid()+Utilities.getUuid();
 var sr=[sign("session:"+token),e.id,e.version,now+7*86400000];getSpreadsheet().getSheetByName("PinSessions").appendRow(sr);SpreadsheetApp.flush();CacheService.getScriptCache().put("v7s:"+sr[0],JSON.stringify(sr),600);
 return {ok:true,session:token,name:e.name,state:lastState(e.name)};
 }finally{lock.releaseLock();}
}
function setupV6(){setupV52();}
function setupV61(){setupV52();}
function setupV62(){setupV52();}

// V7 durable daily state index; Attendance remains the authoritative journal.
function employees(){var c=CacheService.getScriptCache(),raw=c.get('v7-roster');if(raw)return JSON.parse(raw);var all=employeesRaw(),str=JSON.stringify(all);if(str.length<90000)c.put('v7-roster',str,300);return all;}
function v7Key(name){return 'V7_STATE_'+sign(name);}
function v7Dirty(){PropertiesService.getScriptProperties().setProperty('V7_DIRTY','1');}
function v7Rebuild(){var p=PropertiesService.getScriptProperties(),today=dateKey(new Date()),sh=getSheet(),last=sh.getLastRow(),rows=last>1?sh.getRange(2,1,last-1,8).getValues():[],states=Object.create(null),now=Date.now();
 rows.forEach(function(r){if(normDate(r[1])!==today)return;var n=String(r[3]).trim();if(!n)return;var k=v7Key(n),t=normTime(r[5]),st=states[k]||(states[k]={date:today,state:'Out',time:'',recent:[]});if(t>=st.time){st.state=r[4];st.time=t;}if(String(r[7]).startsWith('scan-')){var at=r[0] instanceof Date?r[0].getTime():0;if(at>now-300000)st.recent.push({id:r[7],action:r[4],time:t,at:at});}});
 var all=p.getProperties();Object.keys(all).filter(k=>k.startsWith('V7_STATE_')).forEach(k=>p.deleteProperty(k));var update={V7_DAY:today};Object.keys(states).forEach(k=>update[k]=JSON.stringify(states[k]));p.setProperties(update);p.setProperty('V7_DIRTY','0');}
function v7State(name){var p=PropertiesService.getScriptProperties(),today=dateKey(new Date());if(p.getProperty('V7_DIRTY')!=='0'||p.getProperty('V7_DAY')!==today){v7Dirty();v7Rebuild();}var raw=p.getProperty(v7Key(name)),st=raw?JSON.parse(raw):{date:today,state:'Out',time:'',recent:[]};st.recent=st.recent.filter(x=>x.at>Date.now()-300000);return st;}
function v7Mutation(fn){var l=LockService.getScriptLock();l.waitLock(20000);try{v7Dirty();var r=fn();SpreadsheetApp.flush();v7Rebuild();return r;}finally{l.releaseLock();}}
function setupV7(){setupV52();var l=LockService.getScriptLock();l.waitLock(20000);try{v7Dirty();CacheService.getScriptCache().remove('v7-roster');v7Rebuild();}finally{l.releaseLock();}}
