// Lumivara Multi-Launcher
// เปิดหลายจอของเกม (client/main.cjs บน Electron runtime) แยก --user-data-dir ให้แต่ละจอ
// และเป็น web console คุมทุกจอ: เปิด/ปิด, PiP, เต็มหน้าจอ, ซ่อน/แสดง, ปิดเสียง, รีเฟรช, จัดเรียง,
// เปลี่ยนชื่อ, เปิดอัตโนมัติ, สำรองข้อมูล (คัดลอกเท่านั้น ไม่ลบ), ดู RAM/CPU
// ไฟล์นี้มีแค่ logic + API — หน้าเว็บอยู่ใน public/ (index.html, style.css, app.js)

const http = require('http');
const { spawn, exec, execSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const https = require('https');

const PORT = 4321;
const CONTROL_BASE_PORT = 4400; // จอที่ N ฟังคำสั่งที่พอร์ต 4400+N
const CONFIG_PATH = path.join(__dirname, 'config.json');
const BACKUP_DIR = path.join(__dirname, 'backups');
const MAX_INSTANCES = 50; // พอร์ตควบคุมใช้ 4401-4450
// เวอร์ชันโค้ดหน้าต่างเกมที่ต้องการ (ตรงกับ CLIENT_VERSION ใน client/main.cjs) — จอที่ต่ำกว่านี้ต้องปิด-เปิดใหม่
// 1 = ไม่มี ver (ก่อน capture/click), 2 = มี capture/click (OCR), 3 = OCR อ่านหน้าต่างเล็กได้ (ขยาย 3 เท่า + ปรับเกณฑ์ตัวขาว)
// 4 = มี GET /element (หาปุ่ม HTML จาก id — AFK ใช้แทน OCR), 5 = ชื่อหน้าต่างแสดงเวอร์ชัน launcher/client
// 6 = /state มี loads/bot/saver (AFK อัตโนมัติหลังโหลดใหม่ + สถานะบอท), 7 = แก้การตรวจว่าแสดงอยู่ (องค์ประกอบ fixed)
// 8 = ตัวนับดาเมจ (GET /damage, action dmgReset), 9 = ที่มาดาเมจ (summon/dot) + GET /damage-debug, 10 = สถิติฆ่ามอน (kills), 11 = EXP/silver ต่อเวลา (econ), 12 = แยกที่มาดาเมจ: ระเบิดคอมโบธาตุ / การ์ด, 13 = แก้ป้ายการ์ดผิด + ระเบิด/การ์ดไม่นับเป็นครั้งที่ตี, 14 = จำนวนคนออนไลน์ทั้งเซิร์ฟใน /state (online)
const CLIENT_VERSION = 21; // 21 = /maps ใช้แค่ไฟล์ที่โหลดไว้แล้ว · 20 = /state มี dgDay (รอบดันที่ลงแล้ววันนี้) · 19 = ดันเจี้ยน: /state มี dg, GET /dungeons, action clickWorld, element dungeon-toggle/dkind-/dsrc-/dtab-tier/dgroup-/dg-leave · 17 = จุดฟาร์ม: /state มี pos/dead, action walkTo, element area-<id>/minimap-coords/wm-zoom-out · 18 = GET /maps (แผนที่ทั้งหมดจากเกม)
const OUTDATED = 'จอนี้ยังใช้โค้ดหน้าต่างเกมรุ่นเก่า — ปิดจอแล้วเปิดใหม่ 1 ครั้ง';
// ต้องอยู่เหนือ loadConfig (ถ้าอยู่ใต้ loadConfig จะ throw แล้วรีเซ็ต config.json)
const BW_CHOICES = [0, 3, 5, 10, 15];
// เหตุการณ์ที่เลือกแจ้งเตือนได้ (Discord / เบราว์เซอร์+เสียง) — key ใช้ทั้ง server และหน้าเว็บ (หน้าเว็บอ่านรายการจาก GET /config notifyEventList)
const NOTIFY_EVENTS = [
  ['botStop', 'บอทหยุด'], ['dead', 'ตัวละครตาย'], ['recover', 'จอค้าง กำลังกู้คืน'], ['dgTicket', 'ลงดันไม่ได้ (ตั๋ว/Silver)'], ['closed', 'จอปิดไปเอง'], ['botStuck', 'บอทค้าง แก้ไม่สำเร็จ'],
  ['dgDone', 'ลงดันครบทุกรอบ'], ['dgFail', 'ลงดันไม่สำเร็จ (เหตุอื่น)'], ['wbOk', 'เข้า World Boss สำเร็จ'], ['wbFail', 'เข้า World Boss ไม่สำเร็จ'], ['farmFail', 'ไปจุดฟาร์มไม่สำเร็จ'], ['botFixed', 'ระบบแก้บอทให้ (กด Start / รีเฟรช)'],
];
const NOTIFY_KEYS = NOTIFY_EVENTS.map((e) => e[0]);
const NOTIFY_DEFAULT = NOTIFY_KEYS.filter((k) => k !== 'wbOk' && k !== 'botFixed'); // สองอย่างนี้เกิดบ่อย ปิดไว้ก่อน
const cleanKeys = (v) => (Array.isArray(v) ? NOTIFY_KEYS.filter((k) => v.includes(k)) : [...NOTIFY_DEFAULT]);
const DISCORD_RE = /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[\w-]+$/;
const FPS_CHOICES = [0, 20, 10, 5]; // เฟรมเรตเกมตอนซ่อน — 0 = ไม่จำกัด (ค่าเดิม)
const ACTIONS = ['pip', 'fullscreen', 'refresh', 'mute', 'focus', 'hide', 'show', 'toggleHide', 'quit', 'dmgReset'];
// โฟลเดอร์แคชของ Chromium — ไม่ต้องสำรอง (ใหญ่ ~130 MB/จอ และสร้างใหม่เองได้)
const CACHE_DIRS = new Set(['cache', 'code cache', 'gpucache', 'dawngraphitecache', 'dawnwebgpucache', 'grshadercache', 'shadercache', 'gpupersistentcache', 'scriptcache']);

const DEFAULT_CONFIG = {
  exePath: 'runtime\\LumivaraClient.exe', instancesDir: '.', instanceCount: 10,
  titles: {}, autoStart: [], hiddenFps: 0,
  autoAfk: [], // จอที่ให้เข้าหน้าประหยัดพลังงานเองทุกครั้งที่เกมโหลดใหม่ (เปิด/รีเฟรช/กู้คืน)
  worldBoss: [], // จอที่ให้เข้า World Boss เองเมื่อบอสเปิด
  notifyEvents: { discord: [], browser: [] }, // เหตุการณ์ที่แจ้ง (ค่าเริ่มต้นดู NOTIFY_DEFAULT) · กระดิ่งในหน้าเว็บเก็บทุกเหตุการณ์เสมอ
  botWatchMin: 0, // บอทหยุดนานเกินกี่นาทีให้แก้เอง (กด Start → รีเฟรช → แจ้งเตือน) · 0 = ปิด · เลือกได้ BW_CHOICES
  discordWebhook: '', // URL webhook ของ Discord สำหรับแจ้งเตือน (ไม่ส่งกลับทาง GET /config) · '' = ไม่ใช้
  paused: [], // จอที่กด "หยุด auto" ชั่วคราว — farm/World Boss/ดัน/AFK อัตโนมัติไม่ยุ่งกับจอนี้ (ค่าที่ตั้งไว้ไม่หาย)
  dungeon: {}, // ดันเจี้ยนอัตโนมัติต่อจอ { "N": { mode: count|daily, kind, count, tiers: {kind: map}, time: "HH:MM"|'', ran } }
  farm: {}, // จุดฟาร์มต่อจอ { "N": { area, x, y, auto } } — area = id แผนที่ในเกม (เช่น lunar), x,y = พิกัดใต้มินิแมป
  dataDirs: {}, // โฟลเดอร์ข้อมูลเฉพาะจอ เช่น { "6": "saved\\Instance6" } — ไม่ระบุ = <instancesDir>\InstanceN
  order: [], // ลำดับแถวในหน้าเว็บ/การจัดเรียง (เลขจอ) — ไม่ระบุ = 1, 2, 3, …
  removed: [], // จอที่กด "ลบจอ" (ซ่อนแถว ไม่แตะโฟลเดอร์ข้อมูล) — กด + เพิ่มจอ จะได้เบอร์เหล่านี้กลับมาก่อน
};

const cleanTitle = (t) => (typeof t === 'string' ? t.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 60) : '');
const isScreen = (n) => Number.isInteger(n) && n >= 1 && n <= MAX_INSTANCES;
// จุดฟาร์ม: area = id แผนที่ในเกม · ตรวจกับรายการแผนที่จริงตอนตั้ง (route /farm) เพราะรายการมาจากหน้าต่างเกม
// x,y = null ทั้งคู่ = เลือกแค่แผนที่ (ถึงแผนที่แล้วเริ่ม Auto Play ตรงที่เข้ามาเลย)
const isXY = (c) => Number.isInteger(c) && c >= 0 && c < 1000;
const cleanFarm = (v) => (v && typeof v.area === 'string' && /^\w{1,32}$/.test(v.area)
  && ((isXY(v.x) && isXY(v.y)) || (v.x == null && v.y == null))
  ? { area: v.area, x: isXY(v.x) ? v.x : null, y: isXY(v.y) ? v.y : null, auto: v.auto === true } : null);
const hasXY = (spot) => spot.x !== null && spot.y !== null;
// ดันเจี้ยนอัตโนมัติ (ดูส่วน "ดันเจี้ยนอัตโนมัติ" ด้านล่าง)
const DG_LIMIT = 10; // เกมให้ลง 10 รอบ/ดัน/วัน รีเซ็ตเที่ยงคืนเวลาไทย
const DG_TRIES = 3, DG_RETRY_MS = 10000; // เข้าดันไม่ได้ (เหตุชั่วคราว) ลองใหม่ได้ รวม 3 ครั้ง ห่างกัน 10 วิ (probe อัปเดตทุก 5 วิ จึงต้องรอก่อนเช็กว่าเข้าไปแล้วหรือยัง)
const DG_NOTE_FATAL = /ticket|silver|ตั๋ว|ครบ/i; // เหตุที่ลองซ้ำก็ไม่หาย: ตั๋ว/Silver/โควตาวันนี้
const DG_STEP = 250; // px โลก: ไกลกว่านี้คลิกจุดกลางทางก่อน (ให้จุดคลิกอยู่ในจอเสมอ)
// รอบที่ลงแล้ววันนี้จาก /state dgDay = snapshot.self.depthsDay {day, depths, reef, …} (สูตรเดียวกับเกม: วันไม่ตรง = 0)
const dgUsed = (day, k) => (day && day.day === new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10) ? Math.max(0, Number(day[k]) || 0) : 0);
const DG_KINDS = ['depths', 'reef', 'grotto', 'wyrmcoil']; // = id แผนที่ตอนอยู่ในดันด้วย · Spire/Lantern/Clone Lab กติกาต่างกัน ยังไม่รองรับ
const isDgArea = (a) => DG_KINDS.includes(a);
const cleanDungeon = (v) => {
  if (!v || typeof v !== 'object') return null;
  const tiers = {};
  for (const k of DG_KINDS) if (typeof (v.tiers || {})[k] === 'string' && /^\w{1,32}$/.test(v.tiers[k])) tiers[k] = v.tiers[k];
  return {
    mode: v.mode === 'daily' ? 'daily' : 'count',
    kind: DG_KINDS.includes(v.kind) ? v.kind : 'depths',
    count: Number.isInteger(v.count) && v.count >= 1 && v.count <= 10 ? v.count : 1,
    tiers,
    time: typeof v.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v.time) ? v.time : '',
    ran: typeof v.ran === 'string' && /^\d{4}-\d\d-\d\d$/.test(v.ran) ? v.ran : '',
  };
};

function loadConfig() {
  try {
    const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    const str = (v, d) => (typeof v === 'string' && v.trim() ? v.trim() : d);
    const titles = {};
    if (parsed.titles && typeof parsed.titles === 'object') {
      for (const [k, v] of Object.entries(parsed.titles)) if (isScreen(Number(k)) && cleanTitle(v)) titles[k] = cleanTitle(v);
    }
    const dataDirs = {};
    if (parsed.dataDirs && typeof parsed.dataDirs === 'object') {
      for (const [k, v] of Object.entries(parsed.dataDirs)) {
        if (isScreen(Number(k)) && typeof v === 'string' && v.trim() && !/[\x00-\x1f]/.test(v)) dataDirs[k] = v.trim();
      }
    }
    return {
      exePath: str(parsed.exePath, DEFAULT_CONFIG.exePath),
      instancesDir: str(parsed.instancesDir, DEFAULT_CONFIG.instancesDir),
      instanceCount: isScreen(parsed.instanceCount) ? parsed.instanceCount : DEFAULT_CONFIG.instanceCount,
      titles,
      autoStart: Array.isArray(parsed.autoStart) ? [...new Set(parsed.autoStart.filter(isScreen))].sort((a, b) => a - b) : [],
      autoAfk: Array.isArray(parsed.autoAfk) ? [...new Set(parsed.autoAfk.filter(isScreen))].sort((a, b) => a - b) : [],
      worldBoss: Array.isArray(parsed.worldBoss) ? [...new Set(parsed.worldBoss.filter(isScreen))].sort((a, b) => a - b) : [],
      notifyEvents: { discord: cleanKeys((parsed.notifyEvents || {}).discord), browser: cleanKeys((parsed.notifyEvents || {}).browser) },
      botWatchMin: BW_CHOICES.includes(parsed.botWatchMin) ? parsed.botWatchMin : 0,
      discordWebhook: typeof parsed.discordWebhook === 'string' && DISCORD_RE.test(parsed.discordWebhook) ? parsed.discordWebhook : '',
      paused: Array.isArray(parsed.paused) ? [...new Set(parsed.paused.filter(isScreen))].sort((a, b) => a - b) : [],
      farm: Object.fromEntries(Object.entries(parsed.farm && typeof parsed.farm === 'object' ? parsed.farm : {})
        .filter(([k]) => isScreen(Number(k))).map(([k, v]) => [k, cleanFarm(v)]).filter(([, v]) => v)),
      dungeon: Object.fromEntries(Object.entries(parsed.dungeon && typeof parsed.dungeon === 'object' ? parsed.dungeon : {})
        .filter(([k]) => isScreen(Number(k))).map(([k, v]) => [k, cleanDungeon(v)]).filter(([, v]) => v)),
      hiddenFps: FPS_CHOICES.includes(parsed.hiddenFps) ? parsed.hiddenFps : DEFAULT_CONFIG.hiddenFps,
      dataDirs,
      order: Array.isArray(parsed.order) ? parsed.order.filter(isScreen) : [],
      removed: Array.isArray(parsed.removed) ? [...new Set(parsed.removed.filter(isScreen))].sort((a, b) => a - b) : [],
    };
  } catch (_) {
    saveConfig(DEFAULT_CONFIG);
    return { ...DEFAULT_CONFIG };
  }
}

function saveConfig(cfg) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), 'utf8');
}

let CONFIG = loadConfig();
function updateConfig(patch) {
  CONFIG = { ...CONFIG, ...patch };
  saveConfig(CONFIG);
}

const isPaused = (n) => CONFIG.paused.includes(n);
const titleOf = (n) => CONFIG.titles[n] || `Lumivara #${n}`;

function resolveExePath() {
  return path.isAbsolute(CONFIG.exePath) ? CONFIG.exePath : path.join(__dirname, CONFIG.exePath);
}

function resolveInstancesDir() {
  return path.isAbsolute(CONFIG.instancesDir) ? CONFIG.instancesDir : path.join(__dirname, CONFIG.instancesDir);
}

// โฟลเดอร์ข้อมูลของจอที่ n: ใช้ dataDirs[n] ถ้าตั้งไว้ (path เต็ม หรือเทียบกับโฟลเดอร์ launcher)
function instanceDir(n) {
  const d = CONFIG.dataDirs[n];
  if (d) return path.isAbsolute(d) ? d : path.join(__dirname, d);
  return path.join(resolveInstancesDir(), `Instance${n}`);
}

