const $ = s => document.querySelector(s); const app = $('#app');
let state = { spools:[], orders:[], printers:null, config:null, preferences:{defaultRollWeight:1000,defaultStorageLocation:'General Storage',weightUnit:'g'}, route:'inventory', query:'', filters:{} };
const api = async (path, options={}) => { let r;try{r=await fetch(path,{...options,headers:{'Content-Type':'application/json',...(options.headers||{})}})}catch{const e=new Error(navigator.onLine?'Tapintory cannot reach the server. Check Tailscale and try again.':'Your device is offline. Reconnect to Wi-Fi or mobile data and try again.');e.status=0;throw e}const data=await r.json().catch(()=>({}));if(!r.ok){const e=new Error(data.error||'The request could not be completed.');e.status=r.status;e.details=data.details;throw e}return data };
const esc = x => String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const extra = (s,k) => { try{return JSON.parse(s?.extra?.[k]??'""')}catch{return s?.extra?.[k]||''} };
const color = s => '#'+String(s?.filament?.color_hex||'777777').replace('#','').slice(0,6);
const title = s => `${s?.filament?.vendor?.name||'Unknown'} ${s?.filament?.name||s?.filament?.material||'Filament'}`;
const remaining = s => Math.round(Number(s?.remaining_weight||0));
const location = s => s?.location || (extra(s,'active_tray') ? 'Printer slot' : 'Unassigned');
const icon = name => ({printer:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 8V3h10v5M6 17H4V9h16v8h-2M7 14h10v7H7z"/></svg>',storage:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 11 9-8 9 8v10h-6v-6H9v6H3z"/></svg>',weight:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21h14l-1.5-11h-11zM9 10a3 3 0 0 1 6 0M12 13v4"/></svg>',nfc:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7a7 7 0 0 1 0 10M10 10a3 3 0 0 1 0 4M17 7a7 7 0 0 0 0 10M14 10a3 3 0 0 0 0 4M12 12h.01"/></svg>',edit:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 20 4.5-1 10-10-3.5-3.5-10 10zM13.5 7l3.5 3.5M14.5 6l2-2 3.5 3.5-2 2"/></svg>'}[name]||'');
const printerIcon = kind => ({
  bambu:'<svg class="printer-model bambu-model" viewBox="0 0 32 32" aria-hidden="true"><rect x="7" y="2.5" width="18" height="6" rx="2"/><circle cx="11" cy="5.5" r="1.2"/><circle cx="14.5" cy="5.5" r="1.2"/><circle cx="18" cy="5.5" r="1.2"/><circle cx="21.5" cy="5.5" r="1.2"/><path d="M5.5 11h21v18h-21zM9 14h14v11H9zM12 22h8M16 14v3l-2 2h4z"/></svg>',
  u1:'<svg class="printer-model u1-model" viewBox="0 0 32 32" aria-hidden="true"><path d="M5 28V7h22v21M5 10h22M8 28h16M9 24h14M11 13h10"/><circle cx="11" cy="7" r="1.1"/><circle cx="14.3" cy="7" r="1.1"/><circle cx="17.7" cy="7" r="1.1"/><circle cx="21" cy="7" r="1.1"/><path d="M16 13v5l-2 2h4z"/></svg>',
  manual:'<svg class="printer-model manual-model" viewBox="0 0 32 32" aria-hidden="true"><path d="M6 28V5h20v23M6 9h20M10 25h14M12 21h10M16 9v6l-2 2h4zM4 28h24"/></svg>'
}[kind]||'<svg class="printer-model manual-model" viewBox="0 0 32 32" aria-hidden="true"><path d="M6 28V5h20v23M6 9h20M10 25h14M12 21h10M16 9v6l-2 2h4zM4 28h24"/></svg>');
const toast = (m,error=false)=>{const t=$('#toast');t.textContent=m;t.className='toast show'+(error?' error':'');clearTimeout(toast.t);toast.t=setTimeout(()=>t.className='toast',3200)};
const nav = active => `<nav class="bottom-nav">${[['inventory','▦','Inventory'],['printers','▣','Printers'],['storage','⌂','Storage'],['scan','◉','Scan'],['settings','⚙','Settings']].map(([r,i,l])=>`<button class="nav-item ${active===r?'active':''}" data-route="${r}"><b>${i}</b><span>${l}</span></button>`).join('')}</nav>`;
const shell = (active,body,actions='') => `<div class="shell"><header class="topbar"><div class="brand"><span class="brandmark">◉</span>Tapintory</div><div class="top-actions">${actions}<button class="top-icon" data-route="archive" aria-label="Archive" title="Archive"><svg viewBox="0 0 24 24"><path d="M4 7h16v13H4zM3 4h18v3H3zM9 11h6"/></svg></button><button class="top-icon order-button" data-route="orders" aria-label="Order list" title="Order list"><svg viewBox="0 0 24 24"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>${state.orders.length?`<span>${state.orders.length}</span>`:''}</button><button class="top-icon" id="sign-out" aria-label="Sign out" title="Sign out"><svg viewBox="0 0 24 24"><path d="M10 5H5v14h5M14 8l4 4-4 4M18 12H9"/></svg></button></div></header>${navigator.onLine?'':'<div class="offline-banner">Offline — changes are paused until your connection returns.</div>'}<main class="main">${body}</main>${nav(active)}</div>`;
function bindNav(){document.querySelectorAll('[data-route]').forEach(b=>b.onclick=()=>go(b.dataset.route));const out=$('#sign-out');if(out)out.onclick=async()=>{await api('/api/auth/logout',{method:'POST',body:'{}'});state={spools:[],orders:[],printers:null,config:null,preferences:{defaultRollWeight:1000,defaultStorageLocation:'General Storage',weightUnit:'g'},route:'inventory',query:'',filters:{}};workshopGuide=null;await bootAuth()}}
function go(route){history.pushState({},'',route.startsWith('spool/')?`/spools/${route.split('/')[1]}`:`/#/${route}`);renderRoute();}
function route(){const p=window.location.pathname.match(/^\/spools\/(\d+)/);if(p)return`spool/${p[1]}`;return window.location.hash.replace('#/','')||'inventory'}
const spoolCard=s=>`<article class="card spool-card clickable" data-spool="${s.id}"><span class="color-dot" style="background:${color(s)}"></span><div><div class="spool-name">${esc(title(s))}</div><div class="spool-meta">${esc(s.filament?.material)} · ${esc(location(s))}</div></div><div class="weight">${remaining(s)}g<small>remaining</small></div><button class="favorite-button ${s.favorite?'active':''}" data-favorite="${s.id}" aria-label="${s.favorite?'Remove favorite':'Add favorite'}">★</button></article>`;
const groupedSpools=()=>Object.values(state.spools.reduce((groups,s)=>{const id=String(s.filament?.id||`spool-${s.id}`);(groups[id]??={filamentId:s.filament?.id,rolls:[],sample:s}).rolls.push(s);return groups},{}));
const locationCounts=rolls=>Object.entries(rolls.reduce((counts,s)=>{const name=location(s);counts[name]=(counts[name]||0)+1;return counts},{}));
const groupCard=g=>{const s=g.sample,total=g.rolls.reduce((n,x)=>n+remaining(x),0),places=locationCounts(g.rolls).map(([name,count])=>`${esc(name)}${count>1?` ×${count}`:''}`).join(' · ');return`<article class="card group-card clickable" data-filament="${g.filamentId}"><span class="color-dot" style="background:${color(s)}"></span><div class="group-copy"><div class="spool-name">${esc(title(s))}</div><div class="spool-meta">${esc(s.filament?.material)} · ${places}</div></div><div class="group-count"><strong>×${g.rolls.length}</strong><small>roll${g.rolls.length===1?'':'s'}</small><span>${total}g</span></div><button class="favorite-button ${s.favorite?'active':''}" data-group-favorite="${g.filamentId}" aria-label="${s.favorite?'Remove favorite':'Add favorite'}">★</button></article>`};
async function load(){[state.config,state.spools,state.orders]=await Promise.all([api('/api/config'),api('/api/spools'),api('/api/orders')]);}
function inventory(){const q=state.query.toLowerCase(),filters=state.filters||{},finishes=['Matte','Silk+','Silk','Translucent','Transparent','Metal','Marble','Sparkle','Tough+','Tough','Glow','Galaxy','Wood'],details=s=>{const name=String(s.filament?.name||''),finish=finishes.find(x=>name.toLowerCase().startsWith(x.toLowerCase()+' '))||'Basic';return{brand:s.filament?.vendor?.name||'Unknown',material:s.filament?.material||'Unknown',finish,colorName:finish==='Basic'?name:name.slice(finish.length+1),location:location(s),status:extra(s,'active_tray')||String(s.location||'').toLowerCase().includes('snapmaker u1')?'Loaded':'Stored'}};const values=key=>[...new Set(state.spools.map(s=>details(s)[key]).filter(Boolean))].sort((a,b)=>String(a).localeCompare(String(b))),select=(key,label,items)=>`<label class="field"><span>${label}</span><select data-filter="${key}"><option value="">All</option>${items.map(x=>`<option value="${esc(x)}" ${filters[key]===x?'selected':''}>${esc(x)}</option>`).join('')}</select></label>`;const active=Object.values(filters).filter(Boolean).length,filtered=groupedSpools().filter(g=>g.rolls.some(s=>{const d=details(s),search=[title(s),d.material,s.filament?.article_number,s.location,s.filament?.color_hex,d.colorName,d.finish,location(s)].join(' ').toLowerCase();return(!q||search.includes(q))&&(!filters.brand||d.brand===filters.brand)&&(!filters.material||d.material===filters.material)&&(!filters.colorName||d.colorName===filters.colorName)&&(!filters.finish||d.finish===filters.finish)&&(!filters.location||d.location===filters.location)&&(!filters.status||d.status===filters.status)}));app.innerHTML=shell('inventory',`<section class="hero"><div><div class="eyebrow">Your complete library</div><h1>Inventory</h1><p>Matching rolls stay together, with every printer and storage location visible.</p></div></section><div class="searchbar"><input id="search" placeholder="Search brand, color, material, location…" value="${esc(state.query)}"><button class="primary-btn" id="add-spool">Add</button></div><div class="inventory-filter-actions"><button class="ghost-btn" id="open-filters">Filters${active? ` (${active})`:''}</button>${active?'<button class="ghost-btn" id="clear-filters">Clear filters</button>':''}</div><dialog class="inventory-filter-dialog card" aria-labelledby="filter-title"><form method="dialog"><h2 id="filter-title">Inventory filters</h2><div class="inventory-filter-fields">${select('brand','Brand',values('brand'))}${select('material','Material',values('material'))}${select('colorName','Color',values('colorName'))}${select('finish','Finish',values('finish'))}${select('location','Location',values('location'))}${select('status','Status',['Loaded','Stored'])}</div><div class="modal-actions"><button class="ghost-btn" value="cancel">Cancel</button><button class="primary-btn" value="apply">Apply filters</button></div></form></dialog><div class="summary"><div class="metric"><strong>${state.spools.length}</strong><span>rolls</span></div><div class="metric"><strong>${Math.round(state.spools.reduce((a,s)=>a+Number(s.remaining_weight||0),0)/100)/10}kg</strong><span>remaining</span></div><div class="metric"><strong>${filtered.length}</strong><span>shown</span></div></div><div class="grid" id="spool-grid">${filtered.map(groupCard).join('')||'<div class="empty-state"><b>No matching filament</b>Clear a filter or try a different search.</div>'}</div>`);bindNav();$('#search').oninput=e=>{state.query=e.target.value;inventory()};bindInventoryFilters();$('#add-spool').onclick=addSpoolModal;bindGroups();}

function bindInventoryFilters(){
  const dialog=document.querySelector('.inventory-filter-dialog');
  const open=$('#open-filters');
  open.onclick=()=>{
    dialog.returnValue='';
    dialog.querySelector('form').reset();
    dialog.showModal();
  };
  dialog.onclose=()=>{
    if(dialog.returnValue!=='apply')return;
    state.filters=Object.fromEntries([...dialog.querySelectorAll('[data-filter]')].map(select=>[select.dataset.filter,select.value]));
    inventory();
    $('#open-filters').focus({preventScroll:true});
  };
  const clear=$('#clear-filters');
  if(clear)clear.onclick=()=>{
    state.filters={};
    inventory();
    $('#open-filters').focus({preventScroll:true});
  };
}
function bindSpools(){document.querySelectorAll('[data-spool]').forEach(x=>x.onclick=()=>go(`spool/${x.dataset.spool}`));document.querySelectorAll('[data-favorite]').forEach(b=>b.onclick=async e=>{e.stopPropagation();const s=state.spools.find(x=>String(x.id)===b.dataset.favorite);await api(`/api/filaments/${s.filament.id}/favorite`,{method:'POST',body:JSON.stringify({favorite:!s.favorite})});await load();renderRoute();toast(s.favorite?'Removed from favorites':'Added to favorites')})}
function bindGroups(){document.querySelectorAll('[data-filament]').forEach(x=>x.onclick=()=>go(`filament/${x.dataset.filament}`));document.querySelectorAll('[data-group-favorite]').forEach(b=>b.onclick=async e=>{e.stopPropagation();const s=state.spools.find(x=>String(x.filament?.id)===b.dataset.groupFavorite);await api(`/api/filaments/${s.filament.id}/favorite`,{method:'POST',body:JSON.stringify({favorite:!s.favorite})});await load();inventory();toast(s.favorite?'Removed from favorites':'Added to favorites')})}
async function printers(){app.innerHTML=shell('printers','<div class="boot"><div class="spool-logo">▣</div><strong>Reading printers…</strong></div>');bindNav();state.printers=await api('/api/printers');const u=state.printers.u1,pList=state.printers.p1s||[],manual=state.printers.manual||[],assigned=id=>state.printers.spools.find(s=>String(extra(s,'active_tray'))===String(id)),mark=kind=>`<span class="printer-icon">${printerIcon(kind)}</span>`;const removed=state.printers.removedBambu||[];const cards=[];if(u)cards.push(`<article class="card"><div class="printer-hero">${mark('u1')}<div class="printer-copy"><div class="spool-name">${esc(u.name)}</div><span class="pill ${u.state==='offline'?'':'mint'}">${esc(u.state)}</span></div><button class="printer-edit ghost-btn" data-edit-printer="${esc(u.key)}" data-printer-name="${esc(u.name)}">Edit</button></div><div class="slots">${u.slots.map(x=>`<div class="slot"><span class="slot-num">TOOL ${x.number}</span>${x.spool?`<strong>${esc(x.spool.filament?.name)}</strong><span class="spool-meta">${esc(x.spool.filament?.material)} · ${remaining(x.spool)}g</span>`:'<strong class="empty">Empty</strong>'}</div>`).join('')}</div></article>`);for(const p of pList)cards.push(`<article class="card"><div class="printer-hero">${mark('bambu')}<div class="printer-copy"><div class="spool-name">${esc(p.name||'Bambu printer')}</div><span class="pill ${String(p.state).toLowerCase()==='offline'?'':'mint'}">${esc(p.state||'linked')}</span></div><button class="printer-edit ghost-btn" data-edit-printer="${esc(p.key)}" data-printer-name="${esc(p.name||'Bambu printer')}">Edit</button></div><div class="slots">${bambuUnits(p).flatMap(u=>u.trays.map(t=>({...t, displayLabel:`${u.name} · ${t.label}` }))).map(t=>{const s=assigned(t.unique_id||t.entity_id);return`<div class="slot"><span class="slot-num">${esc(t.displayLabel)}</span>${s?`<strong>${esc(s.filament?.name)}</strong><span class="spool-meta">${esc(s.filament?.material)} · ${remaining(s)}g</span>`:`<strong>${esc(t.name||'Empty')}</strong><span class="spool-meta">${esc(t.material||'')}</span>`}</div>`}).join('')}</div></article>`);for(const p of manual)cards.push(`<article class="card"><div class="printer-hero">${mark('manual')}<div class="printer-copy"><div class="spool-name">${esc(p.name)}</div><span class="pill">MANUAL · ${esc(p.manufacturer)}</span></div><button class="printer-edit ghost-btn" data-edit-manual="${p.id}">Edit</button></div><div class="slots">${p.slots.map(x=>{const s=assigned(`manual:${p.id}:${x.number}`);return`<div class="slot"><span class="slot-num">SLOT ${x.number}</span>${s?`<strong>${esc(s.filament?.name)}</strong><span class="spool-meta">${remaining(s)}g</span>`:'<strong class="empty">Manual</strong>'}</div>`}).join('')}</div></article>`);app.innerHTML=shell('printers',`<section class="hero printer-page-head"><div><div class="eyebrow">Live workshop</div><h1>Printers</h1><p>Add, rename, reconnect, and see every loaded filament.</p></div><div class="printer-page-actions"><button class="ghost-btn" id="usage-history">Usage</button><button class="ghost-btn" id="check-print">Check print</button><button class="primary-btn" id="add-printer">Add printer</button></div></section><div class="grid">${cards.join('')||'<div class="empty-state"><b>No printers linked yet</b>Choose Add printer for guided setup.</div>'}</div>${removed.length?`<details class="card"><summary>Removed Bambu printers</summary><div class="connection-list">${removed.map(printer=>`<div class="connection-row"><div><strong>${esc(printer.name)}</strong></div><button type="button" class="ghost-btn" data-restore-printer="${esc(printer.key)}">Show again</button></div>`).join('')}</div></details>`:''}`);bindNav();$('#add-printer').onclick=addPrinterWizard;$('#usage-history').onclick=()=>go('usage');document.querySelectorAll('[data-restore-printer]').forEach(button=>button.onclick=async()=>{button.disabled=true;try{await api(`/api/printers/${encodeURIComponent(button.dataset.restorePrinter)}`,{method:'POST'});await printers();toast('Printer will appear when discovered.')}catch(error){button.disabled=false;toast(error.message,true)}});$('#check-print').onclick=preflightModal;document.querySelectorAll('[data-edit-printer]').forEach(b=>b.onclick=()=>editPrinterModal(b.dataset.editPrinter,b.dataset.printerName));document.querySelectorAll('[data-edit-manual]').forEach(b=>b.onclick=()=>editManualPrinterModal(manual.find(p=>p.id===b.dataset.editManual)));}
async function usageView(){await api('/api/usage/sync',{method:'POST',body:'{}'}).catch(()=>null);const data=await api('/api/usage');const events=data.events||[];app.innerHTML=shell('',`<button class="ghost-btn" id="back">Back to printers</button><section class="hero usage-head"><div><div class="eyebrow">Physical-roll history</div><h1>Filament usage</h1><p>Moonraker records are imported without deducting twice. Manual records can be undone.</p></div><button class="primary-btn" id="record-usage">Record usage</button></section><div class="usage-list">${events.map(x=>`<article class="card usage-row"><span class="usage-source">${x.source==='moonraker'?'AUTO':'MANUAL'}</span><div><strong>${esc(x.job_name)}</strong><span>Roll #${x.spool_id} · ${new Date(x.occurred_at).toLocaleString()}</span></div><div class="usage-grams ${x.undone?'undone':''}">${Math.round(Number(x.grams)*10)/10}g<small>${x.undone?'undone':'used'}</small></div>${x.applied_to_spool&&!x.undone?`<button class="ghost-btn" data-undo-usage="${x.id}">Undo</button>`:''}</article>`).join('')||'<div class="empty-state"><b>No usage recorded yet</b>Completed Moonraker jobs and manual adjustments will appear here.</div>'}</div>`);bindNav();$('#back').onclick=()=>go('printers');$('#record-usage').onclick=manualUsageModal;document.querySelectorAll('[data-undo-usage]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{await api(`/api/usage/${b.dataset.undoUsage}/undo`,{method:'POST',body:'{}'});await load();usageView();toast('Usage restored to the roll')}catch(e){b.disabled=false;toast(e.message,true)}})}
function preflightModal(){let row=0;modal('Check a print','Enter the sliced filament required for each physical roll.',`<div id="preflight-rows"></div><button type="button" class="ghost-btn add-requirement" id="add-requirement">Add another roll</button>`,async w=>{const requirements=[...w.querySelectorAll('.preflight-row')].map(x=>({spoolId:Number(x.querySelector('select').value),grams:Number(x.querySelector('input').value)})),result=await api('/api/preflight',{method:'POST',body:JSON.stringify({requirements})});if(!result.ready){const short=result.checks.filter(x=>!x.enough).map(x=>`${x.title} is short by ${Math.ceil(x.shortBy)} g`).join(' · ');throw new Error(short)}return`Ready to print · ${result.checks.reduce((n,x)=>n+x.needed,0)} g required`},'Check filament');const w=document.querySelector('.modal-backdrop'),list=w.querySelector('#preflight-rows'),add=()=>{const div=document.createElement('div');div.className='preflight-row';div.innerHTML=`<div class="field"><label>Physical roll</label><select>${state.spools.map(s=>`<option value="${s.id}">${esc(title(s))} · ${esc(location(s))} · ${remaining(s)}g</option>`).join('')}</select></div><div class="field"><label>Required (g)</label><input type="number" min="0.1" step="0.1" inputmode="decimal" placeholder="125"></div>${row++?'<button type="button" class="remove-requirement" aria-label="Remove">×</button>':''}`;list.append(div);const remove=div.querySelector('.remove-requirement');if(remove)remove.onclick=()=>div.remove()};w.querySelector('#add-requirement').onclick=add;add()}
function manualUsageModal(){modal('Record filament used','Use this for a printer that does not report usage automatically.',`<div class="field"><label>Print or job name</label><input id="usage-name" placeholder="Calibration cube"></div><div class="field"><label>Physical roll</label><select id="usage-spool">${state.spools.map(s=>`<option value="${s.id}">${esc(title(s))} · ${esc(location(s))} · ${remaining(s)}g</option>`).join('')}</select></div><div class="field"><label>Filament used (g)</label><input id="usage-grams" type="number" min="0.1" step="0.1" inputmode="decimal"></div>`,async w=>{await api('/api/usage/manual',{method:'POST',body:JSON.stringify({jobName:w.querySelector('#usage-name').value,spoolId:Number(w.querySelector('#usage-spool').value),grams:Number(w.querySelector('#usage-grams').value)})});return'Usage recorded'},'Deduct from roll')}
function editPrinterModal(key, name) {
  const address = `/api/printers/${encodeURIComponent(key)}`;
  const bambu = key.startsWith('bambu:');
  const canRemove = bambu || key === 'snapmaker-u1';
  modal('Edit printer', 'Give this printer the name you want shown throughout Tapintory.', `
    <div class="field"><label for="printer-name">Printer name</label><input id="printer-name" value="${esc(name)}" maxlength="60"></div>
    ${canRemove ? '<button type="button" class="danger-btn" id="remove-connected-printer">Remove printer</button>' : ''}`,
  async wrapper => {
    await api(address, { method:'PATCH', body:JSON.stringify({ name:wrapper.querySelector('#printer-name').value }) });
    return 'Printer name updated';
  }, 'Save name');
  const wrapper = document.querySelector('.modal-backdrop');
  const remove = wrapper.querySelector('#remove-connected-printer');
  if (remove) remove.onclick = async () => {
    if (!confirm(`Remove ${name} from Tapintory? Inventory and printer settings will be kept.`)) return;
    remove.disabled = true;
    try {
      await api(bambu ? address : '/api/printer-settings/snapmaker-u1', {
        method:'DELETE', ...(bambu ? { body:JSON.stringify({ name }) } : {})
      });
      wrapper.remove();
      await printers();
      toast('Printer removed from Tapintory.');
    } catch (error) {
      remove.disabled = false;
      toast(error.message, true);
    }
  };
}
function editManualPrinterModal(p){modal('Edit manual printer','Change its name, manufacturer, or number of filament slots.',`<div class="field"><label>Printer name</label><input id="manual-name" value="${esc(p.name)}"></div><div class="field"><label>Manufacturer</label><input id="manual-maker" value="${esc(p.manufacturer)}"></div><div class="field"><label>Filament slots</label><input id="manual-slots" type="number" min="1" max="16" value="${p.slots.length}"></div><button type="button" class="danger-btn" id="delete-manual">Remove printer</button>`,async w=>{await api(`/api/manual-printers/${p.id}`,{method:'PATCH',body:JSON.stringify({name:w.querySelector('#manual-name').value,manufacturer:w.querySelector('#manual-maker').value,slots:Number(w.querySelector('#manual-slots').value)})});return'Printer updated'},'Save changes');const w=document.querySelector('.modal-backdrop');w.querySelector('#delete-manual').onclick=async()=>{if(!confirm(`Remove ${p.name}? Inventory rolls will not be deleted.`))return;await api(`/api/manual-printers/${p.id}`,{method:'DELETE'});w.remove();await printers();toast('Manual printer removed')}}
async function addPrinterWizard(initialKind){const settings=await api('/api/printer-settings');const wrap=document.createElement('div');wrap.className='modal-backdrop';wrap.innerHTML='<div class="modal printer-wizard"></div>';document.body.append(wrap);const panel=wrap.firstElementChild,close=()=>wrap.remove(),head=(title,desc,back=false)=>`<div class="picker-heading"><button class="picker-back ${back?'':'hidden'}">Back</button><span>${esc(title)}</span><button class="picker-close">Cancel</button></div><p>${esc(desc)}</p>`;const bind=back=>{panel.querySelector('.picker-close').onclick=close;if(back)panel.querySelector('.picker-back').onclick=choose};
  const manual=name=>{panel.innerHTML=head(`Add ${name}`,'Direct live connection is not available yet, but Tapintory can track its filament slots manually.',true)+`<div class="support-warning"><b>Manual printer</b><span>Loading a roll will update Tapintory, but it will not send commands to the printer.</span></div><div class="field"><label>Printer name</label><input id="manual-name" value="${esc(name)}"></div><div class="field"><label>Filament slots</label><input id="manual-slots" type="number" min="1" max="16" value="1"></div><button class="primary-btn wizard-full" id="save-manual">Add manual printer</button>`;bind(true);panel.querySelector('#save-manual').onclick=async()=>{try{await api('/api/manual-printers',{method:'POST',body:JSON.stringify({name:panel.querySelector('#manual-name').value,manufacturer:name,slots:Number(panel.querySelector('#manual-slots').value)})});close();await advanceGuide('printer');await printers();toast('Manual printer added')}catch(e){toast(e.message,true)}}};
  const snapmaker=()=>{panel.innerHTML=head('Connect Snapmaker U1','Follow these steps once, then Tapintory can read its four tool heads.',true)+`<ol class="setup-steps"><li><b>Install U1 Extended Firmware</b><span>Use a supported release from the Extended Firmware project.</span></li><li><b>Enable Spoolman Integration</b><span>In Firmware Config, turn it on and enter your Spoolman address.</span></li><li><b>Enter the U1 address</b><span>This is the printer’s Moonraker address, usually http:// followed by its local IP.</span></li></ol><div class="field"><label>Snapmaker U1 address</label><input id="u1-url" value="${esc(settings.snapmakerU1Url||'')}" placeholder="http://192.168.1.50"></div><div class="modal-actions"><button class="ghost-btn" id="test">Test connection</button><button class="primary-btn" id="save">Save printer</button></div>`;bind(true);const values=()=>({kind:'snapmaker-u1',snapmakerU1Url:panel.querySelector('#u1-url').value});panel.querySelector('#test').onclick=async()=>{try{const r=await api('/api/printer-settings/test',{method:'POST',body:JSON.stringify(values())});toast(r.message)}catch(e){toast(e.message,true)}};panel.querySelector('#save').onclick=async()=>{try{await api('/api/printer-settings/test',{method:'POST',body:JSON.stringify(values())});await api('/api/printer-settings',{method:'POST',body:JSON.stringify(values())});close();await advanceGuide('printer');await printers();toast('Snapmaker U1 connected')}catch(e){toast(e.message,true)}}};
  const bambuDraft = {
    sync: settings.spoolmanSyncUrl || '', ha: settings.homeAssistantUrl || '',
    token: '', writes: settings.automaticPrinterWrites === true
  };
  const bambuPath = () => {
    panel.innerHTML = head('Connect Bambu Lab', 'Choose how to connect your filament inputs.', true) + `
      <div class="printer-choice-list" id="bambu-setup-path">
        <button type="button" class="printer-choice" id="bambu-existing"><span><strong>I use SpoolmanSync</strong><small>Enter its address and discover your printers</small></span></button>
        <button type="button" class="printer-choice" id="bambu-new"><span><strong>Set up SpoolmanSync</strong><small>Connect your printer, then come back to discover it</small></span></button>
      </div>`;
    bind(true);
    panel.querySelector('#bambu-existing').onclick = () => bambu(false);
    panel.querySelector('#bambu-new').onclick = () => bambu(true);
  };
  const bambu = firstTime => {
    const savedHomeAssistant = String(settings.homeAssistantUrl || '').replace(/\/+$/, '');
    const configured = settings.homeAssistantTokenConfigured;
    panel.innerHTML = head('Discover Bambu printers', 'Tapintory checks the connection from its server.', true) + `
      ${firstTime ? `<ol class="setup-steps">
        <li><b>Connect your printer to Home Assistant</b><span><a href="https://github.com/greghesp/ha-bambulab" target="_blank" rel="noopener noreferrer">Install the Bambu Lab integration</a> and confirm it shows your printer’s AMS trays or external spool input.</span></li>
        <li><b>Connect SpoolmanSync</b><span><a href="https://github.com/gibz104/SpoolmanSync" target="_blank" rel="noopener noreferrer">Set up SpoolmanSync</a> with Home Assistant and the same Spoolman inventory Tapintory uses.</span></li>
      </ol>` : ''}
      <div class="field"><label for="sync-url">SpoolmanSync address</label><input id="sync-url" type="url" inputmode="url" value="${esc(bambuDraft.sync)}" placeholder="http://spoolmansync:8000"></div>
      <small class="field-help">Use an address reachable from Tapintory. If Tapintory runs in Docker, use a shared service name or a reachable host address.</small>
      <label class="recovery-check"><input id="bambu-writes" type="checkbox" ${bambuDraft.writes ? 'checked' : ''}> Send filament settings through Home Assistant (optional)</label>
      <div id="bambu-write-fields" ${bambuDraft.writes ? '' : 'hidden'}>
        <p>Enter Home Assistant credentials if you want Tapintory to send settings to the printer after saving the spool assignment.</p>
        <div class="field"><label for="ha-url">Home Assistant address</label><input id="ha-url" type="url" inputmode="url" value="${esc(bambuDraft.ha)}" placeholder="http://homeassistant:8123"></div>
        <div class="field"><label for="ha-token">Home Assistant long-lived token</label><input id="ha-token" type="password" autocomplete="off" placeholder="Paste token from your Home Assistant profile"></div>
        <small class="field-help">Tapintory stores the token on its server.</small>
      </div>
      <div id="bambu-results" aria-live="polite"></div>
      <div class="modal-actions"><button type="button" class="ghost-btn" id="test">Test connection</button><button type="button" class="primary-btn" id="save">Save & discover</button></div>`;
    bind(true);
    const sync = panel.querySelector('#sync-url');
    const ha = panel.querySelector('#ha-url');
    const token = panel.querySelector('#ha-token');
    const writes = panel.querySelector('#bambu-writes');
    const writeFields = panel.querySelector('#bambu-write-fields');
    const cancel = panel.querySelector('.picker-close');
    token.value = bambuDraft.token;
    const updateTokenHint = () => {
      token.placeholder = configured && ha.value.trim().replace(/\/+$/, '') === savedHomeAssistant
        ? 'Leave blank to keep the saved token'
        : 'Paste token from your Home Assistant profile';
    };
    ha.addEventListener('input', updateTokenHint);
    writes.onchange = () => { writeFields.hidden = !writes.checked; };
    updateTokenHint();
    const test = panel.querySelector('#test');
    const save = panel.querySelector('#save');
    const back = panel.querySelector('.picker-back');
    const results = panel.querySelector('#bambu-results');
    let lastTest;
    for (const field of [sync, ha, token, writes]) field.addEventListener('input', () => {
      lastTest = null;
      results.textContent = '';
    });
    const values = () => {
      Object.assign(bambuDraft, { sync: sync.value.trim(), ha: ha.value.trim(), token: token.value.trim(), writes: writes.checked });
      return {
        kind: 'bambu', spoolmanSyncUrl: bambuDraft.sync, automaticPrinterWrites: bambuDraft.writes,
        ...(bambuDraft.writes ? { homeAssistantUrl: bambuDraft.ha, homeAssistantToken: bambuDraft.token } : {})
      };
    };
    back.onclick = () => { values(); bambuPath(); };
    const run = async shouldSave => {
      const payload = values();
      if (!payload.spoolmanSyncUrl) {
        results.textContent = 'Enter the SpoolmanSync address to continue.';
        sync.focus();
        return;
      }
      for (const control of [sync, ha, token, writes, test, save, back]) control.disabled = true;
      const body = JSON.stringify(payload);
      try {
        let connection;
        if (shouldSave && lastTest?.body === body && Date.now() - lastTest.completedAt < 30_000) {
          connection = lastTest.connection;
        } else {
          results.textContent = 'Checking printer connections…';
          connection = await api('/api/printer-settings/test', { method: 'POST', body });
        }
        if (!wrap.isConnected) return;
        const labels = { online: 'Ready', attention: 'Check setup', offline: 'Unavailable' };
        results.innerHTML = `<p>${esc(connection.message)}</p>${
          connection.checks?.length ? `<div class="connection-list">${connection.checks.map(check =>
            `<div class="connection-row"><span class="connection-state ${check.status === 'online' ? '' : 'offline'}"></span><div><strong>${esc(check.name)} · ${esc(labels[check.status] || check.status)}</strong><small>${esc(check.message)}</small></div></div>`
          ).join('')}</div>` : ''
        }`;
        const writeCheck = connection.checks?.find(check => check.name === 'Automatic printer updates');
        const writeCheckFailed = payload.automaticPrinterWrites && writeCheck && writeCheck.status !== 'online';
        lastTest = connection.connected && !writeCheckFailed ? { body, connection, completedAt: Date.now() } : null;
        if (!shouldSave || !connection.connected) return;
        if (writeCheckFailed) {
          const hint = document.createElement('p');
          hint.textContent = 'Correct the Home Assistant settings or turn off automatic printer settings to continue with spool assignments.';
          results.append(hint);
          return;
        }
        cancel.disabled = true;
        await api('/api/printer-settings', { method: 'POST', body });
        bambuDraft.token = '';
        token.value = '';
        lastTest = null;
        if (!wrap.isConnected) return;
        const inTutorial = workshopGuide?.step === 'printer';
        await advanceGuide('printer');
        await printers();
        if (inTutorial) { close(); toast(connection.message); return; }
        const spools = state.spools.filter(spool => !spool.archived);
        panel.innerHTML = head('Bambu printers connected', 'Open a spool and choose the filament input that holds it.') +
          (spools.length ? `<div class="field"><label for="bambu-spool">Choose a spool to assign</label><select id="bambu-spool">${spools.map(spool =>
            `<option value="${esc(spool.id)}">${esc(title(spool))} · ${esc(location(spool))}</option>`
          ).join('')}</select></div>` : '<p>Add a spool to your inventory to assign it to a printer.</p>') +
          `<div class="modal-actions"><button type="button" class="ghost-btn" id="bambu-done">Done</button><button type="button" class="primary-btn" id="bambu-next">${spools.length ? 'Choose filament input' : 'Open inventory'}</button></div>`;
        bind(false);
        panel.querySelector('.picker-close').textContent = 'Close';
        panel.querySelector('#bambu-done').onclick = close;
        panel.querySelector('#bambu-next').onclick = async () => {
          const spool = spools.find(item => String(item.id) === panel.querySelector('#bambu-spool')?.value);
          close();
          if (!spool) { go('inventory'); return; }
          try { await loadPrinterModal(spool, 'bambu'); } catch (e) { toast(e.message, true); }
        };
      } catch (e) {
        lastTest = null;
        results.textContent = e.message || 'Printer setup could not finish. Try again.';
      } finally {
        for (const control of [sync, ha, token, writes, test, save, back, cancel]) control.disabled = false;
      }
    };
    test.onclick = () => run(false);
    save.onclick = () => run(true);
  };
  const choose=()=>{panel.innerHTML=head('Add a printer','Choose the printer family. Tapintory will show the exact connection path.')+`<div class="printer-choice-list">${[['bambu','Bambu Lab','AMS and external spool'],['snapmaker','Snapmaker U1','Four-tool changer'],['prusa','Prusa','Manual tracking'],['creality','Creality','Manual tracking'],['anycubic','Anycubic','Manual tracking'],['klipper','Klipper / Moonraker','Manual tracking'],['other','Other printer','Manual tracking']].map(([id,name,sub])=>`<button class="printer-choice" data-kind="${id}"><span class="printer-choice-icon">${printerIcon(id==='bambu'?'bambu':id==='snapmaker'?'u1':'manual')}</span><span><strong>${name}</strong><small>${sub}</small></span></button>`).join('')}</div>`;bind(false);panel.querySelectorAll('[data-kind]').forEach(b=>b.onclick=()=>b.dataset.kind==='bambu'?(settings.spoolmanSyncUrl?bambu(false):bambuPath()):b.dataset.kind==='snapmaker'?snapmaker():manual(b.querySelector('strong').textContent))};if(initialKind==='bambu')bambu(false);else if(initialKind==='snapmaker-u1')snapmaker();else choose();}
function storage(){const groups={};state.spools.filter(s=>!extra(s,'active_tray')&&!String(s.location||'').toLowerCase().includes('snapmaker u1')).forEach(s=>(groups[location(s)]??=[]).push(s));app.innerHTML=shell('storage',`<section class="hero"><div><div class="eyebrow">Everything not loaded</div><h1>Storage</h1><p>General storage, shelves, dry boxes, and future room locations.</p></div></section>${Object.entries(groups).map(([name,spools])=>`<section class="card storage-group"><div class="storage-title"><h3>${esc(name)}</h3><span class="pill">${spools.length} spools</span></div><div class="grid">${spools.map(spoolCard).join('')}</div></section>`).join('')||'<div class="empty-state"><b>No stored spools</b>Move a spool to storage from its detail page.</div>'}`);bindNav();bindSpools();}
async function settingsView(){app.innerHTML=shell('settings','<div class="boot"><div class="spool-logo">⚙</div><strong>Opening settings…</strong></div>');bindNav();const [settings,connections,printerData]=await Promise.all([api('/api/settings'),api('/api/printer-settings'),api('/api/printers')]);state.preferences=settings;const connected=(printerData.u1?1:0)+(printerData.p1s?.length||0)+(printerData.manual?.length||0);app.innerHTML=shell('settings',`<section class="hero"><div><div class="eyebrow">Workshop controls</div><h1>Settings</h1><p>Manage defaults, connections, security, and application information.</p></div></section><section class="settings-section card"><div class="settings-title"><div><h2>Inventory defaults</h2><p>Used whenever a new roll or restored spool is created.</p></div></div><div class="row"><div class="field"><label>Default roll weight</label><input id="setting-weight" type="number" min="1" value="${Math.round(settings.defaultRollWeight*10)/10}"></div><div class="field"><label>Weight unit</label><select id="setting-unit"><option value="g" ${settings.weightUnit==='g'?'selected':''}>Grams</option><option value="oz" ${settings.weightUnit==='oz'?'selected':''}>Ounces</option></select></div></div><div class="field"><label>Default storage location</label><input id="setting-location" value="${esc(settings.defaultStorageLocation)}"></div><button class="primary-btn" id="save-defaults">Save defaults</button></section><section class="settings-section card"><div class="settings-title"><div><h2>Printer connections</h2><p>${connected} printer${connected===1?'':'s'} currently available.</p></div><button class="ghost-btn" id="settings-add-printer">Add</button></div><div class="connection-list">${printerData.u1?connectionRow('snapmaker-u1',printerData.u1.name,printerData.u1.state,connections.snapmakerU1Url):''}${(printerData.p1s||[]).length?connectionRow('bambu','Bambu Lab / SpoolmanSync',`${printerData.p1s.length} discovered`,connections.spoolmanSyncUrl):''}${(printerData.manual||[]).map(p=>`<div class="connection-row"><span class="connection-state manual"></span><div><strong>${esc(p.name)}</strong><small>${esc(p.manufacturer)} · ${p.slots.length} manual slot${p.slots.length===1?'':'s'}</small></div><button class="ghost-btn" data-open-printer="1">Open</button></div>`).join('')||''}${!connected?'<div class="empty-state"><b>No printers configured</b>Add a connected or manual printer.</div>':''}</div></section><section class="settings-section card"><div class="settings-title"><div><h2>Supported connections</h2><p>Live support is intentionally clear and honest.</p></div></div><div class="support-matrix"><div><b>Bambu Lab</b><span>Filament assignments through SpoolmanSync; optional printer settings through Home Assistant</span></div><div><b>Snapmaker U1</b><span>Live through Extended Firmware + Moonraker</span></div><div><b>Prusa, Creality, Anycubic, other</b><span>Manual slots; live adapters planned</span></div></div></section><section class="settings-section card"><div class="settings-title"><div><h2>Account & app</h2><p>Tapintory ${esc(settings.version)} · Protected owner access</p></div></div><button class="ghost-btn settings-signout" id="settings-signout">Sign out</button><div class="legal-notice"><b>Free and open-source software</b><span>Copyright © 2026 Tapintory contributors. Licensed under GNU AGPL version 3, without warranty.</span><div><a href="/tapintory-source.tar.gz" download>Download source</a><a href="/LICENSE.txt" target="_blank" rel="noopener">View license</a></div></div></section>`);bindNav();$('#settings-add-printer').onclick=addPrinterWizard;document.querySelectorAll('[data-open-printer]').forEach(b=>b.onclick=()=>go('printers'));$('#settings-signout').onclick=$('#sign-out').onclick;$('#save-defaults').onclick=async()=>{const weight=Number($('#setting-weight').value),unit=$('#setting-unit').value,grams=unit==='oz'?weight*28.3495:weight,location=$('#setting-location').value;await api('/api/settings',{method:'PATCH',body:JSON.stringify({defaultRollWeight:grams,defaultStorageLocation:location,weightUnit:unit})});state.preferences={defaultRollWeight:grams,defaultStorageLocation:location,weightUnit:unit};toast('Defaults saved')};document.querySelectorAll('[data-test-connection]').forEach(b=>b.onclick=()=>testConnection(b.dataset.testConnection,connections));document.querySelectorAll('[data-edit-connection]').forEach(b=>b.onclick=()=>addPrinterWizard(b.dataset.editConnection));document.querySelectorAll('[data-remove-connection]').forEach(b=>b.onclick=async()=>{const kind=b.dataset.removeConnection;if(!confirm(`Disconnect ${kind==='bambu'?'Bambu Lab':'Snapmaker U1'}? Inventory will not be deleted.`))return;await api(`/api/printer-settings/${kind}`,{method:'DELETE'});await settingsView();toast('Printer connection removed')})}
function connectionRow(kind,name,state,address){const offline=String(state).toLowerCase()==='offline';return`<div class="connection-row"><span class="connection-state ${offline?'offline':''}"></span><div><strong>${esc(name)}</strong><small>${esc(state||'Connected')} · ${esc(address||'Configured')}</small></div><div class="connection-actions"><button class="ghost-btn" data-test-connection="${kind}">Test</button><button class="ghost-btn" data-edit-connection="${kind}">Edit</button><button class="icon-danger" data-remove-connection="${kind}" aria-label="Disconnect">×</button></div></div>`}
async function attachTutorialPanel(){const sections=document.querySelectorAll('.settings-section'),account=sections[sections.length-1],section=document.createElement('section');section.className='settings-section card';section.innerHTML='<div class="settings-title"><div><h2>Help & tutorial</h2><p>Get step-by-step help with the real printer, inventory, and NFC controls.</p></div><button class="ghost-btn" id="replay-tutorial">Replay</button></div><span class="muted">Use the guide to set up real equipment and inventory.</span>';account.parentNode.insertBefore(section,account);$('#replay-tutorial').onclick=startWorkshopGuide}
async function testConnection(kind,connections){try{const payload=kind==='bambu'?{kind:'bambu',spoolmanSyncUrl:connections.spoolmanSyncUrl,homeAssistantUrl:connections.homeAssistantUrl,automaticPrinterWrites:connections.automaticPrinterWrites}:{kind:'snapmaker-u1',snapmakerU1Url:connections.snapmakerU1Url};const result=await api('/api/printer-settings/test',{method:'POST',body:JSON.stringify(payload)});toast(result.message,result.connected===false)}catch(e){toast(`Connection failed: ${e.message}`,true)}}
async function attachBackupPanel(){const settings=await api('/api/settings'),sections=document.querySelectorAll('.settings-section'),account=sections[sections.length-1],section=document.createElement('section');section.className='settings-section card';section.innerHTML=`<div class="settings-title"><div><h2>Backup & restore</h2><p>Automatic daily backups keep the latest ${settings.backupRetention}. Last: ${settings.lastAutomaticBackup?new Date(settings.lastAutomaticBackup).toLocaleString():'Not created yet'}.</p></div></div><div class="backup-actions"><button class="primary-btn" id="download-backup">Download full backup</button><button class="ghost-btn" id="run-backup">Back up now</button><label class="ghost-btn file-button">Restore from file<input id="restore-file" type="file" accept="application/json,.json"></label></div><div class="migration-note"><b>Database schema ${settings.schemaVersion}</b><span>Migrations are tracked and applied once during upgrades.</span></div>`;account.parentNode.insertBefore(section,account);$('#download-backup').onclick=async()=>{const r=await fetch('/api/backup/download');if(!r.ok){toast('Backup download failed',true);return}const blob=await r.blob(),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=(r.headers.get('content-disposition')?.match(/filename="([^"]+)/)?.[1])||'tapintory-backup.json';a.click();URL.revokeObjectURL(a.href);toast('Backup downloaded')};$('#run-backup').onclick=async()=>{const b=$('#run-backup');b.disabled=true;try{await api('/api/backup/run',{method:'POST',body:'{}'});toast('Server backup created');await settingsView();await attachBackupPanel()}catch(e){b.disabled=false;toast(e.message,true)}};$('#restore-file').onchange=async e=>{const file=e.target.files[0];if(!file)return;try{const backup=JSON.parse(await file.text()),preview=await api('/api/restore/preview',{method:'POST',body:JSON.stringify({backup})});restoreConfirmModal(backup,preview)}catch(error){toast(error.message||'Could not read backup',true)}}}
function parseCsv(text){const rows=[];let row=[],cell='',quoted=false;for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'&&quoted&&text[i+1]==='"'){cell+='"';i++}else if(c==='"')quoted=!quoted;else if(c===','&&!quoted){row.push(cell);cell=''}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell=''}else cell+=c}row.push(cell);if(row.some(x=>x.trim()))rows.push(row);const headers=(rows.shift()||[]).map(x=>x.trim().toLowerCase());return rows.map(values=>Object.fromEntries(headers.map((h,i)=>[h,values[i]??''])))}
async function attachImportPanel(){const sections=document.querySelectorAll('.settings-section'),account=sections[sections.length-1],section=document.createElement('section');section.className='settings-section card';section.innerHTML=`<div class="settings-title"><div><h2>Import & export</h2><p>Move inventory in bulk with a spreadsheet-friendly CSV file.</p></div></div><div class="backup-actions"><a class="primary-btn file-button" href="/api/inventory/export.csv" download>Export inventory CSV</a><a class="ghost-btn file-button" href="/api/inventory/template.csv" download>Download template</a><label class="ghost-btn file-button">Import CSV<input id="inventory-csv" type="file" accept="text/csv,.csv"></label></div>`;account.parentNode.insertBefore(section,account);$('#inventory-csv').onchange=async e=>{const file=e.target.files[0];if(!file)return;try{const rows=parseCsv(await file.text()),preview=await api('/api/inventory/import',{method:'POST',body:JSON.stringify({rows,preview:true})});if(preview.errors.length){toast(`${preview.errors.length} row${preview.errors.length===1?' has':'s have'} errors. Nothing was imported.`,true);return}if(!confirm(`Add ${preview.physicalRolls} physical roll${preview.physicalRolls===1?'':'s'} from ${preview.validRows} CSV row${preview.validRows===1?'':'s'}?`))return;const result=await api('/api/inventory/import',{method:'POST',body:JSON.stringify({rows,preview:false})});await load();toast(`${result.createdRolls} rolls imported`)}catch(error){toast(error.message||'Could not import CSV',true)}finally{e.target.value=''}}}
function restoreConfirmModal(backup,preview){modal('Restore backup','Tapintory will merge missing data and keep everything already in this installation.',`<div class="restore-summary"><div><strong>${preview.backupSpools}</strong><span>rolls in backup</span></div><div><strong>${preview.spoolsToCreate}</strong><span>missing rolls to add</span></div><div><strong>${preview.filamentsToCreate}</strong><span>new filaments</span></div></div><div class="support-warning"><b>No existing data will be deleted</b><span>${esc(preview.note)}</span></div><label class="recovery-check"><input id="confirm-restore" type="checkbox"> I reviewed the restore preview</label>`,async w=>{if(!w.querySelector('#confirm-restore').checked)throw new Error('Confirm that you reviewed the restore preview.');const result=await api('/api/restore/apply',{method:'POST',body:JSON.stringify({backup})});return`Restore complete: ${result.createdSpools} rolls added`},'Merge backup')}
async function attachHealthPanel(){const health=await api('/api/diagnostics'),sections=document.querySelectorAll('.settings-section'),account=sections[sections.length-1],section=document.createElement('section');section.className='settings-section card';section.innerHTML=`<div class="settings-title"><div><h2>System health</h2><p>Checked ${new Date(health.checkedAt).toLocaleTimeString()} · ${health.overall==='healthy'?'Everything available':'One or more services need attention'}</p></div><button class="ghost-btn" id="retry-health">Check again</button></div><div class="health-list">${health.services.map(s=>`<div class="health-row"><span class="health-dot ${s.status}"></span><div><strong>${esc(s.name)}</strong><small>${esc(s.message)}${s.latencyMs!=null?` · ${s.latencyMs} ms`:''}</small></div>${s.status==='offline'?'<button class="ghost-btn" data-route="settings">Fix</button>':''}</div>`).join('')}</div>`;account.parentNode.insertBefore(section,account);$('#retry-health').onclick=async()=>{const b=$('#retry-health');b.disabled=true;try{await settingsView();await attachHealthPanel();await attachImportPanel();await attachBackupPanel();toast('Health check refreshed')}catch(e){b.disabled=false;toast(e.message,true)}};bindNav()}
const BAMBU_PROFILES=[
  ['Bambu Lab',[
    ['GFA00','Bambu PLA Basic (GFA00)'],['GFA01','Bambu PLA Matte (GFA01)'],['GFA05','Bambu PLA Silk (GFA05)'],['GFA06','Bambu PLA Silk+ (GFA06)'],
    ['GFA02','Bambu PLA Metal (GFA02)'],['GFA07','Bambu PLA Marble (GFA07)'],['GFA08','Bambu PLA Sparkle (GFA08)'],['GFA09','Bambu PLA Tough (GFA09)'],
    ['GFA10','Bambu PLA Tough+ (GFA10)'],['GFA12','Bambu PLA Glow (GFA12)'],['GFA15','Bambu PLA Galaxy (GFA15)'],['GFA16','Bambu PLA Wood (GFA16)'],
    ['GFA17','Bambu PLA Translucent (GFA17)'],['GFG00','Bambu PETG Basic (GFG00)'],['GFG01','Bambu PETG Translucent (GFG01)'],['GFG02','Bambu PETG HF (GFG02)'],
    ['GFB00','Bambu ABS (GFB00)'],['GFB01','Bambu ASA (GFB01)'],['GFU01','Bambu TPU 95A (GFU01)']
  ]],
  ['Generic & Third-Party',[
    ['GFL05','Overture Matte PLA (GFL05)'],['GFL99','Generic PLA (GFL99)'],['GFG99','Generic PETG (GFG99)'],['GFB99','Generic ABS (GFB99)'],
    ['GFB98','Generic ASA (GFB98)'],['GFU99','Generic TPU (GFU99)'],['GFN99','Generic PA (GFN99)'],['GFC99','Generic PC (GFC99)'],
    ['GFS99','Generic PVA (GFS99)'],['GFS98','Generic HIPS (GFS98)']
  ]]
];
const BAMBU_PROFILE_LABELS=Object.fromEntries(BAMBU_PROFILES.flatMap(([,items])=>items));
const MATERIAL_DEFAULTS={
  PLA:{density:1.24,min:190,max:240,target:215,bed:60,dryTemp:50,dryHrs:8},
  PETG:{density:1.27,min:220,max:260,target:240,bed:75,dryTemp:65,dryHrs:8},
  ABS:{density:1.04,min:240,max:280,target:260,bed:100,dryTemp:80,dryHrs:8},
  ASA:{density:1.07,min:240,max:280,target:260,bed:100,dryTemp:80,dryHrs:8},
  TPU:{density:1.21,min:200,max:240,target:225,bed:45,dryTemp:55,dryHrs:8},
  PA:{density:1.14,min:250,max:290,target:270,bed:100,dryTemp:80,dryHrs:12},
  PC:{density:1.20,min:260,max:300,target:280,bed:105,dryTemp:80,dryHrs:12},
  PVA:{density:1.23,min:190,max:220,target:205,bed:50,dryTemp:45,dryHrs:10},
  HIPS:{density:1.04,min:220,max:250,target:235,bed:100,dryTemp:65,dryHrs:6}
};
function autoBambuProfile(brand='',material='PLA',finish='',colorName=''){
  const mat=String(material||'PLA').toUpperCase(),vendor=String(brand||'').toLowerCase(),name=`${finish||''} ${colorName||''}`.toLowerCase();
  const isBambu=vendor.includes('bambu'),isMatte=name.includes('matte'),isClear=name.includes('transparent')||name.includes('translucent');
  const generic={PLA:'GFL99',PETG:'GFG99',ABS:'GFB99',ASA:'GFB98',TPU:'GFU99',PA:'GFN99',PC:'GFC99',PVA:'GFS99',HIPS:'GFS98'};
  let profile=generic[mat]||'GFL99';
  if(isBambu&&mat==='PLA'){
    profile=isMatte?'GFA01':name.includes('silk+')?'GFA06':name.includes('silk')?'GFA05':name.includes('metal')?'GFA02':name.includes('marble')?'GFA07':name.includes('sparkle')?'GFA08':name.includes('tough+')?'GFA10':name.includes('tough')?'GFA09':name.includes('glow')?'GFA12':name.includes('galaxy')?'GFA15':name.includes('wood')?'GFA16':isClear?'GFA17':'GFA00';
  }
  if(isBambu&&mat==='PETG')profile=isClear?'GFG01':name.includes('hf')?'GFG02':'GFG00';
  if(isBambu&&mat==='ABS')profile='GFB00';
  if(isBambu&&mat==='ASA')profile='GFB01';
  if(isBambu&&mat==='TPU')profile='GFU01';
  if(vendor.includes('overture')&&mat==='PLA'&&isMatte)profile='GFL05';
  return profile;
}
function advancedOptionsMarkup(prefix,values={},ids={}){
  const tareId=ids.tare||`${prefix}-tare`,productId=ids.product||`${prefix}-product`;
  const profile=String(values.bambuProfile||'').trim().toUpperCase(),knownProfile=!profile||Boolean(BAMBU_PROFILE_LABELS[profile]),selectVal=knownProfile?profile:'__custom__';
  const numVal=v=>(v===0||v)?String(v):'';
  return `
    <div class="advanced-intro"><b>Auto-assigned printer settings</b><span>Saved on this filament and sent automatically to compatible printers (Bambu AMS &amp; Snapmaker U1) when loaded or scanned.</span></div>
    <div class="advanced-group">
      <div class="advanced-group-title">Printer profile</div>
      <div class="field"><label>Bambu AMS filament profile</label><select id="${prefix}-bambu-profile"><option value="" ${selectVal===''?'selected':''}>Auto-detect from brand &amp; material</option>${BAMBU_PROFILES.map(([group,items])=>`<optgroup label="${esc(group)}">${items.map(([code,label])=>`<option value="${code}" ${selectVal===code?'selected':''}>${esc(label)}</option>`).join('')}</optgroup>`).join('')}<option value="__custom__" ${selectVal==='__custom__'?'selected':''}>Custom profile ID…</option></select><small class="field-help" id="${prefix}-profile-preview"></small></div>
      <div class="field ${selectVal==='__custom__'?'':'hidden'}" id="${prefix}-bambu-custom-field"><label>Custom Bambu profile ID</label><input id="${prefix}-bambu-custom" value="${esc(knownProfile?'':profile)}" maxlength="32" spellcheck="false" placeholder="e.g. GFA01 or GFL99"></div>
    </div>
    <div class="advanced-group">
      <div class="advanced-group-title">Temperatures (°C)</div>
      <div class="row">
        <div class="field"><label>Nozzle target (°C)</label><input id="${prefix}-extruder-temp" type="number" min="100" max="400" step="1" inputmode="numeric" value="${esc(numVal(values.extruderTemp))}" placeholder="215"></div>
        <div class="field"><label>Bed temp (°C)</label><input id="${prefix}-bed-temp" type="number" min="0" max="180" step="1" inputmode="numeric" value="${esc(numVal(values.bedTemp))}" placeholder="60"></div>
      </div>
      <div class="row">
        <div class="field"><label>Nozzle min (°C)</label><input id="${prefix}-nozzle-min" type="number" min="100" max="400" step="1" inputmode="numeric" value="${esc(numVal(values.nozzleTempMin))}" placeholder="190"></div>
        <div class="field"><label>Nozzle max (°C)</label><input id="${prefix}-nozzle-max" type="number" min="100" max="400" step="1" inputmode="numeric" value="${esc(numVal(values.nozzleTempMax))}" placeholder="240"></div>
      </div>
      <small class="field-help">Leave min/max blank to derive from your nozzle target or material defaults.</small>
    </div>
    <div class="advanced-group">
      <div class="advanced-group-title">Physical specs</div>
      <div class="row">
        <div class="field"><label>Diameter (mm)</label><input id="${prefix}-diameter" type="number" min="0.5" max="5" step="0.01" inputmode="decimal" value="${esc(numVal(values.diameter))}" placeholder="1.75"></div>
        <div class="field"><label>Density (g/cm³)</label><input id="${prefix}-density" type="number" min="0.1" max="10" step="0.01" inputmode="decimal" value="${esc(numVal(values.density))}" placeholder="1.24"></div>
      </div>
      <div class="row">
        <div class="field"><label>Empty spool (g)</label><input id="${tareId}" type="number" min="0" inputmode="numeric" value="${esc(numVal(values.tareWeight))}" placeholder="250"></div>
        <div class="field"><label>Product code</label><input id="${productId}" value="${esc(values.productCode||'')}" placeholder="Optional"></div>
      </div>
    </div>
    <div class="advanced-group">
      <div class="advanced-group-title">Slicer &amp; drying metadata</div>
      <div class="row">
        <div class="field"><label>Drying temp (°C)</label><input id="${prefix}-drying-temp" type="number" min="20" max="150" step="1" inputmode="numeric" value="${esc(numVal(values.dryingTemp))}" placeholder="50"></div>
        <div class="field"><label>Drying time (hrs)</label><input id="${prefix}-drying-hours" type="number" min="0.5" max="72" step="0.5" inputmode="decimal" value="${esc(numVal(values.dryingTimeHours))}" placeholder="8"></div>
      </div>
      <div class="row">
        <div class="field"><label>Flow ratio</label><input id="${prefix}-flow-ratio" type="number" min="0.5" max="1.5" step="0.01" inputmode="decimal" value="${esc(numVal(values.flowRatio))}" placeholder="0.98"></div>
        <div class="field"><label>K-factor / PA</label><input id="${prefix}-k-factor" type="number" min="0" max="1" step="0.001" inputmode="decimal" value="${esc(numVal(values.kFactor))}" placeholder="0.020"></div>
      </div>
      <div class="field"><label>Printer / slicer notes</label><textarea id="${prefix}-notes" rows="2" maxlength="500" placeholder="Optional profile notes, retraction, or chamber hints">${esc(values.notes||'')}</textarea></div>
    </div>
    <button type="button" class="ghost-btn reset-advanced-btn" id="${prefix}-reset-advanced">Reset advanced options</button>
  `;
}
function bindAdvancedTabs(w,{prefix,getBrand,getMaterial,getFinish,getColor,tareSel,productSel}){
  const tabs=w.querySelectorAll('[data-modal-tab]'),panels=w.querySelectorAll('[data-modal-panel]'),badge=w.querySelector('[data-advanced-count]');
  const q=id=>w.querySelector(`#${prefix}-${id}`),profileSel=q('bambu-profile'),customField=q('bambu-custom-field'),customInput=q('bambu-custom'),preview=q('profile-preview');
  const setTab=name=>{
    tabs.forEach(btn=>{const active=btn.dataset.modalTab===name;btn.classList.toggle('active',active);btn.setAttribute('aria-selected',active?'true':'false')});
    panels.forEach(p=>{const active=p.dataset.modalPanel===name;p.classList.toggle('hidden',!active);p.setAttribute('aria-hidden',active?'false':'true')});
  };
  tabs.forEach(btn=>btn.onclick=()=>setTab(btn.dataset.modalTab));
  const readNum=el=>{const v=String(el?.value??'').trim();return v===''?null:Number(v)};
  const readAdvanced=()=>{
    const sel=profileSel.value,bambuProfile=sel==='__custom__'?customInput.value.trim().toUpperCase()||null:(sel||null);
    return {
      bambuProfile,
      extruderTemp:readNum(q('extruder-temp')),
      bedTemp:readNum(q('bed-temp')),
      nozzleTempMin:readNum(q('nozzle-min')),
      nozzleTempMax:readNum(q('nozzle-max')),
      diameter:readNum(q('diameter')),
      density:readNum(q('density')),
      tareWeight:readNum(w.querySelector(tareSel)),
      productCode:String(w.querySelector(productSel)?.value||'').trim(),
      dryingTemp:readNum(q('drying-temp')),
      dryingTimeHours:readNum(q('drying-hours')),
      flowRatio:readNum(q('flow-ratio')),
      kFactor:readNum(q('k-factor')),
      notes:String(q('notes')?.value||'').trim()
    };
  };
  const refresh=()=>{
    const mat=String(getMaterial()||'PLA').toUpperCase(),d=MATERIAL_DEFAULTS[mat]||MATERIAL_DEFAULTS.PLA;
    const isCustom=profileSel.value==='__custom__';
    customField.classList.toggle('hidden',!isCustom);
    const autoCode=autoBambuProfile(getBrand(),mat,getFinish(),getColor()),autoLabel=BAMBU_PROFILE_LABELS[autoCode]||autoCode;
    if(!profileSel.value)preview.textContent=`Auto-detect currently uses ${autoLabel}.`;
    else if(isCustom)preview.textContent='Enter the exact Bambu filament code (for example GFA01 or GFL99).';
    else preview.textContent=`Overrides auto-detect with ${BAMBU_PROFILE_LABELS[profileSel.value]||profileSel.value}.`;
    q('extruder-temp').placeholder=`Auto (${d.target})`;
    q('bed-temp').placeholder=`Auto (${d.bed})`;
    q('nozzle-min').placeholder=`Auto (${d.min})`;
    q('nozzle-max').placeholder=`Auto (${d.max})`;
    q('density').placeholder=`Auto (${d.density})`;
    q('drying-temp').placeholder=`${d.dryTemp}`;
    q('drying-hours').placeholder=`${d.dryHrs}`;
    const adv=readAdvanced();
    const count=[adv.bambuProfile,adv.extruderTemp,adv.bedTemp,adv.nozzleTempMin,adv.nozzleTempMax,adv.diameter&&adv.diameter!==1.75?adv.diameter:null,adv.density&&Math.abs(adv.density-d.density)>0.001?adv.density:null,adv.tareWeight,adv.productCode,adv.dryingTemp,adv.dryingTimeHours,adv.flowRatio,adv.kFactor,adv.notes].filter(x=>x!==null&&x!=='').length;
    if(badge){badge.textContent=count?String(count):'';badge.classList.toggle('hidden',!count)}
  };
  w.querySelector(`[data-modal-panel="advanced"]`).addEventListener('input',refresh);
  w.querySelector(`[data-modal-panel="advanced"]`).addEventListener('change',refresh);
  q('reset-advanced').onclick=()=>{
    profileSel.value='';customInput.value='';
    ['extruder-temp','bed-temp','nozzle-min','nozzle-max','diameter','density','drying-temp','drying-hours','flow-ratio','k-factor','notes'].forEach(id=>q(id).value='');
    const tare=w.querySelector(tareSel),prod=w.querySelector(productSel);
    if(tare)tare.value='';if(prod)prod.value='';
    refresh();toast('Advanced options cleared');
  };
  refresh();
  return {readAdvanced,refresh,setTab};
}
function printerSettingsSummary(s){
  const ps=s?.printerSettings||{},f=s?.filament||{},mat=String(f.material||'PLA').toUpperCase(),def=MATERIAL_DEFAULTS[mat]||MATERIAL_DEFAULTS.PLA;
  const items=[];
  if(ps.bambuProfile)items.push(['AMS Profile',BAMBU_PROFILE_LABELS[ps.bambuProfile]||ps.bambuProfile]);
  if(ps.extruderTemp!=null||ps.nozzleTempMin!=null||ps.nozzleTempMax!=null){
    const range=(ps.nozzleTempMin!=null||ps.nozzleTempMax!=null)?`${ps.nozzleTempMin??def.min}–${ps.nozzleTempMax??def.max}°C`:'';
    const text=ps.extruderTemp!=null?(range?`${ps.extruderTemp}°C (${range})`:`${ps.extruderTemp}°C`):range;
    items.push(['Nozzle',text]);
  }
  if(ps.bedTemp!=null)items.push(['Bed',`${ps.bedTemp}°C`]);
  if(ps.diameter&&Math.abs(Number(ps.diameter)-1.75)>0.001)items.push(['Diameter',`${ps.diameter} mm`]);
  if(ps.density&&Math.abs(Number(ps.density)-def.density)>0.005)items.push(['Density',`${ps.density} g/cm³`]);
  if(ps.dryingTemp!=null||ps.dryingTimeHours!=null)items.push(['Drying',[ps.dryingTemp!=null?`${ps.dryingTemp}°C`:'',ps.dryingTimeHours!=null?`${ps.dryingTimeHours}h`:''].filter(Boolean).join(' · ')]);
  if(ps.flowRatio!=null)items.push(['Flow ratio',String(ps.flowRatio)]);
  if(ps.kFactor!=null)items.push(['K-factor',String(ps.kFactor)]);
  if(!items.length&&!ps.notes)return'';
  return `<section class="printer-prefs-card"><div class="printer-prefs-head"><span>Preferred printer settings</span><small>Auto-assigned on load</small></div>${items.length?`<div class="printer-prefs-grid">${items.map(([k,v])=>`<div><small>${esc(k)}</small><strong>${esc(v)}</strong></div>`).join('')}</div>`:''}${ps.notes?`<p class="printer-prefs-note">${esc(ps.notes)}</p>`:''}</section>`;
}
function filamentDetail(id){const group=groupedSpools().find(g=>String(g.filamentId)===String(id));if(!group)return inventory();const s=group.sample,total=group.rolls.reduce((n,x)=>n+remaining(x),0),places=locationCounts(group.rolls);app.innerHTML=shell('',`<button class="ghost-btn" id="back">Back</button><section class="card filament-group-head"><span class="color-dot" style="background:${color(s)}"></span><div><div class="eyebrow">${group.rolls.length} physical roll${group.rolls.length===1?'':'s'}</div><h1>${esc(title(s))}</h1><div class="group-heading-meta"><span class="pill purple">${esc(s.filament?.material)}</span><button class="favorite-button ${s.favorite?'active':''}" id="group-favorite" aria-label="${s.favorite?'Remove favorite':'Add favorite'}">★</button><button class="ghost-btn group-edit" id="group-edit">Edit</button></div></div></section><div class="summary"><div class="metric"><strong>${group.rolls.length}</strong><span>rolls</span></div><div class="metric"><strong>${total}g</strong><span>combined weight</span></div><div class="metric"><strong>${places.length}</strong><span>locations</span></div></div><div class="location-chips">${places.map(([name,count])=>`<span>${esc(name)}${count>1?` <b>×${count}</b>`:''}</span>`).join('')}</div>${printerSettingsSummary(s)}<div class="section-head"><h2>Individual rolls</h2><span>Each roll has its own weight</span></div><div class="roll-list">${group.rolls.map((roll,index)=>{const tagged=(roll.tags||[]).length||extra(roll,'card_uids');return`<article class="card individual-roll clickable" data-spool="${roll.id}"><span class="roll-index">${index+1}</span><div><strong>${esc(location(roll))}</strong><span>${tagged?'NFC linked':'No tag'} · Roll #${roll.id}</span></div><div class="individual-roll-actions"><button class="roll-weight-button" data-roll-weight="${roll.id}" aria-label="Edit remaining weight for roll ${index+1}"><strong>${remaining(roll)}g</strong><small>Edit weight</small></button><button class="ghost-btn" data-mark-empty="${roll.id}">Mark as empty</button></div></article>`}).join('')}</div>`);bindNav();$('#back').onclick=()=>go('inventory');$('#group-edit').onclick=()=>editFilamentModal(s);$('#group-favorite').onclick=async()=>{await api(`/api/filaments/${s.filament.id}/favorite`,{method:'POST',body:JSON.stringify({favorite:!s.favorite})});await load();filamentDetail(id);toast(s.favorite?'Removed from favorites':'Added to favorites')};bindSpools();document.querySelectorAll('[data-roll-weight]').forEach(b=>b.onclick=e=>{e.stopPropagation();const roll=group.rolls.find(x=>String(x.id)===b.dataset.rollWeight);if(roll)weightModal(roll)});document.querySelectorAll('[data-mark-empty]').forEach(b=>b.onclick=e=>{
  e.stopPropagation();
  const roll=group.rolls.find(x=>String(x.id)===b.dataset.markEmpty);
  if(roll)markEmptyModal(roll);
})}
async function spoolDetail(id){let s=await api(`/api/spools/${id}`);const tag=(s.tags||[])[0]?.uid||extra(s,'card_uids'),matching=state.spools.filter(x=>x.filament?.id===s.filament?.id&&!x.archived).length;app.innerHTML=shell('',`<button class="ghost-btn" id="back">Back</button><section class="card" style="margin-top:14px"><div class="detail-head"><span class="color-dot" style="background:${color(s)}"></span><div class="detail-title"><div class="eyebrow">Spool #${s.id}</div><div class="title-row"><h1>${esc(title(s))}</h1><div class="detail-controls"><button class="favorite-button ${s.favorite?'active':''}" id="detail-favorite" aria-label="${s.favorite?'Remove favorite':'Add favorite'}">★</button><div class="roll-stepper" aria-label="Matching roll count"><button id="remove-copy" aria-label="Remove one matching spare">−</button><span>${matching}</span><button id="add-copy" aria-label="Add matching rolls">+</button></div></div></div><span class="pill purple">${esc(s.filament?.material)}</span></div></div><div class="detail-stats"><div class="metric"><strong>${remaining(s)}g</strong><span>remaining</span></div><div class="metric"><strong>${Math.round(Number(s.used_weight||0))}g</strong><span>used</span></div><div class="metric"><strong>${esc(location(s))}</strong><span>current location</span></div><div class="metric"><strong>${tag?'Linked':'None'}</strong><span>NFC tag</span></div></div>${printerSettingsSummary(s)}<div class="section-head action-heading"><h2>What do you want to do?</h2></div>${s.archived?'<p>This roll is in Archive. Restore it there to return it to Inventory.</p>':''}<div class="action-list compact-actions"><button class="action" id="edit-details"><span class="action-icon">${icon('edit')}</span><span>Edit filament details<small>Brand, material, color, weights, and printer settings</small></span></button><button class="action" id="load-printer"><span class="action-icon">${icon('printer')}</span><span>Load on printer<small>Choose a linked printer and slot</small></span></button><button class="action" id="store"><span class="action-icon">${icon('storage')}</span><span>Move to storage<small>Choose its storage location</small></span></button><button class="action" id="refill"><span class="action-icon">${icon('weight')}</span><span>Correct weight or refill<small>Enter a weight or refill instantly</small></span></button>${s.archived?'':`<button class="action" id="mark-empty"><span class="action-icon">${icon('weight')}</span><span>Mark as empty<small>Set remaining filament to 0 g and move to Archive</small></span></button>`}<button class="action" id="write-tag"><span class="action-icon">${icon('nfc')}</span><span>Write NFC tag<small>Tap-to-open this exact roll</small></span></button></div></section>`);bindNav();$('#back').onclick=()=>go('inventory');$('#detail-favorite').onclick=async()=>{await api(`/api/filaments/${s.filament.id}/favorite`,{method:'POST',body:JSON.stringify({favorite:!s.favorite})});await load();spoolDetail(s.id);toast(s.favorite?'Removed from favorites':'Added to favorites')};$('#add-copy').onclick=()=>copiesModal(s);$('#remove-copy').onclick=()=>removeCopyModal(s);$('#edit-details').onclick=()=>editFilamentModal(s);$('#load-printer').onclick=()=>loadPrinterModal(s);$('#store').onclick=()=>storeModal(s);$('#refill').onclick=()=>weightModal(s);if(!s.archived)$('#mark-empty').onclick=()=>markEmptyModal(s);$('#write-tag').onclick=()=>writeTag(s);}
function modal(title,desc,content,onSave,save='Save'){const wrap=document.createElement('div');wrap.className='modal-backdrop';wrap.innerHTML=`<div class="modal"><h2>${esc(title)}</h2><p>${esc(desc)}</p>${content}<div class="modal-actions"><button class="ghost-btn cancel">Cancel</button><button class="primary-btn save">${esc(save)}</button></div></div>`;document.body.append(wrap);const cancel=wrap.querySelector('.cancel'),submit=wrap.querySelector('.save');let busy=false;cancel.onclick=()=>{if(!busy)wrap.remove()};wrap.onclick=e=>{if(e.target===wrap&&!busy)wrap.remove()};submit.onclick=async()=>{if(busy)return;busy=true;submit.disabled=true;cancel.disabled=true;const original=submit.textContent;submit.textContent='Working…';try{const message=await onSave(wrap);wrap.remove();toast(typeof message==='string'?message:'Done');try{await load()}catch(error){toast(`Saved. Refresh failed: ${error.message}`,true)}await renderRoute()}catch(e){busy=false;submit.disabled=false;cancel.disabled=false;submit.textContent=original;toast(e.message,true)}}}
function u1Modal(s){modal('Load on U1','Choose the slot, then place the spool tag at that reader.',`<div class="field"><label>U1 slot</label><select id="slot">${[1,2,3,4].map(x=>`<option value="${x}">Slot ${x}</option>`).join('')}</select></div>`,async w=>api('/api/actions/u1',{method:'POST',body:JSON.stringify({spoolId:s.id,channel:Number(w.querySelector('#slot').value)})}),'Assign spool')}
function bambuUnits(printer) {
  const units = (printer.ams_units || []).map((unit, index) => ({
    name: unit.name || `AMS ${index + 1}`,
    trays: (unit.trays || []).map(tray => ({ ...tray, label: `Slot ${tray.tray_number}` }))
  }));
  const external = (printer.external_spools || []).map((tray, index) => ({
    ...tray, label: `External spool ${index + 1}`
  }));
  if (external.length) units.push({ name: 'External inputs', trays: external });
  return units;
}
async function loadPrinterModal(s, kind){
  const data=await api('/api/printers'),availablePrinters=[];
  if(data.u1)availablePrinters.push({id:'u1',name:data.u1.name||'Tool changer',kind:'toolchanger',state:data.u1.state,targets:(data.u1.slots||[]).map(x=>({id:String(x.number),label:`Tool ${x.number}`,spool:x.spool}))});
  for (const printer of data.p1s || []) {
    const units = bambuUnits(printer).map(unit => ({
      name: unit.name,
      targets: unit.trays.filter(tray => tray.unique_id || tray.entity_id).map(tray => ({
        id: String(tray.unique_id || tray.entity_id),
        label: tray.label, name: tray.name, material: tray.material, color: tray.color
      }))
    })).filter(unit => unit.targets.length);
    const targets = units.flatMap(unit => unit.targets);
    if (targets.length) availablePrinters.push({
      id: printer.key, name: printer.name || 'Bambu printer', kind: 'bambu',
      state: printer.state, units, targets
    });
  }
  for(const p of data.manual||[])availablePrinters.push({id:p.id,name:p.name,kind:'manual',state:'Manual tracking',targets:p.slots.map(x=>({id:String(x.number),label:`Slot ${x.number}`}))});
  const printers = kind ? availablePrinters.filter(printer => printer.kind === kind) : availablePrinters;
  if(!printers.length){toast('No linked printers are available.',true);return}
  const wrap=document.createElement('div');wrap.className='modal-backdrop';wrap.innerHTML='<div class="modal printer-loader"></div>';document.body.append(wrap);const panel=wrap.firstElementChild;
  const close=()=>wrap.remove(),finish=async printer=>{try{const target=printer.targets[0];if(!target)throw new Error('This printer has no available filament destination.');const result=await recordLoad(printer,target);close();toast(result.message||`Loaded on ${printer.name}`);await load();renderRoute()}catch(e){toast(e.message,true)}};
  const assign=(printer,target)=>printer.kind==='toolchanger'?api('/api/actions/u1',{method:'POST',body:JSON.stringify({spoolId:s.id,channel:Number(target.id)})}):printer.kind==='manual'?api('/api/actions/manual',{method:'POST',body:JSON.stringify({spoolId:s.id,printerId:printer.id,slot:Number(target.id)})}):api('/api/actions/bambu',{method:'POST',body:JSON.stringify({spoolId:s.id,trayId:target.id})});
  const recordLoad = async (printer, target) => {
    const result = await assign(printer, target);
    if (Number(s.id) === workshopGuide?.spoolId) await advanceGuide('load');
    return result;
  };
  const header=(title,desc,back=false)=>`<div class="picker-heading"><button class="picker-back ${back?'':'hidden'}" type="button">Back</button><span>${esc(title)}</span><button class="picker-close" type="button">Cancel</button></div><p>${esc(desc)}</p>`;
  const bindHeader=back=>{panel.querySelector('.picker-close').onclick=close;if(back)panel.querySelector('.picker-back').onclick=showPrinters};
  const showPrinters=()=>{panel.innerHTML=header('Load on printer','Choose where this physical roll is going.')+illustrationDetails('load-roll', 'Load into printer illustration')+`<div class="printer-choice-list">${printers.map((p,i)=>`<button class="printer-choice" data-printer="${i}"><span class="printer-choice-icon">${printerIcon(p.kind==='toolchanger'?'u1':p.kind==='bambu'?'bambu':'manual')}</span><span><strong>${esc(p.name)}</strong><small>${p.kind==='toolchanger'?`${p.targets.length} tool heads`:p.kind==='bambu'?`${p.targets.length} filament inputs`:'Single filament input'} · ${esc(p.state||'Linked')}</small></span></button>`).join('')}</div>`;bindHeader(false);bindGuideIllustration(panel, {spool:s});panel.querySelectorAll('[data-printer]').forEach(b=>b.onclick=()=>{const p=printers[Number(b.dataset.printer)];if(p.targets.length===1)finish(p);else showTargets(p)})};
  const showTargets=printer=>{if(printer.kind==='toolchanger')panel.innerHTML=header(printer.name,'Choose the tool head that will use this roll.',true)+`<div class="toolchanger-map">${printer.targets.map(t=>`<button class="tool-head" data-target="${esc(t.id)}"><span class="tool-nozzle"></span><strong>${esc(t.label)}</strong><small>${t.spool?esc(t.spool.filament?.name||'Loaded'):'Empty'}</small></button>`).join('')}</div>`;else if(printer.kind==='manual')panel.innerHTML=header(printer.name,'Choose the slot to track in Tapintory.',true)+`<div class="manual-slot-picker">${printer.targets.map(t=>`<button class="printer-choice" data-target="${t.id}"><span class="printer-choice-icon">${t.id}</span><span><strong>${esc(t.label)}</strong><small>Manual tracking</small></span></button>`).join('')}</div>`;else panel.innerHTML=header(printer.name,'Choose the filament input holding this roll.',true)+`<div class="ams-units">${printer.units.map(u=>`<section class="ams-unit"><div class="ams-title">${esc(u.name)}</div><div class="ams-bays">${u.targets.map(t=>`<button class="ams-bay" data-target="${esc(t.id)}"><span class="ams-spool" style="--spool-color:${t.color?'#'+String(t.color).replace('#','').slice(0,6):'#394040'}"></span><strong>${esc(t.label)}</strong><small>${esc(t.name||t.material||'Empty')}</small></button>`).join('')}</div></section>`).join('')}</div>`;bindHeader(true);panel.querySelectorAll('[data-target]').forEach(b=>b.onclick=async()=>{const target=printer.targets.find(t=>t.id===b.dataset.target);b.disabled=true;try{const result=await recordLoad(printer,target);close();toast(result.message||`Loaded on ${printer.name} · ${target.label}`);await load();renderRoute()}catch(e){b.disabled=false;toast(e.message,true)}})};
  wrap.onclick=e=>{if(e.target===wrap)close()};showPrinters();
}
function storeModal(s){modal('Move to storage','Name a broad location now; you can refine shelves and dry boxes later.',`<div class="field"><label>Storage location</label><input id="loc" value="${esc(state.preferences.defaultStorageLocation)}" placeholder="General Storage"></div>`,async w=>{await api('/api/actions/store',{method:'POST',body:JSON.stringify({spoolId:s.id,location:w.querySelector('#loc').value})});if(Number(s.id)===workshopGuide?.spoolId && await advanceGuide('store'))toast('Workshop setup complete');},'Store spool')}
function markEmptyModal(spool){
  modal('Mark as empty',`Roll #${spool.id} · ${title(spool)}. This sets remaining filament to 0 g and moves the roll to Archive. Its NFC link stays with the roll.`,
    '<p>If this roll is loaded, unload it and use Move to storage first.</p>',async()=>{
      await api('/api/actions/refill',{method:'POST',body:JSON.stringify({spoolId:spool.id,remainingWeight:0})});
      state.spools=state.spools.filter(s=>s.id!==spool.id);
      return 'Empty roll moved to Archive';
    },'Mark as empty');
}
function weightModal(s){const full=Math.round(Number(s.filament?.weight||s.initial_weight||1000));modal(`Roll #${s.id} weight`,`${location(s)} · This changes only this physical roll.`,`<button type="button" class="quick-refill" id="quick-refill">New full roll · ${full} g</button><div class="field"><label>Remaining on this roll (g)</label><input id="grams" type="number" min="0" value="${remaining(s)}" inputmode="decimal"></div>`,async w=>{const value=Number(w.querySelector('#grams').value);if(value===0&&!confirm('Mark this roll empty and move it to Archive?'))throw new Error('Archive cancelled.');const result=await api('/api/actions/refill',{method:'POST',body:JSON.stringify({spoolId:s.id,remainingWeight:value})});return result.archived?'Empty roll moved to Archive':`Roll #${s.id} updated to ${Math.round(value)} g`},'Update this roll');const w=document.querySelector('.modal-backdrop');w.querySelector('#quick-refill').onclick=async()=>{const b=w.querySelector('#quick-refill');if(b.disabled)return;b.disabled=true;try{await api('/api/actions/refill',{method:'POST',body:JSON.stringify({spoolId:s.id,remainingWeight:full})});w.remove();toast(`Roll #${s.id} refilled to ${full} g`);await load();renderRoute()}catch(e){b.disabled=false;toast(e.message,true)}}}
function copiesModal(s){const full=Math.round(Number(s.filament?.weight||s.initial_weight||state.preferences.defaultRollWeight));modal('Add matching rolls',`Create new untagged copies of ${title(s)} at their full roll weight.`,`<div class="field"><label>New rolls received</label><input id="copy-count" type="number" min="1" max="50" inputmode="numeric" value="1"><small class="field-help">Each new roll will start at ${full} g.</small></div><div class="field"><label>Storage location</label><input id="copy-location" value="${esc(state.preferences.defaultStorageLocation)}" placeholder="General Storage"></div>`,async w=>{const result=await api(`/api/spools/${s.id}/copies`,{method:'POST',body:JSON.stringify({quantity:Number(w.querySelector('#copy-count').value),location:w.querySelector('#copy-location').value})});return result.createdCount===1?'1 matching roll added':`${result.createdCount} matching rolls added`},'Add rolls')}
function removeCopyModal(s){modal('Remove one spare','Archive one untagged matching roll from storage. Tagged or printer-loaded rolls will never be selected.','',async()=>{await api(`/api/spools/${s.id}/remove-copy`,{method:'POST',body:'{}'});return'1 matching spare removed'},'Remove one')}
function editFilamentModal(s){
  const brands=['Bambu Lab','Overture','Polymaker','eSUN','SUNLU','Elegoo','Hatchbox','Prusament','Generic'],materials=['PLA','PETG','ABS','ASA','TPU','PA','PC','PVA','HIPS'],finishes=['Basic','Matte','Silk','Silk+','Translucent','Transparent','Metal','Marble','Sparkle','Tough','Tough+','Glow','Galaxy','Wood','Other'];
  const currentBrand=s.filament?.vendor?.name||'',rawName=String(s.filament?.name||''),knownFinish=finishes.find(x=>x!=='Basic'&&x!=='Other'&&rawName.toLowerCase().startsWith(x.toLowerCase()+' ')),finish=knownFinish||'Basic',colorName=knownFinish?rawName.slice(knownFinish.length+1):rawName,hex='#'+String(s.filament?.color_hex||'777777').replace('#','').slice(0,6).toUpperCase();
  const brandOptions=[...new Set([...brands,currentBrand])],materialOptions=[...new Set([...materials,String(s.filament?.material||'PLA').toUpperCase()])];
  const ps=s.printerSettings||{},mat=String(s.filament?.material||'PLA').toUpperCase(),matDef=MATERIAL_DEFAULTS[mat]||MATERIAL_DEFAULTS.PLA;
  const advValues={
    bambuProfile:ps.bambuProfile||'',
    extruderTemp:ps.extruderTemp??s.filament?.settings_extruder_temp??'',
    bedTemp:ps.bedTemp??s.filament?.settings_bed_temp??'',
    nozzleTempMin:ps.nozzleTempMin??'',
    nozzleTempMax:ps.nozzleTempMax??'',
    diameter:s.filament?.diameter&&Math.abs(Number(s.filament.diameter)-1.75)>0.001?s.filament.diameter:'',
    density:s.filament?.density&&Math.abs(Number(s.filament.density)-matDef.density)>0.005?s.filament.density:'',
    tareWeight:Math.round(Number(s.filament?.spool_weight||s.spool_weight||0))||'',
    productCode:s.filament?.article_number||'',
    dryingTemp:ps.dryingTemp??'',
    dryingTimeHours:ps.dryingTimeHours??'',
    flowRatio:ps.flowRatio??'',
    kFactor:ps.kFactor??'',
    notes:ps.notes??s.filament?.comment??''
  };
  let adv=null;
  modal('Edit filament details','These common details and preferred printer settings update every matching roll. Locations, remaining weights, and NFC tags stay unchanged.',`
    <div class="modal-tabs" role="tablist" aria-label="Filament detail sections">
      <button type="button" class="modal-tab active" role="tab" aria-selected="true" data-modal-tab="basic">Basic</button>
      <button type="button" class="modal-tab" role="tab" aria-selected="false" data-modal-tab="advanced">Advanced options <span class="tab-badge hidden" data-advanced-count></span></button>
    </div>
    <div class="modal-tab-panel" role="tabpanel" data-modal-panel="basic" aria-hidden="false">
      <div class="row"><div class="field"><label>Brand</label><select id="edit-brand">${brandOptions.map(x=>`<option ${x===currentBrand?'selected':''}>${esc(x)}</option>`).join('')}</select></div><div class="field"><label>Material</label><select id="edit-material">${materialOptions.map(x=>`<option ${x===mat?'selected':''}>${esc(x)}</option>`).join('')}</select></div></div>
      <div class="field"><label>Finish</label><select id="edit-finish">${finishes.map(x=>`<option ${x===finish?'selected':''}>${x}</option>`).join('')}</select></div>
      <div class="field"><label>Color name</label><input id="edit-color-name" value="${esc(colorName)}"></div>
      <div class="edit-color-row"><input id="edit-color" type="color" value="${hex}"><div class="field"><label>Hex color</label><input id="edit-hex" value="${hex}" maxlength="7" spellcheck="false"></div></div>
      <div class="field"><label>Full roll (g)</label><input id="edit-full" type="number" min="1" value="${Math.round(Number(s.filament?.weight||s.initial_weight||1000))}"></div>
    </div>
    <div class="modal-tab-panel hidden" role="tabpanel" data-modal-panel="advanced" aria-hidden="true">
      ${advancedOptionsMarkup('edit',advValues,{tare:'edit-tare',product:'edit-product'})}
    </div>
  `,async w=>{const val=id=>w.querySelector(id).value,a=adv.readAdvanced();await api(`/api/filaments/${s.filament.id}`,{method:'PATCH',body:JSON.stringify({brand:val('#edit-brand'),material:val('#edit-material'),finish:val('#edit-finish'),color:val('#edit-color-name'),colorHex:val('#edit-hex'),fullWeight:Number(val('#edit-full')),...a})});return'Matching rolls updated'},'Save changes');
  const w=document.querySelector('.modal-backdrop'),picker=w.querySelector('#edit-color'),hexInput=w.querySelector('#edit-hex');
  picker.oninput=()=>hexInput.value=picker.value.toUpperCase();hexInput.onchange=()=>{if(/^#[0-9a-f]{6}$/i.test(hexInput.value))picker.value=hexInput.value};
  adv=bindAdvancedTabs(w,{prefix:'edit',getBrand:()=>w.querySelector('#edit-brand').value,getMaterial:()=>w.querySelector('#edit-material').value,getFinish:()=>w.querySelector('#edit-finish').value,getColor:()=>w.querySelector('#edit-color-name').value,tareSel:'#edit-tare',productSel:'#edit-product'});
  ['#edit-brand','#edit-material','#edit-finish','#edit-color-name'].forEach(sel=>{const el=w.querySelector(sel);el.addEventListener('change',adv.refresh);el.addEventListener('input',adv.refresh)});
}
async function writeTag(s){if(!('NDEFReader'in window)){toast('Web NFC needs Chrome on Android over HTTPS.',true);return}try{toast('Hold the NTAG215 to your phone…');const reader=new NDEFReader();const controller=new AbortController();await reader.scan({signal:controller.signal});const result=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('No tag detected. Try again.')),30000);reader.onreading=e=>{clearTimeout(timer);resolve(e)};reader.onreadingerror=()=>{clearTimeout(timer);reject(new Error('Could not read the tag.'))}});controller.abort();const uid=result.serialNumber.replaceAll(':','').toUpperCase();const link=await api(`/api/spools/${s.id}/tag`,{method:'POST',body:JSON.stringify({uid})}).catch(async e=>{if(confirm(`${e.message} Move this tag to the current spool?`))return api(`/api/spools/${s.id}/tag`,{method:'POST',body:JSON.stringify({uid,force:true})});throw e});toast('Keep holding the tag while the link is written…');const writer=new NDEFReader();await writer.write({records:[{recordType:'url',data:link.url}]});if(Number(s.id)===workshopGuide?.spoolId)await advanceGuide('write');toast('Tag linked and written successfully')}catch(e){toast(e.message||'NFC writing failed',true)}}
function scan(){app.innerHTML=shell('scan',`<section class="hero"><div><div class="eyebrow">Tap a physical spool</div><h1>Scan NFC</h1><p>Identify a spool and jump straight to its actions.</p></div></section><section class="card empty-state"><div class="spool-logo">◉</div><b>Ready to scan</b><p>Use Chrome on Android with Tailscale connected.</p><button class="primary-btn" id="scan-now">Scan a tag</button></section>`);bindNav();$('#scan-now').onclick=scanTag}
async function scanTag(){if(!('NDEFReader'in window)){toast('Web NFC needs Chrome on Android over HTTPS.',true);return}try{toast('Hold a tag to your phone…');const r=new NDEFReader();const c=new AbortController();await r.scan({signal:c.signal});const e=await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(new Error('No tag detected.')),30000);r.onreading=x=>{clearTimeout(t);resolve(x)};r.onreadingerror=()=>reject(new Error('Tag read failed'))});c.abort();const match=await api('/api/tags/scan',{method:'POST',body:JSON.stringify({uid:e.serialNumber})});if(match.matched_spool_id){if(Number(match.matched_spool_id)===workshopGuide?.spoolId)await advanceGuide('scan');go(`spool/${match.matched_spool_id}`);}else throw new Error('This tag is not linked to a physical roll yet.')}catch(e){toast(e.message,true)}}
async function archiveView(){const archived=await api('/api/archive');app.innerHTML=shell('',`<section class="hero"><div><div class="eyebrow">Empty rolls, kept out of the way</div><h1>Archive</h1><p>Restore a roll with its original filament details, then optionally rewrite its NFC tag.</p></div></section><div class="archive-list">${archived.map(s=>`<article class="card archive-card"><span class="color-dot" style="background:${color(s)}"></span><div><div class="spool-name">${esc(title(s))}</div><div class="spool-meta">${esc(s.filament?.material)} · ${Math.round(Number(s.filament?.weight||s.initial_weight||1000))} g full roll</div></div><div class="archive-actions"><button class="ghost-btn" data-restore="${s.id}">Restore</button><button class="primary-btn" data-restore-tag="${s.id}">Restore + tag</button></div></article>`).join('')||'<div class="empty-state"><b>Archive is empty</b>Empty rolls will appear here automatically.</div>'}</div>`);bindNav();document.querySelectorAll('[data-restore]').forEach(b=>b.onclick=async()=>{await api(`/api/archive/${b.dataset.restore}/restore`,{method:'POST',body:'{}'});await load();archiveView();toast('Roll restored to storage')});document.querySelectorAll('[data-restore-tag]').forEach(b=>b.onclick=async()=>{const s=await api(`/api/archive/${b.dataset.restoreTag}/restore`,{method:'POST',body:'{}'});await load();await writeTag(s);archiveView()})}
async function ordersView(){const orders=await api('/api/orders');state.orders=orders;app.innerHTML=shell('',`<section class="hero"><div><div class="eyebrow">Favorite colors to replenish</div><h1>Order list</h1><p>Favorites appear here automatically whenever one of their rolls empties.</p></div></section><div class="grid">${orders.map(o=>`<article class="card order-card"><span class="color-dot" style="background:#${esc(o.filament.color_hex||'777777')}"></span><div><div class="spool-name">${esc((o.filament.vendor?.name||'Unknown')+' '+o.filament.name)}</div><div class="spool-meta">${esc(o.filament.material)} · ${Math.round(Number(o.filament.weight||1000))} g</div></div><button class="ghost-btn" data-order-done="${o.filamentId}">Done</button></article>`).join('')||'<div class="empty-state"><b>Nothing to order</b>Favorite filaments will appear here when they run out.</div>'}</div>`);bindNav();document.querySelectorAll('[data-order-done]').forEach(b=>b.onclick=async()=>{await api(`/api/orders/${b.dataset.orderDone}`,{method:'DELETE'});await load();ordersView();toast('Removed from order list')})}
function authFrame(title,desc,content){app.innerHTML=`<main class="auth-page"><section class="auth-card"><div class="auth-brand"><span>◉</span><b>TAPINTORY</b></div><div class="eyebrow">Private workshop access</div><h1>${esc(title)}</h1><p>${esc(desc)}</p>${content}</section></main>`}
function passwordField(id,label='Password',autocomplete='current-password'){return`<div class="field"><label>${label}</label><input id="${id}" type="password" autocomplete="${autocomplete}" minlength="12" required></div>`}
function setupOwner(){authFrame('Create your owner account','Protect inventory, printer controls, and connection settings before continuing.',`<form id="auth-form"><div class="field"><label>Owner name</label><input id="owner-name" autocomplete="username" minlength="3" required placeholder="Your name"></div>${passwordField('owner-password','Password','new-password')}<div class="field"><label>Confirm password</label><input id="owner-confirm" type="password" autocomplete="new-password" minlength="12" required></div><small class="field-help">Use at least 12 characters. Tapintory never stores the readable password.</small><button class="primary-btn auth-submit">Create owner account</button></form>`);$('#auth-form').onsubmit=async e=>{e.preventDefault();const password=$('#owner-password').value;if(password!==$('#owner-confirm').value){toast('The passwords do not match.',true);return}const button=e.submitter;button.disabled=true;try{const result=await api('/api/auth/setup',{method:'POST',body:JSON.stringify({username:$('#owner-name').value,password})});showRecovery(result.recoveryCode,'Save your recovery code')}catch(error){button.disabled=false;toast(error.message,true)}}}
function showRecovery(code,title){authFrame(title,'This is the only way to reset a forgotten password. It will not be shown again.',`<div class="recovery-code">${esc(code)}</div><button class="ghost-btn copy-recovery" id="copy-recovery">Copy recovery code</button><label class="recovery-check"><input id="saved-recovery" type="checkbox"> I saved this code somewhere safe</label><button class="primary-btn auth-submit" id="continue-app" disabled>Continue to Tapintory</button>`);$('#copy-recovery').onclick=async()=>{await navigator.clipboard.writeText(code);toast('Recovery code copied')};$('#saved-recovery').onchange=e=>$('#continue-app').disabled=!e.target.checked;$('#continue-app').onclick=bootAuth}
function loginOwner(username=''){authFrame('Sign in','Only the workshop owner can open Tapintory and control connected printers.',`<form id="auth-form"><div class="field"><label>Owner name</label><input id="owner-name" value="${esc(username)}" autocomplete="username" required></div>${passwordField('owner-password')}<button class="primary-btn auth-submit">Sign in</button><button class="text-button" type="button" id="forgot-password">Forgot password?</button></form>`);$('#auth-form').onsubmit=async e=>{e.preventDefault();const button=e.submitter;button.disabled=true;try{await api('/api/auth/login',{method:'POST',body:JSON.stringify({username:$('#owner-name').value,password:$('#owner-password').value})});await bootAuth()}catch(error){button.disabled=false;toast(error.message,true)}};$('#forgot-password').onclick=()=>recoverOwner($('#owner-name').value)}
function recoverOwner(username=''){authFrame('Recover owner access','Enter the recovery code saved during account setup and choose a new password.',`<form id="auth-form"><div class="field"><label>Owner name</label><input id="owner-name" value="${esc(username)}" autocomplete="username" required></div><div class="field"><label>Recovery code</label><input id="recovery-code" autocomplete="off" required placeholder="XXXXXX-XXXXXX-XXXXXX-XXXXXX"></div>${passwordField('owner-password','New password','new-password')}<button class="primary-btn auth-submit">Reset password</button><button class="text-button" type="button" id="back-login">Back to sign in</button></form>`);$('#auth-form').onsubmit=async e=>{e.preventDefault();const button=e.submitter;button.disabled=true;try{const result=await api('/api/auth/recover',{method:'POST',body:JSON.stringify({username:$('#owner-name').value,recoveryCode:$('#recovery-code').value,newPassword:$('#owner-password').value})});showRecovery(result.recoveryCode,'Save your new recovery code')}catch(error){button.disabled=false;toast(error.message,true)}};$('#back-login').onclick=()=>loginOwner($('#owner-name').value)}
function illustrationDetails(art, title) {
  return `<details data-guide-art="/tutorial/${art}.svg" data-guide-art-title="${esc(title)}"><summary>Show illustration</summary><div class="tutorial-art"></div><button type="button" class="ghost-btn" data-guide-replay>Replay illustration</button></details>`;
}
function bindGuideIllustration(panel, {spool, onToggle} = {}) {
  const details = panel.querySelector('[data-guide-art]');
  if (!details) return;
  const illustration = details.querySelector('.tutorial-art');
  const replay = details.querySelector('[data-guide-replay]');
  const source = details.dataset.guideArt;
  const savedColor = String(spool?.filament?.color_hex ?? '').replace(/^#/, '');
  const filamentColor = /^[\da-f]{6}$/i.test(savedColor) ? `#${savedColor}` : '';
  let artwork;
  const play = () => {
    const frame = document.createElement('iframe');
    frame.title = details.dataset.guideArtTitle;
    frame.setAttribute('sandbox', '');
    if (!filamentColor) frame.src = source;
    illustration.replaceChildren(frame);
    if (!filamentColor) return;

    artwork ??= fetch(source).then(async response => {
      if (!response.ok || !response.headers.get('content-type')?.includes('image/svg+xml')) {
        throw new Error('Illustration unavailable');
      }
      return response.text();
    });
    artwork.then(svg => {
      if (frame.isConnected) {
        frame.srcdoc = `<!doctype html><style>html,body{margin:0;height:100%;overflow:hidden}svg{--filament-color:${filamentColor};display:block}</style>${svg}`;
      }
    }).catch(() => {
      artwork = undefined;
      if (frame.isConnected) frame.src = source;
    });
  };
  replay.onclick = play;
  details.addEventListener('toggle', () => {
    if (details.open) play();
    else illustration.replaceChildren();
    onToggle?.();
  });
}
let workshopGuide = null;
const guideSteps = ['printer', 'spool', 'write', 'attach', 'scan', 'load', 'store'];
async function advanceGuide(step, spoolId = workshopGuide?.spoolId) {
  const current = workshopGuide;
  if (current?.step !== step || current.saving) return false;
  const index = guideSteps.indexOf(step);
  const next = {step: guideSteps[index + 1] || 'done', spoolId};
  current.saving = true;
  try {
    await api('/api/workshop-guide', {method:'PUT', body:JSON.stringify(next)});
    workshopGuide = next;
    renderGuide();
    return true;
  } catch (error) {
    toast(error.message, true);
    return false;
  } finally {
    current.saving = false;
  }
}
async function startWorkshopGuide() {
  workshopGuide = {step:'printer', spoolId:null};
  try {
    await api('/api/workshop-guide', {method:'PUT', body:JSON.stringify(workshopGuide)});
    go('printers');
  } catch (error) { toast(error.message, true); }
}
const guideTargets = {
  printer:'#add-printer', spool:'#add-spool', write:'#write-tag',
  scan:'#scan-now', load:'#load-printer', store:'#store'
};
let positionGuide = () => {};
function renderGuide() {
  document.querySelector('.workshop-guide')?.remove();
  document.querySelector('.guide-spotlight')?.remove();
  positionGuide = () => {};
  const main = app.querySelector('.shell main');
  if (!main || !workshopGuide) return;
  const {step, spoolId} = workshopGuide;
  const onSpool = route() === `spool/${spoolId}`;
  const steps = {
    printer: ['Connect a printer', 'Open Printers → Add printer. Choose your model, then follow the connection steps and save. If yours is already connected, check it below. Manual tracking is also available.', 'printers', 'Open Printers'],
    spool: ['Add one spool', 'Open Inventory → Add. Enter the filament details, keep the quantity at one, and tap Add only.', 'inventory', 'Open Inventory'],
    write: ['Write the NFC tag', 'Open your spool and tap Write NFC tag. On Android Chrome over HTTPS, hold a blank NTAG215 against the back of your phone until Tapintory confirms it was written.', `spool/${spoolId}`, 'Open your spool', 'write-tag'],
    attach: ['Attach the tag', 'Put the tag in its Tag Snap mount and clip it onto this spool. Confirm once it is attached.', null, null, 'attach-tag'],
    scan: ['Test the tag', 'Open Scan → Scan a tag. Tap the mounted tag to your phone. Tapintory should open this same spool.', 'scan', 'Open Scan', 'scan-tag'],
    load: ['Load into printer', 'Mount the spool on your printer. Then open your spool → Load on printer and select the matching printer and slot.', `spool/${spoolId}`, 'Open your spool', 'load-roll'],
    store: ['Put the spool in storage', 'If the roll is loaded, follow your printer’s unload procedure. Put the roll on a shelf or in a box, then open Move to storage and record the location.', `spool/${spoolId}`, 'Open your spool', 'store-roll']
  };
  const panel = document.createElement('section');
  panel.className = 'card workshop-guide';
  panel.setAttribute('aria-label', 'Workshop setup guide');
  if (step === 'done') return;
  const [heading, instructions, destination, label, art] = steps[step];
  panel.innerHTML = `<h2>${heading}</h2><p>${instructions}</p>
    ${art ? illustrationDetails(art, `${heading} illustration`) : ''}
    <div class="guide-actions">
      ${destination && route() !== destination && !(['write','store'].includes(step) && onSpool) ? `<button class="primary-btn" data-guide-go>${label}</button>` : ''}
      ${step === 'printer' ? '<button class="primary-btn" data-guide-check>Check printer setup</button>' : ''}
      ${step === 'attach' ? '<button class="primary-btn" data-guide-check>Tag attached</button>' : ''}
      <button class="ghost-btn" data-guide-skip>Skip step</button>
      <button class="ghost-btn" data-guide-exit>End tutorial</button>
    </div>`;
  const modal = document.querySelector('.modal-backdrop .modal');
  if (modal) {
    if (step === 'spool' && modal.matches('.guide-roll-form')) return;
    const hint = document.createElement('p');
    hint.className = 'workshop-guide guide-form-hint';
    hint.textContent = {
      printer:'Choose your printer family, fill in its connection details, then use the Save button.',
      spool:'Fill in the details for one roll, then tap Add only.',
      load:'Choose the printer and filament slot holding this roll.',
      store:'Enter the storage location, then tap Store spool.'
    }[step] || instructions;
    if (step === 'printer' && modal.matches('.printer-wizard')) {
      const pages = [
        ['#bambu-setup-path', 'Choose whether you already use SpoolmanSync.'],
        ['.printer-choice-list', 'Choose your printer family. Options marked Manual tracking let you set up filament slots without connecting the printer.'],
        ['#u1-url', 'After setting up the firmware and Spoolman integration, enter your U1’s Moonraker address. Use Test connection to verify it, then tap Save printer.'],
        ['#sync-url', 'Enter the SpoolmanSync address. Add Home Assistant credentials if you want Tapintory to send filament settings. Test the connection, then tap Save & discover.'],
        ['#manual-name', 'Give the printer a name and enter how many filament slots you want to track. Tap Add manual printer to continue to Add Roll.']
      ];
      const page = pages.find(([selector]) => modal.querySelector(selector));
      if (page) {
        hint.classList.add('guide-printer-hint');
        hint.textContent = page[1];
        modal.querySelector('.picker-heading + p').after(hint);
        return;
      }
    }
    modal.prepend(hint);
    return;
  }
  const target = destination && route() !== destination
    ? [...app.querySelectorAll('[data-route]')].find(button => button.dataset.route === destination)
    : app.querySelector(guideTargets[step] || '.guide-no-target');
  const spotlight = document.createElement('div');
  spotlight.className = 'guide-spotlight';
  spotlight.setAttribute('aria-hidden', 'true');
  document.body.append(spotlight, panel);
  if (target && (target.getBoundingClientRect().top < 0 || target.getBoundingClientRect().bottom > innerHeight)) {
    target.scrollIntoView({block:'center'});
  }
  positionGuide = () => {
    const rect = target?.getBoundingClientRect();
    const visible = rect && rect.width && rect.height && rect.bottom > 0 && rect.top < innerHeight;
    if (!visible) {
      spotlight.style.clipPath = '';
      panel.style.maxHeight = '';
      panel.style.top = '50%';
      panel.style.transform = 'translate(-50%, -50%)';
      return;
    }
    const x = Math.max(0, rect.left - 5), y = Math.max(0, rect.top - 5);
    const right = Math.min(innerWidth, rect.right + 5), bottom = Math.min(innerHeight, rect.bottom + 5);
    spotlight.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${x}px ${y}px, ${right}px ${y}px, ${right}px ${bottom}px, ${x}px ${bottom}px, ${x}px ${y}px, 0 0)`;
    const below = innerHeight - bottom;
    const above = y;
    const placeBelow = below >= panel.offsetHeight + 20 || below >= above;
    panel.style.maxHeight = `${Math.max(48, (placeBelow ? below : above) - 20)}px`;
    panel.style.top = `${placeBelow ? bottom + 10 : y - panel.offsetHeight - 10}px`;
    panel.style.transform = 'translateX(-50%)';
  };
  positionGuide();
  const illustratedSpool = art && art !== 'write-tag' ? state.spools.find(spool => Number(spool.id) === spoolId) : undefined;
  bindGuideIllustration(panel, {spool:illustratedSpool, onToggle:positionGuide});
  const open = panel.querySelector('[data-guide-go]');
  if (open) open.onclick = () => go(destination);
  const check = panel.querySelector('[data-guide-check]');
  if (check) check.onclick = async () => {
    check.disabled = true;
    try {
      if (step === 'printer') {
        const {u1, p1s, manual} = await api('/api/printers');
        if (!(u1 && u1.state !== 'offline') && !p1s?.some(p => String(p.state).toLowerCase() !== 'offline') && !manual?.length) {
          toast('Save a printer or add a manual printer first.', true);
          return;
        }
      }
      await advanceGuide(step);
    } catch (error) { toast(error.message, true); }
    finally { check.disabled = false; }
  };
  panel.querySelector('[data-guide-skip]').onclick = () => {
    if (step === 'spool' && !spoolId) endGuide();
    else advanceGuide(step);
  };
  panel.querySelector('[data-guide-exit]').onclick = endGuide;
}
async function endGuide() {
  try {
    const done = {step:'done', spoolId:null};
    await api('/api/workshop-guide', {method:'PUT', body:JSON.stringify(done)});
    workshopGuide = done;
    renderGuide();
  } catch (error) { toast(error.message, true); }
}
new MutationObserver(records => {
  if (records.some(({target, addedNodes, removedNodes}) =>
    target === app || (target.matches?.('.printer-wizard') &&
      [...addedNodes, ...removedNodes].some(node => node.nodeType === 1 && !node.matches('.guide-form-hint'))) ||
    [...addedNodes, ...removedNodes].some(node => node.matches?.('.modal-backdrop'))
  )) renderGuide();
}).observe(document.body, {childList:true, subtree:true});
window.addEventListener('resize', () => positionGuide());
window.addEventListener('scroll', () => positionGuide(), {passive:true});
async function bootAuth(){try{const status=await api('/api/auth/status');if(status.setupRequired)setupOwner();else if(!status.authenticated)loginOwner(status.username);else{const onboarding=await api('/api/onboarding');state.preferences=onboarding;workshopGuide=await api('/api/workshop-guide');if(workshopGuide.step==='printer'&&!onboarding.complete&&route()==='inventory')go('printers');else await renderRoute()}}catch(error){authFrame('Could not start Tapintory',error.message,'<button class="primary-btn auth-submit" id="retry-auth">Try again</button>');$('#retry-auth').onclick=bootAuth}}
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
function hsvToHex(h,s,v){const f=n=>{const k=(n+h/60)%6;return v-v*s*Math.max(0,Math.min(k,4-k,1))};return '#'+[f(5),f(3),f(1)].map(x=>Math.round(x*255).toString(16).padStart(2,'0')).join('').toUpperCase()}
function hexToHsv(value){const n=parseInt(String(value).replace('#',''),16),r=(n>>16)/255,g=((n>>8)&255)/255,b=(n&255)/255,max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;let h=0;if(d){if(max===r)h=60*(((g-b)/d)%6);else if(max===g)h=60*((b-r)/d+2);else h=60*((r-g)/d+4)}return{h:(h+360)%360,s:max?d/max:0,v:max}}
function addSpoolModal(){
  const guided = workshopGuide?.step === 'spool';
  const guideHint = (message, id = '') => guided
    ? `<p class="roll-guide-hint"${id ? ` id="${id}"` : ''}>${message}</p>`
    : '';
  const brands=['Bambu Lab','Overture','Polymaker','eSUN','SUNLU','Elegoo','Hatchbox','Prusament','Generic','Custom'];
  const materials=['PLA','PETG','ABS','ASA','TPU','PA','PC','PVA','HIPS'];
  const finishes=['Basic','Matte','Silk','Silk+','Translucent','Transparent','Metal','Marble','Sparkle','Tough','Tough+','Glow','Galaxy','Wood','Other'];
  let adv=null;
  modal('Add filament','Choose the common details, or open Advanced options for preferred printer settings.',`
    <div class="modal-tabs" role="tablist" aria-label="Add spool sections">
      <button type="button" class="modal-tab active" role="tab" aria-selected="true" data-modal-tab="basic">Basic</button>
      <button type="button" class="modal-tab" role="tab" aria-selected="false" data-modal-tab="advanced">Advanced options <span class="tab-badge hidden" data-advanced-count></span></button>
    </div>
    <div class="modal-tab-panel" role="tabpanel" data-modal-panel="basic" aria-hidden="false">
      ${guideHint('Search by product name or scan the barcode to fill in matching details. You can also enter them yourself.')}
      <section class="catalog-search"><div class="field"><label>Find a known product</label><div class="catalog-search-row"><input id="catalog-query" placeholder="Brand, product, or barcode"><button type="button" class="ghost-btn" id="catalog-barcode">Scan barcode</button><button type="button" class="ghost-btn" id="catalog-search">Search</button><input class="hidden" id="barcode-photo" type="file" accept="image/*" capture="environment"></div><small class="field-help">Optional · Search or photograph a barcode. Results come from the community SpoolmanDB catalog.</small></div><div class="catalog-results hidden" id="catalog-results"></div></section>
      ${guideHint('Match the brand, material, and finish to the label on the roll.')}
      <div class="row">
        <div class="field"><label>Brand</label><select id="brand">${brands.map(x=>`<option>${x}</option>`).join('')}</select></div>
        <div class="field"><label>Material</label><select id="material">${materials.map(x=>`<option>${x}</option>`).join('')}</select></div>
      </div>
      <div class="field hidden" id="custom-brand-field"><label>Custom brand</label><input id="custom-brand" placeholder="Brand name"></div>
      <div class="field"><label>Finish</label><select id="finish">${finishes.map(x=>`<option>${x}</option>`).join('')}</select></div>
      ${guideHint('Enter the color name from the label, then choose a matching swatch.')}
      <div class="field"><label>Color name</label><input id="color" placeholder="Indigo Purple"></div>
      <div class="field"><label>Color</label><button type="button" class="color-picker-trigger" id="open-picker"><span class="chosen-color" id="chosen-color" style="--chosen:#7548A6"></span><span><b>Choose custom color</b><small id="chosen-label">#7548A6 · 117, 72, 166</small></span></button></div>
      <section class="custom-color-panel hidden" id="color-panel" aria-label="Custom color picker">
        <div class="picker-heading"><span>Custom color</span><button type="button" class="picker-close" id="close-picker" aria-label="Close color picker">Done</button></div>
        <div class="radial-picker" id="radial-picker" style="--hue:267;--ring-angle:267deg;--sat:46%;--val-y:35%">
          <div class="hue-ring" id="hue-ring" role="slider" aria-label="Hue" aria-valuemin="0" aria-valuemax="360"><span class="hue-handle"></span></div>
          <div class="color-field" id="color-field" role="slider" aria-label="Saturation and brightness"><span class="field-handle"></span></div>
        </div>
        <div class="selected-color-readout"><span class="selected-preview" id="selected-preview"></span><strong id="selected-hex">#7548A6</strong><span id="selected-rgb">117, 72, 166</span></div>
        <div class="basic-colors"><div><b>Basic colors</b><span>Quick starting points</span></div><div class="basic-dots">
          ${[['Black','#161616'],['White','#F4F2E9'],['Gray','#8B9092'],['Red','#D52B2B'],['Orange','#F26A21'],['Yellow','#F2C230'],['Green','#2B9B59'],['Blue','#2567B8'],['Purple','#7548A6'],['Pink','#E273A5'],['Brown','#8A5A38']].map(([n,c])=>`<button type="button" class="basic-dot" data-basic="${c}" aria-label="${n}" title="${n}" style="--dot:${c}"></button>`).join('')}
        </div></div>
        <div class="fine-tune"><div><b>Fine tune</b><span>Nearby shades based on your selection</span></div><div class="tune-dots" id="tune-dots"></div></div>
      </section>
      <input id="picker" type="hidden" value="#7548A6">
      <div class="row color-codes">
        <div class="field"><label>Hex code</label><input id="hexcode" value="#7548A6" maxlength="7" spellcheck="false"></div>
        <div class="field"><label>RGB code</label><input id="rgbcode" value="117, 72, 166" placeholder="R, G, B" spellcheck="false"></div>
      </div>
      ${guideHint('The tutorial adds one roll. Enter the starting filament weight in grams. For a new roll, use that same weight for Remaining. For a partly used roll, subtract the empty spool weight from the weight on your scale.')}
      <div class="field"><label>Number of rolls</label><input id="quantity" type="number" min="1" max="50" inputmode="numeric" value="1"><small class="field-help">Each roll is tracked separately. Spare rolls do not need tags.</small></div>
      <div class="row">
        <div class="field"><label>Initial weight (g)</label><input id="initial" type="number" min="0" inputmode="numeric" value="${state.preferences.defaultRollWeight}"></div>
        <div class="field"><label>Remaining (g)</label><input id="remaining" type="number" min="0" inputmode="numeric" value="${state.preferences.defaultRollWeight}"></div>
      </div>
    </div>
    <div class="modal-tab-panel hidden" role="tabpanel" data-modal-panel="advanced" aria-hidden="true">
      ${advancedOptionsMarkup('add',{},{tare:'tare',product:'product'})}
    </div>
  `,async w=>{const s=await createSpool(w);history.pushState({},'',`/spools/${s.id}`);return s.createdCount>1?`${s.createdCount} rolls added`:'Roll added'},'Add only');
  const w=document.querySelector('.modal-backdrop');
  const activeBrand=()=>w.querySelector('#brand').value==='Custom'?w.querySelector('#custom-brand').value:w.querySelector('#brand').value;
  adv=bindAdvancedTabs(w,{prefix:'add',getBrand:activeBrand,getMaterial:()=>w.querySelector('#material').value,getFinish:()=>w.querySelector('#finish').value,getColor:()=>w.querySelector('#color').value,tareSel:'#tare',productSel:'#product'});
  if (guided) {
    const form = w.querySelector('.modal');
    form.classList.add('guide-roll-form');
    w.querySelector('#quantity').disabled = true;
    const actions = form.querySelector('.modal-actions');
    actions.insertAdjacentHTML('beforebegin', guideHint('Tap Add only to save the roll. The tutorial will then show you how to write its NFC tag.', 'roll-guide-save'));
    actions.querySelector('.save').setAttribute('aria-describedby', 'roll-guide-save');
  }
  const createSpool=async wrap=>{
    const g=id=>wrap.querySelector(id).value;
    const brand=g('#brand')==='Custom'?g('#custom-brand'):g('#brand');
    const a=adv.readAdvanced();
    const spool = await api('/api/spools',{method:'POST',body:JSON.stringify({brand,material:g('#material'),finish:g('#finish'),color:g('#color'),colorHex:g('#picker'),quantity:workshopGuide?.step==='spool'?1:Number(g('#quantity')),initialWeight:Number(g('#initial')),remainingWeight:Number(g('#remaining')),location:state.preferences.defaultStorageLocation,...a})});
    await advanceGuide('spool', Number(spool.id));
    return spool;
  };
  const picker=w.querySelector('#picker'),hex=w.querySelector('#hexcode'),rgb=w.querySelector('#rgbcode'),name=w.querySelector('#color'),panel=w.querySelector('#color-panel'),radial=w.querySelector('#radial-picker');
  let hsv=hexToHsv(picker.value);
  const renderTuning=()=>{const choices=[[-12,0,0],[12,0,0],[-5,-.18,0],[-3,-.09,0],[0,0,-.2],[0,0,-.1],[0,0,.1],[0,0,.2],[3,.09,0],[5,.18,0],[-4,-.08,.1],[4,.08,-.1]];w.querySelector('#tune-dots').innerHTML=choices.map(([dh,ds,dv])=>{const c=hsvToHex((hsv.h+dh+360)%360,clamp(hsv.s+ds,0,1),clamp(hsv.v+dv,0,1));return`<button type="button" class="tune-dot" data-tune="${c}" aria-label="Try ${c}" style="--dot:${c}"></button>`}).join('');w.querySelectorAll('[data-tune]').forEach(b=>b.onclick=()=>setColor(b.dataset.tune))};
  const setColor=(value,updateHsv=true)=>{let h=String(value).trim().replace('#','');if(!/^[0-9a-f]{6}$/i.test(h))return;h='#'+h.toUpperCase();picker.value=h;hex.value=h;const n=parseInt(h.slice(1),16),rgbValue=`${n>>16}, ${(n>>8)&255}, ${n&255}`;rgb.value=rgbValue;if(updateHsv)hsv=hexToHsv(h);radial.style.setProperty('--hue',hsv.h);radial.style.setProperty('--ring-angle',`${hsv.h}deg`);radial.style.setProperty('--sat',`${hsv.s*100}%`);radial.style.setProperty('--val-y',`${(1-hsv.v)*100}%`);w.querySelector('#chosen-color').style.setProperty('--chosen',h);w.querySelector('#chosen-label').textContent=`${h} · ${rgbValue}`;w.querySelector('#selected-preview').style.background=h;w.querySelector('#selected-hex').textContent=h;w.querySelector('#selected-rgb').textContent=rgbValue;renderTuning()};
  const catalogResults=w.querySelector('#catalog-results');w.querySelector('#catalog-search').onclick=async()=>{const button=w.querySelector('#catalog-search'),query=w.querySelector('#catalog-query').value.trim();button.disabled=true;button.textContent='Searching…';try{const data=await api(`/api/catalog/search?q=${encodeURIComponent(query)}`);catalogResults.classList.remove('hidden');catalogResults.innerHTML=(data.results||[]).map((p,i)=>`<button type="button" class="catalog-result" data-catalog="${i}"><span class="catalog-swatch" style="--catalog-color:#${esc(p.color_hex||'777777')}"></span><span><b>${esc(p.manufacturer)} · ${esc(p.name)}</b><small>${esc(p.material)} · ${Math.round(Number(p.weight||1000))} g</small></span></button>`).join('')||'<div class="empty-state">No matching catalog products.</div>';catalogResults.querySelectorAll('[data-catalog]').forEach(b=>b.onclick=()=>{const p=data.results[Number(b.dataset.catalog)],brand=w.querySelector('#brand'),known=[...brand.options].some(x=>x.value===p.manufacturer);brand.value=known?p.manufacturer:'Custom';w.querySelector('#custom-brand-field').classList.toggle('hidden',known);w.querySelector('#custom-brand').value=known?'':p.manufacturer;const material=w.querySelector('#material');if(![...material.options].some(x=>x.value===p.material))material.add(new Option(p.material,p.material));material.value=p.material;const finish=finishes.find(x=>x!=='Basic'&&x!=='Other'&&String(p.name).toLowerCase().includes(x.toLowerCase()))||'Basic';w.querySelector('#finish').value=finish;w.querySelector('#color').value=String(p.name).replace(new RegExp(`^${finish}\\s+`,'i'),'');w.querySelector('#initial').value=Math.round(Number(p.weight||1000));w.querySelector('#remaining').value=Math.round(Number(p.weight||1000));w.querySelector('#tare').value=Number(p.spool_weight)||'';w.querySelector('#product').value=p.id||'';const extTemp=p.extruder_temp??p.settings_extruder_temp,bedTemp=p.bed_temp??p.settings_bed_temp,range=Array.isArray(p.extruder_temp_range)&&p.extruder_temp_range.length>=2?p.extruder_temp_range:null;w.querySelector('#add-extruder-temp').value=extTemp!=null?Math.round(Number(extTemp)):'';w.querySelector('#add-bed-temp').value=bedTemp!=null?Math.round(Number(bedTemp)):'';w.querySelector('#add-nozzle-min').value=range?.[0]!=null?Math.round(Number(range[0])):'';w.querySelector('#add-nozzle-max').value=range?.[1]!=null?Math.round(Number(range[1])):'';w.querySelector('#add-diameter').value=p.diameter?String(p.diameter):'';w.querySelector('#add-density').value=p.density?String(p.density):'';setColor('#'+String(p.color_hex||'777777').slice(0,6));adv.refresh();catalogResults.classList.add('hidden');toast('Product & printer settings filled in')})}catch(e){toast(e.message,true)}finally{button.disabled=false;button.textContent='Search'}};
  const barcodePhoto=w.querySelector('#barcode-photo');w.querySelector('#catalog-barcode').onclick=()=>{if('BarcodeDetector'in window)barcodePhoto.click();else{const code=prompt('Enter the barcode number');if(code){w.querySelector('#catalog-query').value=code;w.querySelector('#catalog-search').click()}}};barcodePhoto.onchange=async()=>{const file=barcodePhoto.files[0];if(!file)return;try{const detector=new BarcodeDetector({formats:['ean_13','ean_8','upc_a','upc_e','code_128','qr_code']}),found=await detector.detect(await createImageBitmap(file));if(!found.length)throw new Error('No barcode was found. Try a clearer photo.');w.querySelector('#catalog-query').value=found[0].rawValue;w.querySelector('#catalog-search').click()}catch(e){toast(e.message,true)}finally{barcodePhoto.value=''}};
  w.querySelector('#brand').onchange=e=>{w.querySelector('#custom-brand-field').classList.toggle('hidden',e.target.value!=='Custom');adv.refresh()};
  ['#custom-brand','#material','#finish','#color'].forEach(sel=>{const el=w.querySelector(sel);el.addEventListener('change',adv.refresh);el.addEventListener('input',adv.refresh)});
  w.querySelector('#open-picker').onclick=()=>{panel.classList.remove('hidden');requestAnimationFrame(()=>panel.scrollIntoView({behavior:'smooth',block:'start'}))};
  w.querySelector('#close-picker').onclick=()=>panel.classList.add('hidden');
  w.querySelectorAll('[data-basic]').forEach(b=>b.onclick=()=>setColor(b.dataset.basic));
  const track=(el,move)=>{el.onpointerdown=e=>{e.preventDefault();el.setPointerCapture(e.pointerId);move(e)};el.onpointermove=e=>{if(el.hasPointerCapture(e.pointerId))move(e)}};
  track(w.querySelector('#hue-ring'),e=>{const r=e.currentTarget.getBoundingClientRect(),x=e.clientX-r.left-r.width/2,y=e.clientY-r.top-r.height/2;hsv.h=(Math.atan2(y,x)*180/Math.PI+90+360)%360;setColor(hsvToHex(hsv.h,hsv.s,hsv.v),false)});
  track(w.querySelector('#color-field'),e=>{const r=e.currentTarget.getBoundingClientRect();hsv.s=clamp((e.clientX-r.left)/r.width,0,1);hsv.v=1-clamp((e.clientY-r.top)/r.height,0,1);setColor(hsvToHex(hsv.h,hsv.s,hsv.v),false)});
  hex.onchange=e=>setColor(e.target.value);
  rgb.onchange=e=>{const p=e.target.value.split(/[ ,]+/).map(Number);if(p.length===3&&p.every(x=>Number.isInteger(x)&&x>=0&&x<=255))setColor('#'+p.map(x=>x.toString(16).padStart(2,'0')).join(''))};
  const actions=w.querySelector('.modal-actions'),save=actions.querySelector('.save');
  actions.classList.add('dual-choice');save.className='ghost-btn save';
  const tagButton=document.createElement('button');tagButton.className='primary-btn add-and-tag';tagButton.textContent='Add + write tag';actions.append(tagButton);
  tagButton.onclick=async()=>{
    if(!('NDEFReader'in window)){toast('Web NFC needs Chrome on Android over HTTPS.',true);return}
    let spool=null;
    try{
      tagButton.disabled=true;toast('Hold the NTAG215 to your phone…');
      const reader=new NDEFReader(),controller=new AbortController();await reader.scan({signal:controller.signal});
      const result=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('No tag detected. Try again.')),30000);reader.onreading=e=>{clearTimeout(timer);resolve(e)};reader.onreadingerror=()=>{clearTimeout(timer);reject(new Error('Could not read the tag.'))}});controller.abort();
      spool=await createSpool(w);const uid=result.serialNumber.replaceAll(':','').toUpperCase();
      const link=await api(`/api/spools/${spool.id}/tag`,{method:'POST',body:JSON.stringify({uid})}).catch(async e=>{if(confirm(`${e.message} Move this tag to the new spool?`))return api(`/api/spools/${spool.id}/tag`,{method:'POST',body:JSON.stringify({uid,force:true})});throw e});
      toast('Keep holding the tag while it is written…');const writer=new NDEFReader();await writer.write({records:[{recordType:'url',data:link.url}]});
      if(Number(spool.id)===workshopGuide?.spoolId)await advanceGuide('write');
      w.remove();history.pushState({},'',`/spools/${spool.id}`);await load();await renderRoute();toast(spool.createdCount>1?`${spool.createdCount} rolls added; tag written to the first`:'Spool added and tag written');
    }catch(e){tagButton.disabled=false;if(spool){w.remove();history.pushState({},'',`/spools/${spool.id}`);await load();await renderRoute();toast(`Spool added, but tag failed: ${e.message}`,true)}else toast(e.message||'Could not add and write tag',true)}
  };
  setColor(picker.value);
}
async function renderRoute(){const r=route();state.route=r;try{if(r!=='settings'&&(!state.config||!state.spools.length))await load();if(r==='inventory')inventory();else if(r==='printers')await printers();else if(r==='usage')await usageView();else if(r==='storage')storage();else if(r==='scan')scan();else if(r==='settings'){await settingsView();await attachTutorialPanel();await attachHealthPanel();await attachImportPanel();await attachBackupPanel()}else if(r==='archive')await archiveView();else if(r==='orders')await ordersView();else if(r.startsWith('filament/'))filamentDetail(r.split('/')[1]);else if(r.startsWith('spool/'))await spoolDetail(r.split('/')[1]);else inventory()}catch(e){app.innerHTML=shell('',`<div class="empty-state recovery-state"><b>Could not connect</b><p>${esc(e.message)}</p><button class="primary-btn" id="retry">Try again</button><button class="ghost-btn" id="open-settings">Open Settings</button></div>`);bindNav();$('#retry').onclick=renderRoute;$('#open-settings').onclick=()=>go('settings')}}
window.addEventListener('popstate',renderRoute);window.addEventListener('offline',()=>{toast('Your device is offline. Changes are paused.',true);renderRoute()});window.addEventListener('online',()=>{toast('Connection restored');renderRoute()});if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js');bootAuth();
