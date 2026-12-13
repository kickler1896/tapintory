import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const freePort=()=>new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const {port}=s.address();s.close(()=>resolve(port))})});
const readBody=async req=>{let raw='';for await(const chunk of req)raw+=chunk;if(!raw)return{};try{return JSON.parse(raw)}catch{return raw}};
const send=(res,status,data)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(data))};

function mockServices(){
  const state={vendors:[],filaments:[],spools:[],syncAssignments:[],gcodes:[],haCalls:[],spoolPatches:[],syncRemovals:[],u1Ids:[0,0,0,0],printerState:'idle',warningOnWrite:false,mismatchedSpoolman:false,serviceChecks:0,historyJobs:[]};
  const server=http.createServer(async(req,res)=>{
    const url=new URL(req.url,'http://mock'),body=await readBody(req);
    if(req.method==='GET'&&url.pathname==='/api/v1/vendor')return send(res,200,state.vendors);
    if(req.method==='POST'&&url.pathname==='/api/v1/vendor'){const row={id:state.vendors.length+1,...body};state.vendors.push(row);return send(res,200,row)}
    if(req.method==='GET'&&url.pathname==='/api/v1/filament')return send(res,200,state.filaments);
    if(req.method==='POST'&&url.pathname==='/api/v1/filament'){const row={id:state.filaments.length+1,...body,vendor:state.vendors.find(x=>x.id===body.vendor_id),extra:{},tags:[]};state.filaments.push(row);return send(res,200,row)}
    const filament=url.pathname.match(/^\/api\/v1\/filament\/(\d+)$/);
    if(filament&&req.method==='GET'){const row=state.filaments.find(x=>x.id===Number(filament[1]));return send(res,row?200:404,row||{error:'missing'})}
    if(filament&&req.method==='PATCH'){const row=state.filaments.find(x=>x.id===Number(filament[1]));if(!row)return send(res,404,{error:'missing'});Object.assign(row,{...body,vendor:body.vendor_id?state.vendors.find(x=>x.id===body.vendor_id)||row.vendor:row.vendor});for(const s of state.spools)if(s.filament?.id===row.id)s.filament=row;return send(res,200,row)}
    if(req.method==='GET'&&url.pathname==='/api/v1/spool')return send(res,200,state.spools.filter(spool=>url.searchParams.get('allow_archived')==='true'||!spool.archived));
    if(req.method==='POST'&&url.pathname==='/api/v1/spool'){const row={id:state.spools.length+1,...body,filament:state.filaments.find(x=>x.id===body.filament_id),archived:Boolean(body.archived),extra:{},tags:[]};state.spools.push(row);return send(res,200,row)}
    const spool=url.pathname.match(/^\/api\/v1\/spool\/(\d+)$/);
    if(spool&&req.method==='GET'){const row=state.spools.find(x=>x.id===Number(spool[1]));return send(res,row?200:404,row||{error:'missing'})}
    if(spool&&req.method==='PATCH'){state.spoolPatches.push({id:Number(spool[1]),body});const row=state.spools.find(x=>x.id===Number(spool[1]));if(Object.hasOwn(body.extra || {},'card_uids')&&!Object.hasOwn(row.extra,'card_uids'))return send(res,400,{error:'Unknown extra field card_uids'});if(body.extra)row.extra={...row.extra,...body.extra};Object.assign(row,{...body,extra:row.extra});return send(res,200,row)}
    const tag=url.pathname.match(/^\/api\/v1\/spool\/(\d+)\/tag(?:\/([^/]+))?$/);
    if(tag&&req.method==='POST'){const row=state.spools.find(x=>x.id===Number(tag[1]));row.tags.push(body);return send(res,200,body)}
    if(tag&&req.method==='DELETE'){const row=state.spools.find(x=>x.id===Number(tag[1]));row.tags=row.tags.filter(x=>x.uid!==tag[2]);return send(res,200,{removed:true})}
    if(req.method==='GET'&&url.pathname==='/api/v1/location')return send(res,200,[]);
    if(req.method==='GET'&&url.pathname==='/api/v1/external/filament/search')return send(res,200,[{id:'test_pla_blue',manufacturer:'Catalog Brand',name:'Matte Blue',material:'PLA',density:1.24,weight:1000,spool_weight:250,diameter:1.75,color_hex:'2255AA'}]);
    if(req.method==='GET'&&url.pathname==='/api/printers')return send(res,200,{printers:[{id:'bambu-1',name:'Test P1S',state:state.printerState,ams_units:[{name:'AMS 1',trays:[{tray_number:1,entity_id:'sensor.tray_1',unique_id:'tray-1',name:'Empty',material:''}]}]},{id:'bambu-2',name:'Test A1 Mini',brand:'bambu_lab',state:'idle',external_spools:[{unique_id:'a1-external',entity_id:'sensor.a1_external',name:'External spool'}]},{id:'other-1',name:'Test Creality',brand:'creality',ams_units:[]}]});
    if(url.pathname==='/api/spools'&&req.method==='GET') {
      const spools=state.spools.filter(spool=>!spool.archived);
      return send(res,200,{spools:state.mismatchedSpoolman?spools.map(spool=>({...spool,filament:{id:-1}})):spools});
    }
    if(url.pathname==='/api/services'&&req.method==='GET') {
      state.serviceChecks++;
      return send(res,200,[{domain:'bambu_lab',services:{set_filament:{}}}]);
    }
    if(url.pathname==='/api/spools'&&req.method==='POST'){state.syncAssignments.push(body);return send(res,200,{assigned:true})}
    if(url.pathname==='/api/spools'&&req.method==='DELETE'){state.syncRemovals.push(body);return send(res,200,{removed:true})}
    if(req.method==='GET'&&url.pathname==='/api/')return send(res,200,{message:'API running'});
    if(req.method==='POST'&&url.pathname==='/api/services/bambu_lab/set_filament'){state.haCalls.push(body);return state.warningOnWrite ? send(res,400,{message:'Action unavailable'}) : send(res,200,[])}
    if(req.method==='GET'&&url.pathname==='/printer/objects/query')return send(res,200,{result:{status:{print_task_config:{filament_spool_id:state.u1Ids},filament_detect:{info:[]},print_stats:{state:'standby'}}}});
    if(req.method==='GET'&&url.pathname==='/server/history/list')return send(res,200,{result:{count:state.historyJobs.length,jobs:state.historyJobs}});
    if(req.method==='POST'&&url.pathname==='/api/v1/tag/scan'){const match=state.spools.find(s=>(s.tags||[]).some(t=>String(t.uid).replace(/[:\- _]/g,'').toUpperCase()===String(body.uid).toUpperCase()));return send(res,200,{uid:body.uid,matched_spool_id:match?.id||null,matched_filament_id:null,format:body.format||'uid'})}
    if(req.method==='POST'&&url.pathname==='/printer/gcode/script'){state.gcodes.push(body);return send(res,200,{result:'ok'})}
    return send(res,404,{error:`Unhandled mock route ${req.method} ${url.pathname}`});
  });
  return {server,state};
}