const relDir = (dir) => path.relative(__dirname, dir) || '.';

function readJson(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => { data += chunk; });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch (_) { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}

// คุยกับจอที่ n ผ่าน HTTP ภายในเครื่อง — คืนค่า JSON หรือ null ถ้าจอนั้นไม่ได้เปิดอยู่
function callInstance(n, method, urlPath) {
  return new Promise((resolve) => {
    const req = http.request(
      { host: '127.0.0.1', port: CONTROL_BASE_PORT + n, path: urlPath, method, headers: { 'X-Lumivara': '1' }, timeout: method === 'GET' ? 800 : 15000 },
      (res) => {
        let data = '';
        res.on('data', (c) => { data += c; });
        res.on('end', () => { try { resolve(JSON.parse(data)); } catch (_) { resolve(null); } });
      }
    );
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
    req.end();
  });
}

async function getStatusSnapshot() {
  const status = {};
  await Promise.all(screenOrder().map(async (n) => {
    status[n] = await callInstance(n, 'GET', '/state');
  }));
  return status;
}

const openScreens = (status) => Object.keys(status).filter((n) => status[n]).map(Number).sort((a, b) => a - b);

const backingUp = new Set();

// --- OCR (Tesseract) สำหรับ automation ---
// หา tesseract.exe ที่ติดตั้งไว้ (ตัวติดตั้งปกติไม่ได้เพิ่มใน PATH) ไม่เจอค่อยลองเรียกจาก PATH
const TESSERACT = ['C:\\Program Files\\Tesseract-OCR\\tesseract.exe', 'C:\\Program Files (x86)\\Tesseract-OCR\\tesseract.exe']
  .find((p) => fs.existsSync(p)) || 'tesseract';
const OCR_DEBUG_DIR = path.join(__dirname, 'ocr-debug');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ภาพหน้าเกม (เฉพาะส่วนเกม) จากจอที่ n — คืน { png, scale } (scale = พิกเซลภาพ ต่อ 1 CSS px ของหน้าเกม)
function captureScreen(n, mode) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: CONTROL_BASE_PORT + n, path: '/capture' + (mode ? '?mode=' + mode : ''), headers: { 'X-Lumivara': '1' }, timeout: 15000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const body = Buffer.concat(chunks);
        if (res.statusCode === 404) return reject(new Error(OUTDATED)); // หน้าต่างเกมรุ่นเก่ายังไม่มี /capture
        if (res.statusCode !== 200) return reject(new Error('จับภาพไม่ได้: ' + body.toString().slice(0, 200)));
        resolve({ png: body, scale: Number(res.headers['x-scale']) || 1 });
      });
    });
    req.on('timeout', () => req.destroy(new Error('จับภาพนานเกินไป')));
    req.on('error', () => reject(new Error('จอนี้ไม่ได้เปิดอยู่')));
    req.end();
  });
}

// OCR ภาพ PNG → รายการคำ { text, left, top, width, height, conf } (พิกัดเป็นพิกเซลภาพ)
function ocrWords(png) {
  return new Promise((resolve, reject) => {
    const p = spawn(TESSERACT, ['stdin', 'stdout', '-l', 'eng', '--psm', '11', 'tsv'], { windowsHide: true });
    let out = '', err = '';
    p.stdout.on('data', (c) => { out += c; });
    p.stderr.on('data', (c) => { err += c; });
    p.on('error', () => reject(new Error('ไม่พบ Tesseract — ติดตั้งที่ C:\\Program Files\\Tesseract-OCR')));
    p.on('close', (code) => {
      if (code !== 0) return reject(new Error('Tesseract ผิดพลาด: ' + err.trim().slice(0, 200)));
      const words = [];
      for (const line of out.split(/\r?\n/).slice(1)) {
        const c = line.split('\t');
        if (c.length < 12 || !c[11].trim() || Number(c[10]) < 0) continue;
        words.push({ text: c[11].trim(), left: +c[6], top: +c[7], width: +c[8], height: +c[9], conf: +c[10] });
      }
      resolve(words);
    });
    p.stdin.end(png);
  });
}

// หาวลี (เช่น "Battery saver screen") จากคำที่ OCR ได้: คำแรกตรง แล้วคำถัดไปต้องอยู่ทางขวาในแถวเดียวกัน
// เทียบแบบไม่สนตัวพิมพ์/เครื่องหมาย และยอมให้ OCR สะกดผิดได้ 1 ตัวอักษรต่อคำ (คำยาว ≥ 5)
function findPhrase(words, phrase) {
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const near = (a, b) => {
    if (a === b) return true;
    if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
    let i = 0, j = 0, edits = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++edits > 1) return false;
      if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
    }
    return edits + (a.length - i) + (b.length - j) <= 1;
  };
  const want = phrase.split(/\s+/).map(norm);
  for (const first of words) {
    if (!near(norm(first.text), want[0])) continue;
    const chain = [first];
    for (const w of want.slice(1)) {
      const prev = chain[chain.length - 1];
      const midY = prev.top + prev.height / 2;
      const next = words
        .filter((x) => x.left > prev.left && x.top < midY && x.top + x.height > midY && x.left - (prev.left + prev.width) < prev.height * 3 && near(norm(x.text), w))
        .sort((a, b) => a.left - b.left)[0];
      if (!next) break;
      chain.push(next);
    }
    if (chain.length === want.length) {
      const left = Math.min(...chain.map((x) => x.left)), top = Math.min(...chain.map((x) => x.top));
      const right = Math.max(...chain.map((x) => x.left + x.width)), bottom = Math.max(...chain.map((x) => x.top + x.height));
      return { text: chain.map((x) => x.text).join(' '), x: (left + right) / 2, y: (top + bottom) / 2, conf: Math.min(...chain.map((x) => x.conf)) };
    }
  }
  return null;
}

// OCR หน้าเกมของจอ n หาวลี — ลองแบบ "ตัวขาว" ก่อน (ปุ่มสีเข้ม) แล้วแบบภาพปกติ
// คืน { found: {text,x,y,conf} เป็น CSS px ของหน้าเกม | null, last: {png, words} สำหรับดีบัก }
// ลองแบบที่เจอครั้งล่าสุดก่อน — เกมเปลี่ยนปุ่มจากสีเข้ม (ต้องใช้ white) เป็นสีน้ำเงิน (ภาพปกติอ่านได้) แล้ว
let lastOcrMode = 'white';
// คืน { found: {text,x,y,conf} | null, tries: [{mode, png, words}] } — tries เก็บทุกแบบที่ลอง ไว้ทำไฟล์ดีบัก
async function ocrFind(n, phrase) {
  const tries = [];
  for (const mode of lastOcrMode === 'white' ? ['white', ''] : ['', 'white']) {
    const shot = await captureScreen(n, mode);
    const words = await ocrWords(shot.png);
    tries.push({ mode: mode || 'normal', png: shot.png, words });
    const hit = findPhrase(words, phrase);
    if (hit) {
      lastOcrMode = mode;
      return { found: { ...hit, x: hit.x / shot.scale, y: hit.y / shot.scale }, tries };
    }
  }
  return { found: null, tries };
}

// ไฟล์ดีบักเมื่อ OCR หาไม่เจอ: screenN-last.png = ภาพปกติ (ดูง่าย), screenN-last-white.png = ภาพกรองตัวขาว,
// screenN-last.txt = คำที่ OCR อ่านได้จากทั้งสองแบบ
function saveOcrDebug(n, tries, note) {
  fs.mkdirSync(OCR_DEBUG_DIR, { recursive: true });
  const base = path.join(OCR_DEBUG_DIR, `screen${n}-last`);
  let txt = note + '\n';
  for (const t of tries) {
    fs.writeFileSync(base + (t.mode === 'white' ? '-white' : '') + '.png', t.png);
    txt += `\n=== ${t.mode} (${t.words.length} words) ===\n` + t.words.map((w) => `${w.text}\t(${w.left},${w.top}) conf ${Math.round(w.conf)}`).join('\n') + '\n';
  }
  fs.writeFileSync(base + '.txt', txt, 'utf8');
  return path.relative(__dirname, base) + '.png';
}

const clickPoint = async (n, x, y) => {
  const r = await callInstance(n, 'POST', `/action/click?x=${x.toFixed(1)}&y=${y.toFixed(1)}`);
  if (!r || !r.ok) throw new Error('คลิกไม่สำเร็จ: ' + (r ? r.error : 'จอปิดไปแล้ว'));
};

// Automation "AFK": เข้าหน้าประหยัดพลังงานของเกม (ปุ่ม "Battery saver screen" ในหน้า Bot Settings ที่เปิดด้วย B)
// วิธีหลัก: ถามหน้าเกมหาปุ่ม HTML id="bot-battery-saver" → คลิกกึ่งกลาง (ไม่ต้องจับภาพ/OCR, ไม่ขึ้นกับขนาดหน้าต่างหรือสีปุ่ม)
//   ปุ่มซ่อนอยู่ (แผงปิด) → กด B แล้วรอให้ปุ่มขึ้น · ไม่กด B ถ้าแผงเปิดอยู่แล้ว เพราะ B จะปิดแผง
// สำรอง: ถ้าหน้าเกมไม่มีปุ่ม id นี้ (ผู้พัฒนาเปลี่ยน id) → ใช้ OCR หาข้อความแทน (วิธีเดิม)
const AFK_BUTTON_ID = 'bot-battery-saver';
const AFK_PHRASE = 'Battery saver screen';
async function runAfk(n) {
  const st = await callInstance(n, 'GET', '/state');
  if (!st) throw new Error('จอนี้ไม่ได้เปิดอยู่');
  if ((st.ver || 1) < CLIENT_VERSION) throw new Error(OUTDATED);
  const pressB = async () => {
    const r = await callInstance(n, 'POST', '/action/key?k=b');
    if (!r || !r.ok) throw new Error(r ? r.error : 'จอนี้ไม่ได้เปิดอยู่');
  };
  // ปุ่มต้องมีคำว่า battery ด้วย กันกรณี id เดิมถูกเอาไปใช้กับปุ่มอื่น
  const findButton = async () => {
    const el = await callInstance(n, 'GET', '/element?id=' + AFK_BUTTON_ID);
    return el && el.found && /battery/i.test(el.text) ? el : null;
  };

  // หน้าประหยัดพลังงานแสดงอยู่ไหม (section#battery-saver คลุมทั้งจอ)
  const inSaver = async () => {
    const el = await callInstance(n, 'GET', '/element?id=battery-saver');
    return !!(el && el.found && el.visible);
  };
  if (await inSaver()) return { method: 'button', already: true }; // อยู่หน้าประหยัดพลังงานแล้ว — กด B ตอนนี้ไม่มีผล

  let btn = await findButton();
  if (btn) {
    // คลิกแล้วต้องเห็นหน้าประหยัดพลังงานจริงภายใน 10 วิ ไม่งั้นลองใหม่อีก 1 รอบ
    // (ตอนเกมเพิ่งโหลด UI อาจยังไม่พร้อม คลิกแล้วไม่เข้า หรือเข้าแล้วถูกรีเซ็ตกลับ)
    for (let round = 1; round <= 2; round++) {
      let pressedB = false;
      btn = await findButton();
      if (!btn) break;
      if (!btn.visible) {
        await pressB();
        pressedB = true;
        for (let i = 0; i < 15 && !(btn && btn.visible); i++) { // รอแผงเปิด สูงสุด ~3 วินาที
          await sleep(200);
          btn = await findButton();
        }
        if (!btn || !btn.visible) {
          if (round === 2) throw new Error('กด B แล้วแต่ปุ่ม "Battery saver screen" ไม่ขึ้น (หน้าเกมอาจมีหน้าต่างอื่นบังอยู่)');
          continue;
        }
      }
      await clickPoint(n, btn.x, btn.y);
      for (let i = 0; i < 20; i++) {
        await sleep(500);
        if (await inSaver()) return { method: 'button', found: btn.text, x: Math.round(btn.x), y: Math.round(btn.y), pressedB, round };
      }
    }
    if (btn) throw new Error('คลิก "Battery saver screen" แล้ว แต่เกมไม่เข้าหน้าประหยัดพลังงาน (ลอง 2 รอบ)');
  }

  // --- สำรอง: OCR (หน้าเกมไม่มีปุ่ม id นี้แล้ว) ---
  let result = await ocrFind(n, AFK_PHRASE);
  let pressedB = false;
  for (let attempt = 1; attempt <= 3 && !result.found; attempt++) {
    if (attempt === 1) { await pressB(); pressedB = true; }
    await sleep(attempt === 1 ? 800 : 1000);
    result = await ocrFind(n, AFK_PHRASE);
  }
  if (result.found) {
    const { x, y, text, conf } = result.found;
    await clickPoint(n, x, y);
    return { method: 'ocr', found: text, conf, x: Math.round(x), y: Math.round(y), pressedB };
  }
  const file = saveOcrDebug(n, result.tries, `ไม่พบปุ่ม id="${AFK_BUTTON_ID}" ในหน้าเกม และ OCR หา "${AFK_PHRASE}" ไม่เจอ`);
  throw new Error(`ไม่พบ "${AFK_PHRASE}" บนหน้าเกม (ภาพล่าสุด: ${file})`);
}

// --- AFK อัตโนมัติ (จอใน CONFIG.autoAfk) ---
// ทุก 5 วิ ดู loads ของแต่ละจอ: เพิ่มขึ้น = เกมเพิ่งโหลดใหม่ (launcher เปิด/ปิด-เปิดใหม่, รีเฟรช, กู้คืนหลังแครช/ค้าง/เน็ตหลุด)
// → รอ AUTO_AFK_DELAY ให้ UI เกมพร้อม แล้วสั่ง AFK (ข้ามถ้าอยู่หน้าประหยัดพลังงานอยู่แล้ว)
// จอที่เปิดอยู่ก่อน launcher เริ่ม จะไม่ถูกแตะจนกว่าจะโหลดใหม่ครั้งถัดไป (ไม่รบกวนจอที่กำลังเล่นอยู่)
const AUTO_AFK_DELAY = 15000; // 8 วิ เร็วไป: ทดสอบแล้วคลิกได้แต่เกมยังไม่พร้อม ไม่เข้าหน้าประหยัดพลังงาน
const afkSeen = {};               // n → loads ล่าสุดที่เห็น
const afkDue = {};                // n → เวลาที่จะสั่ง AFK
const afkRunning = new Set();
const afkJustLaunched = new Set(); // จอที่ launcher เพิ่งเปิด — การโหลดครั้งแรกนับด้วย
const autoAfkLast = {};           // n → { at, ok, msg } ผลล่าสุด (แสดงในหน้าเว็บ)
let autoAfkTicking = false;
async function autoAfkTick() {
  if (autoAfkTicking) return;
  autoAfkTicking = true;
  try {
    for (const n of CONFIG.autoAfk) {
      if (!isActive(n) || afkRunning.has(n) || isPaused(n)) continue;
      const st = await callInstance(n, 'GET', '/state');
      if (!st || (st.ver || 1) < CLIENT_VERSION) { delete afkSeen[n]; delete afkDue[n]; continue; }
      const loads = st.loads || 0;
      if (afkSeen[n] === undefined && !afkJustLaunched.has(n)) { afkSeen[n] = loads; continue; }
      if (loads > (afkSeen[n] || 0)) {
        afkSeen[n] = loads;
        afkJustLaunched.delete(n);
        afkDue[n] = Date.now() + AUTO_AFK_DELAY;
      }
      if (afkDue[n] && Date.now() >= afkDue[n]) {
        delete afkDue[n];
        if (st.saver) continue;
        afkRunning.add(n);
        runAfk(n)
          .then(() => { autoAfkLast[n] = { at: Date.now(), ok: true, msg: 'เข้าหน้าประหยัดพลังงานแล้ว' }; })
          .catch((err) => { autoAfkLast[n] = { at: Date.now(), ok: false, msg: err.message }; console.error(`AFK อัตโนมัติ จอที่ ${n}:`, err.message); })
          .finally(() => afkRunning.delete(n));
      }
    }
  } finally {
    autoAfkTicking = false;
  }
}

