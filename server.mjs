import http from 'node:http';
import { readFile, stat, writeFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

const ROOT = fileURLToPath(new URL('./public/', import.meta.url));
const PORT = Number(process.env.PORT || 3100);
const cleanUrl = value => String(value || '').trim().replace(/\/$/, '');
const SPOOLMAN = cleanUrl(process.env.SPOOLMAN_URL || 'http://spoolman:8000');
const SYNC = cleanUrl(process.env.SPOOLMANSYNC_URL);
const U1 = cleanUrl(process.env.SNAPMAKER_U1_URL);
const PUBLIC_BASE = cleanUrl(process.env.PUBLIC_BASE_URL);
const HA_DB_PATH = process.env.HA_DB_PATH || '';
const HA_URL = cleanUrl(process.env.HA_URL);
const HA_ACCESS_TOKEN = String(process.env.HA_ACCESS_TOKEN || '').trim();
const APP_DB_PATH = process.env.APP_DB_PATH || '/tmp/tapintory.db';
const BACKUP_DIR = process.env.BACKUP_DIR || join(dirname(APP_DB_PATH),'backups');
const appDb = new DatabaseSync(APP_DB_PATH);
appDb.exec('CREATE TABLE IF NOT EXISTS favorites (filament_id INTEGER PRIMARY KEY, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE TABLE IF NOT EXISTS orders (filament_id INTEGER PRIMARY KEY, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE TABLE IF NOT EXISTS printer_aliases (printer_key TEXT PRIMARY KEY, name TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE TABLE IF NOT EXISTS manual_printers (id TEXT PRIMARY KEY, name TEXT NOT NULL, manufacturer TEXT NOT NULL, slots INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE TABLE IF NOT EXISTS owner_account (id INTEGER PRIMARY KEY CHECK(id=1), username TEXT NOT NULL, password_hash TEXT NOT NULL, recovery_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE TABLE IF NOT EXISTS auth_sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)');
appDb.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); INSERT OR IGNORE INTO schema_migrations (version) VALUES (1)');
appDb.exec(`CREATE TABLE IF NOT EXISTS usage_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_key TEXT UNIQUE,
  spool_id INTEGER NOT NULL,
  printer_key TEXT,
  job_name TEXT NOT NULL,
  grams REAL NOT NULL,
  source TEXT NOT NULL,
  applied_to_spool INTEGER NOT NULL DEFAULT 0,
  occurred_at TEXT NOT NULL,
  undone_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
); CREATE INDEX IF NOT EXISTS usage_events_spool ON usage_events(spool_id, occurred_at DESC); INSERT OR IGNORE INTO schema_migrations (version) VALUES (2);`);
appDb.exec(`CREATE TABLE IF NOT EXISTS filament_printer_settings (
  filament_id INTEGER PRIMARY KEY,
  bambu_profile TEXT,
  nozzle_temp_min INTEGER,
  nozzle_temp_max INTEGER,
  drying_temp INTEGER,
  drying_time_hours REAL,
  flow_ratio REAL,
  k_factor REAL,
  notes TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
); INSERT OR IGNORE INTO schema_migrations (version) VALUES (3);`);
const setting = (key, fallback='') => String(appDb.prepare('SELECT value FROM app_settings WHERE key = ?').get(key)?.value ?? fallback).trim();
const setSetting = (key, value) => appDb.prepare('INSERT INTO app_settings (key,value,updated_at) VALUES (?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP').run(key,String(value||'').trim());
const bambuPrinters = response => (response.printers || []).filter(printer => !printer.brand || printer.brand === 'bambu_lab');
const bambuPrinterKey = (printer, index) => `bambu:${printer.serial_number || printer.serial || printer.id || printer.name || index}`;
const removedBambuPrefix = 'removed_bambu:';
const visibleBambuPrinters = response => bambuPrinters(response).map((printer, index) => ({
  ...printer, key: bambuPrinterKey(printer, index)
})).filter(printer => !setting(removedBambuPrefix + printer.key));
const syncUrl = () => setting('spoolmansync_disabled')==='true' ? '' : cleanUrl(setting('spoolmansync_url', SYNC));
const u1Url = () => setting('snapmaker_u1_disabled')==='true' ? '' : cleanUrl(setting('snapmaker_u1_url', U1));
const haUrl = () => cleanUrl(setting('ha_url', HA_URL));
const haToken = () => setting('ha_access_token', HA_ACCESS_TOKEN);
const automaticPrinterWrites = () => setting('bambu_printer_writes', 'true') === 'true' && Boolean(HA_DB_PATH || (haUrl() && haToken()));
const bambuInputs = printer => [
  ...(printer.ams_units || []).flatMap(unit => unit.trays || []),
  ...(printer.external_spools || [])
];
const aliasFor = (key, fallback) => appDb.prepare('SELECT name FROM printer_aliases WHERE printer_key = ?').get(key)?.name || fallback;
const defaultWeight = () => Math.max(1,Number(setting('default_roll_weight','1000'))||1000);
const defaultLocation = () => setting('default_storage_location','General Storage') || 'General Storage';
const passwordHash = value => { const salt=randomBytes(16).toString('hex'); return `${salt}:${scryptSync(String(value),salt,64).toString('hex')}`; };
const passwordMatches = (value, stored='') => { try { const [salt,hex]=stored.split(':'),actual=scryptSync(String(value),salt,64),expected=Buffer.from(hex,'hex'); return expected.length===actual.length&&timingSafeEqual(expected,actual); } catch { return false; } };
const tokenHash = value => createHash('sha256').update(String(value)).digest('hex');
const cookieValue = req => String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('tapintory_session='))?.split('=').slice(1).join('=') || '';
const owner = () => appDb.prepare('SELECT username,password_hash,recovery_hash,created_at FROM owner_account WHERE id=1').get();
const authenticated = req => { const token=cookieValue(req);if(!token)return false;const row=appDb.prepare('SELECT expires_at FROM auth_sessions WHERE token_hash=?').get(tokenHash(token));if(!row||row.expires_at<Date.now()){if(row)appDb.prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(tokenHash(token));return false;}return true; };
const sessionCookie = token => `tapintory_session=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000`;
const newSession = () => { const token=randomBytes(32).toString('base64url');appDb.prepare('DELETE FROM auth_sessions WHERE expires_at < ?').run(Date.now());appDb.prepare('INSERT INTO auth_sessions (token_hash,expires_at) VALUES (?,?)').run(tokenHash(token),Date.now()+2592000000);return token; };
const recoveryCode = () => Array.from({length:4},()=>randomBytes(3).toString('hex').toUpperCase()).join('-');
const loginAttempts = new Map();
const rateLimited = req => { const key=String(req.socket.remoteAddress||'unknown'),now=Date.now(),attempts=(loginAttempts.get(key)||[]).filter(x=>x>now-900000);loginAttempts.set(key,attempts);return attempts.length>=10; };
const noteFailure = req => { const key=String(req.socket.remoteAddress||'unknown');loginAttempts.set(key,[...(loginAttempts.get(key)||[]),Date.now()]); };

const mime = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png', '.webmanifest':'application/manifest+json' };

function send(res, status, body, headers = {}) {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': typeof body === 'object' && !Buffer.isBuffer(body) ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'Cache-Control':'no-store', ...headers });
  res.end(payload);
}

