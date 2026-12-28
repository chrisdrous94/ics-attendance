// Shared by the signed-in workspace and the cached offline page.
const Rescue=(()=>{
  const enc=new TextEncoder();
  async function key(password,salt){
    const material=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},material,
      {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }
  async function seal(data,password){
    const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
    const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},await key(password,salt),enc.encode(JSON.stringify(data)));
    return JSON.stringify([[...salt],[...iv],[...new Uint8Array(cipher)]]);
  }
  async function unlock(){
    const saved=localStorage.getItem('schoolEmergency');
    if(!saved){alert('No saved register on this device.');return;}
    const gate=document.createElement('dialog');gate.className='opsBox';
    gate.innerHTML='<form class="opsBody"><h2>Saved evacuation register</h2><p>Use the admin password from the last successful refresh on this device.</p><input required type="password" placeholder="Administrator password" aria-label="Administrator password"><p role="status"></p><button class="btn btn-filled">Open saved copy</button> <button type="button" class="btn btn-tonal">Cancel</button></form>';
    document.body.append(gate);gate.onclose=()=>gate.remove();gate.showModal();
    gate.querySelector('[type=button]').onclick=()=>gate.close();
    gate.querySelector('form').onsubmit=async ev=>{
      ev.preventDefault();const field=gate.querySelector('input'),pass=field.value;field.value='';
      try{
        const [salt,iv,cipher]=JSON.parse(saved).map(a=>new Uint8Array(a));
        const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv},await key(pass,salt),cipher);
        if(!gate.open)return;
        gate.close();open(JSON.parse(new TextDecoder().decode(plain)),true);
      }catch(e){gate.querySelector('[role=status]').textContent='Unable to unlock this copy. Check the password.';}
    };
  }
  function open(snapshot,offline){
    const box=document.createElement('dialog');box.className='opsBox rescue';
    box.innerHTML='<header><h2>Staff evacuation</h2><button class="btn btn-tonal" data-close>End check</button></header><div class="opsBody"><p class="safety">Staff sign-ins only. Check visitors, students, missing punches and recent arrivals separately. Follow the school emergency plan.</p><p data-stamp></p><p data-state role="status"></p><div class="opsLine"><button class="btn btn-filled" data-refresh>Refresh arrivals</button><button class="btn btn-tonal" data-print>Print register</button><label><input type="checkbox" data-only> Outstanding only</label></div><div class="miniStats"></div><div data-groups></div><p>Checks stay on this screen only. Refresh adds arrivals without removing anyone. Print before closing or the five-minute inactivity lock to retain a copy.</p></div>';
    document.body.append(box);box.showModal();
    const el=sel=>box.querySelector(sel),people=new Map(),checked=new Set();
    let stamp=0,update,timeout;
    function reset(){
      clearTimeout(timeout);
      timeout=setTimeout(()=>box.close(),300000);
    }
    reset();box.addEventListener('pointerdown',reset);box.addEventListener('keydown',reset);box.addEventListener('scroll',reset,true);
    function end(){if(confirm('End this evacuation check and discard the check marks?'))box.close();}
    box.oncancel=e=>{e.preventDefault();end();};el('[data-close]').onclick=end;
    box.onclose=()=>{clearTimeout(timeout);box.remove();document.body.classList.remove('printingRescue');};
    function count(){
      el('.miniStats').textContent=people.size-checked.size+' outstanding / '+checked.size+' accounted for / '+people.size+' listed';
    }
    function draw(){
      if(!box.open)return;
      count();const root=el('[data-groups]');root.replaceChildren();
      const groups=new Map();
      for(const p of people.values()){
        const group=p.department||'Unassigned';
        if(!groups.has(group))groups.set(group,[]);
        groups.get(group).push(p);
      }
      for(const [dept,group] of [...groups].sort(([a],[b])=>a.localeCompare(b))){
        const section=document.createElement('section'),heading=document.createElement('h3');
        heading.textContent=dept;section.append(heading);
        for(const p of group.sort((a,b)=>a.name.localeCompare(b.name))){
          const label=document.createElement('label'),check=document.createElement('input'),detail=document.createElement('small');
          check.type='checkbox';check.checked=checked.has(p.name);
          check.onchange=()=>{if(check.checked)checked.add(p.name);else checked.delete(p.name);count();};
          detail.textContent=(p.pending?'Pending sync · ':'')+p.time.slice(0,5);
          label.append(check,document.createTextNode(p.name),detail);section.append(label);
        }
        root.append(section);
      }
      if(!people.size)root.textContent=stamp?'No recorded sign-ins. Verify on site.':'No roster available yet.';
    }
    function include(rows){
      for(const p of rows)if(!people.has(p.name)||!p.pending)people.set(p.name,p);
      draw();
    }
    function merge(data){
      if(!data)return;
      stamp=data.stamp;
      el('[data-stamp]').textContent=(Date.now()-stamp>120000?'STALE - verify manually. ':'')+(offline?'OFFLINE COPY · ':'Last sync · ')+new Date(stamp).toLocaleString('en-GB',{timeZone:'Asia/Nicosia'})+' Cyprus time';
      el('[data-stamp]').className=offline||Date.now()-stamp>120000?'safety':'';
      include(data.people);
    }
    el('[data-only]').onchange=e=>box.classList.toggle('onlyOpen',e.target.checked);
    el('[data-print]').onclick=()=>{document.body.classList.add('printingRescue');window.print();document.body.classList.remove('printingRescue');};
    el('[data-refresh]').hidden=offline;
    if(offline)el('[data-state]').textContent='Saved copy only. Check for changes since this timestamp.';
    el('[data-refresh]').onclick=()=>refresh(update);
    async function refresh(fn){
      update=fn;el('[data-refresh]').disabled=true;
      el('[data-state]').textContent='Checking for recent arrivals...';
      try{
        const data=await fn();merge(data);el('[data-state]').textContent='Arrivals updated.';
      }catch(e){el('[data-state]').textContent='Refresh failed. The list may be incomplete.';}
      finally{el('[data-refresh]').disabled=false;}
    }
    merge(snapshot);draw();return {include,refresh,bind(fn){update=fn;}};
  }
  return {seal,unlock,open};
})();