// --- World Boss อัตโนมัติ (จอใน CONFIG.worldBoss) ---
// เกม: บอสเปิดทุก 3 ชม. ตีได้ 5 นาที ต้อง Lv.81+ · กด "🌀 เข้ามิติแตกร้าว" ในหน้าต่าง World Boss (ปุ่มอยู่ในเมนู ☰ ของเกม)
// จบรอบเกมส่งตัวละครกลับที่เดิมเอง · หน้าต่างเกมรายงาน wb (บอสเปิดอยู่) และ area ("breach" = อยู่ในมิติ) ใน /state
// ทุก 5 วิ: บอสเปิด + ยังไม่อยู่ในมิติ → runWorldBoss (ลองซ้ำได้ทุก WB_RETRY_MS จนเข้าได้หรือบอสจบ)
//          อยู่ในมิติ → ตายให้เกิดใหม่, เอาติ๊ก "จำกัดพื้นที่" ออก, บอทหยุดให้เริ่ม · ออกมาแล้ว → คืนค่าติ๊กเดิมและเริ่มบอทใหม่
const WB_AREA = 'breach';
const WB_RETRY_MS = 60000;
const WB_AFTER_MS = 10 * 60000; // หลังออกจากมิติ ไม่เข้าอีก 10 นาที (บอสเกิดทุก 3 ชม.)
const wbTried = {};        // n → เวลาที่ลองเข้าครั้งล่าสุด
const wbWasIn = {};        // n → เคยอยู่ในมิติ (ไว้คืนค่าบอทหลังเกมส่งกลับที่เดิม)
const wbRange = {};        // n → ค่าติ๊ก "จำกัดพื้นที่หาของ/มอนสเตอร์" ก่อนเข้ามิติ
// ponytail: เก็บในหน่วยความจำ — ถ้าปิด launcher ระหว่างบอส จะไม่คืนค่าให้ (ติ๊กกลับเองในแผง B)
const wbRunning = new Set();
const worldBossLast = {};  // n → { at, ok, msg } ผลล่าสุด (แนบใน /status)
// โควตารางวัลวันละ 3 ครั้ง (เกมนับเมื่อบอสตายและเรามีผลงานพอ · ขึ้นวันใหม่ตอนเที่ยงคืนเวลาไทย ไม่ใช่ 24 ชม. นับย้อน)
// ใช้ค่าจากเกมก่อน: #world-boss-quota ในหน้าต่าง World Boss ("ล่าวันนี้แล้ว X/3 ครั้ง" หรือ "Hunted today: X/3" ถ้าเกมแปลเป็นอังกฤษ)
// อ่านไม่ได้ → นับเองจากจำนวนครั้งที่เข้ามิติสำเร็จ (อยู่ในหน่วยความจำ launcher)
// ใช้แสดงผลเท่านั้น ไม่มีผลกับการเข้าบอส — เข้าทุกรอบ (ผู้ใช้สั่ง 2026-12-27)
const WB_LIMIT = 3;
const thaiDay = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const worldBossQuota = {}; // n → { day, used, limit, src: 'game' | 'launcher' } (แนบใน /status)
const quotaOf = (n) => (worldBossQuota[n] && worldBossQuota[n].day === thaiDay() ? worldBossQuota[n] : { day: thaiDay(), used: 0, limit: WB_LIMIT, src: 'launcher' });
// ออกจากดันเพื่อเข้า World Boss ได้ไหม (ห้ามยิง API เกม จึงใช้นาฬิกา): บอสเกิดทุก 3 ชม. ตรงเวลาไทย (+~50 วิ), ปิดรับเข้า ~+350 วิ (วัดจาก /api/world-boss รอบ 21:00)
// ธง wb ของเกมช้าได้ ~60 วิหลังเกิด และค้าง ~65 วิหลังจบ จึงใช้ธงอย่างเดียวไม่ได้ · need = วินาทีที่ต้องการเผื่อ (เช่น เปิดหีบให้เสร็จก่อน)
// ponytail: ตาราง 3 ชม. ฝังไว้ ถ้าเกมเปลี่ยนตารางต้องแก้ที่นี่
const WB_ENTRY_S = 290; // = ปิดรับ 350 − เผื่อ 60 วิให้ออกจากดัน + runWorldBoss
const wbSinceS = (now = Date.now()) => ((now + 7 * 3600e3) % (3 * 3600e3)) / 1000;
const wbCanEnter = (n, st, need = 0, now = Date.now()) => !!st.wb && CONFIG.worldBoss.includes(n) && !isPaused(n) && wbSinceS(now) + need < WB_ENTRY_S;

const elementOf = (n, id) => callInstance(n, 'GET', '/element?id=' + id);
async function waitElement(n, id, ok, ms = 3000) {
  for (let t = 0; t < ms; t += 250) {
    const e = await elementOf(n, id);
    if (e && e.found && ok(e)) return e;
    await sleep(250);
  }
  return null;
}
async function screenAction(n, action) {
  const r = await callInstance(n, 'POST', '/action/' + action);
  if (!r || !r.ok) throw new Error(r ? r.error : 'จอนี้ไม่ได้เปิดอยู่');
}

// ปิดหน้าต่างเกม id ด้วย Escape เฉพาะตอนที่ยังเปิดอยู่ — ไม่มีหน้าต่างเปิด Escape ของเกมจะเปิดหน้า Settings แทน
// (เช่น กด "เข้าดัน" แล้วเกมปิดหน้าต่างดันเองทันที) · ห้ามส่ง Escape ตรง ๆ ที่อื่น
async function escWindow(n, id) {
  const w = await elementOf(n, id);
  if (w && w.visible) await screenAction(n, 'key?k=Escape');
}

// แผง Bot Settings (กด B) — เปิดให้ถ้ายังปิด ทำ fn แล้วปิดแผงเสมอ (B สลับเปิด/ปิด จึงกดเฉพาะตอนสถานะไม่ตรง)
async function withBotPanel(n, fn) {
  const b = await elementOf(n, 'bot-run');
  if (!b || !b.found) throw new Error('ไม่เจอแผง Bot Settings (#bot-run)');
  const opened = !b.visible;
  if (opened) {
    await screenAction(n, 'key?k=b');
    if (!await waitElement(n, 'bot-run', (e) => e.visible)) throw new Error('กด B แล้วแต่แผง Bot Settings ไม่ขึ้น');
  }
  try { return await fn(); } finally {
    // ปิดแผงทุกครั้งหลังตั้งบอทเสร็จ แม้แผงเปิดค้างอยู่ก่อนแล้ว (ผู้ใช้ขอ 2026-12-19: เปิดแล้วอย่าลืมปิด) · B สลับ จึงกดเฉพาะตอนยังเปิดอยู่
    await closeBotPanel(n).catch(() => {});
  }
}
// ปิดแผง Bot Settings ถ้ายังเปิดอยู่ แล้วรอให้ปิดจริง (B สลับ จึงกดเฉพาะตอนเปิด · ไม่ปิดด้วย B → ลอง Escape)
async function closeBotPanel(n) {
  for (const k of ['b', 'Escape']) {
    const w = await elementOf(n, 'bot-window');
    if (!w || !w.visible) return;
    await screenAction(n, 'key?k=' + k);
    if (await waitElement(n, 'bot-window', (e) => !e.visible, 2000)) return;
  }
}
// ออกจากหน้าประหยัดพลังงาน · แผง Bot Settings ที่ AFK เปิดไว้ยังค้างอยู่ใต้หน้านั้น จึงปิดให้ด้วย
async function leaveSaver(n) {
  await screenAction(n, 'saverExit');
  if (!await waitElement(n, 'battery-saver', (e) => !e.visible)) throw new Error('ออกจากหน้าประหยัดพลังงานไม่ได้');
  await closeBotPanel(n).catch(() => {});
}
const saysStart = (e) => /start|เริ่ม/i.test(e.text); // #bot-run สลับ Start/Stop · เกมอาจแปลเป็นไทย

// ตั้งบอทในแผง Bot Settings แล้วให้ Auto Play ทำงาน
// range: true/false = ติ๊ก/เอาติ๊กออก "จำกัดพื้นที่หาของ/มอนสเตอร์" (#bot-range-enabled, ในมิติบอสต้องปิด ไม่งั้นบอทหาแค่รัศมี 500 px)
//        undefined = ไม่แตะ · คืนค่าติ๊กเดิม (ไว้คืนหลังจบบอส) · รัศมี (#bot-range-radius) ไม่แตะ จึงยังเป็นค่าเดิม
// restart: หยุดแล้วเริ่มใหม่ ให้จุดตั้งต้นบอทเป็นตำแหน่งปัจจุบัน (ใช้หลังเกมส่งกลับที่เดิม)
async function botSetup(n, { range, restart = false } = {}) {
  return withBotPanel(n, async () => {
    let was;
    if (range !== undefined) {
      const c = await elementOf(n, 'bot-range-enabled&scroll=1');
      if (!c || !c.found) throw new Error('ไม่เจอช่อง "จำกัดพื้นที่หาของ/มอนสเตอร์" (#bot-range-enabled)');
      was = c.checked;
      if (c.checked !== range) {
        await clickPoint(n, c.x, c.y);
        if (!await waitElement(n, 'bot-range-enabled', (e) => e.checked === range, 2000)) throw new Error('เปลี่ยนช่อง "จำกัดพื้นที่หาของ/มอนสเตอร์" ไม่ได้');
      }
    }
    let r = await elementOf(n, 'bot-run&scroll=1');
    if (restart && !saysStart(r)) {
      await clickPoint(n, r.x, r.y);
      r = await waitElement(n, 'bot-run&scroll=1', saysStart, 3000);
      if (!r) throw new Error('กดหยุด Auto Play แล้วแต่บอทไม่หยุด');
    }
    if (saysStart(r)) {
      await clickPoint(n, r.x, r.y);
      if (!await waitElement(n, 'bot-run', (e) => !saysStart(e), 3000)) throw new Error('กดเริ่ม Auto Play แล้วแต่บอทไม่ทำงาน');
    }
    return was;
  });
}

async function runWorldBoss(n) {
  const st = await callInstance(n, 'GET', '/state');
  if (!st) throw new Error('จอนี้ไม่ได้เปิดอยู่');
  if (st.saver) { // หน้าประหยัดพลังงานบังทั้งจอ — ต้องเลื่อนปุ่มออกก่อน
    await leaveSaver(n);
  }
  // ปุ่ม #world-boss-button สลับเปิด/ปิดหน้าต่าง จึงกดเฉพาะตอนหน้าต่างยังปิด · ปกติปุ่มซ่อนอยู่ในเมนู ☰ (#menu-more-button)
  const win = await elementOf(n, 'world-boss-window');
  if (!win || !win.found) throw new Error('หน้าเกมไม่มีหน้าต่าง World Boss');
  if (!win.visible) {
    let b = await elementOf(n, 'world-boss-button');
    if (!b || !b.visible) {
      const m = await elementOf(n, 'menu-more-button');
      if (!m || !m.visible) throw new Error('ไม่เจอปุ่มเมนู (สามขีด) ของเกม');
      await clickPoint(n, m.x, m.y);
      b = await waitElement(n, 'world-boss-button', (e) => e.visible);
      if (!b) throw new Error('เปิดเมนูแล้วไม่เจอปุ่ม World Boss');
    }
    await clickPoint(n, b.x, b.y);
  }
  const go = await waitElement(n, 'wbw-enter', (e) => e.visible && !e.disabled, 6000);
  if (!go) {
    await escWindow(n, 'world-boss-window').catch(() => {}); // ปิดหน้าต่างที่เราเปิด ไม่ให้ค้างบนจอ
    throw new Error('ไม่เจอปุ่ม "เข้ามิติแตกร้าว" (บอสอาจจบแล้ว หรือเลเวลไม่ถึง 81)');
  }
  if (isPaused(n)) { await escWindow(n, 'world-boss-window'); return 'หยุด auto อยู่ — ไม่เข้า World Boss'; } // กดหยุดระหว่างเปิดหน้าต่าง
  await clickPoint(n, go.x, go.y);
  for (let i = 0; i < 12; i++) { // area ในจอเกมอัปเดตทุก 5 วิ
    await sleep(1000);
    const s = await callInstance(n, 'GET', '/state');
    if (s && s.area === WB_AREA) {
      wbWasIn[n] = true;
      // จำนวนครั้งวันนี้ (แสดงผลเท่านั้น): อ่านหลังเข้าแล้ว เพราะตอนเพิ่งเปิดหน้าต่าง เกมโชว์เลขเก่าจากครั้งก่อนจนกว่าจะโหลดเสร็จ
      const m = (((await elementOf(n, 'world-boss-quota')) || {}).text || '').match(/(\d+)\s*\/\s*(\d+)/), qq = quotaOf(n);
      worldBossQuota[n] = m ? { day: thaiDay(), used: Number(m[1]), limit: Number(m[2]), src: 'game' }
        : { ...qq, used: Math.min(qq.used + 1, qq.limit) }; // เกมไม่บอก → นับเอง
      await escWindow(n, 'world-boss-window'); // ปิดหน้าต่าง World Boss ที่ค้างอยู่ (ตั้งบอทต่อใน worldBossTick)
      return 'เข้ามิติ World Boss แล้ว';
    }
  }
  throw new Error('กดเข้ามิติแล้ว แต่ยังไม่ย้ายไปแผนที่บอส');
}

let wbTicking = false;
async function worldBossTick() {
  if (wbTicking) return;
  wbTicking = true;
  try {
    for (const n of CONFIG.worldBoss) {
      if (!isActive(n) || wbRunning.has(n) || isPaused(n)) continue;
      const st = await callInstance(n, 'GET', '/state');
      if (!st || (st.ver || 1) < CLIENT_VERSION || isDgArea(st.area)) continue; // ในดันเจี้ยนเข้ามิติบอสไม่ได้
      const inside = st.area === WB_AREA;
      let job = null;
      if (inside) wbWasIn[n] = true;
      if (st.wb && !inside && !wbWasIn[n] && Date.now() - (wbTried[n] || 0) >= WB_RETRY_MS) {
        wbTried[n] = Date.now();
        job = () => runWorldBoss(n);
      } else if (inside) {
        // ในมิติ: ตาย → เกิดใหม่ (ในมิติ เกิดที่เกาะทางเข้า ฟรี) · ยังไม่ได้ปิดจำกัดพื้นที่ → ปิด · บอทหยุด → เริ่ม
        job = async () => {
          const dead = await elementOf(n, 'revive-here-button');
          if (dead && dead.visible) {
            await clickPoint(n, dead.x, dead.y);
            await sleep(2000);
            await botSetup(n);
            return 'ตายในมิติ — เกิดใหม่และเปิด Auto Play แล้ว';
          }
          if (wbRange[n] === undefined) {
            wbRange[n] = await botSetup(n, { range: false });
            return 'ในมิติ World Boss: เอาติ๊ก "จำกัดพื้นที่" ออกและเปิด Auto Play แล้ว';
          }
          if (st.bot === 'stopped') { await botSetup(n); return 'เปิด Auto Play ในมิติ World Boss'; }
          return null;
        };
      } else if (wbWasIn[n]) {
        // เกมส่งกลับที่เดิมแล้ว: คืนค่าจำกัดพื้นที่ แล้วเริ่มบอทใหม่ให้จุดตั้งต้นเป็นตำแหน่งนี้
        job = async () => {
          await botSetup(n, { range: wbRange[n], restart: true });
          delete wbWasIn[n]; delete wbRange[n];
          // เครื่องหมายบอสบนปุ่มเกม (wb) หายช้าได้ถึง ~65 วิ หลังจบรอบ — กันไม่ให้พยายามเข้ารอบเดิมซ้ำ (ทดสอบ 18:06 เจอแล้ว)
          wbTried[n] = Date.now() + WB_AFTER_MS;
          return 'จบ World Boss — คืนค่า "จำกัดพื้นที่" และเริ่ม Auto Play ใหม่ที่จุดเดิมแล้ว';
        };
      }
      if (!job) continue;
      wbRunning.add(n);
      job()
        .then((msg) => { if (msg) worldBossLast[n] = { at: Date.now(), ok: true, msg }; })
        .catch((err) => { worldBossLast[n] = { at: Date.now(), ok: false, msg: err.message }; console.error(`World Boss จอที่ ${n}:`, err.message); })
        .finally(() => wbRunning.delete(n));
    }
  } finally {
    wbTicking = false;
  }
}