async function request(base,path,{method='GET',cookie,body}={}){const headers={};if(cookie)headers.cookie=cookie;if(body!==undefined)headers['content-type']='application/json';const response=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}),text=await response.text();let data;try{data=JSON.parse(text)}catch{data=text}return{response,data};}
async function waitHealthy(base){for(let i=0;i<50;i++){try{const r=await fetch(base+'/api/health');if(r.ok)return}catch{}await new Promise(r=>setTimeout(r,100))}throw new Error('Tapintory test server did not start')}

test('Tapintory release workflows',async t=>{
  const mock=mockServices(),mockPort=await freePort();await new Promise(resolve=>mock.server.listen(mockPort,'127.0.0.1',resolve));
  const appPort=await freePort(),dir=await mkdtemp(join(tmpdir(),'tapintory-test-')),db=join(dir,'tapintory.db'),base=`http://127.0.0.1:${appPort}`,service=`http://127.0.0.1:${mockPort}`;
  const child=spawn(process.execPath,['server.mjs'],{cwd:process.cwd(),env:{...process.env,PORT:String(appPort),APP_DB_PATH:db,SPOOLMAN_URL:service,SNAPMAKER_U1_URL:service,SPOOLMANSYNC_URL:service,HA_URL:service,HA_ACCESS_TOKEN:'test-token',PUBLIC_BASE_URL:'https://tapintory.test'},stdio:['ignore','pipe','pipe']});
  let stderr='';child.stderr.on('data',x=>stderr+=x);
  t.after(async()=>{child.kill('SIGTERM');await new Promise(r=>child.once('exit',r));await new Promise(r=>mock.server.close(r));assert.doesNotMatch(stderr,/\b(?:Error|Unhandled)\b/)});
  await waitHealthy(base);

  await t.test('protects APIs until an owner is configured',async()=>{const {response}=await request(base,'/api/config');assert.equal(response.status,401)});
  let cookie,recovery;
  await t.test('creates an owner with a secure session and recovery code',async()=>{const {response,data}=await request(base,'/api/auth/setup',{method:'POST',body:{username:'Release Owner',password:'a secure release password'}});assert.equal(response.status,201);cookie=response.headers.get('set-cookie').split(';')[0];recovery=data.recoveryCode;assert.match(recovery,/^[A-F0-9]{6}(?:-[A-F0-9]{6}){3}$/);assert.doesNotMatch(response.headers.get('set-cookie'),/SameSite=Lax/)});
  await t.test('rejects incorrect credentials',async()=>{const wrong=await request(base,'/api/auth/login',{method:'POST',body:{username:'Release Owner',password:'incorrect password'}});assert.equal(wrong.response.status,401)});
  await t.test('records the database migration',async()=>{const {data}=await request(base,'/api/settings',{cookie});assert.equal(data.schemaVersion,3)});
  await t.test('saves and completes first-login tutorial progress',async()=>{const initial=await request(base,'/api/onboarding',{cookie});assert.equal(initial.data.complete,false);assert.equal(initial.data.progress,0);const saved=await request(base,'/api/onboarding',{method:'PATCH',cookie,body:{progress:4}});assert.equal(saved.data.progress,4);const resumed=await request(base,'/api/onboarding',{cookie});assert.equal(resumed.data.progress,4);const finished=await request(base,'/api/onboarding',{method:'POST',cookie,body:{defaultRollWeight:1000,defaultStorageLocation:'General Storage',weightUnit:'g'}});assert.equal(finished.data.complete,true);assert.equal(finished.data.progress,6)});
  let spoolId;
  await t.test('persists the interactive workshop step and its physical spool', async () => {
    const path = '/api/workshop-guide';
    assert.equal((await request(base,path)).response.status,401);
    assert.deepEqual((await request(base,path,{cookie})).data,{step:'done',spoolId:null});
    const save = body => request(base,path,{method:'PUT',cookie,body});
    assert.equal((await save({step:'write'})).response.status,400);
    await save({step:'printer'});
    await save({step:'attach',spoolId:42});
    assert.deepEqual((await request(base,path,{cookie})).data,{step:'attach',spoolId:42});
    assert.equal((await save({step:'load'})).response.status,400);
    assert.equal((await save({step:'load',spoolId:42})).response.status,200);
    assert.deepEqual((await request(base,path,{cookie})).data,{step:'load',spoolId:42});
    await save({step:'done'});
    assert.deepEqual((await request(base,path,{cookie})).data,{step:'done',spoolId:null});
  });
  await t.test('creates and lists physical inventory',async()=>{const created=await request(base,'/api/spools',{method:'POST',cookie,body:{brand:'Test Brand',material:'PLA',finish:'Matte',color:'Ocean Blue',colorHex:'#2255AA',quantity:2,initialWeight:1000,remainingWeight:900,location:'Dry Box'}});assert.equal(created.response.status,201);assert.equal(created.data.createdCount,2);spoolId=created.data.id;const listed=await request(base,'/api/spools',{cookie});assert.equal(listed.data.length,2)});
  await t.test('tracks remaining weight independently for matching physical rolls',async()=>{const matching=mock.state.spools.filter(x=>x.filament.id===mock.state.spools[0].filament.id);assert.equal(matching.length,2);await request(base,'/api/actions/refill',{method:'POST',cookie,body:{spoolId:matching[0].id,remainingWeight:300}});await request(base,'/api/actions/refill',{method:'POST',cookie,body:{spoolId:matching[1].id,remainingWeight:800}});const listed=await request(base,'/api/spools',{cookie});const weights=listed.data.filter(x=>x.filament.id===matching[0].filament.id).map(x=>x.remaining_weight).sort((a,b)=>a-b);assert.deepEqual(weights,[300,800])});
  await t.test('checks print requirements across physical rolls',async()=>{const [first,second]=mock.state.spools;const check=await request(base,'/api/preflight',{method:'POST',cookie,body:{requirements:[{spoolId:first.id,grams:250},{spoolId:second.id,grams:900}]}});assert.equal(check.data.ready,false);assert.equal(check.data.checks[0].enough,true);assert.equal(check.data.checks[1].shortBy,100)});
  await t.test('records manual usage and can undo it safely',async()=>{const target=mock.state.spools[1],before=target.remaining_weight;const used=await request(base,'/api/usage/manual',{method:'POST',cookie,body:{spoolId:target.id,grams:25,jobName:'Calibration cube'}});assert.equal(used.response.status,201);assert.equal(target.remaining_weight,before-25);const undone=await request(base,`/api/usage/${used.data.eventId}/undo`,{method:'POST',cookie});assert.equal(undone.data.undone,true);assert.equal(target.remaining_weight,before)});
  await t.test('imports Moonraker history without double-deducting Spoolman',async()=>{const target=mock.state.spools[1],before=target.remaining_weight;mock.state.historyJobs.push({job_id:'job-1',status:'completed',filename:'multi-color.gcode',end_time:1700000000,filament_used:1000,metadata:{filament_weights:[12.5]},auxiliary_data:[{provider:'spoolman',name:'spool_ids',value:[target.id]}]});const synced=await request(base,'/api/usage/sync',{method:'POST',cookie,body:{}});assert.equal(synced.data.imported,1);assert.equal(target.remaining_weight,before);const history=await request(base,'/api/usage',{cookie});assert.equal(history.data.events.some(x=>x.job_name==='multi-color.gcode'&&x.applied_to_spool===false),true);const secondSync=await request(base,'/api/usage/sync',{method:'POST',cookie,body:{}});assert.equal(secondSync.data.imported,0)});
  await t.test('links and resolves an NFC tag',async()=>{const linked=await request(base,`/api/spools/${spoolId}/tag`,{method:'POST',cookie,body:{uid:'04:AA:BB:CC'}});assert.equal(linked.data.url,`https://tapintory.test/spools/${spoolId}`);const resolved=await request(base,'/api/tag/resolve',{method:'POST',cookie,body:{uid:'04AABBCC'}});assert.equal(resolved.data.id,spoolId)});
  await t.test('passes UID and OpenPrintTag scans through the shared tag endpoint',async()=>{const scanned=await request(base,'/api/tags/scan',{method:'POST',cookie,body:{uid:'04AABBCC',format:'openprinttag',payload_b64:'AQID'}});assert.equal(scanned.data.matched_spool_id,spoolId);assert.equal(scanned.data.format,'openprinttag')});
  await t.test('searches the shared filament product catalog',async()=>{const found=await request(base,'/api/catalog/search?q=matte%20blue',{cookie});assert.equal(found.data.source,'SpoolmanDB');assert.equal(found.data.results[0].manufacturer,'Catalog Brand')});
  await t.test('previews and imports bulk CSV rows',async()=>{const rows=[{brand:'Bulk Brand',material:'PETG',finish:'Transparent',color_name:'Smoke',color_hex:'#777777',quantity:'2',full_weight_g:'1000',remaining_weight_g:'950',location:'Shelf B',favorite:'yes'}];const preview=await request(base,'/api/inventory/import',{method:'POST',cookie,body:{rows,preview:true}});assert.equal(preview.data.physicalRolls,2);assert.equal(preview.data.errors.length,0);const imported=await request(base,'/api/inventory/import',{method:'POST',cookie,body:{rows,preview:false}});assert.equal(imported.data.createdRolls,2);assert.equal(mock.state.spools.filter(x=>x.filament.vendor.name==='Bulk Brand').length,2)});
  await t.test('exports inventory and a reusable CSV template',async()=>{const exported=await request(base,'/api/inventory/export.csv',{cookie});assert.equal(exported.response.status,200);assert.match(exported.data,/Bulk Brand/);assert.match(exported.response.headers.get('content-type'),/text\/csv/);const template=await request(base,'/api/inventory/template.csv',{cookie});assert.match(template.data,/color_name/)});
  let manualId;
  await t.test('tracks manual-printer slots',async()=>{const added=await request(base,'/api/manual-printers',{method:'POST',cookie,body:{name:'Prusa MK4S',manufacturer:'Prusa',slots:2}});manualId=added.data.id;const loaded=await request(base,'/api/actions/manual',{method:'POST',cookie,body:{spoolId,printerId:manualId,slot:2}});assert.match(loaded.data.spool.location,/Prusa MK4S - Slot 2/)});
  await t.test('prevents duplicate manual printers',async()=>{const duplicate=await request(base,'/api/manual-printers',{method:'POST',cookie,body:{name:'Prusa MK4S',manufacturer:'Prusa',slots:2}});assert.equal(duplicate.response.status,409)});
  await t.test('sends Snapmaker and Bambu printer actions',async()=>{const u1=await request(base,'/api/actions/u1',{method:'POST',cookie,body:{spoolId,channel:1}});assert.equal(u1.response.status,200);const p1s=await request(base,'/api/actions/p1s',{method:'POST',cookie,body:{spoolId,trayId:'tray-1'}});assert.equal(p1s.response.status,200);assert.equal(mock.state.gcodes.length,1);assert.equal(mock.state.syncAssignments.length,1);assert.equal(mock.state.haCalls.length,1)});
  await t.test('explains Bambu connectivity and detects mismatched inventory',async()=>{
    const setup={kind:'bambu',spoolmanSyncUrl:service,automaticPrinterWrites:false};
    const check=()=>request(base,'/api/printer-settings/test',{method:'POST',cookie,body:setup});
    const ready=await check();
    assert.equal(ready.data.connected,true);
    assert.equal(ready.data.count,2);
    assert.equal(ready.data.checks.find(check=>check.name==='Shared Spoolman').status,'online');
    mock.state.mismatchedSpoolman=true;
    try {
      const mismatch=await check();
      assert.equal(mismatch.data.connected,false);
      assert.equal(mismatch.data.checks.find(check=>check.name==='Shared Spoolman').status,'offline');
      const before=mock.state.syncAssignments.length;
      const assigned=await request(base,'/api/actions/bambu',{method:'POST',cookie,body:{spoolId,trayId:'tray-1'}});
      assert.equal(assigned.response.status,409);
      assert.equal(mock.state.syncAssignments.length,before);
    } finally {
      mock.state.mismatchedSpoolman=false;
    }
  });
  await t.test('reuses Home Assistant credentials only at the saved address',async()=>{
    const setup={kind:'bambu',spoolmanSyncUrl:service,automaticPrinterWrites:true};
    const check=homeAssistantUrl=>request(base,'/api/printer-settings/test',{method:'POST',cookie,body:{...setup,homeAssistantUrl}});
    const ready=await check(service);
    assert.equal(ready.data.checks.find(check=>check.name==='Automatic printer updates').status,'online');
    assert.equal(mock.state.serviceChecks,1);
    const changed=await check(service+'/other');
    assert.equal(changed.data.checks.find(check=>check.name==='Automatic printer updates').status,'offline');
    assert.equal(mock.state.serviceChecks,1);
    const save=await request(base,'/api/printer-settings',{method:'POST',cookie,body:{...setup,homeAssistantUrl:service+'/other'}});
    assert.equal(save.response.status,400);
  });
  await t.test('assigns external inputs without relying on printer write support',async()=>{
    const {data: printers}=await request(base,'/api/printers',{cookie});
    assert.deepEqual(printers.p1s.map(printer=>printer.name),['Test P1S','Test A1 Mini']);
    mock.state.warningOnWrite=true;
    try {
      const assigned=await request(base,'/api/actions/bambu',{method:'POST',cookie,body:{spoolId,trayId:'a1-external'}});
      assert.equal(assigned.response.status,200);
      assert.equal(assigned.data.printerUpdate,'failed');
      assert.match(assigned.data.message,/Spool assigned/);
      assert.deepEqual(mock.state.syncAssignments.at(-1),{spoolId,trayId:'a1-external'});
      assert.equal(mock.state.haCalls.at(-1).entity_id,'sensor.a1_external');
    } finally {
      mock.state.warningOnWrite=false;
    }
  });
  await t.test('assignment-only mode preserves saved credentials without sending printer settings',async()=>{
    const setup={kind:'bambu',spoolmanSyncUrl:service};
    const save=automaticPrinterWrites=>request(base,'/api/printer-settings',{method:'POST',cookie,body:{...setup,automaticPrinterWrites}});
    assert.equal((await save(false)).response.status,200);
    try {
      const settings=await request(base,'/api/printer-settings',{cookie});
      assert.equal(settings.data.homeAssistantUrl,service);
      assert.equal(settings.data.homeAssistantTokenConfigured,true);
      assert.equal(settings.data.automaticPrinterWrites,false);
      const before=mock.state.haCalls.length;
      const assigned=await request(base,'/api/actions/bambu',{method:'POST',cookie,body:{spoolId,trayId:'a1-external'}});
      assert.equal(assigned.response.status,200);
      assert.equal(assigned.data.printerUpdate,'unavailable');
      assert.equal(mock.state.haCalls.length,before);
    } finally {
      assert.equal((await save(true)).response.status,200);
    }
  });
  await t.test('removes and restores one discovered Bambu printer without changing inventory',async()=>{
    const printerPath='/api/printers/bambu%3Abambu-1';
    const removed=await request(base,printerPath,{method:'DELETE',cookie,body:{name:'Test P1S'}});
    assert.equal(removed.response.status,200);
    const hidden=await request(base,'/api/printers',{cookie});
    assert.deepEqual(hidden.data.p1s.map(printer=>printer.name),['Test A1 Mini']);
    assert.deepEqual(hidden.data.removedBambu,[{key:'bambu:bambu-1',name:'Test P1S'}]);
    assert.ok(hidden.data.spools.some(spool=>spool.id===spoolId));
    const before=mock.state.syncAssignments.length;
    const stale=await request(base,'/api/actions/bambu',{method:'POST',cookie,body:{spoolId,trayId:'tray-1'}});
    assert.equal(stale.response.status,400);
    assert.equal(mock.state.syncAssignments.length,before);
    const restored=await request(base,printerPath,{method:'POST',cookie});
    assert.equal(restored.response.status,200);
    const visible=await request(base,'/api/printers',{cookie});
    assert.ok(visible.data.p1s.some(printer=>printer.name==='Test P1S'));
    assert.deepEqual(visible.data.removedBambu,[]);
  });
  await t.test('saves advanced preferred printer settings and auto-assigns them to printers',async()=>{
    const invalidRange=await request(base,'/api/spools',{method:'POST',cookie,body:{brand:'CustomMaker',material:'PETG',finish:'Basic',color:'Signal Orange',colorHex:'#FF6600',initialWeight:1000,nozzleTempMin:260,nozzleTempMax:230}});
    assert.equal(invalidRange.response.status,400);
    const created=await request(base,'/api/spools',{method:'POST',cookie,body:{brand:'CustomMaker',material:'PETG',finish:'Basic',color:'Signal Orange',colorHex:'#FF6600',quantity:1,initialWeight:1000,remainingWeight:1000,tareWeight:240,productCode:'CM-PETG-OR',bambuProfile:'GFG02',extruderTemp:245,bedTemp:80,nozzleTempMin:235,nozzleTempMax:255,diameter:1.75,density:1.28,dryingTemp:65,dryingTimeHours:6,flowRatio:0.97,kFactor:0.025,notes:'Dry before long prints'}});
    assert.equal(created.response.status,201);
    const advSpoolId=created.data.id,advFilamentId=created.data.filament.id;
    assert.equal(created.data.filament.settings_extruder_temp,245);
    assert.equal(created.data.filament.settings_bed_temp,80);
    assert.equal(created.data.filament.density,1.28);
    assert.equal(created.data.printerSettings.bambuProfile,'GFG02');
    assert.equal(created.data.printerSettings.flowRatio,0.97);
    assert.equal(created.data.printerSettings.kFactor,0.025);
    assert.equal(created.data.printerSettings.notes,'Dry before long prints');
    await request(base,`/api/spools/${advSpoolId}/tag`,{method:'POST',cookie,body:{uid:'04:11:22:33'}});
    const resolved=await request(base,'/api/tag/resolve',{method:'POST',cookie,body:{uid:'04112233'}});
    assert.equal(resolved.data.printerSettings.bambuProfile,'GFG02');
    assert.equal(resolved.data.printerSettings.extruderTemp,245);
    const assigned=await request(base,'/api/actions/p1s',{method:'POST',cookie,body:{spoolId:advSpoolId,trayId:'tray-1'}});
    assert.equal(assigned.response.status,200);
    const lastHa=mock.state.haCalls.at(-1);
    assert.equal(lastHa.tray_info_idx,'GFG02');
    assert.equal(lastHa.nozzle_temp_min,235);
    assert.equal(lastHa.nozzle_temp_max,255);
    const edited=await request(base,`/api/filaments/${advFilamentId}`,{method:'PATCH',cookie,body:{brand:'CustomMaker',material:'PETG',finish:'Basic',color:'Signal Orange',colorHex:'#FF6600',fullWeight:1000,tareWeight:240,productCode:'CM-PETG-OR',bambuProfile:'GFG99',extruderTemp:250,bedTemp:85,nozzleTempMin:240,nozzleTempMax:265,diameter:1.75,density:1.29,dryingTemp:70,dryingTimeHours:8,flowRatio:0.99,kFactor:0.03,notes:'Updated profile'}});
    assert.equal(edited.response.status,200);
    assert.equal(edited.data.printerSettings.bambuProfile,'GFG99');
    assert.equal(edited.data.printerSettings.extruderTemp,250);
    const reassigned=await request(base,'/api/actions/p1s',{method:'POST',cookie,body:{spoolId:advSpoolId,trayId:'tray-1'}});
    assert.equal(reassigned.response.status,200);
    const updatedHa=mock.state.haCalls.at(-1);
    assert.equal(updatedHa.tray_info_idx,'GFG99');
    assert.equal(updatedHa.nozzle_temp_min,240);
    assert.equal(updatedHa.nozzle_temp_max,265);
  });
  await t.test('blocks AMS changes while the printer is busy',async()=>{mock.state.printerState='printing';const busy=await request(base,'/api/actions/p1s',{method:'POST',cookie,body:{spoolId,trayId:'tray-1'}});assert.equal(busy.response.status,409);assert.match(busy.data.error,/printing/);mock.state.printerState='idle'});
  await t.test('marks an identified roll empty once and preserves tags, history, and shopping', async () => {
    const spool=mock.state.spools.find(x=>x.id===spoolId), filamentId=spool.filament.id;
    const post=(path,body)=>request(base,path,{method:'POST',cookie,body});
    const empty=()=>post('/api/actions/refill',{spoolId,remainingWeight:0});
    await post('/api/actions/store',{spoolId,location:'Dry Box'});
    await post(`/api/spools/${spoolId}/tag`,{uid:'04:A1:A2:A3'});
    await post(`/api/filaments/${filamentId}/favorite`,{favorite:true});
    const {data:history}=await request(base,'/api/usage',{cookie});
    const patchCount=mock.state.spoolPatches.length;
    const results=await Promise.all([empty(),empty()]);
    for(const result of results){
      assert.equal(result.response.status,200);
      assert.equal(result.data.archived,true);
      assert.equal(result.data.spool.remaining_weight,0);
    }
    assert.deepEqual(mock.state.spoolPatches.slice(patchCount),[{id:spoolId,body:{remaining_weight:0,archived:true}}]);
    const archive=await request(base,'/api/archive',{cookie}),orders=await request(base,'/api/orders',{cookie});
    assert.equal(archive.data.some(x=>x.id===spoolId),true);
    assert.equal((await request(base,'/api/spools',{cookie})).data.some(x=>x.id===spoolId),false);
    assert.equal((await request(base,`/api/spools/${spoolId}`,{cookie})).data.archived,true);
    assert.equal((await post('/api/tags/scan',{uid:'04:A1:A2:A3'})).data.matched_spool_id,spoolId);
    assert.deepEqual((await request(base,'/api/usage',{cookie})).data.events,history.events);
    assert.equal(orders.data.filter(x=>x.filamentId===filamentId).length,1);
    await request(base,`/api/orders/${filamentId}`,{method:'DELETE',cookie});
    assert.equal((await empty()).response.status,200);
    assert.equal((await request(base,'/api/orders',{cookie})).data.some(x=>x.filamentId===filamentId),false);
    assert.equal(mock.state.spoolPatches.length,patchCount+1);
    const restored=await post(`/api/archive/${spoolId}/restore`,{});
    assert.equal(restored.data.archived,false);
    assert.equal(restored.data.tags.some(tag=>tag.uid==='04A1A2A3'),true);
  });
  await t.test('requires a loaded roll to be unloaded and moved to storage before marking empty', async () => {
    const spool=mock.state.spools.find(x=>x.id===spoolId);
    const empty=()=>request(base,'/api/actions/refill',{method:'POST',cookie,body:{spoolId,remainingWeight:0}});
    const counts=()=>[mock.state.spoolPatches,mock.state.gcodes,mock.state.haCalls,mock.state.syncAssignments,mock.state.syncRemovals].map(calls=>calls.length);
    const before=counts(), weight=spool.remaining_weight;
    for (const tray of ['manual:fixture:1','tray-1']) {
      spool.extra.active_tray=JSON.stringify(tray);
      const blocked=await empty();
      assert.equal(blocked.response.status,409);
      assert.match(blocked.data.error,/unload.*Move to storage/i);
    }
    spool.extra.active_tray=JSON.stringify('');
    spool.location='Snapmaker U1 - Slot 1';
    assert.equal((await empty()).response.status,409);
    spool.location='Dry Box';
    mock.state.u1Ids=[String(spoolId),0,0,0];
    try {
      assert.equal((await empty()).response.status,409);
      assert.deepEqual(counts(),before);
      assert.equal(spool.remaining_weight,weight);
      assert.equal(spool.archived,false);
    } finally {
      mock.state.u1Ids=[0,0,0,0];
    }
    assert.equal((await empty()).response.status,200);
    assert.deepEqual(counts(),[before[0]+1,...before.slice(1)]);
  });
  let backup;
  await t.test('downloads a secret-free backup and previews a merge',async()=>{const downloaded=await request(base,'/api/backup/download',{cookie});backup=downloaded.data;assert.equal(backup.format,'tapintory-backup');assert.equal(backup.inventory.spools.length,mock.state.spools.length);assert.equal(backup.tapintory.settings.some(x=>x.key==='ha_access_token'),false);assert.equal(backup.tapintory.filamentPrinterSettings.some(x=>x.bambu_profile==='GFG99'),true);const preview=await request(base,'/api/restore/preview',{method:'POST',cookie,body:{backup}});assert.equal(preview.data.spoolsToCreate,0)});
  await t.test('validates backup files and restores only missing quantities',async()=>{const invalid=await request(base,'/api/restore/preview',{method:'POST',cookie,body:{backup:{format:'unknown'}}});assert.equal(invalid.response.status,400);const expanded=structuredClone(backup);expanded.inventory.spools.push({...expanded.inventory.spools[1],id:999,tags:[]});const preview=await request(base,'/api/restore/preview',{method:'POST',cookie,body:{backup:expanded}});assert.equal(preview.data.spoolsToCreate,1);const restored=await request(base,'/api/restore/apply',{method:'POST',cookie,body:{backup:expanded}});assert.equal(restored.data.createdSpools,1)});
  await t.test('reports integration health',async()=>{const {data}=await request(base,'/api/diagnostics',{cookie});assert.equal(data.overall,'healthy');assert.equal(data.services.every(x=>x.status==='online'),true)});
  await t.test('recovers access and invalidates the old session',async()=>{const recovered=await request(base,'/api/auth/recover',{method:'POST',body:{username:'Release Owner',recoveryCode:recovery,newPassword:'a different secure password'}});assert.equal(recovered.response.status,200);const old=await request(base,'/api/settings',{cookie});assert.equal(old.response.status,401);cookie=recovered.response.headers.get('set-cookie').split(';')[0]});
  await t.test('persists migration state in SQLite',async()=>{const dbView=new DatabaseSync(db,{readOnly:true});assert.equal(dbView.prepare('SELECT max(version) version FROM schema_migrations').get().version,3);assert.equal(dbView.prepare('SELECT count(*) count FROM usage_events').get().count>=2,true);assert.equal(dbView.prepare('SELECT count(*) count FROM filament_printer_settings').get().count>=1,true);dbView.close()});
});

