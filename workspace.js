// Admin workspace. Employee data is fetched only after server authentication.
const schoolZone='Asia/Nicosia';
function schoolDate(date=new Date()){return date.toLocaleDateString('sv-SE',{timeZone:schoolZone});}
function clockLabel(ms){return new Date(ms).toLocaleTimeString('en-GB',{timeZone:schoolZone});}
function shortDay(date){return new Date(date+'T12:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});}
function duration(m){return Math.floor(m/60)+'h '+pad(m%60)+'m';}
function opsDialog(title){
  const box=document.createElement('dialog');
  box.className='opsBox';
  box.innerHTML='<header><h2>'+esc(title)+'</h2><button class="btn btn-tonal">Close</button></header><div class="opsBody"></div>';
  box.querySelector('button').onclick=()=>box.close();
  box.onclose=()=>box.remove();
  document.body.append(box);box.showModal();
  return box;
}
function skeleton(){return '<div class="skeleton" role="status" aria-label="Loading"></div>'.repeat(3);}
function showProfile(id,date,onUpdate){
  const box=opsDialog('Employee profile'),body=box.querySelector('.opsBody');
  let data,request=0,selected=date,busy=false,modified=false;
  box.addEventListener('close',()=>{if(modified&&onUpdate)onUpdate();});
  box.oncancel=e=>{if(busy)e.preventDefault();};
  async function load(d){
    const seq=++request;
    selected=d;body.innerHTML=skeleton();
    try{
      const response=await callV5('employeeProfile',[adminPin,id,d]);
      if(!box.open||seq!==request)return;
      data=response;draw();
    }catch(e){body.textContent=e.message;}
  }
  function draw(){
    box.scrollTop=0;
    const e=data.employee,days=data.days,worked=days.filter(d=>d.events.some(p=>p.action==='In'));
    box.querySelector('h2').textContent=e.name;
    body.innerHTML='<p class="muted">'+esc([e.department,e.position,e.active?'Active':'Archived'].filter(Boolean).join(' / '))+'</p>'+
      '<div class="opsLine"><label>Month <input type="month" value="'+selected.slice(0,7)+'"></label><button class="btn btn-tonal" data-today>Today</button><button class="btn btn-filled" data-print-month>Print month</button></div>'+
      '<div class="miniStats">'+[[worked.length,'Days recorded'],[duration(days.reduce((n,d)=>n+d.minutes,0)),'Paired hours'],[days.filter(d=>d.late).length,'Late days'],[days.filter(d=>d.missing).length,'Missing outs']].map(([n,l])=>'<div><strong>'+n+'</strong>'+l+'</div>').join('')+'</div>'+
      '<div class="monthStrip" aria-label="Dates in month"></div><section class="dayBody"></section><h3>Monthly history</h3><div class="history"></div>';
    body.querySelector('[type=month]').onchange=ev=>{if(ev.target.value)load(ev.target.value+'-01');};
    body.querySelector('[data-print-month]').onclick=()=>printMonths([data]);
    body.querySelector('[data-today]').onclick=()=>load(todayKey());
    for(const day of days){
      const b=document.createElement('button');b.textContent=day.date.slice(-2);b.title=shortDay(day.date)+' / '+day.notes.join(', ');
      b.className=day.missing?'missed':day.events.length?'worked':'';
      b.dataset.date=day.date;b.onclick=()=>choose(day.date);
      body.querySelector('.monthStrip').append(b);
      if(!day.events.length&&!day.missing)continue;
      const item=document.createElement('button');item.className='historyRow';
      item.innerHTML='<b>'+shortDay(day.date)+'</b><span>'+esc(day.events.map(p=>p.action+' '+hhmm(p.time)).join(' / '))+'<br>'+esc(day.notes.join(', '))+'</span><strong>'+duration(day.minutes)+'</strong>';
      item.onclick=()=>{choose(day.date);body.querySelector('.dayBody').scrollIntoView({block:'nearest'});};
      body.querySelector('.history').append(item);
    }
    if(!worked.length)body.querySelector('.history').textContent='No punches recorded this month.';
    choose(selected);
  }
  function choose(d){
    selected=d;
    body.querySelectorAll('[data-date]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.date===d)));
    const day=data.days.find(x=>x.date===d),area=body.querySelector('.dayBody');
    area.innerHTML='<h3>'+shortDay(d)+'</h3><p>'+esc(day.origin)+' / '+esc(day.hours||'Default hours')+'</p>'+
      '<p>'+esc(day.notes.join(' / '))+'</p><p>'+esc(day.events.map(p=>hhmm(p.time)+' '+p.action+' ('+p.guard+')').join(' / ')||'No punches')+'</p>'+
      '<div class="opsLine"><button class="btn btn-filled" data-editshift>Edit shift</button><button class="btn btn-tonal" data-base>Edit imported hours</button></div><div class="opsLine" data-records></div><div class="ruleEditor"></div>';
    const records=area.querySelector('[data-records]');
    for(const event of day.events){
      const b=document.createElement('button');b.className='btn btn-tonal';
      b.textContent='Edit '+(event.action==='In'?'arrival ':'departure ')+hhmm(event.time);
      b.onclick=()=>punchEditor(id,d,event,load);
      records.append(b);
    }
    const addRecord=document.createElement('button');addRecord.className='btn btn-tonal';
    addRecord.textContent=day.missing?'Add missing clock-out':'+ Add arrival or departure';
    addRecord.onclick=()=>punchEditor(id,d,null,load,day.events.at(-1)?.action==='In'||day.missing?'Out':'In');
    records.append(addRecord);
    const editor=area.querySelector('.ruleEditor');
    async function commit(fn,payload,question){
      if(busy||!confirm(question))return;
      busy=true;body.inert=true;box.querySelector('header button').disabled=true;
      const status=document.createElement('p');status.textContent='Saving...';editor.append(status);
      try{
        await callV5(fn,[adminPin,payload]);modified=true;
        if(currentView==='dashboard')loadDashboard();

        await load(d);
      }catch(e){status.textContent=e.message;}
      finally{busy=false;body.inert=false;box.querySelector('header button').disabled=false;}
    }
    area.querySelector('[data-base]').onclick=()=>{
      editor.innerHTML='<p>Updates the attendance Staff sheet for all dates. Date and weekday rules still take priority. A future register import can replace this value.</p><label>Working hours<textarea required rows="3" placeholder="08:00-16:00"></textarea></label><button class="btn btn-filled">Save imported hours</button>';
      const text=editor.querySelector('textarea');text.value=data.employee.hours;
      editor.querySelector('button').onclick=()=>commit('editImportedHours',{id,hours:text.value,previous:data.employee.hours},'Change base hours for '+data.employee.name+'?');
    };
    area.querySelector('[data-editshift]').onclick=()=>{
      const weekday=new Date(d+'T12:00Z').getUTCDay(),weekly='day:'+weekday,once='date:'+d;
      editor.innerHTML='<p>Imported hours: '+esc(data.employee.hours||'None')+'</p><div class="opsLine"><select aria-label="Apply to"><option value="date">Only '+d+'</option><option value="weekly">Every '+['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][weekday]+'</option></select><select aria-label="Shift type"><option value="work">Working day</option><option value="off">Day off</option><option value="reset">Remove override</option></select></div><p class="ruleHint"></p><form><div class="timePairs"></div><div class="opsLine"><button type="button" class="btn btn-tonal">Add shift</button><button class="btn btn-filled">Save schedule</button></div></form>';
      const [scope,mode]=editor.querySelectorAll('select'),pairs=editor.querySelector('.timePairs'),add=editor.querySelector('button');
      function pair(start='',end=''){
        const el=document.createElement('div');el.className='opsLine';
        el.innerHTML='<input aria-label="Start" required type="time"> to <input aria-label="End" required type="time"><button type="button" class="btn btn-tonal">Remove</button>';
        const inputs=el.querySelectorAll('input');inputs[0].value=start;inputs[1].value=end;
        el.querySelector('button').onclick=()=>{if(pairs.children.length>1)el.remove();toggle();};pairs.append(el);toggle();
      }
      function toggle(){
        pairs.hidden=add.hidden=mode.value!=='work';add.disabled=pairs.children.length>=4;
        pairs.querySelectorAll('input').forEach(t=>t.disabled=pairs.hidden);
        pairs.querySelectorAll('button').forEach(b=>b.disabled=pairs.children.length===1);
      }
      function fill(){
        const rule=data.rules[scope.value==='date'?once:weekly];
        const raw=rule?.hours||(scope.value==='date'?day.hours:data.employee.hours)||'';
        editor.querySelector('.ruleHint').textContent=scope.value==='date'?'Date rules take priority over weekly shifts.':'Applies to past and future reports. Date overrides still take priority.';
        mode.value=raw==='Off'?'off':'work';pairs.replaceChildren();
        const matches=[...raw.matchAll(/(\d{1,2})[:.](\d\d)\s*[-–—]\s*(\d{1,2})[:.](\d\d)/g)];
        if(!matches.length||(!rule&&matches.length>1))pair();
        else matches.forEach(m=>pair(pad(m[1])+':'+m[2],pad(m[3])+':'+m[4]));
      }
      add.onclick=()=>pair();scope.onchange=fill;mode.onchange=toggle;fill();
      editor.querySelector('form').onsubmit=ev=>{
        ev.preventDefault();
        const rule=data.rules[scope.value==='date'?once:weekly];
        const shifts=Array.from(pairs.children,row=>Array.from(row.querySelectorAll('input'),t=>t.value));
        commit('changeShift',{id,date:d,scope:scope.value,mode:mode.value,shifts,version:rule?.version||''},
          'Update '+data.employee.name+' / '+scope.selectedOptions[0].text+'?');
      };
      editor.scrollIntoView({block:'nearest'});
    };
  }
  load(date);
}
function punchEditor(id,date,previous,after,action='In'){
  const box=opsDialog(previous?'Edit '+(previous.action==='In'?'arrival':'departure'):'Add attendance record');
  const body=box.querySelector('.opsBody');
  let saving=false;
  box.oncancel=e=>{if(saving)e.preventDefault();};
  body.innerHTML='<p></p><form><div class="opsLine"><label>Date <input type="date" required></label><label>Cyprus time <input type="time" required></label></div><div class="opsLine"><select aria-label="Attendance action"><option value="In">Arrival</option><option value="Out">Departure</option></select><button class="btn btn-filled">Save record</button></div></form><p role="status"></p>';
  const [day,time]=body.querySelectorAll('input'),select=body.querySelector('select'),status=body.querySelector('[role=status]');
  body.querySelector('p').textContent=previous?previous.name+' / '+previous.date+' / '+previous.time:'Enter the verified arrival or departure time.';
  day.value=date;day.max=todayKey();time.value=previous?hhmm(previous.time):'';select.value=previous?previous.action:action;select.disabled=!!previous;
  function refresh(d){
    if(currentView==='dashboard')loadDashboard();
    pullToday().then(renderKiosk);
    if(after)after(d);
  }
  async function submit(fn,payload,d,undo){
    if(saving)return;
    saving=true;box.querySelector('header button').disabled=true;body.querySelector('form').inert=true;
    status.textContent='Saving...';
    try{
      const result=await callV5(fn,[adminPin,payload]);
      refresh(d);
      if(undo||fn==='removePunch'){box.close();snack(undo?'Change undone':'Record deleted','good');return;}
      body.querySelector('form').hidden=true;
      status.textContent='Saved '+result.punch.name+' / '+result.punch.date+' / '+result.punch.time;
      const revert=document.createElement('button');revert.className='btn btn-tonal';revert.textContent='Undo change';
      revert.onclick=()=>previous?submit('correctPunch',{previous:result.punch,date:previous.date,time:hhmm(previous.time),seconds:previous.time.slice(6)},previous.date,true):submit('removePunch',result.punch,d,true);
      body.append(revert);
      if(remove)remove.remove();
    }catch(e){status.textContent=e.message;}
    finally{saving=false;box.querySelector('header button').disabled=false;body.querySelector('form').inert=false;}
  }
  const remove=previous?document.createElement('button'):null;
  if(remove){
    remove.className='btn btn-danger';remove.textContent='Delete this record';
    remove.onclick=()=>{if(confirm('Delete this '+previous.action+' record for '+previous.name+' on '+date+'?'))submit('removePunch',previous,date);};
    body.append(remove);
  }
  body.querySelector('form').onsubmit=ev=>{
    ev.preventDefault();
    submit('correctPunch',{id,date:day.value,time:time.value,action:select.value,previous},day.value);
  };
}
let reportState=null,metric='all',lastRefresh=0;
function paintOverview(res){
  const report=res.monitor;
  if(!report||!res.directory)return;
  reportState=res;
  $('weekPanel').hidden=!res.trend;
  if(res.trend){
    const peak=Math.max(1,...res.trend.map(d=>d.count));
    $('weekTrend').innerHTML=res.trend.map(d=>'<button title="'+esc(d.date)+'" data-pick="'+esc(d.date)+'"><b>'+d.count+'</b><i style="height:'+Math.max(3,36*d.count/peak)+'px"></i>'+shortDay(d.date).slice(0,3)+'</button>').join('');
    $('weekTrend').onclick=ev=>{
      const b=ev.target.closest('[data-pick]');if(!b)return;
      $('dashDate').value=b.dataset.pick;loadDashboard();
    };
    $('previousMisses').innerHTML=res.previousMisses.map(p=>'<button class="nameLink" data-id="'+esc(p.id)+'" data-day="'+esc(p.date)+'">'+esc(p.name)+' / '+shortDay(p.date)+'</button>').join('')||'<p class="muted">No outstanding departures in the preceding six days.</p>';
    $('previousMisses').onclick=ev=>{const b=ev.target.closest('[data-id]');if(b)showProfile(b.dataset.id,b.dataset.day);};
  }
  const rows=report.rows,dept=$('reportDept'),prev=dept.value;
  dept.innerHTML='<option value="">All departments</option>';
  [...new Set(res.directory.map(x=>x.department).filter(Boolean))].sort().forEach(x=>dept.add(new Option(x,x)));
  dept.value=prev; if(dept.selectedIndex<0)dept.selectedIndex=0;
  $('reportTime').textContent='Updated '+clockLabel(res.asOf)+' · Cyprus time';
  $('stMiss').textContent=rows.filter(r=>r.missingOut).length;
  $('stEarly').textContent=report.early;
  $('stReview').textContent=report.review;
  $('stPresent').textContent=rows.filter(r=>r.present).length;
  $('stOut').textContent=rows.filter(r=>r.missingIn).length;
  $('stLate').textContent=report.late;
  if(res.date===todayKey()){
    serverPunches=res.punches;
    lastRefresh=Date.now();
    acceptSnapshot(res);
  }
  filterReport();
}
function filterReport(){
  if(!reportState)return;
  const q=$('reportSearch').value.toLowerCase().trim(),dept=$('reportDept').value;
  document.querySelectorAll('[data-metric]').forEach(b=>b.setAttribute('aria-pressed',String(metric===b.dataset.metric)));
  const selected=reportState.monitor.rows.filter(r=>(!dept||dept===r.department)&&
    (r.name+' '+r.department+' '+r.notes.join(' ')).toLowerCase().includes(q)&&
    (metric==='all'||r[metric]));
  $('shiftSummary').textContent='Staff shifts · '+selected.length+' shown';
  $('shiftRows').innerHTML=selected.map(r=>'<tr><td><button class="nameLink" data-profile="'+esc(r.id)+'">'+esc(r.name)+'</button><small>'+esc(r.department||'')+'</small></td>'+
    '<td>'+esc(r.hours)+'<small>'+esc(r.origin)+'</small></td><td>'+esc(r.arrival||'—')+'</td><td>'+esc(r.departure||'—')+'</td><td><span class="reportTag '+(r.issue?'alert':r.present?'here':'')+'">'+esc(r.notes.join(' · '))+'</span></td></tr>').join('')||
    '<tr><td colspan="5">No matching shifts. Try another filter or date.</td></tr>';
}
function initWorkspace(initial){
  acceptSnapshot(initial);
  $('shiftRows').onclick=e=>{
    const row=e.target.closest('[data-profile]');
    if(row)showProfile(row.dataset.profile,displayedDate);
  };
  $('reportSearch').oninput=filterReport;$('reportDept').onchange=filterReport;
  document.querySelectorAll('[data-metric]').forEach(b=>b.onclick=()=>{
    metric=metric===b.dataset.metric?'all':b.dataset.metric;
    $('shiftReport').open=true;filterReport();
  });
  $('todayReport').onclick=()=>{$('dashDate').value=todayKey();loadDashboard();};
  $('monthlyPrint').onclick=monthlyPrintDialog;
  $('reportManage').onclick=manageEmployees;
  $('emergency').onclick=beginEvacuation;
  $('dashEvac').onclick=beginEvacuation;
  $('themeChoice').value=localStorage.getItem('schoolTheme')||'auto';
  $('themeChoice').onchange=e=>{document.documentElement.dataset.theme=e.target.value;localStorage.setItem('schoolTheme',e.target.value);};
  function background(){
    if(document.hidden||!navigator.onLine||!adminPin||document.querySelector('dialog[open]')||isSyncing)return;
    if(currentView==='dashboard'&&$('dashDate').value===todayKey()&&!$('dashRefresh').disabled)loadDashboard();
    else pullToday().then(()=>{if(currentView==='kiosk')renderKiosk();});
  }
  setInterval(background,60000);
  document.addEventListener('visibilitychange',()=>{if(Date.now()-lastRefresh>30000)background();});
  window.addEventListener('online',background);
}
let currentSnapshot=null,snapshotSeq=0;
async function acceptSnapshot(res){
  if(!adminPin||res.date!==todayKey()||!res.punches||currentSnapshot?.stamp>res.asOf)return;
  const seq=++snapshotSeq;
  const departments=new Map((res.directory||currentSnapshot?.directory||[]).map(e=>[e.name,e.department]));
  const last=new Map();
  res.punches.slice().sort((a,b)=>a.time.localeCompare(b.time)||a.row-b.row).forEach(p=>last.set(p.name,p));
  const people=Array.from(last.values()).filter(p=>p.action==='In').map(p=>({name:p.name,department:departments.get(p.name)||'',time:p.time}));
  currentSnapshot={date:res.date,stamp:res.asOf||Date.now(),people,directory:res.directory||currentSnapshot?.directory};
  const copy={date:res.date,stamp:currentSnapshot.stamp,people:people.slice()};
  try{
    await databaseReady;
    const pending=await dbAll('punches');
    for(const item of pending){
      if(item.date===res.date&&item.syncedFlag!=='yes'&&item.action==='In'&&!copy.people.some(p=>p.name===item.name))
        copy.people.push({name:item.name,time:item.time,pending:true,department:departments.get(item.name)||''});
    }
    const encoded=await Rescue.seal(copy,adminPin);
    if(seq===snapshotSeq){
      localStorage.setItem('schoolEmergency',encoded);
      $('backupTime').textContent='Offline register saved at '+clockLabel(copy.stamp)+' on this device.';
    }
  }catch(e){$('backupTime').textContent='Offline storage unavailable on this device.';}
}
async function beginEvacuation(fresh=false){
  const initial=currentSnapshot?.date===todayKey()?currentSnapshot:null;
  const incident=Rescue.open(initial,false);
  async function update(){
    if(!navigator.onLine)throw Error('Offline. Verify the saved roster manually.');
    const r=await callV5('getDashboard',[adminPin,todayKey()]);
    await acceptSnapshot(r);
    return currentSnapshot;
  }
  if(fresh!==true)incident.refresh(update);else incident.bind(update);
  await databaseReady;
  const local=(await dbAll('punches')).filter(p=>p.date===todayKey()&&p.syncedFlag!=='yes'&&p.action==='In');
  incident.include(local.map(p=>({...p,pending:true})));
}
function displayTools(){
  const bar=document.createElement('div');bar.className='displayTools';
  bar.innerHTML='<button class="btn btn-tonal">Full screen</button><button class="btn btn-tonal">Keep awake</button><small role="status">Connecting...</small>';
  $('qrTimer').after(bar);
  const [full,awake]=bar.querySelectorAll('button'),state=bar.querySelector('small');
  let wake=null,requested=localStorage.getItem('awake')!=='off',last=0;
  full.hidden=!document.fullscreenEnabled;
  full.onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch(e){snack('Full screen unavailable','bad');}};
  const syncFull=()=>full.textContent=document.fullscreenElement?'Exit full screen':'Full screen';
  document.addEventListener('fullscreenchange',syncFull);
  async function hold(){
    if(!navigator.wakeLock){awake.textContent='Wake lock unavailable';awake.disabled=true;return;}
    if(wake||!requested||document.hidden){if(!requested)awake.textContent='Keep awake';return;}
    try{
      const lock=await navigator.wakeLock.request('screen');
      if(!requested||!bar.isConnected){await lock.release();return;}
      wake=lock;awake.textContent='Awake · turn off';
      lock.onrelease=()=>{wake=null;awake.textContent='Keep awake';};
    }catch(e){awake.textContent='Retry wake lock';}
  }
  awake.onclick=async()=>{
    requested=!wake;localStorage.setItem('awake',requested?'on':'off');
    if(wake)await wake.release();else hold();
  };
  function health(){
    const age=Math.floor((Date.now()-last)/1000);
    state.textContent=(!navigator.onLine?'Offline':!last?'Connecting':age>35?'Reconnecting':'Connected')+(last?' · Last QR '+age+'s ago':'');
  }
  const timer=setInterval(health,1000);
  document.addEventListener('visibilitychange',hold);hold();
  return {ok(){last=Date.now();health();},stop(){requested=false;wake?.release();clearInterval(timer);document.removeEventListener('visibilitychange',hold);document.removeEventListener('fullscreenchange',syncFull);}};
}

// Separate the print surface from the directory, PIN slips and any open profile.
function printPreview(title,pages){
  const box=opsDialog(title);
  box.classList.add('paperPreview');
  const body=box.querySelector('.opsBody');
  body.innerHTML=pages.join('');
  const print=document.createElement('button');
  print.className='btn btn-filled';print.textContent='Print / Save PDF';
  box.querySelector('header').insertBefore(print,box.querySelector('header button'));
  print.onclick=()=>window.print();
  const slips=document.body.classList.contains('print-pins');
  document.body.classList.remove('print-pins');
  document.body.classList.add('printingReport');
  box.addEventListener('close',()=>{
    document.body.classList.remove('printingReport');
    if(slips)document.body.classList.add('print-pins');
  });
}
function paperHeading(title,subtitle){
  return '<div class="paperHeading"><img src="./school-logo.svg" alt="ICAN School"><div><h2>'+esc(title)+'</h2><p>'+esc(subtitle)+'</p></div></div>';
}
function staffOrder(a,b){
  return (a.department||'').localeCompare(b.department||'')||a.name.localeCompare(b.name);
}
function receiptSheet(people){
  // Deliberately discard the PIN even when called from the PIN-slip preview.
  const roster=people.map(({name,department})=>({name,department})).sort(staffOrder);
  if(!roster.length){snack('No active employees with issued PINs.','bad');return;}
  const pages=[],size=14;
  for(let i=0;i<roster.length;i+=size){
    pages.push('<section class="paper">'+paperHeading('Attendance PIN receipt','ICAN School / '+todayKey()+' / Sheet '+(1+i/size)+' of '+Math.ceil(roster.length/size))+
      '<p>By signing below, I confirm I received my personal attendance PIN and agree to keep it private.</p>'+
      '<table class="receipts"><thead><tr><th style="width:7%">No.</th><th style="width:31%">Employee</th><th style="width:20%">Department</th><th style="width:16%">Date received</th><th>Signature</th></tr></thead><tbody>'+
      roster.slice(i,i+size).map((e,j)=>'<tr><td>'+(i+j+1)+'</td><td>'+esc(e.name)+'</td><td>'+esc(e.department||'')+'</td><td></td><td></td></tr>').join('')+
      '</tbody></table><p>Distributed by ____________________________ &nbsp; Signature ____________________________</p></section>');
  }
  printPreview('PIN receipt list',pages);
}
function printMonths(reports){
  const pages=reports.slice().sort((a,b)=>staffOrder(a.employee,b.employee)).map(({employee:e,days})=>{
    const month=new Date(days[0].date+'T12:00Z').toLocaleDateString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});
    const total=duration(days.reduce((n,d)=>n+d.minutes,0));
    const counts=[['Days with arrivals',days.filter(d=>d.events.some(p=>p.action==='In')).length],['Paired hours',total],
      ['Late days',days.filter(d=>d.late).length],['Early departures',days.filter(d=>d.early).length],['Missing outs',days.filter(d=>d.missing).length]];
    return '<section class="paper">'+paperHeading(e.name,[month,e.department,e.position].filter(Boolean).join(' / '))+
      '<div class="paperStats">'+counts.map(([label,value])=>'<div><b>'+value+'</b>'+label+'</div>').join('')+'</div>'+
      '<table><thead><tr><th style="width:13%">Day</th><th style="width:21%">Scheduled</th><th style="width:27%">Arrivals / departures</th><th style="width:12%">Worked</th><th>Notes</th></tr></thead><tbody>'+
      days.map(d=>{
        const off=d.notes[0]==='Off';
        const punches=d.events.map(p=>esc(p.action)+' '+esc(hhmm(p.time))).join(' / ');
        return '<tr><td>'+esc(shortDay(d.date).slice(0,6))+'</td><td>'+esc(off?'Off':(d.hours||'Default').replace(/\n/g,' / '))+'</td><td>'+punches+'</td><td>'+(d.minutes?duration(d.minutes):'')+'</td><td>'+esc(off?'':d.notes.join(' / '))+'</td></tr>';
      }).join('')+'</tbody></table>'+
      '<p>Attendance report / Cyprus time / '+todayKey()+'. Only completed punch pairs count towards hours. Check holidays, leave and incomplete records.</p></section>';
  });
  printPreview('Monthly attendance',pages);
}
function monthlyPrintDialog(){
  const box=opsDialog('Monthly reports'),body=box.querySelector('.opsBody');
  body.innerHTML='<p>One report per active employee, starting on a new page. To print just one person, open their profile.</p><form class="opsLine"><label>Month <input type="month" required></label><button class="btn btn-filled">Preview reports</button></form><p role="status"></p>';
  const field=body.querySelector('input'),status=body.querySelector('[role=status]'),btn=body.querySelector('button');
  field.value=($('dashDate').value||todayKey()).slice(0,7);
  body.querySelector('form').onsubmit=async ev=>{
    ev.preventDefault();if(btn.disabled)return;
    btn.disabled=field.disabled=true;status.textContent='Preparing monthly attendance...';
    try{
      const result=await callV5('monthlyReports',[adminPin,field.value+'-01']);
      if(!box.open)return;
      if(!result.reports.length)throw Error('No active employee accounts.');
      box.close();printMonths(result.reports);
    }catch(e){status.textContent=e.message;btn.disabled=field.disabled=false;}
  };
}