// --- จุดฟาร์ม (CONFIG.farm) ---
// ไปแผนที่: เปิด World Map ของเกม (กด M) → ซูมออกสุดให้เห็นทุกแผนที่ → คลิกแผนที่ → "Travel" (#world-travel)
//   เกมเดินผ่านประตูหลายแผนที่ให้เอง (ระหว่างนั้นเกมปิด Auto Play)
// ไปจุด: action walkTo คลิกบนมินิแมป ("คลิกเพื่อเดิน" ของเกม) ซ้ำจนพิกัดใต้มินิแมปห่างจุดไม่เกิน 1 ช่อง
// แล้วติ๊ก "จำกัดพื้นที่หาของ/มอนสเตอร์" และหยุด-เริ่ม Auto Play ใหม่ — เกมใช้ตำแหน่งตอนกดเริ่มเป็นจุดกลาง (รัศมีในแผง B ไม่แตะ)
// ไม่ติ๊ก บอทเดินทั่วแผนที่แล้วโดนดึงกลับทุกนาที · World Boss เก็บค่าติ๊กนี้ไว้และคืนให้หลังจบบอส
// auto (ติ๊ก "กลับจุดฟาร์มเอง"): ทุก 5 วิ ถ้าตาย (กดเกิดที่เมือง แล้วเดินกลับ), อยู่ผิดแผนที่ขณะบอทไม่ทำงาน
//   (บอททำงานในแผนที่อื่น = เกมพาไปซื้อของในเมืองเอง ปล่อยไว้), ห่างจุดเกิน FARM_DRIFT ช่อง หรือเกมโหลดใหม่แล้วบอทหยุด
//   ช่วง World Boss ปล่อยให้ระบบ World Boss ทำ — จบบอสแล้วถ้าไม่ได้อยู่ที่จุด จะเดินกลับมาเอง
const FARM_DRIFT = 25;          // ช่อง (รัศมีจำกัดพื้นที่ปกติของเกม 500 px ≈ 16 ช่อง)
const FARM_RETRY_MS = 60000;
const farmRunning = new Set();
// สั่งหยุดงานที่กำลังเดินไปจุดฟาร์มอยู่ (กดหยุด auto / เอาติ๊กกลับเองออก / ลบจุด) — runFarm เช็กทุกจังหวะ
const farmStop = new Set();
const stopFarm = (n) => { if (farmRunning.has(n)) farmStop.add(n); };
const farmTried = {}, farmLoads = {}, farmReload = new Set();
const farmLast = {};            // n → { at, ok, msg } ผลล่าสุด (แนบใน /status)
// รายการแผนที่ทั้งหมดที่ไปได้จาก World Map ของเกม [{id, name, sub, w, h}] — ขอจากหน้าต่างเกมที่เปิดอยู่ (GET /maps, client v18)
// แล้วจำไว้ในหน่วยความจำ (ข้อมูลมาจากเกมเอง แผนที่ใหม่/ขนาดใหม่ตามเกมอัตโนมัติ · ต้องรีสตาร์ต launcher ถึงจะอ่านใหม่)
let mapsCache = null;
async function getMaps(prefer) {
  if (mapsCache) return mapsCache;
  for (const n of [prefer, ...screenOrder()].filter((x, k, a) => x && a.indexOf(x) === k)) {
    const r = await callInstance(n, 'GET', '/maps');
    if (r && r.ok && Array.isArray(r.maps) && r.maps.length) return (mapsCache = r.maps);
  }
  return null;
}
const mapName = (id) => ((mapsCache || []).find((m) => m.id === id) || { name: id }).name;
const coordsOf = async (n) => {
  const c = await elementOf(n, 'minimap-coords');
  const m = c && c.found && c.text.match(/(\d+)\s*,\s*(\d+)/);
  if (!m) throw new Error('อ่านพิกัดใต้มินิแมปไม่ได้ (มินิแมปถูกซ่อน?)');
  return [Number(m[1]), Number(m[2])];
};

async function openTravel(n, area) {
  const win = await elementOf(n, 'world-window');
  if (!win || !win.found) throw new Error('หน้าเกมไม่มีหน้าต่าง World Map');
  if (!win.visible) { // M = ปุ่มลัด World Map ของเกม (สลับเปิด/ปิด จึงกดเฉพาะตอนปิดอยู่)
    await screenAction(n, 'key?k=m');
    if (!await waitElement(n, 'world-window', (e) => e.visible)) throw new Error('กด M แล้วหน้าต่าง World Map ไม่ขึ้น');
  }
  for (let i = 0; i < 6; i++) { // แผนที่ไกล ๆ อยู่นอกกรอบตอนซูมเข้า — ซูมออกจนปุ่มกดไม่ได้
    const z = await elementOf(n, 'wm-zoom-out');
    if (!z || !z.visible || z.disabled) break;
    await clickPoint(n, z.x, z.y);
    await sleep(450);
  }
  const node = await waitElement(n, 'area-' + area, (e) => e.visible);
  if (!node) throw new Error('ไม่เจอ ' + mapName(area) + ' ในหน้าต่าง World Map');
  await clickPoint(n, node.x, node.y);
  const go = await waitElement(n, 'world-travel', (e) => e.visible && !e.disabled);
  if (!go) { await escWindow(n, 'world-window'); throw new Error('ไม่เจอปุ่มเดินทางในหน้าต่าง World Map'); }
  await clickPoint(n, go.x, go.y);
  await sleep(1000);
  const still = await elementOf(n, 'world-window');
  if (still && still.visible) { // เกมเดินทางได้จะปิดหน้าต่างเอง
    await escWindow(n, 'world-window');
    throw new Error('เกมไม่ยอมเดินทางไป ' + mapName(area));
  }
}

// หยุดกลางทาง: คลิกมินิแมปตรงที่ยืนอยู่ ให้เส้นทางเดินเดิมของเกมถูกแทนที่ (ไม่งั้นตัวละครเดินต่อเอง) · ไม่แตะบอท
async function haltFarm(n) {
  const st = await callInstance(n, 'GET', '/state');
  const m = st && ((await getMaps(n)) || []).find((x) => x.id === st.area);
  if (m) {
    const [x, y] = await coordsOf(n);
    await screenAction(n, `walkTo?x=${x}&y=${y}&w=${m.w}&h=${m.h}`);
  }
  return 'หยุดเดินไปจุดฟาร์มแล้ว (สั่งหยุด)';
}

async function runFarm(n) {
  const spot = CONFIG.farm[n];
  if (!spot) throw new Error('ยังไม่ได้ตั้งจุดฟาร์ม');
  const info = ((await getMaps(n)) || []).find((m) => m.id === spot.area);
  if (!info) throw new Error('ไม่รู้จักแผนที่ ' + spot.area + ' (เปิดจอที่ใช้โค้ดล่าสุดอย่างน้อย 1 จอ)');
  const where = info.name + (hasXY(spot) ? ' ' + spot.x + ',' + spot.y : '');
  let st = await callInstance(n, 'GET', '/state');
  if (!st) throw new Error('จอนี้ไม่ได้เปิดอยู่');
  if ((st.ver || 1) < CLIENT_VERSION) throw new Error(OUTDATED);
  if (st.area === WB_AREA) throw new Error('อยู่ในมิติ World Boss — รอจบรอบก่อน');
  if (st.saver) {
    await leaveSaver(n);
  }
  const dead = await elementOf(n, 'revive-button'); // ตาย → เกิดที่เมือง (ฟรี) แล้วเดินกลับ
  if (dead && dead.visible) { await clickPoint(n, dead.x, dead.y); await sleep(3000); }
  // 1) ย้ายแผนที่ (area ใน /state อัปเดตทุก 5 วิ) — ตัวละครไม่ขยับ 20 วิ → สั่งเดินทางใหม่
  const t0 = Date.now();
  let seen = null, still = 0;
  while ((st = await callInstance(n, 'GET', '/state')) && st.area !== spot.area) {
    if (farmStop.has(n)) return haltFarm(n);
    if (Date.now() - t0 > 10 * 60e3) throw new Error('เดินทางไป ' + mapName(spot.area) + ' ไม่ถึงใน 10 นาที');
    const key = st.area + ':' + st.pos;
    still = key === seen ? still + 1 : 0;
    // สั่งซ้ำระหว่างทาง (เช่นรอโหลดแผนที่) ปุ่มเดินทางอาจกดไม่ได้ — ไม่ถือว่าพัง รอต่อจนครบ 10 นาที
    if (!seen) await openTravel(n, spot.area);
    else if (still >= 4) { await openTravel(n, spot.area).catch(() => {}); still = 0; }
    seen = key;
    await sleep(5000);
  }
  if (!st) throw new Error('จอปิดไปแล้ว');
  // ไม่ได้เลือกจุด → เริ่ม Auto Play ตรงที่เข้าแผนที่มาเลย (ไม่แตะ "จำกัดพื้นที่" ของผู้ใช้)
  if (farmStop.has(n)) return haltFarm(n);
  if (!hasXY(spot)) {
    await botSetup(n, { restart: true });
    return 'ถึง ' + where + ' แล้ว เริ่ม Auto Play ตรงที่เข้ามา';
  }
  // 2) เดินไปจุด — ตัวละครยังไม่ขยับ (เพิ่งคลิก/ติด/จุดอยู่นอกกรอบมินิแมป) → คลิกซ้ำ
  const t1 = Date.now();
  let prev = null;
  for (;;) {
    if (farmStop.has(n)) return haltFarm(n);
    const at = await coordsOf(n);
    if (Math.abs(at[0] - spot.x) <= 1 && Math.abs(at[1] - spot.y) <= 1) break;
    if (Date.now() - t1 > 3 * 60e3) throw new Error('เดินไปจุด ' + spot.x + ',' + spot.y + ' ไม่ถึงใน 3 นาที (จุดนี้อาจเดินไปไม่ได้)');
    if (!prev || prev.join() === at.join()) await screenAction(n, `walkTo?x=${spot.x}&y=${spot.y}&w=${info.w}&h=${info.h}`);
    prev = at;
    await sleep(2000);
  }
  await botSetup(n, { range: true, restart: true });
  return 'อยู่ที่ ' + where + ' และเริ่ม Auto Play แล้ว (จำกัดพื้นที่รอบจุดนี้)';
}

function startFarm(n, why) {
  farmRunning.add(n);
  farmLast[n] = { at: Date.now(), ok: true, msg: 'กำลังไปจุดฟาร์ม (' + why + ')…' };
  runFarm(n)
    .then((msg) => { farmLast[n] = { at: Date.now(), ok: true, msg }; farmReload.delete(n); })
    .catch((err) => { farmLast[n] = { at: Date.now(), ok: false, msg: err.message }; console.error(`จุดฟาร์มจอที่ ${n}:`, err.message); })
    .finally(() => { farmRunning.delete(n); farmStop.delete(n); });
}

let farmTicking = false;
async function farmTick() {
  if (farmTicking) return;
  farmTicking = true;
  try {
    for (const [k, spot] of Object.entries(CONFIG.farm)) {
      const n = Number(k);
      if (!spot.auto || !isActive(n) || isPaused(n) || farmRunning.has(n) || wbRunning.has(n) || wbWasIn[n] || dgRuns[n]) continue;
      const st = await callInstance(n, 'GET', '/state');
      if (!st || (st.ver || 1) < CLIENT_VERSION) continue;
      if (st.loads !== farmLoads[n]) { if (n in farmLoads) farmReload.add(n); farmLoads[n] = st.loads; } // เห็นครั้งแรก = แค่จำไว้
      if (!st.area || !st.pos || st.area === WB_AREA || isDgArea(st.area) || st.saver) continue;
      // อยู่นอกแผนที่ปกติบน World Map (กิจกรรม เช่น banner, ดัน, บอส) → ไม่ดึงกลับ
      if (!((await getMaps(n)) || []).some((m) => m.id === st.area)) continue;
      if (st.wb && CONFIG.worldBoss.includes(n)) continue; // บอสโลกเปิด → ให้ระบบ World Boss ก่อน
      const here = st.area === spot.area, far = here && hasXY(spot) && Math.hypot(st.pos[0] - spot.x, st.pos[1] - spot.y) > FARM_DRIFT;
      if (here && !far && st.bot === 'running') farmReload.delete(n);
      const why = st.dead ? 'ตาย' : !here && st.bot !== 'running' ? 'อยู่แผนที่อื่น' : far ? 'ออกห่างจากจุด'
        : farmReload.has(n) && st.bot === 'stopped' ? 'เกมโหลดใหม่' : null;
      if (!why || Date.now() - (farmTried[n] || 0) < FARM_RETRY_MS) continue;
      if (isPaused(n) || !(CONFIG.farm[n] || {}).auto) continue; // ผู้ใช้กดหยุดระหว่างที่รออ่านสถานะด้านบน
      farmTried[n] = Date.now();
      startFarm(n, why);
    }
  } finally {
    farmTicking = false;
  }
}

// --- ดันเจี้ยนอัตโนมัติ (CONFIG.dungeon, launcher 1.8.0, client v19) ---
// ลงผ่านหน้าต่าง Dungeons ของเกม (ใช้ Dungeon Ticket 1 ใบ/รอบ, ลงได้ดันละ 10 รอบ/วัน รีเซ็ตเที่ยงคืน):
//   เปิดหน้าต่าง → แท็บดัน → แท็บเลือกระดับ → กลุ่มง่าย/ปกติ → แผนที่ (ระดับ) → ตั๋วหมดกดซื้อ (5,000 Silver) → เข้า
// ข้างใน: เอาติ๊ก "จำกัดพื้นที่" ออกแล้วเปิด Auto Play (บอทของเกมเดินไปห้องถัดไปเองจนถึงห้องบอส)
//   หีบ (ห้องสมบัติ/หีบบอส) บอทไม่เปิดให้ → หยุดบอท คลิกที่หีบบนฉาก (ไกล = เกมเดินไปหา) → "เปิดหีบ" → ยืนนิ่งจนเปิด → เปิดบอทต่อ
//   เปิดหีบบอสแล้ว → กด 🚪 สองครั้ง (กดยืนยัน) ออก · หมดเวลา/ตายหมดปาร์ตี้ เกมส่งออกเอง · เกมพากลับที่เดิมเสมอ
//   ตายในดัน 10 วิ → กด "เกิดจุดเดิม" ถ้ากดได้ (เสีย Silver ตามเกม)
// ออกแล้ว: คืนค่าติ๊กจำกัดพื้นที่และหยุด-เริ่ม Auto Play ใหม่ตรงที่กลับมา (จุดฟาร์มอัตโนมัติจะพากลับจุดเองถ้าตั้งไว้)
// mode count = ลงดัน kind ซ้ำ count รอบ · daily = ลงทุกดันใน DG_KINDS ดันละ 1 รอบ · tiers = แผนที่ที่เลือกต่อดัน (ว่าง = ระดับที่เกมเลือกให้)
// time "HH:MM" (เวลาไทย) = เริ่มเองวันละครั้ง (ran = วันที่เริ่มไปแล้ว) · World Boss มาก่อน: รอจนจบถ้าจอนี้ตั้งเข้า World Boss
const dgRuns = {};      // n → { total, done, cur, stop } งานที่กำลังทำ
const dgLast = {};      // n → { at, ok, msg } ผลล่าสุด (แนบใน /status)
const dgRange = {};     // n → ค่าติ๊กจำกัดพื้นที่ก่อนลงดัน (คืนหลังออก) — หน่วยความจำเท่านั้น
let dgCache = null;     // รายการดัน/ระดับจากเกม (GET /dungeons ของจอ, client v19)
async function getDungeons(prefer) {
  if (dgCache) return dgCache;
  for (const n of [prefer, ...screenOrder()].filter((x, k, a) => x && a.indexOf(x) === k)) {
    const r = await callInstance(n, 'GET', '/dungeons');
    if (r && r.ok && Array.isArray(r.tiers) && r.tiers.length) {
      return (dgCache = { kinds: r.kinds.filter((k) => DG_KINDS.includes(k.id)), tiers: r.tiers });
    }
  }
  return null;
}
const dgSay = (n, ok, msg) => { dgLast[n] = { at: Date.now(), ok, msg }; if (!ok) console.error(`ดันเจี้ยนจอที่ ${n}:`, msg); };
// GET /state หมดเวลา 0.8 วิได้ตอนเกมทำงานหนัก (ทดสอบ 20:43 ในดันจริง: ครั้งเดียวทำงานทั้งงานหยุด) — ลองซ้ำก่อนถือว่าจอปิด
const stateOf = async (n) => {
  for (let i = 0; i < 4; i++) { const st = await callInstance(n, 'GET', '/state'); if (st) return st; await sleep(1500); }
  throw new Error('จอนี้ไม่ได้เปิดอยู่');
};
const wbFirst = (n, st) => wbRunning.has(n) || wbWasIn[n] || (st.wb && CONFIG.worldBoss.includes(n));