async function body(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function upstream(base, path, options = {}) {
  let response;
  const service=base===SPOOLMAN?'Spoolman':base===u1Url()?'Snapmaker U1':base===syncUrl()?'SpoolmanSync':base===haUrl()?'Home Assistant':'Connected service';
  try { response = await fetch(base + path, { ...options, headers: { 'Content-Type':'application/json', ...(options.headers || {}) }, signal: AbortSignal.timeout(15000) }); }
  catch(error){const e=new Error(error?.name==='TimeoutError'?`${service} timed out. Check its address and network connection.`:`${service} is unavailable. Check that it is running and reachable.`);e.status=503;throw e;}
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) {
    const message=response.status===401||response.status===403?`${service} rejected its credentials. Reconnect it in Settings.`:data?.message || data?.error || `${service} returned ${response.status} ${response.statusText}`;
    const error = new Error(message);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

function haConnection() {
  if (haUrl() && haToken()) return { url:haUrl(), accessToken:haToken() };
  if (!HA_DB_PATH) throw new Error('Home Assistant access is not configured for the Bambu adapter.');
  const db = new DatabaseSync(HA_DB_PATH, { readOnly:true });
  try {
    const row = db.prepare('SELECT url, accessToken FROM HAConnection ORDER BY updatedAt DESC LIMIT 1').get();
    if (!row?.url || !row?.accessToken) throw new Error('Home Assistant connection is not configured.');
    return row;
  } finally { db.close(); }
}

async function homeAssistant(path, options = {}) {
  const connection = haConnection();
  return upstream(String(connection.url).replace(/\/$/, ''), path, {
    ...options, redirect:'error',
    headers:{ Authorization:`Bearer ${connection.accessToken}`, ...(options.headers || {}) }
  });
}

function printerServiceUrl(value) {
  const address = cleanUrl(value);
  try {
    const url = new URL(address);
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash) return address;
  } catch {}
  return '';
}

function requestedHomeAssistant(input) {
  const url = printerServiceUrl(input.homeAssistantUrl ?? haUrl());
  const accessToken = String(input.homeAssistantToken || (url === haUrl() ? haToken() : '')).trim();
  if (url && accessToken) return { url, accessToken };
  if (!input.homeAssistantUrl && !input.homeAssistantToken && HA_DB_PATH) return haConnection();
  return null;
}

function compareSpoolRecords(local, remote) {
  const localRegistered = Date.parse(local.registered);
  const remoteRegistered = Date.parse(remote.registered);
  const hasTimestamp = Number.isFinite(localRegistered) && Number.isFinite(remoteRegistered);
  const hasFilament = local.filament?.id != null && remote.filament?.id != null;
  if ((hasTimestamp && localRegistered !== remoteRegistered)
    || (hasFilament && local.filament.id !== remote.filament.id)) return 'conflict';
  return hasTimestamp || hasFilament ? 'match' : 'unknown';
}

async function checkSharedSpoolman(sync) {
  const name = 'Shared Spoolman';
  const [local, bridge] = await Promise.allSettled([allSpools(), upstream(sync, '/api/spools')]);
  if (local.status === 'rejected') {
    return { name, status:'offline', message:'Tapintory cannot read Spoolman. Check Settings → System health.' };
  }
  if (bridge.status === 'rejected' && bridge.reason.status === 400 && /spoolman not configured/i.test(bridge.reason.message)) {
    return { name, status:'offline', message:'Connect SpoolmanSync to the same Spoolman used by Tapintory.' };
  }
  if (bridge.status === 'rejected' || !Array.isArray(bridge.value?.spools)) {
    return { name, status:'attention', message:'Could not compare inventories. Check the Spoolman address in SpoolmanSync.' };
  }
  const byId = new Map(local.value.map(spool => [spool.id, spool]));
  const comparisons = bridge.value.spools.filter(spool => byId.has(spool.id))
    .map(spool => compareSpoolRecords(byId.get(spool.id), spool));
  if (comparisons.includes('conflict')) return { name, status:'offline', message:'The same spool ID refers to different inventory records. Point both apps at the same Spoolman.' };
  if (!comparisons.includes('match')) return { name, status:'attention', message:'No matching spool records to compare yet. Confirm both apps use the same Spoolman.' };
  return { name, status:'online', message:'Matching spool records found in both apps.' };
}

async function checkBambuSetup(input) {
  const checks = [];
  const reply = (connected, count, message) => ({ connected, count, message, checks });
  const sync = printerServiceUrl(input.spoolmanSyncUrl);
  if (!sync) {
    const message = 'Enter the SpoolmanSync base address, starting with http:// or https://.';
    checks.push({ name:'SpoolmanSync', status:'offline', message });
    return reply(false, 0, message);
  }
  let printers;
  try {
    const response = await upstream(sync, '/api/printers');
    if (!Array.isArray(response?.printers)) throw new Error('Unexpected SpoolmanSync response');
    printers = visibleBambuPrinters(response);
    checks.push({ name:'SpoolmanSync', status:'online', message:'Tapintory can reach SpoolmanSync.' });
  } catch (error) {
    const message = error.status === 401 || error.status === 403
      ? 'SpoolmanSync rejected the connection. Check its API access settings.'
      : /home assistant not configured/i.test(error.message)
        ? 'Connect Home Assistant in SpoolmanSync before discovering printers.'
        : 'Tapintory could not read printers from this address. Check the SpoolmanSync URL and Docker network.';
    checks.push({ name:'SpoolmanSync', status:'offline', message });
    return reply(false, 0, message);
  }

  const count = printers.length;
  const hasInputs = printers.some(printer => bambuInputs(printer).some(input => input.unique_id || input.entity_id));
  checks.push({
    name:'Filament inputs', status:hasInputs ? 'online' : 'offline',
    message:hasInputs ? `Found ${count} Bambu printer${count === 1 ? '' : 's'}.` :
      'No usable Bambu filament inputs found. Check that your printer and its tray entities appear in Home Assistant and SpoolmanSync.'
  });
  checks.push(await checkSharedSpoolman(sync));
  const name = 'Automatic printer updates';
  const wantsWrites = input.automaticPrinterWrites ?? Boolean(input.homeAssistantUrl || input.homeAssistantToken || automaticPrinterWrites());
  if (!wantsWrites) {
    checks.push({ name, status:'attention', message:'Assignment only. Set material details on the printer when needed.' });
  } else if (input.homeAssistantUrl && printerServiceUrl(input.homeAssistantUrl) !== haUrl() && !String(input.homeAssistantToken || '').trim()) {
    checks.push({ name, status:'offline', message:'Enter a new token for the changed Home Assistant address, or turn off automatic printer updates.' });
  } else {
    try {
      const connection = requestedHomeAssistant(input);
      if (!connection) throw new Error('Missing Home Assistant credentials');
      const actions = await upstream(connection.url, '/api/services', {
        headers:{ Authorization:`Bearer ${connection.accessToken}` }, redirect:'error'
      });
      if (!Array.isArray(actions) || !actions.some(action => action.domain === 'bambu_lab' && Object.hasOwn(action.services || {}, 'set_filament'))) {
        checks.push({ name, status:'attention', message:'Home Assistant is reachable, but its Bambu set_filament action is unavailable. Assignments are still available.' });
      } else {
        checks.push({ name, status:'online', message:'Home Assistant exposes the Bambu settings action. Confirm a test update on the printer.' });
      }
    } catch {
      checks.push({ name, status:'attention', message:'Check the Home Assistant URL and token, or continue with assignment only.' });
    }
  }
  const blocker = checks.find(check => check.status === 'offline');
  return reply(!blocker, count, blocker?.message || 'Ready to save the Bambu connection.');
}

const materialDensity = material => ({ PLA:1.24, PETG:1.27, ABS:1.04, ASA:1.07, TPU:1.21, PA:1.14, PC:1.2, PVA:1.23, HIPS:1.04 }[String(material).toUpperCase()] || 1.24);
const materialTempRanges = { PLA:[190,240], PETG:[220,260], ABS:[240,280], ASA:[240,280], TPU:[200,240], PA:[250,290], PC:[260,300], PVA:[190,220], HIPS:[220,250] };
const csvCell = value => `"${String(value ?? '').replaceAll('"','""')}"`;
function optNum(value, { label, min, max, integer = false }) {
  if (value === '' || value === null || value === undefined) return null;
  const num = Number(value);
  if (!Number.isFinite(num) || (integer && !Number.isInteger(num)) || num < min || num > max) {
    const error = new Error(`${label} must be between ${min} and ${max}.`);
    error.status = 400;
    throw error;
  }
  return num;
}
function parseAdvancedSettings(input = {}) {
  const raw = input.printerSettings && typeof input.printerSettings === 'object' ? { ...input, ...input.printerSettings } : input;
  const extruderTemp = optNum(raw.extruderTemp ?? raw.settings_extruder_temp, { label:'Target nozzle temperature', min:100, max:400, integer:true });
  const bedTemp = optNum(raw.bedTemp ?? raw.settings_bed_temp, { label:'Bed temperature', min:0, max:180, integer:true });
  const nozzleTempMin = optNum(raw.nozzleTempMin ?? raw.nozzle_temp_min, { label:'Minimum nozzle temperature', min:100, max:400, integer:true });
  const nozzleTempMax = optNum(raw.nozzleTempMax ?? raw.nozzle_temp_max, { label:'Maximum nozzle temperature', min:100, max:400, integer:true });
  if (nozzleTempMin !== null && nozzleTempMax !== null && nozzleTempMin > nozzleTempMax) {
    const error = new Error('Minimum nozzle temperature cannot exceed maximum nozzle temperature.');
    error.status = 400;
    throw error;
  }
  const diameter = optNum(raw.diameter, { label:'Filament diameter', min:0.5, max:5 });
  const density = optNum(raw.density, { label:'Filament density', min:0.1, max:10 });
  const dryingTemp = optNum(raw.dryingTemp ?? raw.drying_temp, { label:'Drying temperature', min:20, max:150, integer:true });
  const dryingTimeHours = optNum(raw.dryingTimeHours ?? raw.drying_time_hours, { label:'Drying time', min:0.5, max:72 });
  const flowRatio = optNum(raw.flowRatio ?? raw.flow_ratio, { label:'Flow ratio', min:0.5, max:1.5 });
  const kFactor = optNum(raw.kFactor ?? raw.k_factor, { label:'K-factor', min:0, max:1 });
  const bambuProfileRaw = String(raw.bambuProfile ?? raw.bambu_profile ?? '').trim().toUpperCase();
  if (bambuProfileRaw && !/^[A-Z0-9_-]{2,32}$/.test(bambuProfileRaw)) {
    const error = new Error('Bambu profile ID must be 2 to 32 letters, numbers, hyphens, or underscores.');
    error.status = 400;
    throw error;
  }
  const notes = String(raw.notes ?? raw.comment ?? '').trim().slice(0, 500) || null;
  return {
    extruderTemp,
    bedTemp,
    nozzleTempMin,
    nozzleTempMax,
    diameter,
    density,
    dryingTemp,
    dryingTimeHours,
    flowRatio,
    kFactor,
    bambuProfile: bambuProfileRaw || null,
    notes
  };
}
const hasStoredPrinterSettings = prefs => Boolean(prefs && (prefs.bambuProfile || prefs.nozzleTempMin !== null || prefs.nozzleTempMax !== null || prefs.dryingTemp !== null || prefs.dryingTimeHours !== null || prefs.flowRatio !== null || prefs.kFactor !== null || prefs.notes));
function savePrinterSettings(filamentId, prefs, { merge = false } = {}) {
  const id = Number(filamentId);
  if (!id) return null;
  const existing = merge ? getStoredPrinterSettings(id) : null;
  const next = merge && existing ? {
    bambuProfile: prefs.bambuProfile ?? existing.bambuProfile,
    nozzleTempMin: prefs.nozzleTempMin ?? existing.nozzleTempMin,
    nozzleTempMax: prefs.nozzleTempMax ?? existing.nozzleTempMax,
    dryingTemp: prefs.dryingTemp ?? existing.dryingTemp,
    dryingTimeHours: prefs.dryingTimeHours ?? existing.dryingTimeHours,
    flowRatio: prefs.flowRatio ?? existing.flowRatio,
    kFactor: prefs.kFactor ?? existing.kFactor,
    notes: prefs.notes ?? existing.notes
  } : prefs;
  if (!hasStoredPrinterSettings(next)) {
    appDb.prepare('DELETE FROM filament_printer_settings WHERE filament_id = ?').run(id);
    return null;
  }
  appDb.prepare(`INSERT INTO filament_printer_settings (filament_id,bambu_profile,nozzle_temp_min,nozzle_temp_max,drying_temp,drying_time_hours,flow_ratio,k_factor,notes,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(filament_id) DO UPDATE SET
      bambu_profile=excluded.bambu_profile,
      nozzle_temp_min=excluded.nozzle_temp_min,
      nozzle_temp_max=excluded.nozzle_temp_max,
      drying_temp=excluded.drying_temp,
      drying_time_hours=excluded.drying_time_hours,
      flow_ratio=excluded.flow_ratio,
      k_factor=excluded.k_factor,
      notes=excluded.notes,
      updated_at=CURRENT_TIMESTAMP`).run(
    id, next.bambuProfile, next.nozzleTempMin, next.nozzleTempMax, next.dryingTemp, next.dryingTimeHours, next.flowRatio, next.kFactor, next.notes
  );
  return getStoredPrinterSettings(id);
}
function getStoredPrinterSettings(filamentId) {
  const row = appDb.prepare('SELECT bambu_profile,nozzle_temp_min,nozzle_temp_max,drying_temp,drying_time_hours,flow_ratio,k_factor,notes FROM filament_printer_settings WHERE filament_id = ?').get(Number(filamentId));
  if (!row) return null;
  return {
    bambuProfile: row.bambu_profile || null,
    nozzleTempMin: row.nozzle_temp_min ?? null,
    nozzleTempMax: row.nozzle_temp_max ?? null,
    dryingTemp: row.drying_temp ?? null,
    dryingTimeHours: row.drying_time_hours ?? null,
    flowRatio: row.flow_ratio ?? null,
    kFactor: row.k_factor ?? null,
    notes: row.notes || null
  };
}
function printerSettingsForFilament(filament) {
  if (!filament?.id) return null;
  const stored = getStoredPrinterSettings(filament.id);
  const extruderTemp = filament.settings_extruder_temp ?? null;
  const bedTemp = filament.settings_bed_temp ?? null;
  const notes = stored?.notes ?? (filament.comment || null);
  return {
    bambuProfile: stored?.bambuProfile ?? null,
    extruderTemp,
    bedTemp,
    nozzleTempMin: stored?.nozzleTempMin ?? null,
    nozzleTempMax: stored?.nozzleTempMax ?? null,
    diameter: filament.diameter ?? 1.75,
    density: filament.density ?? materialDensity(filament.material),
    dryingTemp: stored?.dryingTemp ?? null,
    dryingTimeHours: stored?.dryingTimeHours ?? null,
    flowRatio: stored?.flowRatio ?? null,
    kFactor: stored?.kFactor ?? null,
    notes
  };
}
async function createInventoryRolls(input) {
  if (!input.brand || !input.material || !input.color || !Number(input.initialWeight)) { const error=new Error('Brand, material, color, and initial weight are required.');error.status=400;throw error; }
  const quantity=Math.floor(Number(input.quantity||1));
  if(!Number.isFinite(quantity)||quantity<1||quantity>50){const error=new Error('Number of rolls must be between 1 and 50.');error.status=400;throw error;}
  const adv=parseAdvancedSettings(input);
  const vendors=await upstream(SPOOLMAN,'/api/v1/vendor?limit=1000');
  let vendor=vendors.find(v=>v.name.toLowerCase()===String(input.brand).trim().toLowerCase());
  if(!vendor)vendor=await upstream(SPOOLMAN,'/api/v1/vendor',{method:'POST',body:JSON.stringify({name:String(input.brand).trim(),empty_spool_weight:Number(input.tareWeight)||null})});
  const filaments=await upstream(SPOOLMAN,'/api/v1/filament?limit=1000'),finish=String(input.finish||'Basic').trim(),filamentName=finish&&finish.toLowerCase()!=='basic'?`${finish} ${String(input.color).trim()}`:String(input.color).trim();
  let filament=filaments.find(f=>f.vendor?.id===vendor.id&&String(f.material).toLowerCase()===String(input.material).trim().toLowerCase()&&String(f.name).toLowerCase()===filamentName.toLowerCase());
  if(!filament){
    filament=await upstream(SPOOLMAN,'/api/v1/filament',{method:'POST',body:JSON.stringify({
      name:filamentName,
      vendor_id:vendor.id,
      material:String(input.material).trim().toUpperCase(),
      density:adv.density ?? materialDensity(input.material),
      diameter:adv.diameter ?? 1.75,
      weight:Number(input.initialWeight||defaultWeight()),
      spool_weight:Number(input.tareWeight)||null,
      article_number:String(input.productCode||'').trim()||null,
      color_hex:String(input.colorHex||'777777').replace('#','').toUpperCase(),
      ...(adv.extruderTemp!==null?{settings_extruder_temp:adv.extruderTemp}:{}),
      ...(adv.bedTemp!==null?{settings_bed_temp:adv.bedTemp}:{}),
      ...(adv.notes?{comment:adv.notes}:{})
    })});
    savePrinterSettings(filament.id, adv);
  } else {
    const patch = {};
    if (adv.extruderTemp !== null) patch.settings_extruder_temp = adv.extruderTemp;
    if (adv.bedTemp !== null) patch.settings_bed_temp = adv.bedTemp;
    if (adv.diameter !== null) patch.diameter = adv.diameter;
    if (adv.density !== null) patch.density = adv.density;
    if (Number(input.tareWeight)) patch.spool_weight = Number(input.tareWeight);
    if (String(input.productCode||'').trim()) patch.article_number = String(input.productCode).trim();
    if (adv.notes) patch.comment = adv.notes;
    if (Object.keys(patch).length) filament = await upstream(SPOOLMAN, `/api/v1/filament/${filament.id}`, { method:'PATCH', body:JSON.stringify(patch) });
    if (hasStoredPrinterSettings(adv)) savePrinterSettings(filament.id, adv, { merge:true });
  }
  const spools=[];for(let i=0;i<quantity;i++)spools.push(await upstream(SPOOLMAN,'/api/v1/spool',{method:'POST',body:JSON.stringify({filament_id:filament.id,initial_weight:Number(input.initialWeight||defaultWeight()),remaining_weight:Number(input.remainingWeight??input.initialWeight??defaultWeight()),spool_weight:Number(input.tareWeight)||null,location:input.location||defaultLocation()})}));
  if(input.favorite)appDb.prepare('INSERT OR IGNORE INTO favorites (filament_id) VALUES (?)').run(filament.id);
  return{...decorate(spools[0]),createdCount:spools.length,copyIds:spools.map(s=>s.id)};
}
const cleanUid = uid => String(uid || '').replace(/[:\- _]/g, '').toUpperCase();
const genericProfiles = { PLA:'GFL99', PETG:'GFG99', ABS:'GFB99', ASA:'GFB98', TPU:'GFU99', PA:'GFN99', PC:'GFC99', PVA:'GFS99', HIPS:'GFS98' };
function bambuFilament(spool) {
  const material = String(spool?.filament?.material || 'PLA').toUpperCase();
  const vendor = String(spool?.filament?.vendor?.name || '').toLowerCase();
  const name = String(spool?.filament?.name || '').toLowerCase();
  const setTemp = Number(spool?.filament?.settings_extruder_temp || 0);
  const stored = getStoredPrinterSettings(spool?.filament?.id);
  const isBambu = vendor.includes('bambu');
  const isMatte = name.includes('matte');
  const isClear = name.includes('transparent') || name.includes('translucent');
  let profile = genericProfiles[material] || 'GFL99';
  if (isBambu && material === 'PLA') {
    profile = isMatte ? 'GFA01'
      : name.includes('silk+') ? 'GFA06'
      : name.includes('silk') ? 'GFA05'
      : name.includes('metal') ? 'GFA02'
      : name.includes('marble') ? 'GFA07'
      : name.includes('sparkle') ? 'GFA08'
      : name.includes('tough+') ? 'GFA10'
      : name.includes('tough') ? 'GFA09'
      : name.includes('glow') ? 'GFA12'
      : name.includes('galaxy') ? 'GFA15'
      : name.includes('wood') ? 'GFA16'
      : isClear ? 'GFA17' : 'GFA00';
  }
  if (isBambu && material === 'PETG') profile = isClear ? 'GFG01' : name.includes('hf') ? 'GFG02' : 'GFG00';
  if (isBambu && material === 'ABS') profile = 'GFB00';
  if (isBambu && material === 'ASA') profile = 'GFB01';
  if (isBambu && material === 'TPU') profile = 'GFU01';
  if (vendor.includes('overture') && material === 'PLA' && isMatte) profile = 'GFL05';
  if (stored?.bambuProfile) profile = stored.bambuProfile;
  const defaults = profile === 'GFG01' ? [230,270] : (materialTempRanges[material] || [190,240]);
  const derivedMin = setTemp > 0 ? Math.max(150, setTemp - 15) : defaults[0];
  const derivedMax = setTemp > 0 ? Math.min(350, setTemp + 15) : defaults[1];
  const nozzleMin = stored?.nozzleTempMin ?? derivedMin;
  const nozzleMax = Math.max(nozzleMin, stored?.nozzleTempMax ?? derivedMax);
  return {
    tray_info_idx:profile,
    tray_color:`${String(spool?.filament?.color_hex || '777777').replace('#','').slice(0,6).toUpperCase()}FF`,
    tray_type:material,
    nozzle_temp_min:nozzleMin,
    nozzle_temp_max:nozzleMax
  };
}
const encodedExtra = (spool, key) => {
  const raw = spool?.extra?.[key];
  if (raw == null) return '';
  try { return JSON.parse(raw); } catch { return String(raw); }
};
const lengthToGrams = (lengthMm, spool) => Math.max(0,Number(lengthMm)||0) * Math.PI * Math.pow(Number(spool?.filament?.diameter||1.75)/2,2) * Number(spool?.filament?.density||materialDensity(spool?.filament?.material)) / 1000;
const usageRows = limit => appDb.prepare('SELECT * FROM usage_events ORDER BY occurred_at DESC, id DESC LIMIT ?').all(Math.min(250,Math.max(1,Number(limit)||50))).map(x=>({...x,applied_to_spool:Boolean(x.applied_to_spool),undone:Boolean(x.undone_at)}));
async function syncMoonrakerUsage(){
  if(!u1Url())return{supported:false,imported:0,message:'Snapmaker U1 is not configured.'};
  const response=await upstream(u1Url(),'/server/history/list?limit=50&order=asc'),jobs=response?.result?.jobs||response?.jobs||[];
  let imported=0;
  for(const job of jobs){
    if(job.status!=='completed'||!job.job_id)continue;
    const spoolField=(job.auxiliary_data||[]).find(x=>x.provider==='spoolman'&&x.name==='spool_ids'),ids=(Array.isArray(spoolField?.value)?spoolField.value:[]).map(Number).filter(Boolean);
    if(!ids.length)continue;
    const weights=(job.metadata?.filament_weights||[]).map(Number).filter(x=>Number.isFinite(x)&&x>=0),spools=[];
    for(const id of ids)spools.push(await upstream(SPOOLMAN,`/api/v1/spool/${id}`).catch(()=>null));
    for(let index=0;index<ids.length;index++){
      const key=`moonraker:${job.job_id}:${ids[index]}`;
      if(appDb.prepare('SELECT 1 FROM usage_events WHERE event_key=?').get(key))continue;
      const grams=weights[index]??(weights.length===1&&ids.length===1?weights[0]:lengthToGrams(Number(job.filament_used||0)/ids.length,spools[index]));
      appDb.prepare('INSERT INTO usage_events (event_key,spool_id,printer_key,job_name,grams,source,applied_to_spool,occurred_at) VALUES (?,?,?,?,?,?,0,?)').run(key,ids[index],'snapmaker-u1',String(job.filename||'Completed print'),Math.max(0,grams),'moonraker',new Date(Number(job.end_time||job.start_time||Date.now()/1000)*1000).toISOString());
      imported++;
    }
  }
  return{supported:true,imported,checked:jobs.length,message:imported?`${imported} usage record${imported===1?'':'s'} imported.`:'Print history is up to date.'};
}

const isFavorite = filamentId => Boolean(appDb.prepare('SELECT 1 FROM favorites WHERE filament_id = ?').get(Number(filamentId)));
const decorate = spool => ({ ...spool, favorite:isFavorite(spool?.filament?.id), printerSettings:printerSettingsForFilament(spool?.filament) });
const addOrderFor = filamentId => appDb.prepare('INSERT OR IGNORE INTO orders (filament_id) VALUES (?)').run(Number(filamentId));
async function allSpools(allowArchived = false) { return upstream(SPOOLMAN, `/api/v1/spool?limit=1000&allow_archived=${allowArchived}`); }
async function activeSpools() {
  const spools = await allSpools(false), active = [];
  for (const spool of spools) {
    if (Number(spool.remaining_weight) <= 0) {
      await upstream(SPOOLMAN, `/api/v1/spool/${spool.id}`, { method:'PATCH', body:JSON.stringify({ archived:true }) });
      if (isFavorite(spool.filament?.id)) addOrderFor(spool.filament.id);
    } else active.push(decorate(spool));
  }
  return active;
}

const pendingEmptySpools = new Map();
const u1StatusPath = '/printer/objects/query?filament_detect&print_task_config&print_stats';
async function archiveEmptySpool(spoolId) {
  const path = `/api/v1/spool/${spoolId}`;
  const spool = await upstream(SPOOLMAN, path);
  if (spool.archived && spool.remaining_weight != null && Number(spool.remaining_weight) === 0) return spool;

  const recordedSlot = encodedExtra(spool,'active_tray') || String(spool.location || '').toLowerCase().includes('snapmaker u1');
  const u1 = u1Url();
  const status = !recordedSlot && u1 ? await upstream(u1, u1StatusPath).catch(() => null) : null;
  const u1Slots = status?.result?.status?.print_task_config?.filament_spool_id;
  if (recordedSlot || u1Slots?.some(id => Number(id) === spoolId)) {
    const error = new Error('Physically unload this roll and clear its printer assignment, then use Move to storage before marking it empty.');
    error.status = 409;
    throw error;
  }

  const updated = await upstream(SPOOLMAN, path, { method:'PATCH', body:JSON.stringify({ remaining_weight:0, archived:true }) });
  if (isFavorite(updated.filament?.id)) addOrderFor(updated.filament.id);
  return updated;
}

const safeSettings = () => appDb.prepare("SELECT key,value FROM app_settings WHERE key NOT IN ('ha_access_token') ORDER BY key").all();
async function buildBackup() {
  const [vendors,filaments,spools,locations]=await Promise.all([upstream(SPOOLMAN,'/api/v1/vendor?limit=1000'),upstream(SPOOLMAN,'/api/v1/filament?limit=1000'),allSpools(true),upstream(SPOOLMAN,'/api/v1/location').catch(()=>[])]);
  return {format:'tapintory-backup',schemaVersion:1,exportedAt:new Date().toISOString(),appVersion:'0.1.0',inventory:{vendors,filaments,spools,locations},tapintory:{settings:safeSettings(),printerAliases:appDb.prepare('SELECT printer_key,name FROM printer_aliases').all(),manualPrinters:appDb.prepare('SELECT id,name,manufacturer,slots FROM manual_printers').all(),favorites:appDb.prepare('SELECT filament_id FROM favorites').all(),orders:appDb.prepare('SELECT filament_id FROM orders').all(),filamentPrinterSettings:appDb.prepare('SELECT filament_id,bambu_profile,nozzle_temp_min,nozzle_temp_max,drying_temp,drying_time_hours,flow_ratio,k_factor,notes FROM filament_printer_settings').all()}};
}
function validateBackup(data){if(data?.format!=='tapintory-backup'||data?.schemaVersion!==1||!Array.isArray(data?.inventory?.spools)||!Array.isArray(data?.inventory?.filaments)||!Array.isArray(data?.inventory?.vendors)){const error=new Error('This is not a supported Tapintory backup file.');error.status=400;throw error}return data;}
const filamentKey=f=>[f.vendor?.name||f.vendor_name||'',f.name||'',f.material||'',f.article_number||''].map(x=>String(x).trim().toLowerCase()).join('|');
async function restorePreview(data){validateBackup(data);const current=await allSpools(true),currentFilaments=await upstream(SPOOLMAN,'/api/v1/filament?limit=1000'),backupCounts=data.inventory.spools.reduce((m,s)=>(m.set(filamentKey(s.filament),(m.get(filamentKey(s.filament))||0)+1),m),new Map()),currentCounts=current.reduce((m,s)=>(m.set(filamentKey(s.filament),(m.get(filamentKey(s.filament))||0)+1),m),new Map());let create=0;for(const [key,count] of backupCounts)create+=Math.max(0,count-(currentCounts.get(key)||0));return{valid:true,backupDate:data.exportedAt,backupSpools:data.inventory.spools.length,currentSpools:current.length,spoolsToCreate:create,filamentsToCreate:data.inventory.filaments.filter(f=>!currentFilaments.some(x=>filamentKey(x)===filamentKey(f))).length,mode:'merge',note:'Existing rolls are kept. Only missing matching quantities are restored.'};}
async function applyRestore(data){validateBackup(data);const vendors=await upstream(SPOOLMAN,'/api/v1/vendor?limit=1000'),vendorMap=new Map();for(const old of data.inventory.vendors){let v=vendors.find(x=>String(x.name).toLowerCase()===String(old.name).toLowerCase());if(!v)v=await upstream(SPOOLMAN,'/api/v1/vendor',{method:'POST',body:JSON.stringify({name:old.name,empty_spool_weight:old.empty_spool_weight||null})});vendorMap.set(old.id,v);}
  const filaments=await upstream(SPOOLMAN,'/api/v1/filament?limit=1000'),filamentMap=new Map();for(const old of data.inventory.filaments){let f=filaments.find(x=>filamentKey(x)===filamentKey(old));if(!f)f=await upstream(SPOOLMAN,'/api/v1/filament',{method:'POST',body:JSON.stringify({name:old.name,vendor_id:vendorMap.get(old.vendor?.id||old.vendor_id)?.id,material:old.material,density:old.density||materialDensity(old.material),diameter:old.diameter||1.75,weight:old.weight||1000,spool_weight:old.spool_weight||null,article_number:old.article_number||null,color_hex:old.color_hex||'777777',...(old.settings_extruder_temp!=null?{settings_extruder_temp:old.settings_extruder_temp}:{}),...(old.settings_bed_temp!=null?{settings_bed_temp:old.settings_bed_temp}:{}),...(old.comment?{comment:old.comment}:{})})});filamentMap.set(old.id,f);}
  for(const row of data.tapintory?.filamentPrinterSettings||[]){const mapped=filamentMap.get(row.filament_id);if(!mapped?.id)continue;const parsed=parseAdvancedSettings(row);savePrinterSettings(mapped.id,parsed,{merge:true});}
  const current=await allSpools(true),currentCounts=current.reduce((m,s)=>(m.set(filamentKey(s.filament),(m.get(filamentKey(s.filament))||0)+1),m),new Map()),created=[];for(const old of data.inventory.spools){const key=filamentKey(old.filament),wanted=data.inventory.spools.filter(s=>filamentKey(s.filament)===key).length,have=(currentCounts.get(key)||0)+created.filter(s=>s.key===key).length;if(have>=wanted)continue;const f=filamentMap.get(old.filament?.id);const spool=await upstream(SPOOLMAN,'/api/v1/spool',{method:'POST',body:JSON.stringify({filament_id:f.id,initial_weight:old.initial_weight||f.weight||1000,remaining_weight:Number(old.remaining_weight??old.initial_weight??f.weight??1000),spool_weight:old.spool_weight||null,location:old.location||defaultLocation(),archived:Boolean(old.archived),comment:old.comment||null})});for(const tag of old.tags||[])await upstream(SPOOLMAN,`/api/v1/spool/${spool.id}/tag`,{method:'POST',body:JSON.stringify({uid:tag.uid,format:tag.format||'ntag'})}).catch(()=>null);created.push({key,id:spool.id});}
  for(const row of data.tapintory?.settings||[])if(row.key!=='ha_access_token')setSetting(row.key,row.value);for(const p of data.tapintory?.manualPrinters||[])appDb.prepare('INSERT OR IGNORE INTO manual_printers (id,name,manufacturer,slots) VALUES (?,?,?,?)').run(p.id,p.name,p.manufacturer,p.slots);for(const p of data.tapintory?.printerAliases||[])appDb.prepare('INSERT OR REPLACE INTO printer_aliases (printer_key,name) VALUES (?,?)').run(p.printer_key,p.name);return{createdSpools:created.length,restoredSettings:(data.tapintory?.settings||[]).length};
}
async function automaticBackup(){try{await mkdir(BACKUP_DIR,{recursive:true});const data=await buildBackup(),stamp=new Date().toISOString().replace(/[:.]/g,'-'),file=join(BACKUP_DIR,`tapintory-${stamp}.json`);await writeFile(file,JSON.stringify(data));const files=(await readdir(BACKUP_DIR)).filter(x=>x.startsWith('tapintory-')&&x.endsWith('.json')).sort().reverse();for(const old of files.slice(14))await unlink(join(BACKUP_DIR,old));setSetting('last_automatic_backup',data.exportedAt);return file;}catch(error){console.error('Automatic backup failed',error.message);return null;}}
async function diagnostic(name,configured,test){if(!configured)return{name,status:'not_configured',message:'Not configured'};const started=Date.now();try{await test();return{name,status:'online',message:'Connected',latencyMs:Date.now()-started};}catch(error){return{name,status:'offline',message:error.message};}}

async function api(req, res, url) {
  try {
    if (req.method === 'GET' && url.pathname === '/api/health') return send(res, 200, { status:'healthy' });
    if (req.method === 'GET' && url.pathname === '/api/auth/status') {const account=owner();return send(res,200,{setupRequired:!account,authenticated:Boolean(account&&authenticated(req)),username:account?.username||null});}
    if (req.method === 'POST' && url.pathname === '/api/auth/setup') {if(owner())return send(res,409,{error:'The owner account is already configured.'});const input=await body(req),username=String(input.username||'').trim(),password=String(input.password||'');if(username.length<3)return send(res,400,{error:'The owner name must be at least 3 characters.'});if(password.length<12)return send(res,400,{error:'Use a password with at least 12 characters.'});const recovery=recoveryCode();appDb.prepare('INSERT INTO owner_account (id,username,password_hash,recovery_hash) VALUES (1,?,?,?)').run(username,passwordHash(password),passwordHash(recovery));const token=newSession();return send(res,201,{authenticated:true,username,recoveryCode:recovery},{'Set-Cookie':sessionCookie(token)});}
    if (req.method === 'POST' && url.pathname === '/api/auth/login') {if(rateLimited(req))return send(res,429,{error:'Too many attempts. Wait 15 minutes and try again.'});const input=await body(req),account=owner();if(!account||String(input.username||'').trim().toLowerCase()!==account.username.toLowerCase()||!passwordMatches(input.password,account.password_hash)){noteFailure(req);return send(res,401,{error:'The owner name or password is incorrect.'});}loginAttempts.delete(String(req.socket.remoteAddress||'unknown'));const token=newSession();return send(res,200,{authenticated:true,username:account.username},{'Set-Cookie':sessionCookie(token)});}
    if (req.method === 'POST' && url.pathname === '/api/auth/recover') {if(rateLimited(req))return send(res,429,{error:'Too many attempts. Wait 15 minutes and try again.'});const input=await body(req),account=owner(),password=String(input.newPassword||'');if(!account||String(input.username||'').trim().toLowerCase()!==account.username.toLowerCase()||!passwordMatches(String(input.recoveryCode||'').toUpperCase(),account.recovery_hash)){noteFailure(req);return send(res,401,{error:'The owner name or recovery code is incorrect.'});}if(password.length<12)return send(res,400,{error:'Use a password with at least 12 characters.'});const recovery=recoveryCode();appDb.prepare('UPDATE owner_account SET password_hash=?,recovery_hash=? WHERE id=1').run(passwordHash(password),passwordHash(recovery));appDb.prepare('DELETE FROM auth_sessions').run();const token=newSession();return send(res,200,{authenticated:true,username:account.username,recoveryCode:recovery},{'Set-Cookie':sessionCookie(token)});}
    if (req.method === 'POST' && url.pathname === '/api/auth/logout') {const token=cookieValue(req);if(token)appDb.prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(tokenHash(token));return send(res,200,{authenticated:false},{'Set-Cookie':'tapintory_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0'});}
    if (!authenticated(req)) return send(res, 401, { error:'Sign in to continue.' });
    if (url.pathname === '/api/workshop-guide') {
      const readGuide = () => JSON.parse(setting('workshop_guide', JSON.stringify({step:setting('onboarding_complete')==='true'?'done':'printer',spoolId:null})));
      if (req.method === 'GET') return send(res,200,readGuide());
      if (req.method === 'PUT') {
        const {step,spoolId=null} = await body(req);
        if (!['printer','spool','write','attach','scan','load','store','done'].includes(step)
          || (spoolId !== null && (!Number.isSafeInteger(spoolId) || spoolId < 1))
          || (['write','attach','scan','load','store'].includes(step) && spoolId === null))
          return send(res,400,{error:'Invalid workshop guide progress.'});
        const progress = {step,spoolId};
        setSetting('workshop_guide',JSON.stringify(progress));
        return send(res,200,progress);
      }
    }
    if (req.method === 'GET' && url.pathname === '/api/onboarding') return send(res,200,{complete:setting('onboarding_complete')==='true',progress:Math.max(0,Math.min(6,Number(setting('onboarding_progress','0'))||0)),defaultRollWeight:defaultWeight(),defaultStorageLocation:defaultLocation(),weightUnit:setting('weight_unit','g')||'g'});
    if (req.method === 'PATCH' && url.pathname === '/api/onboarding') {const input=await body(req),progress=Math.floor(Number(input.progress));if(!Number.isFinite(progress)||progress<0||progress>6)return send(res,400,{error:'Tutorial progress must be between 0 and 6.'});setSetting('onboarding_progress',String(progress));return send(res,200,{saved:true,progress});}
    if (req.method === 'POST' && url.pathname === '/api/onboarding') {const input=await body(req),weight=Number(input.defaultRollWeight),location=String(input.defaultStorageLocation||'').trim();if(!Number.isFinite(weight)||weight<1||weight>100000)return send(res,400,{error:'Enter a valid default roll weight.'});if(!location)return send(res,400,{error:'Enter a default storage location.'});setSetting('default_roll_weight',String(weight));setSetting('default_storage_location',location);setSetting('weight_unit',input.weightUnit==='oz'?'oz':'g');setSetting('onboarding_progress','6');setSetting('onboarding_complete','true');return send(res,200,{complete:true,progress:6});}
    if (req.method === 'GET' && url.pathname === '/api/config') return send(res, 200, { publicBaseUrl:PUBLIC_BASE, nfcSupported:true, integrations:{ spoolman:true, snapmakerU1:Boolean(u1Url()), spoolmanSync:Boolean(syncUrl()), bambuHomeAssistant:Boolean(syncUrl()&&automaticPrinterWrites()) } });
    if (req.method === 'GET' && url.pathname === '/api/diagnostics') {const checks=await Promise.all([diagnostic('Spoolman',true,()=>upstream(SPOOLMAN,'/api/v1/vendor?limit=1')),diagnostic('Snapmaker U1',Boolean(u1Url()),()=>upstream(u1Url(),'/printer/objects/query?print_stats')),diagnostic('SpoolmanSync',Boolean(syncUrl()),()=>upstream(syncUrl(),'/api/printers')),diagnostic('Home Assistant',Boolean((haUrl()&&haToken())||HA_DB_PATH),()=>homeAssistant('/api/'))]);return send(res,200,{checkedAt:new Date().toISOString(),overall:checks.some(x=>x.status==='offline')?'attention':'healthy',services:checks});}
    if (req.method === 'GET' && url.pathname === '/api/settings') return send(res,200,{defaultRollWeight:defaultWeight(),defaultStorageLocation:defaultLocation(),weightUnit:setting('weight_unit','g')||'g',version:'0.1.0',schemaVersion:Number(appDb.prepare('SELECT max(version) version FROM schema_migrations').get().version||0),lastAutomaticBackup:setting('last_automatic_backup')||null,backupRetention:14});
    if (req.method === 'PATCH' && url.pathname === '/api/settings') {const input=await body(req),weight=Number(input.defaultRollWeight),location=String(input.defaultStorageLocation||'').trim();if(!weight||weight<1||!location)return send(res,400,{error:'Default weight and storage location are required.'});setSetting('default_roll_weight',weight);setSetting('default_storage_location',location);setSetting('weight_unit',input.weightUnit==='oz'?'oz':'g');return send(res,200,{saved:true});}
    if (req.method === 'GET' && url.pathname === '/api/backup/download') {const data=await buildBackup(),name=`tapintory-backup-${data.exportedAt.slice(0,10)}.json`;return send(res,200,JSON.stringify(data),{'Content-Type':'application/json; charset=utf-8','Content-Disposition':`attachment; filename="${name}"`});}
    if(req.method==='GET'&&url.pathname==='/api/inventory/export.csv'){const rows=await allSpools(true),head=['spool_id','brand','material','finish_and_color','color_hex','quantity','full_weight_g','remaining_weight_g','empty_spool_weight_g','product_code','location','favorite','archived'],lines=[head.map(csvCell).join(',')];for(const s of rows)lines.push([s.id,s.filament?.vendor?.name,s.filament?.material,s.filament?.name,s.filament?.color_hex,1,s.initial_weight??s.filament?.weight,s.remaining_weight,s.spool_weight??s.filament?.spool_weight,s.filament?.article_number,s.location,s.favorite?'yes':'no',s.archived?'yes':'no'].map(csvCell).join(','));return send(res,200,lines.join('\n'),{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="tapintory-inventory-${new Date().toISOString().slice(0,10)}.csv"`});}
    if(req.method==='GET'&&url.pathname==='/api/inventory/template.csv'){const head=['brand','material','finish','color_name','color_hex','quantity','full_weight_g','remaining_weight_g','empty_spool_weight_g','product_code','location','favorite'];const sample=['Bambu Lab','PLA','Matte','Indigo Purple','#5B3A91','1','1000','1000','250','','General Storage','no'];return send(res,200,[head.map(csvCell).join(','),sample.map(csvCell).join(',')].join('\n'),{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="tapintory-import-template.csv"'});}
    if(req.method==='POST'&&url.pathname==='/api/inventory/import'){const input=await body(req),rows=Array.isArray(input.rows)?input.rows:[];if(!rows.length||rows.length>500)return send(res,400,{error:'Choose a CSV with between 1 and 500 rows.'});const errors=[],valid=[];rows.forEach((r,i)=>{const normalized={brand:String(r.brand||'').trim(),material:String(r.material||'').trim(),finish:String(r.finish||'Basic').trim(),color:String(r.color_name||r.color||'').trim(),colorHex:String(r.color_hex||'777777').trim(),quantity:Number(r.quantity||1),initialWeight:Number(r.full_weight_g||r.initialWeight||defaultWeight()),remainingWeight:Number(r.remaining_weight_g??r.remainingWeight??r.full_weight_g??defaultWeight()),tareWeight:Number(r.empty_spool_weight_g||0)||null,productCode:String(r.product_code||'').trim(),location:String(r.location||defaultLocation()).trim(),favorite:/^(?:1|true|yes)$/i.test(String(r.favorite||''))};if(!normalized.brand||!normalized.material||!normalized.color||normalized.quantity<1||normalized.quantity>50||normalized.initialWeight<=0||normalized.remainingWeight<0)errors.push({row:i+2,message:'Brand, material, color, quantity, and valid weights are required.'});else valid.push(normalized)});if(input.preview!==false)return send(res,200,{validRows:valid.length,physicalRolls:valid.reduce((n,r)=>n+r.quantity,0),errors});if(errors.length)return send(res,400,{error:'Fix the CSV errors before importing.',errors});let created=0;for(const row of valid)created+=(await createInventoryRolls(row)).createdCount;return send(res,201,{createdRows:valid.length,createdRolls:created});}
    if (req.method === 'POST' && url.pathname === '/api/backup/run') {const file=await automaticBackup();if(!file)return send(res,500,{error:'The server backup could not be created.'});return send(res,200,{created:true,at:setting('last_automatic_backup')});}
    if (req.method === 'POST' && url.pathname === '/api/restore/preview') return send(res,200,await restorePreview((await body(req)).backup));
    if (req.method === 'POST' && url.pathname === '/api/restore/apply') return send(res,200,await applyRestore((await body(req)).backup));
    if (req.method === 'GET' && url.pathname === '/api/usage') return send(res,200,{events:usageRows(url.searchParams.get('limit')),automatic:{moonraker:Boolean(u1Url()),bambu:'assignment-only'}});
    if (req.method === 'POST' && url.pathname === '/api/usage/sync') return send(res,200,await syncMoonrakerUsage());
    if (req.method === 'POST' && url.pathname === '/api/usage/manual') {const input=await body(req),spoolId=Number(input.spoolId),grams=Number(input.grams),spool=await upstream(SPOOLMAN,`/api/v1/spool/${spoolId}`);if(!Number.isFinite(grams)||grams<=0)return send(res,400,{error:'Enter filament usage greater than zero.'});if(grams>Number(spool.remaining_weight||0))return send(res,409,{error:`Roll #${spoolId} has only ${Math.round(Number(spool.remaining_weight||0))} g remaining.`});const updated=await upstream(SPOOLMAN,`/api/v1/spool/${spoolId}`,{method:'PATCH',body:JSON.stringify({remaining_weight:Number(spool.remaining_weight)-grams})});const result=appDb.prepare('INSERT INTO usage_events (spool_id,printer_key,job_name,grams,source,applied_to_spool,occurred_at) VALUES (?,?,?,?,?,1,?)').run(spoolId,String(input.printerKey||'manual'),String(input.jobName||'Manual usage').trim()||'Manual usage',grams,'manual',new Date().toISOString());return send(res,201,{eventId:Number(result.lastInsertRowid),spool:updated});}
    const undoUsage=url.pathname.match(/^\/api\/usage\/(\d+)\/undo$/);
    if(req.method==='POST'&&undoUsage){const event=appDb.prepare('SELECT * FROM usage_events WHERE id=?').get(Number(undoUsage[1]));if(!event)return send(res,404,{error:'Usage record not found.'});if(!event.applied_to_spool)return send(res,409,{error:'This record was imported from the printer and was already applied by its Spoolman integration.'});if(event.undone_at)return send(res,409,{error:'This usage record was already undone.'});const spool=await upstream(SPOOLMAN,`/api/v1/spool/${event.spool_id}`),remaining=Number(spool.remaining_weight||0)+Number(event.grams);await upstream(SPOOLMAN,`/api/v1/spool/${event.spool_id}`,{method:'PATCH',body:JSON.stringify({remaining_weight:remaining,archived:false})});appDb.prepare('UPDATE usage_events SET undone_at=CURRENT_TIMESTAMP WHERE id=?').run(event.id);return send(res,200,{undone:true,remainingWeight:remaining});}
    if(req.method==='POST'&&url.pathname==='/api/preflight'){const input=await body(req),requirements=Array.isArray(input.requirements)?input.requirements:[];if(!requirements.length)return send(res,400,{error:'Add at least one roll requirement.'});const checks=[];for(const item of requirements){const spool=await upstream(SPOOLMAN,`/api/v1/spool/${Number(item.spoolId)}`),needed=Number(item.grams);if(!Number.isFinite(needed)||needed<=0)return send(res,400,{error:'Every required amount must be greater than zero.'});checks.push({spoolId:spool.id,title:`${spool.filament?.vendor?.name||'Unknown'} ${spool.filament?.name||spool.filament?.material||'Filament'}`,needed,remaining:Number(spool.remaining_weight||0),enough:Number(spool.remaining_weight||0)>=needed,shortBy:Math.max(0,needed-Number(spool.remaining_weight||0))});}return send(res,200,{ready:checks.every(x=>x.enough),checks});}
    if(req.method==='POST'&&url.pathname==='/api/tags/scan'){const input=await body(req),uid=cleanUid(input.uid);if(!uid)return send(res,400,{error:'No tag UID received.'});try{return send(res,200,await upstream(SPOOLMAN,'/api/v1/tag/scan',{method:'POST',body:JSON.stringify({uid,reader_id:'tapintory',name:'Tapintory',...(input.format?{format:input.format}:{}),...(input.payload_b64?{payload_b64:input.payload_b64}:{})})}))}catch(error){const spools=await allSpools(true),match=spools.find(s=>(s.tags||[]).some(t=>cleanUid(t.uid)===uid)||String(encodedExtra(s,'card_uids')).split(',').map(cleanUid).includes(uid));if(match)return send(res,200,{uid,matched_spool_id:match.id,matched_filament_id:null,format:'uid'});throw error;}}
    if(req.method==='GET'&&url.pathname==='/api/catalog/search'){const query=String(url.searchParams.get('q')||'').trim();if(query.length<2)return send(res,400,{error:'Enter at least two characters to search.'});const results=await upstream(SPOOLMAN,`/api/v1/external/filament/search?query=${encodeURIComponent(query)}&limit=30`);return send(res,200,{results,source:'SpoolmanDB'});}

    if (req.method === 'GET' && url.pathname === '/api/spools') return send(res, 200, await activeSpools());
    if (req.method === 'GET' && url.pathname === '/api/archive') return send(res, 200, (await allSpools(true)).filter(s => s.archived).map(decorate));
    if (req.method === 'GET' && url.pathname === '/api/orders') {
      const rows = appDb.prepare('SELECT filament_id, created_at FROM orders ORDER BY created_at DESC').all(), spools = await allSpools(true);
      return send(res, 200, rows.map(r => { const sample=spools.find(s=>s.filament?.id===r.filament_id); return sample ? { filamentId:r.filament_id, createdAt:r.created_at, filament:sample.filament, sampleSpoolId:sample.id } : null }).filter(Boolean));
    }
    const orderMatch = url.pathname.match(/^\/api\/orders\/(\d+)$/);
    if (req.method === 'DELETE' && orderMatch) { appDb.prepare('DELETE FROM orders WHERE filament_id = ?').run(Number(orderMatch[1])); return send(res, 200, { removed:true }); }
    const favoriteMatch = url.pathname.match(/^\/api\/filaments\/(\d+)\/favorite$/);
    if (req.method === 'POST' && favoriteMatch) { const input=await body(req),id=Number(favoriteMatch[1]); if(input.favorite)appDb.prepare('INSERT OR IGNORE INTO favorites (filament_id) VALUES (?)').run(id);else appDb.prepare('DELETE FROM favorites WHERE filament_id = ?').run(id); return send(res,200,{favorite:Boolean(input.favorite)}); }
    const filamentMatch = url.pathname.match(/^\/api\/filaments\/(\d+)$/);
    if (req.method === 'PATCH' && filamentMatch) {
      const input = await body(req);
      if (!input.brand?.trim() || !input.material?.trim() || !input.color?.trim() || !Number(input.fullWeight)) return send(res, 400, { error:'Brand, material, color, and full roll weight are required.' });
      const adv = parseAdvancedSettings(input);
      const current = await upstream(SPOOLMAN, `/api/v1/filament/${filamentMatch[1]}`);
      const vendors = await upstream(SPOOLMAN, '/api/v1/vendor?limit=1000');
      let vendor = vendors.find(v => String(v.name).toLowerCase() === input.brand.trim().toLowerCase());
      if (!vendor) vendor = await upstream(SPOOLMAN, '/api/v1/vendor', { method:'POST', body:JSON.stringify({ name:input.brand.trim(), empty_spool_weight:Number(input.tareWeight) || null }) });
      const finish = String(input.finish || 'Basic').trim();
      const name = finish && finish.toLowerCase() !== 'basic' ? `${finish} ${input.color.trim()}` : input.color.trim();
      const updated = await upstream(SPOOLMAN, `/api/v1/filament/${filamentMatch[1]}`, { method:'PATCH', body:JSON.stringify({
        name, vendor_id:vendor.id, material:input.material.trim().toUpperCase(),
        density:adv.density ?? materialDensity(input.material),
        diameter:input.diameter === undefined ? (Number(current.diameter) || 1.75) : (adv.diameter ?? 1.75),
        weight:Number(input.fullWeight), spool_weight:Number(input.tareWeight) || null,
        article_number:input.productCode?.trim() || null, color_hex:String(input.colorHex || '777777').replace('#','').toUpperCase(),
        settings_extruder_temp:input.extruderTemp === undefined && input.settings_extruder_temp === undefined ? (current.settings_extruder_temp ?? null) : adv.extruderTemp,
        settings_bed_temp:input.bedTemp === undefined && input.settings_bed_temp === undefined ? (current.settings_bed_temp ?? null) : adv.bedTemp,
        comment:input.notes === undefined && input.comment === undefined ? (current.comment ?? null) : adv.notes
      }) });
      savePrinterSettings(filamentMatch[1], adv);
      return send(res, 200, { ...updated, printerSettings:printerSettingsForFilament(updated) });
    }
    const spoolMatch = url.pathname.match(/^\/api\/spools\/(\d+)$/);
    if (req.method === 'GET' && spoolMatch) return send(res, 200, decorate(await upstream(SPOOLMAN, `/api/v1/spool/${spoolMatch[1]}`)));
    if (req.method === 'PATCH' && spoolMatch) return send(res, 200, await upstream(SPOOLMAN, `/api/v1/spool/${spoolMatch[1]}`, { method:'PATCH', body:JSON.stringify(await body(req)) }));

    const copiesMatch = url.pathname.match(/^\/api\/spools\/(\d+)\/copies$/);
    if (req.method === 'POST' && copiesMatch) {
      const input = await body(req); const quantity = Math.floor(Number(input.quantity));
      if (!Number.isFinite(quantity) || quantity < 1 || quantity > 50) return send(res, 400, { error:'Number of rolls must be between 1 and 50.' });
      const source = await upstream(SPOOLMAN, `/api/v1/spool/${copiesMatch[1]}`);
      const fullWeight = Number(source.filament?.weight || source.initial_weight || 1000);
      const spoolWeight = Number(source.spool_weight ?? source.filament?.spool_weight) || null;
      const copies = [];
      for (let i = 0; i < quantity; i++) copies.push(await upstream(SPOOLMAN, '/api/v1/spool', { method:'POST', body:JSON.stringify({ filament_id:source.filament.id, initial_weight:fullWeight, remaining_weight:fullWeight, spool_weight:spoolWeight, location:String(input.location || defaultLocation()).trim() || defaultLocation() }) }));
      return send(res, 201, { createdCount:copies.length, copyIds:copies.map(s => s.id), fullWeight });
    }
    const removeCopyMatch = url.pathname.match(/^\/api\/spools\/(\d+)\/remove-copy$/);
    if (req.method === 'POST' && removeCopyMatch) {
      const source = await upstream(SPOOLMAN, `/api/v1/spool/${removeCopyMatch[1]}`); const spools = await allSpools();
      const candidate = spools.filter(s => s.id !== source.id && s.filament?.id === source.filament?.id && !s.archived && !(s.tags||[]).length && !encodedExtra(s,'card_uids') && !encodedExtra(s,'active_tray') && !String(s.location||'').toLowerCase().includes('snapmaker u1')).sort((a,b)=>b.id-a.id)[0];
      if (!candidate) return send(res, 409, { error:'There is no untagged matching spare in storage to remove.' });
      await upstream(SPOOLMAN, `/api/v1/spool/${candidate.id}`, { method:'PATCH', body:JSON.stringify({ archived:true }) });
      return send(res, 200, { archivedId:candidate.id });
    }
    const restoreMatch = url.pathname.match(/^\/api\/archive\/(\d+)\/restore$/);
    if (req.method === 'POST' && restoreMatch) {
      const source = await upstream(SPOOLMAN, `/api/v1/spool/${restoreMatch[1]}`), fullWeight=Number(source.filament?.weight||source.initial_weight||1000);
      const restored = await upstream(SPOOLMAN, `/api/v1/spool/${source.id}`, { method:'PATCH', body:JSON.stringify({ archived:false, remaining_weight:fullWeight, location:defaultLocation() }) });
      appDb.prepare('DELETE FROM orders WHERE filament_id = ?').run(Number(source.filament?.id));
      return send(res, 200, decorate(restored));
    }

    if (req.method === 'POST' && url.pathname === '/api/spools') {
      const input = await body(req);
      return send(res,201,await createInventoryRolls(input));
    }

    if (req.method === 'GET' && url.pathname === '/api/locations') return send(res, 200, await upstream(SPOOLMAN, '/api/v1/location'));

    if (req.method === 'GET' && url.pathname === '/api/printer-settings') return send(res, 200, { snapmakerU1Url:u1Url(), spoolmanSyncUrl:syncUrl(), homeAssistantUrl:haUrl(), homeAssistantTokenConfigured:Boolean(haToken()||HA_DB_PATH), automaticPrinterWrites:automaticPrinterWrites() });
    if (req.method === 'POST' && url.pathname === '/api/printer-settings/test') {
      const input=await body(req);
      if(input.kind==='snapmaker-u1'){const base=cleanUrl(input.snapmakerU1Url);if(!base)return send(res,400,{error:'Enter the Snapmaker U1 address.'});await upstream(base,'/printer/objects/query?print_stats');return send(res,200,{connected:true,message:'Snapmaker U1 connected.'});}
      if(input.kind==='bambu') return send(res,200,await checkBambuSetup(input));
      return send(res,400,{error:'This printer type does not have a direct adapter yet.'});
    }
    if (req.method === 'POST' && url.pathname === '/api/printer-settings') {
      const input = await body(req);
      if (input.kind === 'snapmaker-u1') {
        setSetting('snapmaker_u1_url', input.snapmakerU1Url);
        setSetting('snapmaker_u1_disabled', 'false');
      } else if (input.kind === 'bambu') {
        const sync = printerServiceUrl(input.spoolmanSyncUrl);
        if (!sync) return send(res,400,{error:'Enter a valid SpoolmanSync address.'});
        const previousUrl = haUrl();
        const address = printerServiceUrl(input.homeAssistantUrl ?? previousUrl);
        if (input.homeAssistantUrl && !address) return send(res,400,{error:'Enter a valid Home Assistant address.'});
        if (input.automaticPrinterWrites !== false && address && address !== previousUrl && !String(input.homeAssistantToken || '').trim()) {
          return send(res,400,{error:'Enter a new token for the changed Home Assistant address, or turn off automatic printer updates.'});
        }
        appDb.exec('BEGIN');
        try {
          setSetting('spoolmansync_url', sync);
          setSetting('spoolmansync_disabled', 'false');
          setSetting('ha_url', address);
          if (input.homeAssistantToken || address !== previousUrl) setSetting('ha_access_token', input.homeAssistantToken);
          if (typeof input.automaticPrinterWrites === 'boolean') setSetting('bambu_printer_writes', String(input.automaticPrinterWrites));
          appDb.exec('COMMIT');
        } catch (error) {
          appDb.exec('ROLLBACK');
          throw error;
        }
      } else return send(res,400,{error:'This printer type cannot be connected directly yet.'});
      return send(res,200,{saved:true});
    }
    if (req.method === 'DELETE' && url.pathname === '/api/printer-settings/snapmaker-u1') {setSetting('snapmaker_u1_disabled','true');return send(res,200,{removed:true});}
    if (req.method === 'DELETE' && url.pathname === '/api/printer-settings/bambu') {setSetting('spoolmansync_disabled','true');return send(res,200,{removed:true});}
    if (req.method === 'POST' && url.pathname === '/api/manual-printers') {const input=await body(req),name=String(input.name||'').trim(),manufacturer=String(input.manufacturer||'Other').trim(),slots=Math.floor(Number(input.slots||1));if(!name||slots<1||slots>16)return send(res,400,{error:'Enter a name and between 1 and 16 filament slots.'});if(appDb.prepare('SELECT 1 FROM manual_printers WHERE lower(name)=lower(?)').get(name))return send(res,409,{error:'A manual printer with this name already exists.'});const id=randomBytes(8).toString('hex');appDb.prepare('INSERT INTO manual_printers (id,name,manufacturer,slots) VALUES (?,?,?,?)').run(id,name,manufacturer,slots);return send(res,201,{id,key:`manual:${id}`,name,manufacturer,slots,state:'manual'});}
    const manualMatch=url.pathname.match(/^\/api\/manual-printers\/([a-f0-9]+)$/);
    if (req.method === 'PATCH' && manualMatch) {const input=await body(req),name=String(input.name||'').trim(),slots=Math.floor(Number(input.slots||1));if(!name||slots<1||slots>16)return send(res,400,{error:'Enter a name and between 1 and 16 slots.'});appDb.prepare('UPDATE manual_printers SET name=?,manufacturer=?,slots=? WHERE id=?').run(name,String(input.manufacturer||'Other'),slots,manualMatch[1]);return send(res,200,{saved:true});}
    if (req.method === 'DELETE' && manualMatch) {appDb.prepare('DELETE FROM manual_printers WHERE id=?').run(manualMatch[1]);return send(res,200,{removed:true});}
    const printerNameMatch=url.pathname.match(/^\/api\/printers\/(.+)$/);
    if (printerNameMatch && ['DELETE', 'POST'].includes(req.method)) {
      const key = decodeURIComponent(printerNameMatch[1]);
      if (!key.startsWith('bambu:') || key.length <= 6 || key.length > 220) return send(res, 400, { error:'Select a Bambu printer.' });
      if (req.method === 'POST') {
        appDb.prepare('DELETE FROM app_settings WHERE key = ?').run(removedBambuPrefix + key);
        return send(res, 200, { restored:true });
      }
      const input = await body(req);
      setSetting(removedBambuPrefix + key, String(input.name || 'Bambu printer').trim().slice(0, 100) || 'Bambu printer');
      return send(res, 200, { removed:true });
    }
    if(req.method==='PATCH'&&printerNameMatch){const input=await body(req),name=String(input.name||'').trim(),key=decodeURIComponent(printerNameMatch[1]);if(!name)return send(res,400,{error:'Enter a printer name.'});appDb.prepare('INSERT INTO printer_aliases (printer_key,name,updated_at) VALUES (?,?,CURRENT_TIMESTAMP) ON CONFLICT(printer_key) DO UPDATE SET name=excluded.name,updated_at=CURRENT_TIMESTAMP').run(key,name);return send(res,200,{key,name});}

    if (req.method === 'GET' && url.pathname === '/api/printers') {
      const sync=syncUrl(),u1=u1Url();
      const [syncData, u1Status, spools] = await Promise.all([
        sync ? upstream(sync, '/api/printers').catch(() => ({ printers:[] })) : Promise.resolve({ printers:[] }),
        u1 ? upstream(u1, u1StatusPath).catch(() => null) : Promise.resolve(null),
        allSpools().catch(() => [])
      ]);
      const ptc = u1Status?.result?.status?.print_task_config || {};
      const detected = u1Status?.result?.status?.filament_detect?.info || [];
      const ids = ptc.filament_spool_id || [0,0,0,0];
      const u1Slots = [0,1,2,3].map(i => ({ number:i+1, spoolId:Number(ids[i]) || null, spool:spools.find(s => Number(s.id) === Number(ids[i])) || null, tagUid:Array.isArray(detected[i]?.CARD_UID) ? detected[i].CARD_UID.map(x => x.toString(16).padStart(2,'0')).join('').toUpperCase() : null }));
      const p1s = visibleBambuPrinters(syncData).map(printer => ({
        ...printer, name: aliasFor(printer.key, printer.name || 'Bambu printer')
      }));
      const removedBambu = appDb.prepare('SELECT key, value FROM app_settings WHERE substr(key, 1, ?) = ? ORDER BY value')
        .all(removedBambuPrefix.length, removedBambuPrefix)
        .map(row => ({ key: row.key.slice(removedBambuPrefix.length), name: row.value }));
      const manual=appDb.prepare('SELECT id,name,manufacturer,slots FROM manual_printers ORDER BY created_at').all().map(p=>({...p,key:`manual:${p.id}`,state:'manual',slots:Array.from({length:p.slots},(_,i)=>({number:i+1}))}));
      return send(res, 200, { u1:u1 ? { key:'snapmaker-u1', name:aliasFor('snapmaker-u1',process.env.SNAPMAKER_U1_NAME || 'Snapmaker U1'), state:u1Status?.result?.status?.print_stats?.state || 'offline', slots:u1Slots } : null, p1s, manual, removedBambu, spools });
    }

    if (req.method === 'POST' && ['/api/actions/bambu', '/api/actions/p1s'].includes(url.pathname)) {
      const sync=syncUrl(); if (!sync) return send(res, 409, { error:'The Bambu/SpoolmanSync adapter is not configured.' });
      const input = await body(req);
      const spoolId = Number(input.spoolId); const trayId = String(input.trayId || '');
      const [spool, printers] = await Promise.all([
        upstream(SPOOLMAN, `/api/v1/spool/${spoolId}`),
        upstream(sync, '/api/printers')
      ]);
      let target;
      let printerState = '';
      for (const printer of visibleBambuPrinters(printers)) {
        target = bambuInputs(printer).find(tray => (tray.unique_id || tray.entity_id) === trayId);
        if (target) {
          printerState = String(printer.state || '');
          break;
        }
      }
      if (!target) return send(res, 400, { error:'The selected filament destination is no longer available.' });
      if (['printing','running','pause','paused'].includes(printerState.toLowerCase())) {
        return send(res, 409, { error:'Filament settings cannot be changed while the printer is printing or paused.' });
      }
      const inventory = await upstream(sync, '/api/spools').catch(() => null);
      if (Array.isArray(inventory?.spools)) {
        const match = inventory.spools.find(item => item.id === spoolId);
        if (!match || compareSpoolRecords(spool, match) === 'conflict') {
          return send(res, 409, { error:'SpoolmanSync did not find the same spool. Check the shared Spoolman connection before assigning it.' });
        }
      }
      const filament = bambuFilament(spool);
      const result = await upstream(sync, '/api/spools', { method:'POST', body:JSON.stringify({ spoolId, trayId }) });
      let printerUpdate = 'unavailable';
      if (target.entity_id && automaticPrinterWrites()) {
        try {
          await homeAssistant('/api/services/bambu_lab/set_filament', {
            method:'POST',
            body:JSON.stringify({ entity_id:target.entity_id, ...filament })
          });
          printerUpdate = 'sent';
        } catch (error) {
          console.warn('Bambu filament update failed:', error.status || error.name);
          printerUpdate = 'failed';
        }
      }
      const message = printerUpdate === 'sent'
        ? 'Spool assigned. Filament settings sent to the printer.'
        : 'Spool assigned. Update the filament settings on the printer if needed.';
      return send(res, 200, { ...result, bambu:filament, printerUpdate, message });
    }
    if (req.method === 'POST' && url.pathname === '/api/actions/u1') {
      const u1=u1Url(),sync=syncUrl(); if (!u1) return send(res, 409, { error:'The Snapmaker U1 adapter is not configured.' });
      const input = await body(req); const channel = Number(input.channel) - 1; const spoolId = Number(input.spoolId);
      if (channel < 0 || channel > 3 || !spoolId) return send(res, 400, { error:'Valid spool and U1 slot are required.' });
      if(sync)await upstream(sync, '/api/spools', { method:'DELETE', body:JSON.stringify({ spoolId }) }).catch(() => null);
      await upstream(u1, '/printer/gcode/script', {
        method:'POST',
        headers:{ 'Content-Type':'application/x-www-form-urlencoded' },
        body:new URLSearchParams({ script:`SET_SPOOL_ID LANE=E${channel} SPOOL_ID=${spoolId}` })
      });
      const spool = await upstream(SPOOLMAN, `/api/v1/spool/${spoolId}`, { method:'PATCH', body:JSON.stringify({ location:`Snapmaker U1 - Slot ${channel + 1}` }) });
      return send(res, 200, { spool, message:`Assigned to U1 slot ${channel + 1}. Place the tag at that reader to confirm.` });
    }
    if (req.method === 'POST' && url.pathname === '/api/actions/store') {
      const input = await body(req); const spoolId = Number(input.spoolId); const location = String(input.location || defaultLocation()).trim();
      if(syncUrl())await upstream(syncUrl(), '/api/spools', { method:'DELETE', body:JSON.stringify({ spoolId }) }).catch(() => null);
      const spool = await upstream(SPOOLMAN, `/api/v1/spool/${spoolId}`, { method:'PATCH', body:JSON.stringify({ location, extra:{ active_tray:JSON.stringify('') } }) });
      return send(res, 200, { spool });
    }
    if (req.method === 'POST' && url.pathname === '/api/actions/manual') {const input=await body(req),printer=appDb.prepare('SELECT name,slots FROM manual_printers WHERE id=?').get(String(input.printerId||'')),slot=Math.floor(Number(input.slot||1));if(!printer||slot<1||slot>printer.slots)return send(res,400,{error:'The manual printer or slot is not available.'});const spool=await upstream(SPOOLMAN,`/api/v1/spool/${Number(input.spoolId)}`,{method:'PATCH',body:JSON.stringify({location:`${printer.name} - Slot ${slot}`,extra:{active_tray:JSON.stringify(`manual:${input.printerId}:${slot}`)}})});return send(res,200,{spool});}
    if (req.method === 'POST' && url.pathname === '/api/actions/refill') {
      const input = await body(req); const spoolId = Number(input.spoolId); const remaining = Number(input.remainingWeight);
      if (!Number.isSafeInteger(spoolId) || spoolId <= 0) return send(res, 400, { error:'Choose a valid spool.' });
      if (input.remainingWeight == null || input.remainingWeight === '' || !Number.isFinite(remaining) || remaining < 0) return send(res, 400, { error:'Enter a valid remaining weight.' });
      if (remaining === 0) {
        if (!pendingEmptySpools.has(spoolId)) {
          pendingEmptySpools.set(spoolId, archiveEmptySpool(spoolId).finally(() => pendingEmptySpools.delete(spoolId)));
        }
        const spool = await pendingEmptySpools.get(spoolId);
        return send(res, 200, { spool:decorate(spool), archived:true });
      }
      const spool = await upstream(SPOOLMAN, `/api/v1/spool/${spoolId}`, { method:'PATCH', body:JSON.stringify({ remaining_weight:remaining }) });
      return send(res, 200, { spool:decorate(spool), archived:false });
    }
    if (req.method === 'POST' && /^\/api\/spools\/\d+\/tag$/.test(url.pathname)) {
      const spoolId = Number(url.pathname.split('/')[3]); const input = await body(req); const uid = cleanUid(input.uid);
      if (!uid) return send(res, 400, { error:'No tag UID received.' });
      if (input.force) {
        const spools = await allSpools();
        for (const s of spools) {
          if (s.id === spoolId) continue;
          for (const tag of (s.tags || [])) if (cleanUid(tag.uid) === uid) await upstream(SPOOLMAN, `/api/v1/spool/${s.id}/tag/${uid}`, { method:'DELETE' }).catch(() => null);
          const oldUids = String(encodedExtra(s, 'card_uids') || '').split(',').map(cleanUid).filter(x => x && x !== uid);
          if (String(encodedExtra(s, 'card_uids') || '').split(',').map(cleanUid).includes(uid)) {
            await upstream(SPOOLMAN, `/api/v1/spool/${s.id}`, { method:'PATCH', body:JSON.stringify({ extra:{ card_uids:JSON.stringify(oldUids.join(',')) } }) });
          }
        }
      }
      const spool = await upstream(SPOOLMAN, `/api/v1/spool/${spoolId}`);
      if (!(spool.tags || []).some(t => cleanUid(t.uid) === uid)) {
        await upstream(SPOOLMAN, `/api/v1/spool/${spoolId}/tag`, { method:'POST', body:JSON.stringify({ uid, format:'ntag' }) });
      }
      // Fresh Spoolman installations store tags natively and lack this custom field.
      if (Object.hasOwn(spool.extra || {}, 'card_uids')) {
        const legacy = encodedExtra(spool, 'card_uids');
        const uids = [...new Set(String(legacy || '').split(',').map(cleanUid).filter(Boolean).concat(uid))];
        await upstream(SPOOLMAN, `/api/v1/spool/${spoolId}`, { method:'PATCH', body:JSON.stringify({ extra:{ card_uids:JSON.stringify(uids.join(',')) } }) });
      }
      const forwardedProto=String(req.headers['x-forwarded-proto']||'').split(',')[0].trim(),forwardedHost=String(req.headers['x-forwarded-host']||'').split(',')[0].trim();
      const requestBase=`${forwardedProto||'http'}://${forwardedHost||req.headers.host}`;
      return send(res, 200, { uid, url:`${PUBLIC_BASE||requestBase}/spools/${spoolId}` });
    }
    if (req.method === 'POST' && url.pathname === '/api/tag/resolve') {
      const input = await body(req); const uid = cleanUid(input.uid); const spools = await allSpools();
      const spool = spools.find(s => (s.tags || []).some(t => cleanUid(t.uid) === uid) || String(encodedExtra(s,'card_uids')).split(',').some(x => cleanUid(x) === uid));
      return spool ? send(res, 200, decorate(spool)) : send(res, 404, { error:'This tag is not linked to an inventory spool.' });
    }
    return send(res, 404, { error:'Not found' });
  } catch (error) {
    if ((error.status || 500) >= 500) console.error(req.method, url.pathname, error);
    return send(res, error.status || 500, { error:error.message || 'Request failed', details:error.data || null });
  }
}

async function staticFile(req, res, url) {
  let rel = decodeURIComponent(url.pathname === '/' ? 'index.html' : url.pathname).replace(/^\/+/, '');
  let file = normalize(join(ROOT, rel));
  if (!file.startsWith(ROOT)) return send(res, 403, 'Forbidden');
  try { if ((await stat(file)).isDirectory()) file = join(file, 'index.html'); await stat(file); }
  catch { file = join(ROOT, 'index.html'); }
  const data = await readFile(file);
  res.writeHead(200, { 'Content-Type':mime[extname(file)] || 'application/octet-stream', 'Cache-Control':file.endsWith('index.html') ? 'no-store' : 'public, max-age=3600' });
  res.end(data);
}

http.createServer(async (req,res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname.startsWith('/api/')) return api(req,res,url);
  return staticFile(req,res,url);
}).listen(PORT, '0.0.0.0', () => console.log(`Tapintory listening on ${PORT}`));
setTimeout(automaticBackup,60000).unref();
setInterval(automaticBackup,86400000).unref();