async function openDungeonWindow(n) {
  const win = await elementOf(n, 'dungeon-window');
  if (!win || !win.found) throw new Error('หน้าเกมไม่มีหน้าต่าง Dungeons');
  if (win.visible) return;
  let b = await elementOf(n, 'dungeon-toggle'); // ปุ่มบนแถบเครื่องมือ (สลับเปิด/ปิด) — แถบแคบอาจอยู่ในเมนู ☰
  if (!b || !b.visible) {
    const m = await elementOf(n, 'menu-more-button');
    if (!m || !m.visible) throw new Error('ไม่เจอปุ่มดันเจี้ยนและปุ่มเมนู (สามขีด) ของเกม');
    await clickPoint(n, m.x, m.y);
    b = await waitElement(n, 'dungeon-toggle', (e) => e.visible);
    if (!b) throw new Error('เปิดเมนูแล้วไม่เจอปุ่มดันเจี้ยน');
  }
  await clickPoint(n, b.x, b.y);
  if (!await waitElement(n, 'dungeon-window', (e) => e.visible)) throw new Error('กดปุ่มดันเจี้ยนแล้วหน้าต่างไม่ขึ้น');
}

async function enterDungeon(n, kind, src) {
  const fail = async (msg, fatal = false) => { await escWindow(n, 'dungeon-window').catch(() => {}); throw Object.assign(new Error(msg), { fatal }); }; // fatal = ลองซ้ำไม่หาย
  await openDungeonWindow(n);
  const tab = await waitElement(n, 'dkind-' + kind + '&scroll=1', (e) => e.visible);
  if (!tab) await fail('ไม่เจอดัน ' + kind + ' ในหน้าต่าง Dungeons');
  await clickPoint(n, tab.x, tab.y);
  await sleep(400);
  if (src) {
    const band = ((await getDungeons(n)) || { tiers: [] }).tiers.find((t) => t.maps.some((m) => m.id === src));
    if (!band) await fail('ไม่รู้จักระดับ ' + src, true);
    const t = await elementOf(n, 'dtab-tier');
    if (t && t.visible) { await clickPoint(n, t.x, t.y); await sleep(300); }
    const g = await elementOf(n, 'dgroup-' + band.group);
    if (g && g.visible) { await clickPoint(n, g.x, g.y); await sleep(300); }
    const s = await waitElement(n, 'dsrc-' + src + '&scroll=1', (e) => e.visible);
    if (!s) await fail('ไม่เจอระดับที่เลือกในหน้าต่างดัน');
    await clickPoint(n, s.x, s.y);
    await sleep(400);
  }
  // ตั๋วหมด → เกมซ่อนปุ่มเข้าและแสดงปุ่มซื้อ
  const buy = await elementOf(n, 'dungeon-buy');
  if (buy && buy.visible) {
    if (buy.disabled) await fail('Dungeon Ticket หมด และ Silver ไม่พอซื้อ', true);
    await clickPoint(n, buy.x, buy.y);
    if (!await waitElement(n, 'dungeon-enter', (e) => e.visible, 10000)) await fail('กดซื้อ Dungeon Ticket แล้วแต่ยังไม่ได้ตั๋ว');
  }
  const go = await waitElement(n, 'dungeon-enter', (e) => e.visible, 3000);
  if (!go) await fail('ไม่เจอปุ่มเข้าดัน');
  if (go.disabled) {
    const note = await elementOf(n, 'dungeon-note');
    const why = (note && note.visible && note.text) || 'เกมไม่ให้เข้าดันนี้ตอนนี้ (' + go.text + ')';
    await fail(why, DG_NOTE_FATAL.test(why));
  }
  await clickPoint(n, go.x, go.y);
  for (let i = 0; i < 15; i++) {
    await sleep(1000);
    if (isDgArea((await stateOf(n)).area)) return;
  }
  await fail('กดเข้าดันแล้ว แต่ยังไม่ได้ย้ายเข้าไป');
}

// เข้าดัน ลองได้ DG_TRIES ครั้ง · ไม่ลองซ้ำถ้าเหตุคือตั๋ว/Silver/โควตาครบ · ก่อนลองใหม่เช็กว่าเข้าไปแล้วจริงไหม (ลองซ้ำตอนที่เข้าไปแล้ว = เสียตั๋วซ้ำ)
async function enterWithRetry(n, kind, src, say) {
  let last;
  for (let t = 1; t <= DG_TRIES; t++) {
    if (t > 1) {
      say(t, last.message);
      await sleep(DG_RETRY_MS);
      const st = await stateOf(n);
      if (isDgArea(st.area)) return;
      if (dgUsed(st.dgDay, kind) >= DG_LIMIT) throw Object.assign(new Error('ลงดันนี้ครบ ' + DG_LIMIT + ' รอบของวันนี้แล้ว'), { fatal: true });
      if (wbFirst(n, st)) throw Object.assign(new Error('World Boss เปิดแล้ว เลิกเข้าดัน'), { wb: true });
      await escWindow(n, 'dungeon-window').catch(() => {}); // เปิดหน้าต่างใหม่ทุกครั้งที่ลอง
      await sleep(500);
    }
    try { return await enterDungeon(n, kind, src); } catch (err) {
      if (err.fatal || /ไม่ได้เปิดอยู่/.test(err.message)) throw err;
      last = err;
    }
  }
  throw new Error(`ลงดันไม่สำเร็จ (เหตุอื่น): เข้าดันไม่ได้ ลองแล้ว ${DG_TRIES} ครั้ง — ${last.message}`);
}

// เปิดหีบ 1 ใบ: คลิกที่หีบ (ไกล → เกมเดินไปหา, ใกล้ → หน้าต่างหีบขึ้น) แล้วกด "เปิดหีบ" และยืนนิ่งจนเปิด
async function openChest(n, chest) {
  const st = await stateOf(n);
  if (st.bot === 'running') await screenAction(n, 'key?k=f'); // F = สลับ Auto Play ของเกม (บอทแย่งเดิน)
  const opened = async () => { const s = await stateOf(n); const c = s.dg && s.dg.chests.find((x) => x.room === chest.room); return !s.dg || !c || c.opened; };
  let hops = 0;
  for (let i = 0; i < 8; i++) {
    const dlg = await elementOf(n, 'depths-chest-open');
    if (dlg && dlg.visible) {
      if (dlg.disabled) throw new Error('หีบยังเปิดไม่ได้');
      await clickPoint(n, dlg.x, dlg.y);
      let ok = false;
      for (let t = 0; t < 12 && !ok; t++) { await sleep(1000); ok = await opened(); }
      if (!ok) throw new Error('กดเปิดหีบแล้วแต่หีบยังไม่เปิด');
      // หน้าต่าง "รางวัลจากหีบ": ของวางอยู่ข้างหีบจนกด "รับทั้งหมด" (#chest-reward-claim) — ออกจากดันก่อนกดรับ ของอาจหาย (ทดสอบจริง 20:46)
      const claim = await waitElement(n, 'chest-reward-claim', (e) => e.visible, 6000);
      if (!claim) throw new Error('เปิดหีบแล้วแต่ไม่เห็นปุ่มรับรางวัล');
      await clickPoint(n, claim.x, claim.y);
      if (!await waitElement(n, 'chest-reward', (e) => !e.visible, 5000)) throw new Error('กดรับรางวัลแล้วแต่หน้าต่างรางวัลยังไม่ปิด');
      await sleep(1500); // ให้ของเข้ากระเป๋าก่อนเปิดบอท/ออกจากดัน
      return;
    }
    if (await opened()) return;
    // หีบไกลเกินจอ (จอ 12 2026-12-19: ห่าง ~750 px → "ตำแหน่งคลิกอยู่นอกหน้าเกม") → คลิกจุดกลางทางทีละ DG_STEP px เข้าหาหีบ
    const me = ((await stateOf(n)).dg || {}).me, tx = chest.x, ty = chest.y - 30; // จุดกลางรูปหีบ (หีบสูงขึ้นไปจากจุดฐาน)
    const dist = me ? Math.hypot(tx - me[0], ty - me[1]) : 0;
    if (dist > DG_STEP) {
      const f = DG_STEP / dist;
      await screenAction(n, `clickWorld?x=${Math.round(me[0] + (tx - me[0]) * f)}&y=${Math.round(me[1] + (ty - me[1]) * f)}`);
      i--; if (++hops > 30) break; // จุดกลางทางไม่นับเป็นรอบคลิกหีบ
    } else await screenAction(n, `clickWorld?x=${Math.round(tx)}&y=${Math.round(ty)}`);
    await sleep(2500);
  }
  throw new Error('เดินไปเปิดหีบไม่ถึง');
}

async function leaveDungeon(n) {
  for (let i = 0; i < 2; i++) { // 🚪 ครั้งแรก = เตรียม, ครั้งที่สอง (ภายในไม่กี่วิ) = ออกจริง
    const b = await elementOf(n, 'dg-leave');
    if (!b || !b.visible) return;
    await clickPoint(n, b.x, b.y);
    await sleep(600);
  }
}

// อยู่ในดันแล้ว: ให้บอทตีจนจบ เปิดหีบ แล้วออก — คืนเมื่อออกจากดัน
async function fightDungeon(n) {
  if (dgRange[n] === undefined) dgRange[n] = await botSetup(n, { range: false });
  const t0 = Date.now();
  let deadSince = 0, failed = 0, preempted = false;
  for (;;) {
    await sleep(3000);
    const st = await stateOf(n);
    if (!isDgArea(st.area)) return preempted ? 'wb' : 'done'; // 'wb' = ออกมาเพราะ World Boss (รอบนี้ไม่จบ)
    if (Date.now() - t0 > 40 * 60e3) throw new Error('อยู่ในดันนานเกิน 40 นาที');
    if (st.saver) { await leaveSaver(n).catch(() => {}); continue; }
    if (st.dead) {
      deadSince = deadSince || Date.now();
      const r = Date.now() - deadSince > 10000 && await elementOf(n, 'revive-here-button');
      if (r && r.visible && !r.disabled) { await clickPoint(n, r.x, r.y); await sleep(2000); await botSetup(n); deadSince = 0; }
      continue;
    }
    deadSince = 0;
    const chests = (st.dg && st.dg.chests) || [];
    // World Boss มาก่อนดัน: บอสเปิด+ยังเข้าทัน → ออกจากดัน (รอบนี้ถือว่าเสียตั๋วไปแล้ว) · เช็กเฉพาะระหว่างรอบ 3 วิ จึงไม่ขัดจังหวะ openChest ที่กำลังทำ
    // หีบบอสขึ้นแล้วและเวลายังพอ (เผื่อ 120 วิ) → เปิดหีบให้เสร็จก่อนแล้วออกตามปกติ · หีบบอสเปิดแล้ว = ใกล้ออกอยู่แล้ว
    const boss0 = chests.find((c) => c.tier === 'boss');
    preempted = !(boss0 && boss0.opened) && wbCanEnter(n, st) && !(boss0 && wbCanEnter(n, st, 120));
    if (preempted) { dgSay(n, true, 'ออกจากดันเพื่อเข้า World Boss…'); await leaveDungeon(n); continue; }
    const next = chests.filter((c) => !c.opened && !c.locked && failed < 3)
      .sort((a, b) => (st.dg.me ? Math.hypot(a.x - st.dg.me[0], a.y - st.dg.me[1]) - Math.hypot(b.x - st.dg.me[0], b.y - st.dg.me[1]) : 0))[0];
    if (next) {
      try { await openChest(n, next); failed = 0; } catch (err) { failed++; dgSay(n, false, 'เปิดหีบไม่ได้: ' + err.message); }
      await botSetup(n);
      continue;
    }
    const boss = chests.find((c) => c.tier === 'boss');
    if (boss && boss.opened) { await leaveDungeon(n); continue; }
    if (st.bot === 'stopped') await botSetup(n);
  }
}

// รอ World Boss จบ (ทั้งก่อนเข้าดันและหลังออกมาเพราะบอส) · คืน state ล่าสุด
async function waitWorldBoss(n, st, job, msg = 'รอ World Boss จบก่อนลงดัน…') {
  for (let w = 0; wbFirst(n, st) || st.area === WB_AREA; w++) {
    if (w > 120 || (job && job.stop)) throw new Error('รอ World Boss นานเกินไป');
    dgSay(n, true, msg);
    await sleep(5000);
    st = await stateOf(n);
  }
  return st;
}

const didText = (did) => Object.entries(did).map(([k, c]) => `${k} ${c} รอบ`).join(', ');
async function runDungeonJob(n) {
  const job = dgRuns[n];
  const set = { tiers: {}, ...CONFIG.dungeon[n], ...(job.mode ? { mode: job.mode } : {}) }; // ไม่เคยตั้งค่า → ทุกดันใช้ระดับที่เกมแนะนำ
  // ลงเท่าที่โควตาวันนี้เหลือ (เกมนับใน depthsDay; null = ยังไม่เคยลง = 0 รอบ) · client เก่าไม่มี dgDay = ลงตามที่ตั้ง เกมกันเองถ้าครบ
  const day = (await stateOf(n)).dgDay;
  const left = (k) => DG_LIMIT - dgUsed(day, k);
  const queue = set.mode === 'daily' ? DG_KINDS.filter((k) => left(k) > 0) : Array(Math.max(0, Math.min(set.count, left(set.kind)))).fill(set.kind);
  job.total = queue.length;
  if (!queue.length) return set.mode === 'daily' ? 'วันนี้ลงครบทุกดันแล้ว' : 'วันนี้ลงดันนี้ครบ 10 รอบแล้ว';
  await getDungeons(n).catch(() => null); // ให้มีชื่อดันไว้ใช้ในข้อความ (หลังรีสตาร์ต dgCache ยังว่าง)
  const name = (k) => (((dgCache || {}).kinds || []).find((x) => x.id === k) || { name: k }).name;
  const errors = [], did = {}; // did = ชื่อดัน → จำนวนรอบที่ลงจบ (ใส่ในข้อความแจ้งเตือน)
  try {
    for (const kind of queue) { // queue.push ได้ระหว่างวน (ลองเข้าไม่ทันเพราะ World Boss → ใส่รอบเดิมกลับท้ายคิว)
      if (job.stop) break;
      job.cur = name(kind);
      let st = await stateOf(n);
      if ((st.ver || 1) < CLIENT_VERSION) throw new Error(OUTDATED);
      st = await waitWorldBoss(n, st, job); // World Boss มาก่อน
      dgSay(n, true, `กำลังลง ${job.cur} (${job.done + job.wb + 1}/${job.total})…`);
      try {
        if (!isDgArea(st.area)) {
          if (st.saver) await leaveSaver(n);
          if (st.dead) { const r = await elementOf(n, 'revive-button'); if (r && r.visible) { await clickPoint(n, r.x, r.y); await sleep(3000); } }
          await enterWithRetry(n, kind, set.tiers[kind], (t, why) => dgSay(n, true, `กำลังลง ${job.cur} (${job.done + job.wb + 1}/${job.total}) — เข้าดันไม่ได้ ลองใหม่ครั้งที่ ${t}/${DG_TRIES}: ${why}`));
        }
        if (await fightDungeon(n) === 'wb') {
          // ออกจากดันเพราะ World Boss: รอบนี้เสียตั๋วแล้ว ไม่ย้อนทำ · ห้ามคืนค่าบอท (dgRange) จนกว่า World Boss จบ — ให้ worldBossTick ตั้งติ๊ก/บอทเอง (มันเก็บ "ค่าตอนนั้น" = ปิดอยู่ ไว้คืนหลังจบ)
          job.wb++;
          await waitWorldBoss(n, await stateOf(n), null, 'ออกจากดันเพื่อเข้า World Boss — รอบนี้ไม่นับ รอจบบอสแล้วลงรอบถัดไป');
        } else { job.done++; did[job.cur] = (did[job.cur] || 0) + 1; }
      } catch (err) {
        if (err.wb) { queue.push(kind); continue; } // ยังไม่ได้เข้าดัน ไม่เสียตั๋ว
        errors.push(job.cur + ': ' + err.message);
        if (set.mode !== 'daily' || /ไม่ได้เปิดอยู่|รุ่นเก่า/.test(err.message)) break; // daily: ดันนี้ไม่ได้ ไปดันถัดไป
      }
      await sleep(3000);
    }
  } finally {
    // งานจบ/ล้ม: ถ้า World Boss ทำงานอยู่ รอให้จบก่อนคืนค่าบอท ไม่งั้นแย่งกันตั้ง #bot-range-enabled
    try { await waitWorldBoss(n, await stateOf(n)); } catch {}
    // งานล้มกลางดัน: รอให้ออกจากดันก่อน (ผู้ใช้ออกเอง/หมดเวลา 30 นาที) ไม่งั้นบอทจะเริ่มใหม่โดยยึดจุดในดัน (จอ 12 2026-12-19)
    for (let w = 0; dgRange[n] !== undefined && w < 40 * 12; w++) {
      const st = await stateOf(n).catch(() => null);
      if (!st || !isDgArea(st.area)) break;
      if (w === 0) dgSay(n, false, 'ยังอยู่ในดัน — รอออกจากดันก่อนแล้วจะคืนค่าบอท' + (errors.length ? ' · ' + errors.join(' · ') : ''));
      await sleep(5000);
    }
    if (dgRange[n] !== undefined) { // กลับที่เดิมแล้ว: คืนค่าติ๊กและเริ่มบอทใหม่ตรงนี้
      await botSetup(n, { range: dgRange[n], restart: true }).catch(() => {});
      delete dgRange[n];
    }
  }
  const sum = `ลงดันครบ ${job.done}/${job.total} รอบ` + (job.done ? ': ' + didText(did) : '') + (job.wb ? ` · ออกจากดันเพื่อเข้า World Boss ${job.wb} รอบ` : '') + (job.stop ? ' (สั่งหยุด)' : '');
  if (errors.length) throw new Error(sum + ' · ' + errors.join(' · '));
  return sum;
}

function startDungeon(n, why, mode) { // mode = ทับโหมดที่บันทึกไว้เฉพาะงานนี้ (ไม่เขียน config)
  dgRuns[n] = { total: 0, done: 0, wb: 0, cur: '', stop: false, mode };
  dgSay(n, true, 'เริ่มลงดัน (' + why + ')…');
  runDungeonJob(n)
    .then((msg) => dgSay(n, true, msg))
    .catch((err) => dgSay(n, false, err.message))
    .finally(() => delete dgRuns[n]);
}

// เริ่มตามเวลาที่ตั้ง (เวลาไทย) วันละครั้ง — จอต้องเปิดอยู่ ถ้าปิดอยู่ตอนถึงเวลา เริ่มตอนเปิดจอในวันเดียวกัน
async function dungeonTick() {
  const now = new Date(Date.now() + 7 * 3600e3).toISOString().slice(11, 16), day = thaiDay();
  for (const [k, set] of Object.entries(CONFIG.dungeon)) {
    const n = Number(k);
    if (!set.time || set.ran === day || now < set.time || !isActive(n) || isPaused(n) || dgRuns[n]) continue;
    const st = await callInstance(n, 'GET', '/state');
    if (!st || (st.ver || 1) < CLIENT_VERSION) continue;
    updateConfig({ dungeon: { ...CONFIG.dungeon, [k]: { ...set, ran: day } } });
    startDungeon(n, 'ตั้งเวลา ' + set.time);
  }
}

// --- บอทค้างแล้วแก้เอง (botWatchTick) ---
// บอท stopped ต่อเนื่องเกิน X นาที (CONFIG.botWatchMin): กด Start → X นาทีต่อมายังหยุดก็รีเฟรชจอ → อีก X นาทีแล้วยังหยุดก็แจ้งเตือนแล้วหยุดยุ่งจนกว่าบอทจะวิ่งอีก
// ไม่ยุ่งกับจอที่หยุด auto / มีงาน farm-World Boss-ดัน-AFK / อยู่ในดัน-มิติบอส-หน้าประหยัดพลังงาน / ตาย · จอเพิ่งโหลดเกมใหม่ (loads เปลี่ยน) นับเวลาใหม่
const bw = {}, bwLast = {}, bwBusy = new Set();
let bwTicking = false;
function bwSay(n, ok, msg) {
  bwLast[n] = { at: Date.now(), ok, msg };
  console.log(`บอทค้างจอที่ ${n}: ${msg}`);
  queueAlert(n, msg, ok ? 'botFixed' : 'botStuck');
}
// บอทหยุดที่เป็นเรื่องปกติ ไม่ต้องแจ้ง "บอทหยุด": อยู่ในดัน/มิติ World Boss ที่ระบบเข้าเอง หรือ launcher กำลังทำงานที่กด Stop-Start บอท
// (ลงดัน/ฟาร์ม/World Boss/แก้บอท/AFK) · กันต่ออีก QUIET_GRACE หลังจบ · หยุดค้างในช่วงนี้เกิน QUIET_LONG = ผิดปกติ (long) แจ้งได้
// ฝั่ง server (Discord) และหน้าเว็บ (/status botQuiet, botStopLong) ใช้ค่าเดียวกัน
const QUIET_GRACE = 30e3, QUIET_LONG = 120e3;
const quietUntil = {}, quietStopSince = {};
function botQuiet(n, st) {
  const now = Date.now();
  const busy = dgRuns[n] || isDgArea(st.area) || (st.area === WB_AREA && CONFIG.worldBoss.includes(n)) || wbWasIn[n]
    || farmRunning.has(n) || wbRunning.has(n) || bwBusy.has(n) || afkRunning.has(n);
  if (busy) quietUntil[n] = now + QUIET_GRACE;
  const quiet = now < (quietUntil[n] || 0);
  if (quiet && st.bot === 'stopped') quietStopSince[n] = quietStopSince[n] || now; else delete quietStopSince[n];
  return { quiet, long: !!quietStopSince[n] && now - quietStopSince[n] > QUIET_LONG };
}
async function botWatchTick() {
  const ms = CONFIG.botWatchMin * 60e3;
  if (!ms || bwTicking) return;
  bwTicking = true;
  try {
    for (const n of screenOrder()) {
      if (bwBusy.has(n)) continue;
      const busy = isPaused(n) || farmRunning.has(n) || wbRunning.has(n) || wbWasIn[n] || dgRuns[n] || afkRunning.has(n);
      const st = busy ? null : await callInstance(n, 'GET', '/state');
      if (!st || (st.ver || 1) < CLIENT_VERSION || st.bot !== 'stopped' || st.saver || st.dead || isDgArea(st.area) || st.area === WB_AREA) { delete bw[n]; continue; }
      let w = bw[n];
      if (!w || (w.loads !== st.loads && w.step < 2)) { bw[n] = { since: Date.now(), step: 0, loads: st.loads }; continue; }
      w.loads = st.loads; // รีเฟรชของเราเองทำให้ loads เพิ่ม — ไม่นับเป็นเริ่มใหม่
      if (Date.now() - w.since < ms) continue;
      w.since = Date.now();
      const min = CONFIG.botWatchMin;
      if (w.step === 0) {
        w.step = 1; bwBusy.add(n);
        botSetup(n)
          .then(() => bwSay(n, true, `บอทหยุด ${min} นาที → กด Start ให้`))
          .catch((err) => bwSay(n, true, `บอทหยุด ${min} นาที → กด Start ไม่สำเร็จ: ${err.message}`))
          .finally(() => bwBusy.delete(n));
      } else if (w.step === 1) {
        w.step = 2;
        await screenAction(n, 'refresh').then(() => bwSay(n, true, `บอทยังหยุดอีก ${min} นาที → รีเฟรชจอให้`)).catch((err) => bwSay(n, true, 'รีเฟรชจอไม่สำเร็จ: ' + err.message));
      } else if (w.step === 2) {
        w.step = 3;
        bwSay(n, false, 'บอทค้าง แก้ไม่สำเร็จ (กด Start และรีเฟรชแล้วบอทยังหยุด)');
      }
    }
  } finally { bwTicking = false; }
}

// --- แจ้งเตือน Discord (webhook) ---
// จับเหตุการณ์ฝั่ง server จาก /state (alertWatchTick) → คิว → ส่งรวมข้อความเดียว รอรวม 3 วิ และไม่เกิน 1 ข้อความ/10 วิ · เคารพ retry_after ของ 429
// ส่งเฉพาะข้อความแจ้งเตือน (ชื่อจอ + เหตุการณ์ + เวลา) ไม่ส่ง path/config/ข้อมูลส่วนตัว · URL ไม่ถูกเขียนลง log
const expectClosed = new Set(); // จอที่ผู้ใช้สั่งปิด/ปิด-เปิดใหม่ (ไม่ใช่ "ปิดไปเอง")
const alQ = [], alPrev = {};
let alNextAt = 0, alFirstAt = 0, alSending = false;
const thaiTime = () => new Date().toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour12: false });
function queueAlert(n, text, key) {
  if (!CONFIG.discordWebhook || !CONFIG.notifyEvents.discord.includes(key)) return;
  if (!alQ.length) alFirstAt = Date.now();
  alQ.push(`[${thaiTime()}] จอ "${titleOf(n)}": ${text}`);
}
async function sendDiscord(content) {
  return new Promise((resolve) => {
    let u;
    try { u = new URL(CONFIG.discordWebhook); } catch (_) { return resolve({ ok: false, error: 'URL ไม่ถูกต้อง' }); }
    const body = JSON.stringify({ content: content.slice(0, 1900), allowed_mentions: { parse: [] } });
    const req = https.request({ hostname: u.hostname, path: u.pathname, method: 'POST', timeout: 10000,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) return resolve({ ok: true });
        let retry = 0;
        if (res.statusCode === 429) { try { retry = Number(JSON.parse(data).retry_after) || 0; } catch (_) {} }
        resolve({ ok: false, error: 'Discord ตอบ ' + res.statusCode, retry });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (err) => resolve({ ok: false, error: 'ส่งไม่ได้: ' + (err.code || 'error') }));
    req.end(body);
  });
}
async function flushAlerts() {
  const now = Date.now();
  if (alSending || !alQ.length || !CONFIG.discordWebhook || now < alNextAt || now < alFirstAt + 3000) return;
  alSending = true;
  const batch = alQ.splice(0, alQ.length);
  const r = await sendDiscord('[Lumivara Launcher]\n' + batch.join('\n'));
  alNextAt = Date.now() + Math.max(10000, (r.retry || 0) * 1000);
  if (!r.ok && r.retry) { alQ.unshift(...batch); alFirstAt = 0; } // 429: เก็บไว้ส่งใหม่หลังรอ
  else if (!r.ok) console.error('ส่ง Discord ไม่สำเร็จ:', r.error);
  alSending = false;
}
let alTicking = false;
async function alertWatchTick() {
  if (!CONFIG.discordWebhook || alTicking) return;
  alTicking = true;
  try {
    const status = await getStatusSnapshot();
    for (const n of screenOrder()) {
      const st = status[n], pv = alPrev[n];
      if (!st) {
        if (pv && !expectClosed.has(n)) queueAlert(n, 'ปิดไปเอง', 'closed');
        delete alPrev[n]; expectClosed.delete(n); continue;
      }
      const dg = dgLast[n], q = botQuiet(n, st);
      if (pv) {
        if (pv.bot === 'running' && st.bot === 'stopped' && !isPaused(n) && !q.quiet) queueAlert(n, 'บอทหยุดทำงาน', 'botStop');
        if (q.long && !pv.long) queueAlert(n, 'บอทหยุดค้างนานเกิน 2 นาทีระหว่างดัน/บอส/งานของ launcher', 'botStop');
        if (st.dead && !pv.dead && st.area !== WB_AREA) queueAlert(n, 'ตัวละครตาย', 'dead');
        if (st.recovering && !pv.recovering) queueAlert(n, 'จอค้าง กำลังกู้คืน', 'recover');
        if (dg && dg.at !== pv.dgAt && !dgRuns[n]) { // ผลสุดท้ายของงานดัน (ระหว่างรันมีข้อความย่อยเปลี่ยนบ่อย ข้าม)
          if (!dg.ok) queueAlert(n, 'ลงดันไม่ได้: ' + dg.msg, /ตั๋ว|Ticket|Silver/.test(dg.msg) ? 'dgTicket' : 'dgFail');
          else if (/^ลงดันครบ/.test(dg.msg)) queueAlert(n, dg.msg, 'dgDone');
        }
        const wbl = worldBossLast[n], fl = farmLast[n];
        if (wbl && wbl.at !== pv.wbAt) {
          if (!wbl.ok) queueAlert(n, 'เข้า World Boss ไม่สำเร็จ: ' + wbl.msg, 'wbFail');
          else if (/^เข้ามิติ/.test(wbl.msg)) queueAlert(n, wbl.msg, 'wbOk');
        }
        if (fl && !fl.ok && fl.at !== pv.farmAt) queueAlert(n, 'ไปจุดฟาร์มไม่สำเร็จ: ' + fl.msg, 'farmFail');
      }
      alPrev[n] = { bot: st.bot || (pv && pv.bot), dead: !!st.dead, recovering: !!st.recovering, long: q.long, dgAt: dg && dg.at, wbAt: (worldBossLast[n] || {}).at, farmAt: (farmLast[n] || {}).at };
    }
  } finally { alTicking = false; }
}

// ปิดจอ n แล้วเปิดใหม่ (ใช้โค้ดหน้าต่างเกมล่าสุดหลังอัปเดต) — ข้อมูลล็อกอินไม่หาย · อยู่ใน PiP ก็กลับมาเป็น PiP
async function restartInstance(n) {
  const st = await callInstance(n, 'GET', '/state');
  if (!st) throw new Error('จอนี้ไม่ได้เปิดอยู่');
  expectClosed.add(n);
  await callInstance(n, 'POST', '/action/quit');
  for (let i = 0; i < 40; i++) { // รอปิดสนิท สูงสุด ~10 วินาที
    await sleep(250);
    if (!(await callInstance(n, 'GET', '/state'))) break;
    if (i === 39) throw new Error('จอยังไม่ปิด ลองใหม่อีกครั้ง');
  }
  await sleep(1000); // ให้โปรเซสเดิมออกจนปล่อยโฟลเดอร์ข้อมูล ก่อนเปิดตัวใหม่
  launchInstance(n, !!st.pip);
}

function launchInstance(n, pip) {
  expectClosed.delete(n);
  if (backingUp.has(n)) throw new Error('กำลังสำรองข้อมูลจอนี้อยู่ รอสักครู่');
  const exePath = resolveExePath();
  if (!fs.existsSync(exePath)) throw new Error('ไม่พบไฟล์ที่ ' + exePath);
  const dataDir = instanceDir(n);
  fs.mkdirSync(dataDir, { recursive: true });
  const args = [
    `--user-data-dir=${dataDir}`,
    `--lv-instance=${n}`,
    `--lv-control-port=${CONTROL_BASE_PORT + n}`,
    `--lv-launcher-port=${PORT}`,
    `--lv-title=${titleOf(n)}`,
    `--lv-hidden-fps=${CONFIG.hiddenFps}`,
    // แสดงบนแถบชื่อหน้าต่างเกม เช่น "Main — Launcher v1.1.0 · build a7de5d4 · client v5"
    `--lv-launcher-version=v${LAUNCHER_VERSION.version}${LAUNCHER_VERSION.build ? ' · build ' + LAUNCHER_VERSION.build : ''}`,
  ];
  if (pip) args.push('--lv-pip');
  const child = spawn(exePath, args, { detached: true, stdio: 'ignore', cwd: path.dirname(exePath) });
  child.on('error', (err) => console.error(`เปิดจอที่ ${n} ไม่สำเร็จ:`, err.message));
  child.unref();
  // AFK อัตโนมัติ: นับการโหลดครั้งแรกของจอที่เพิ่งเปิดด้วย และลืมจำนวนโหลดของหน้าต่างเดิม
  // (หน้าต่างใหม่เริ่มนับ loads จาก 1 เหมือนเดิม — ถ้าไม่ลบ ปิด-เปิดใหม่ระหว่างรอบตรวจ 5 วิ จะไม่ถูกนับว่าโหลดใหม่)
  afkJustLaunched.add(n);
  delete afkSeen[n];
  delete afkDue[n];
}

// ซ่อนทุกจอถ้ามีจอไหนยังแสดงอยู่ ไม่งั้นเรียกกลับทุกจอ (Ctrl+Shift+H หรือปุ่มในหน้าเว็บ)
async function toggleAll() {
  const status = await getStatusSnapshot();
  const open = openScreens(status);
  const hide = open.some((n) => !status[n].hidden);
  await Promise.all(open.map((n) => callInstance(n, 'POST', '/action/' + (hide ? 'hide' : 'show'))));
}

// ปิดเสียงทุกจอถ้ามีจอไหนยังมีเสียง ไม่งั้นเปิดเสียงทุกจอ
async function muteAll() {
  const status = await getStatusSnapshot();
  const open = openScreens(status);
  const mute = open.some((n) => !status[n].muted);
  await Promise.all(open.map((n) => callInstance(n, 'POST', '/action/muteSet?on=' + (mute ? 1 : 0))));
  return mute;
}

// จัดเรียงทุกจอที่เปิดและไม่ได้ซ่อน ให้เต็มจอภาพที่เลือกแบบตาราง เรียงตามลำดับแถวในหน้าเว็บ
async function tileAll(display) {
  const status = await getStatusSnapshot();
  const visible = screenOrder().filter((n) => status[n] && !status[n].hidden);
  const d = /^\d+$/.test(String(display || '')) ? `&d=${display}` : '';
  await Promise.all(visible.map((n, i) => callInstance(n, 'POST', `/action/tile?i=${i}&n=${visible.length}${d}`)));
  return visible.length;
}

async function quitAll() {
  for (let i = 1; i <= CONFIG.instanceCount; i++) expectClosed.add(i);
  await Promise.all(Array.from({ length: CONFIG.instanceCount }, (_, i) => callInstance(i + 1, 'POST', '/action/quit')));
}

// รายชื่อจอภาพ — ถามจากจอเกมที่เปิดอยู่จอใดก็ได้ (Node เองไม่รู้ขนาดจอ)
async function getDisplays() {
  for (const n of openScreens(await getStatusSnapshot())) {
    const list = await callInstance(n, 'GET', '/displays');
    if (Array.isArray(list)) return list;
  }
  return [];
}

// สำรองข้อมูลจอที่ n → backups/InstanceN-<วันเวลา> (คัดลอกเท่านั้น ไม่ลบอะไร ข้ามโฟลเดอร์แคช)
async function backupInstance(n) {
  if (await callInstance(n, 'GET', '/state')) throw new Error('ปิดจอนี้ก่อนสำรองข้อมูล (กันไฟล์เสียระหว่างเกมกำลังเขียน)');
  const src = instanceDir(n);
  if (!fs.existsSync(src)) throw new Error('จอนี้ยังไม่มีข้อมูลให้สำรอง');
  const p = (v) => String(v).padStart(2, '0');
  const d = new Date();
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  const dest = path.join(BACKUP_DIR, `${path.basename(src)}-${stamp}`);
  backingUp.add(n);
  try {
    await fs.promises.cp(src, dest, {
      recursive: true, force: false, errorOnExist: true,
      filter: (s) => !CACHE_DIRS.has(path.basename(s).toLowerCase()),
    });
  } finally {
    backingUp.delete(n);
  }
  return path.relative(__dirname, dest);
}

// เปิดจอที่ติ๊ก "อัตโนมัติ" ไว้ ตอน launcher เริ่มทำงาน (ข้ามจอที่เปิดอยู่แล้ว)
async function autoStartScreens() {
  const status = await getStatusSnapshot();
  const todo = CONFIG.autoStart.filter((n) => isActive(n) && !status[n]);
  todo.forEach((n, i) => setTimeout(() => {
    try { launchInstance(n, false); } catch (err) { console.error(`เปิดจอที่ ${n} อัตโนมัติไม่สำเร็จ:`, err.message); }
  }, i * 1000));
}

// การตั้งค่าสำหรับหน้าเว็บ (public/app.js ใช้สร้างแถวจอและช่องตั้งค่า)
// ลำดับจอที่ใช้จริง: ตาม CONFIG.order (ตัดเลขที่เกินจำนวนจอ/ซ้ำ) แล้วต่อท้ายด้วยจอที่ยังไม่อยู่ในลำดับ
// การย้ายลำดับไม่แตะข้อมูลใดๆ — จอที่ N ยังใช้โฟลเดอร์และพอร์ตเดิม
// จอที่กด "ลบจอ" ไว้ (CONFIG.removed) ไม่อยู่ในลำดับ ไม่มีแถว และสั่งงานไม่ได้ จนกว่าจะเพิ่มกลับ
const isActive = (n) => Number.isInteger(n) && n >= 1 && n <= CONFIG.instanceCount && !CONFIG.removed.includes(n);
function screenOrder() {
  const order = [...new Set(CONFIG.order.filter(isActive))];
  for (let n = 1; n <= CONFIG.instanceCount; n++) if (isActive(n) && !order.includes(n)) order.push(n);
  return order;
}

// เวอร์ชัน launcher สำหรับแสดงในหน้าเว็บ: เลขเวอร์ชันจาก package.json + build = git commit ปัจจุบัน
// (มี "+modified" ถ้ามีไฟล์ที่ยังไม่ commit) — อ่านครั้งเดียวตอนเริ่ม ไม่มี git ก็แสดงแค่เลขเวอร์ชัน
const LAUNCHER_VERSION = (() => {
  let version = '?', build = '';
  try { version = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version; } catch (_) {}
  try {
    const git = (args) => execSync('git ' + args, { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).toString().trim();
    build = git('rev-parse --short HEAD') + (git('status --porcelain') ? '+modified' : '');
  } catch (_) {}
  return { version, build };
})();

function configView() {
  const dirs = {};
  for (let n = 1; n <= CONFIG.instanceCount; n++) dirs[n] = relDir(instanceDir(n));
  const { discordWebhook, ...pub } = CONFIG; // URL webhook ไม่ส่งกลับหน้าเว็บ
  return { ...pub, discordSet: !!discordWebhook, bwChoices: BW_CHOICES, notifyEventList: NOTIFY_EVENTS.map(([key, label]) => ({ key, label })), order: screenOrder(), dirs, maxInstances: MAX_INSTANCES, fpsChoices: FPS_CHOICES, clientVersion: CLIENT_VERSION, launcher: LAUNCHER_VERSION };
}

function sendJson(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

// ไฟล์หน้าเว็บใน public/ — เฉพาะรายชื่อนี้ (กัน path traversal)
const PUBLIC_DIR = path.join(__dirname, 'public');
const STATIC_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/favicon.png': ['favicon.png', 'image/png'],
  '/logo.png': ['logo.png', 'image/png'],
  '/drops.json': ['drops.json', 'application/json; charset=utf-8'],
};

const server = http.createServer(async (req, res) => {
  // กัน DNS rebinding: รับเฉพาะ Host ที่เป็นเครื่องนี้
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host || '')) {
    res.writeHead(403);
    res.end();
    return;
  }

  const file = req.method === 'GET' && STATIC_FILES[req.url.split('?')[0]];
  if (file) {
    fs.readFile(path.join(PUBLIC_DIR, file[0]), (err, data) => {
      if (err) { res.writeHead(500); res.end('ไม่พบไฟล์หน้าเว็บ ' + file[0]); return; }
      res.writeHead(200, { 'Content-Type': file[1], 'Cache-Control': 'no-cache' });
      res.end(data);
    });
    return;
  }

  // คำสั่งต้องมี header X-Lumivara (บังคับ CORS preflight) — เว็บอื่นที่เปิดในเบราว์เซอร์สั่งจอเกมไม่ได้
  if (req.headers['x-lumivara'] !== '1') {
    sendJson(res, 403, { ok: false, error: 'forbidden' });
    return;
  }

  try {
    if (req.method === 'GET' && req.url === '/status') {
      const status = await getStatusSnapshot();
      for (const n of Object.keys(status)) if (status[n] && bwLast[n]) status[n].botWatchLast = bwLast[n];
      for (const n of Object.keys(status)) if (status[n]) { const q = botQuiet(Number(n), status[n]); status[n].botQuiet = q.quiet; status[n].botStopLong = q.long; } // บอทหยุดช่วงดัน/บอส/งาน launcher ไม่แจ้ง
      for (const n of Object.keys(status)) if (status[n]) status[n].paused = isPaused(Number(n)); // หน้าเว็บซิงก์ปุ่ม "หยุด auto"
      for (const n of Object.keys(status)) if (status[n] && autoAfkLast[n]) status[n].autoAfkLast = autoAfkLast[n]; // ผล AFK อัตโนมัติล่าสุด
      for (const n of Object.keys(status)) if (status[n] && worldBossLast[n]) status[n].worldBossLast = worldBossLast[n]; // ผล World Boss ล่าสุด
      for (const n of CONFIG.worldBoss) if (status[n]) status[n].worldBossQuota = quotaOf(n);
      for (const n of Object.keys(status)) if (status[n] && dgLast[n]) status[n].dungeonLast = { ...dgLast[n], run: dgRuns[n] || null }; // ดันเจี้ยน
      for (const n of Object.keys(status)) if (status[n] && farmLast[n]) status[n].farmLast = { ...farmLast[n], running: farmRunning.has(Number(n)) }; // จุดฟาร์ม
      return sendJson(res, 200, status);
    }
    if (req.method === 'GET' && req.url === '/displays') return sendJson(res, 200, await getDisplays());
    if (req.method === 'GET' && req.url === '/dungeons') { // ดันเจี้ยนและระดับ (แผนที่) สำหรับหน้าต่างตั้งค่าดัน
      const dg = await getDungeons();
      return sendJson(res, 200, dg ? { ok: true, ...dg } : { ok: false, error: 'ยังไม่มีจอที่เปิดอยู่ (โค้ดล่าสุด) ให้อ่านรายการดันเจี้ยน' });
    }
    if (req.method === 'GET' && req.url === '/maps') { // แผนที่ทั้งหมดสำหรับเมนูจุดฟาร์ม
      const maps = await getMaps();
      return sendJson(res, 200, maps ? { ok: true, maps } : { ok: false, error: 'ยังไม่มีจอที่เปิดอยู่ (โค้ดล่าสุด) ให้อ่านรายการแผนที่' });
    }
    // ดาเมจของจอ n (ตัวนับใน client/damage-meter.js) — since = เลขลำดับล่าสุดที่หน้าเว็บมีแล้ว · summary=1 = ยอดสรุปสำหรับแถวจอ
    const dmg = req.method === 'GET' && req.url.match(/^\/damage\/(\d+)(?:\?(?:since=(\d+)|(summary)=1))?$/);
    if (dmg) {
      const n = Number(dmg[1]);
      if (!isActive(n)) return sendJson(res, 400, { ok: false, error: 'invalid instance number' });
      const st = await callInstance(n, 'GET', '/state');
      if (!st) return sendJson(res, 200, { ok: false, error: 'จอนี้ไม่ได้เปิดอยู่' });
      if ((st.ver || 1) < 8) return sendJson(res, 200, { ok: false, error: OUTDATED });
      return sendJson(res, 200, (await callInstance(n, 'GET', dmg[3] ? '/damage?summary=1' : '/damage?since=' + (dmg[2] || 0))) || { ok: false, error: 'อ่านดาเมจไม่ได้' });
    }
    if (req.method === 'GET' && req.url === '/config') return sendJson(res, 200, configView());
    if (req.method !== 'POST') return sendJson(res, 404, { ok: false, error: 'not found' });

    // คำสั่งที่ระบุจอ: /<คำสั่ง>/<n> หรือ /instance/<n>/<action>
    const screenMatch = req.url.match(/^\/(launch|title|autostart|autoafk|worldboss|farm|farmgo|dungeon|dungeongo|dungeonstop|pause|backup|key|afk|restart|dmgdebug|remove)\/(\d+)$/);
    const actionMatch = req.url.match(/^\/instance\/(\d+)\/(\w+)$/);
    const n = Number((screenMatch || actionMatch || [])[screenMatch ? 2 : 1]);
    if ((screenMatch || actionMatch) && !isActive(n)) {
      return sendJson(res, 400, { ok: false, error: 'invalid instance number' });
    }

    if (screenMatch) {
      const body = await readJson(req);
      switch (screenMatch[1]) {
        case 'launch':
          launchInstance(n, body.pip === true);
          return sendJson(res, 200, { ok: true });
        case 'title': {
          const title = cleanTitle(body.title) || `Lumivara #${n}`;
          const titles = { ...CONFIG.titles };
          if (title === `Lumivara #${n}`) delete titles[n]; else titles[n] = title;
          updateConfig({ titles });
          await callInstance(n, 'POST', '/action/title?t=' + encodeURIComponent(title)); // เปลี่ยนชื่อหน้าต่างที่เปิดอยู่ด้วย
          return sendJson(res, 200, { ok: true, title });
        }
        case 'dmgdebug': {
          // ปุ่ม 🐞 ในแถบดาเมจ: บันทึกเหตุการณ์ดาเมจ/การ์ดล่าสุดของจอนี้เป็นไฟล์ dmg-debug/screenN-<เวลา>.json ไว้ตรวจรูปแบบข้อมูลเกม
          const st = await callInstance(n, 'GET', '/state');
          if (!st) return sendJson(res, 200, { ok: false, error: 'จอนี้ไม่ได้เปิดอยู่' });
          if ((st.ver || 1) < 9) return sendJson(res, 200, { ok: false, error: OUTDATED });
          const data = await callInstance(n, 'GET', '/damage-debug');
          if (!data || !data.ok) return sendJson(res, 200, { ok: false, error: (data && data.error) || 'อ่านข้อมูลไม่ได้' });
          const dir = path.join(__dirname, 'dmg-debug');
          fs.mkdirSync(dir, { recursive: true });
          const file = path.join(dir, `screen${n}-${new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)}.json`);
          fs.writeFileSync(file, JSON.stringify({ screen: n, title: titleOf(n), savedAt: new Date().toISOString(), ...data }, null, 1));
          return sendJson(res, 200, { ok: true, path: path.relative(__dirname, file), count: data.debug.length });
        }
        case 'remove': {
          // "ลบจอ": ซ่อนแถวนี้ออกจากหน้าเว็บเท่านั้น — ไม่ลบโฟลเดอร์ InstanceN, ชื่อจอ หรือ backup
          // จออื่นใช้เบอร์/โฟลเดอร์/พอร์ตเดิม (ไม่เลื่อนเลข ไม่งั้นตัวละครสลับจอกัน)
          if (screenOrder().length <= 1) return sendJson(res, 400, { ok: false, error: 'ต้องเหลืออย่างน้อย 1 จอ' });
          if (backingUp.has(n)) return sendJson(res, 400, { ok: false, error: 'กำลังสำรองข้อมูลจอนี้อยู่' });
          if (await callInstance(n, 'GET', '/state')) return sendJson(res, 400, { ok: false, error: `ปิดจอที่ ${n} ก่อนลบ` });
          const drop = (list) => list.filter((x) => x !== n);
          updateConfig({
            removed: [...CONFIG.removed, n].sort((a, b) => a - b),
            order: drop(CONFIG.order), autoStart: drop(CONFIG.autoStart), autoAfk: drop(CONFIG.autoAfk), worldBoss: drop(CONFIG.worldBoss), paused: drop(CONFIG.paused),
            farm: Object.fromEntries(Object.entries(CONFIG.farm).filter(([k]) => Number(k) !== n)),
            dungeon: Object.fromEntries(Object.entries(CONFIG.dungeon).filter(([k]) => Number(k) !== n)),
          });
          return sendJson(res, 200, { ok: true });
        }
        case 'restart':
          await restartInstance(n);
          return sendJson(res, 200, { ok: true });
        case 'afk':
          return sendJson(res, 200, { ok: true, ...(await runAfk(n)) });
        case 'key': {
          // กดปุ่ม 1 ครั้งในจอเกม (ตัวอักษร/ตัวเลข/ปุ่มพื้นฐาน — จอเกมตรวจรายการซ้ำอีกชั้น)
          const key = typeof body.key === 'string' ? body.key : '';
          if (!/^([a-z0-9]|Space|Enter|Escape|Tab|Arrow(Up|Down|Left|Right))$/i.test(key)) {
            return sendJson(res, 400, { ok: false, error: 'ปุ่มนี้ใช้ไม่ได้' });
          }
          const result = await callInstance(n, 'POST', '/action/key?k=' + encodeURIComponent(key));
          return sendJson(res, 200, result || { ok: false, error: 'จอนี้ไม่ได้เปิดอยู่' });
        }
        case 'autoafk': {
          const set = new Set(CONFIG.autoAfk);
          if (body.on === true) set.add(n); else set.delete(n);
          updateConfig({ autoAfk: [...set].sort((a, b) => a - b) });
          return sendJson(res, 200, { ok: true });
        }
        case 'farm': { // ตั้งจุดฟาร์ม (area ว่าง = ลบ)
          const farm = { ...CONFIG.farm };
          if (!body.area) delete farm[n];
          else {
            const m = ((await getMaps(n)) || []).find((x) => x.id === body.area);
            if (!m) return sendJson(res, 400, { ok: false, error: 'ไม่รู้จักแผนที่นี้ (เปิดจอที่ใช้โค้ดล่าสุดอย่างน้อย 1 จอ)' });
            farm[n] = cleanFarm(body);
            if (!farm[n] || (hasXY(farm[n]) && (farm[n].x >= m.w / 32 || farm[n].y >= m.h / 32))) {
              return sendJson(res, 400, { ok: false, error: 'พิกัดต้องเป็น x 0–' + (Math.ceil(m.w / 32) - 1) + ', y 0–' + (Math.ceil(m.h / 32) - 1) });
            }
          }
          if ((CONFIG.farm[n] || {}).auto && !(farm[n] || {}).auto || !farm[n]) stopFarm(n);
          updateConfig({ farm });
          return sendJson(res, 200, { ok: true, farm: farm[n] || null });
        }
        case 'farmgo': // ไปจุดฟาร์มเดี๋ยวนี้ (ทำเบื้องหลัง ผลดูใน /status farmLast)
          if (!CONFIG.farm[n]) return sendJson(res, 400, { ok: false, error: 'ยังไม่ได้ตั้งจุดฟาร์ม' });
          if (farmRunning.has(n)) return sendJson(res, 400, { ok: false, error: 'กำลังไปจุดฟาร์มอยู่แล้ว' });
          if (!await callInstance(n, 'GET', '/state')) return sendJson(res, 400, { ok: false, error: 'จอนี้ไม่ได้เปิดอยู่' });
          farmTried[n] = Date.now();
          startFarm(n, 'กดเอง');
          return sendJson(res, 200, { ok: true });
        case 'dungeon': { // ตั้งค่าดันเจี้ยน (body ว่าง/null = ลบ)
          const dungeon = { ...CONFIG.dungeon };
          // ตั้งเวลาที่เลยมาแล้วของวันนี้ = เริ่มพรุ่งนี้ (ไม่งั้นบันทึก 01:00 ตอนค่ำแล้วเริ่มลงทันที)
          const nowHm = new Date(Date.now() + 7 * 3600e3).toISOString().slice(11, 16);
          const v = body && body.mode ? cleanDungeon({ ...body, ran: typeof body.time === 'string' && body.time && body.time <= nowHm ? thaiDay() : (dungeon[n] || {}).ran }) : null;
          if (!v) delete dungeon[n];
          else {
            const known = await getDungeons(n);
            const ids = known ? new Set(known.tiers.flatMap((t) => t.maps.map((m) => m.id))) : null;
            if (ids && Object.values(v.tiers).some((id) => !ids.has(id))) return sendJson(res, 400, { ok: false, error: 'ไม่รู้จักระดับที่เลือก' });
            dungeon[n] = v;
          }
          updateConfig({ dungeon });
          return sendJson(res, 200, { ok: true, dungeon: dungeon[n] || null });
        }
        case 'dungeongo': { // เริ่มลงดันเดี๋ยวนี้ (ทำเบื้องหลัง ผลดูใน /status dungeonLast) · body {mode:'daily'} = ลง Daily ครั้งเดียวด้วยระดับที่บันทึกไว้ โดยไม่แก้โหมดใน config
          const daily = body.mode === 'daily';
          if (!daily && !CONFIG.dungeon[n]) return sendJson(res, 400, { ok: false, error: 'ยังไม่ได้ตั้งค่าดันเจี้ยน' });
          if (dgRuns[n]) return sendJson(res, 400, { ok: false, error: 'กำลังลงดันอยู่แล้ว' });
          if (daily && isPaused(n)) return sendJson(res, 400, { ok: false, error: 'จอนี้หยุด auto อยู่' });
          if (!await callInstance(n, 'GET', '/state')) return sendJson(res, 400, { ok: false, error: 'จอนี้ไม่ได้เปิดอยู่' });
          // กด Daily เองแล้วถือว่าวันนี้ลงแล้ว: ตั้งเวลาอัตโนมัติของวันนี้ต้องไม่รันซ้ำ (ไม่แตะโหมด/ระดับ/เวลา)
          if (daily && CONFIG.dungeon[n]) updateConfig({ dungeon: { ...CONFIG.dungeon, [n]: { ...CONFIG.dungeon[n], ran: thaiDay() } } });
          startDungeon(n, daily ? 'กดเอง Daily' : 'กดเอง', daily ? 'daily' : undefined);
          return sendJson(res, 200, { ok: true });
        }
        case 'dungeonstop': // หยุดหลังจบรอบที่กำลังลงอยู่ (ไม่ออกกลางดัน)
          if (dgRuns[n]) dgRuns[n].stop = true;
          return sendJson(res, 200, { ok: true });
        case 'pause': { // หยุด/เริ่ม auto ชั่วคราว: งานดันที่วิ่งอยู่หยุดหลังจบรอบนี้ (เหมือน /dungeonstop)
          const set = new Set(CONFIG.paused);
          if (body.on === true) { set.add(n); stopFarm(n); if (dgRuns[n]) dgRuns[n].stop = true; } else set.delete(n);
          updateConfig({ paused: [...set].sort((a, b) => a - b) });
          return sendJson(res, 200, { ok: true });
        }
        case 'worldboss': {
          const set = new Set(CONFIG.worldBoss);
          if (body.on === true) set.add(n); else set.delete(n);
          updateConfig({ worldBoss: [...set].sort((a, b) => a - b) });
          return sendJson(res, 200, { ok: true });
        }
        case 'autostart': {
          const set = new Set(CONFIG.autoStart);
          if (body.on === true) set.add(n); else set.delete(n);
          updateConfig({ autoStart: [...set].sort((a, b) => a - b) });
          return sendJson(res, 200, { ok: true });
        }
        case 'backup':
          return sendJson(res, 200, { ok: true, path: await backupInstance(n) });
      }
    }

    if (actionMatch) {
      if (!ACTIONS.includes(actionMatch[2])) return sendJson(res, 400, { ok: false, error: 'invalid action' });
      if (actionMatch[2] === 'quit') expectClosed.add(n); // ผู้ใช้สั่งปิดเอง ไม่ใช่จอปิดไปเอง
      const result = await callInstance(n, 'POST', '/action/' + actionMatch[2]);
      return sendJson(res, 200, result || { ok: false, error: 'จอนี้ไม่ได้เปิดอยู่' });
    }

    switch (req.url) {
      case '/toggle-all':
        await toggleAll();
        return sendJson(res, 200, { ok: true });
      case '/mute-all':
        return sendJson(res, 200, { ok: true, muted: await muteAll() });
      case '/tile-all':
        return sendJson(res, 200, { ok: true, count: await tileAll((await readJson(req)).display) });
      case '/pause-all': { // หยุด/เริ่ม auto ทุกจอที่ใช้งาน
        const on = (await readJson(req)).on === true;
        if (on) for (const n of screenOrder()) { stopFarm(n); if (dgRuns[n]) dgRuns[n].stop = true; }
        updateConfig({ paused: on ? screenOrder().slice().sort((a, b) => a - b) : [] });
        return sendJson(res, 200, { ok: true });
      }
      case '/quit-all':
        await quitAll();
        return sendJson(res, 200, { ok: true });
      case '/add-screen': {
        // ใช้เบอร์ที่เคยลบไว้ก่อน (เล็กสุด) ไม่งั้นเพิ่มเบอร์ใหม่ต่อท้าย — จอที่ได้กลับมาอยู่แถวล่างสุด
        const reuse = CONFIG.removed[0];
        if (reuse) {
          updateConfig({ removed: CONFIG.removed.slice(1) });
          return sendJson(res, 200, { ok: true, n: reuse });
        }
        if (CONFIG.instanceCount >= MAX_INSTANCES) return sendJson(res, 400, { ok: false, error: `เพิ่มได้สูงสุด ${MAX_INSTANCES} จอ` });
        updateConfig({ instanceCount: CONFIG.instanceCount + 1 });
        return sendJson(res, 200, { ok: true, n: CONFIG.instanceCount });
      }
      case '/config': {
        const body = await readJson(req);
        const exePath = typeof body.exePath === 'string' ? body.exePath.trim() : '';
        const instancesDir = typeof body.instancesDir === 'string' ? body.instancesDir.trim() : '';
        if (!exePath || !instancesDir) return sendJson(res, 400, { ok: false, error: 'กรุณากรอกทั้งสองช่อง' });
        updateConfig({ exePath, instancesDir });
        return sendJson(res, 200, { ok: true });
      }
      case '/order': {
        // ต้องเป็นการสลับลำดับของจอที่ใช้งานอยู่ครบทุกจอ ไม่ขาดไม่ซ้ำ (ไม่รวมจอที่ลบไว้)
        const { order } = await readJson(req);
        const active = screenOrder();
        const ok = Array.isArray(order) && order.length === active.length
          && new Set(order).size === order.length && order.every(isActive);
        if (!ok) return sendJson(res, 400, { ok: false, error: 'ลำดับจอไม่ถูกต้อง' });
        updateConfig({ order });
        return sendJson(res, 200, { ok: true });
      }
      case '/settings': {
        const { hiddenFps, botWatchMin, notifyEvents } = await readJson(req);
        if (notifyEvents !== undefined) {
          const ok = notifyEvents && ['discord', 'browser'].every((c) => Array.isArray(notifyEvents[c]) && notifyEvents[c].every((k) => NOTIFY_KEYS.includes(k)));
          if (!ok) return sendJson(res, 400, { ok: false, error: 'รายการเหตุการณ์ไม่ถูกต้อง' });
          updateConfig({ notifyEvents: { discord: cleanKeys(notifyEvents.discord), browser: cleanKeys(notifyEvents.browser) } });
        }
        if (botWatchMin !== undefined) {
          if (!BW_CHOICES.includes(botWatchMin)) return sendJson(res, 400, { ok: false, error: 'ค่านาทีไม่ถูกต้อง' });
          updateConfig({ botWatchMin });
          for (const k of Object.keys(bw)) delete bw[k]; // นับใหม่ตามค่าใหม่
        }
        if (hiddenFps !== undefined) {
          if (!FPS_CHOICES.includes(hiddenFps)) return sendJson(res, 400, { ok: false, error: 'ค่าเฟรมเรตไม่ถูกต้อง' });
          updateConfig({ hiddenFps });
          await Promise.all(openScreens(await getStatusSnapshot()).map((s) => callInstance(s, 'POST', '/action/fps?v=' + hiddenFps)));
        }
        return sendJson(res, 200, { ok: true });
      }
      case '/discord': { // ตั้ง/ลบ webhook (url ว่าง = ลบ) — ไม่ส่ง URL กลับ ไม่เขียนลง log
        const { url } = await readJson(req);
        if (url !== '' && !(typeof url === 'string' && DISCORD_RE.test(url.trim()))) return sendJson(res, 400, { ok: false, error: 'URL ไม่ใช่ Discord webhook (ต้องเป็น https://discord.com/api/webhooks/…)' });
        updateConfig({ discordWebhook: url.trim() });
        return sendJson(res, 200, { ok: true, discordSet: !!url });
      }
      case '/discord-test': {
        if (!CONFIG.discordWebhook) return sendJson(res, 400, { ok: false, error: 'ยังไม่ได้ตั้ง webhook' });
        const r = await sendDiscord('ทดสอบแจ้งเตือนจาก Lumivara Multi-Launcher (' + thaiTime() + ')');
        return sendJson(res, 200, r.ok ? { ok: true } : { ok: false, error: r.error });
      }
      case '/shutdown':
        sendJson(res, 200, { ok: true });
        setTimeout(() => process.exit(0), 200);
        return;
    }
    sendJson(res, 404, { ok: false, error: 'not found' });
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message });
  }
});

const openBrowser = () => exec(`start "" "http://localhost:${PORT}"`);

server.on('error', (err) => {
  // launcher เปิดอยู่แล้ว (เช่น ดับเบิลคลิก shortcut ซ้ำ) → แค่เปิดหน้าเว็บของตัวที่รันอยู่ แล้วออก
  if (err.code === 'EADDRINUSE') {
    console.log(`พอร์ต ${PORT} ถูกใช้อยู่ — เปิดหน้าเว็บของ launcher ที่รันอยู่แทน`);
    openBrowser();
    setTimeout(() => process.exit(0), 1000);
    return;
  }
  throw err;
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Lumivara Multi-Launcher: http://localhost:${PORT}`);
  openBrowser();
  autoStartScreens();
  setInterval(autoAfkTick, 5000);
  setInterval(worldBossTick, 5000);
  setInterval(farmTick, 5000);
  setInterval(dungeonTick, 15000);
  setInterval(botWatchTick, 15000);
  setInterval(alertWatchTick, 5000);
  setInterval(flushAlerts, 1000);
});
