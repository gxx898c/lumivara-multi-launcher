// สคริปต์หน้า web console: โหลดการตั้งค่าจาก GET /config สร้างแถวจอ แล้วคุยกับ server.js
// ทุกคำขอส่ง header X-Lumivara (server ปฏิเสธคำขอที่ไม่มี — กันเว็บอื่นสั่งจอเกม)
'use strict';

const $ = (id) => document.getElementById(id);
const logEl = $('log');
const rowList = $('rowList');
const startPip = $('startPip');
const displaySelect = $('displaySelect');
const H = { 'X-Lumivara': '1', 'Content-Type': 'application/json' };
const get = (url) => fetch(url, { headers: H }).then((r) => r.json());
const post = (url, body) => fetch(url, { method: 'POST', headers: H, body: JSON.stringify(body || {}) }).then((r) => r.json());
const lsGet = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
const ICONS = { // lucide, ใช้ผ่าน ic() — currentColor, aria-hidden
  sword: '<path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-8 9-4.5-1.5-8-4-8-9V6c3 0 6-1.5 8-3 2 1.5 5 3 8 3z"/>',
  crown: '<path d="m2 5 5 5 5-7 5 7 5-5-3 12H5zM5 21h14"/>',
  shirt: '<path d="M16 3h3l3 5-4 2v11H6V10L2 8l3-5h3a4 4 0 0 0 8 0z"/>',
  cloak: '<path d="M9 5a3 3 0 0 1 6 0l5 16H4zM12 8v13"/>',
  boot: '<path d="M7 3h7v9l4 2.5a4 4 0 0 1 2 3.5v3H7zM7 17h12"/>',
  gem: '<path d="M6 3h12l4 6-10 12L2 9zM2 9h20M9 9l3 12 3-12"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94z"/>',
  xcircle: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/>',
  skull: '<circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><path d="M8 20v2h8v-2M12.5 17l-.5-1-.5 1h1z"/><path d="M16 20a2 2 0 0 0 1.56-3.25 8 8 0 1 0-11.12 0A2 2 0 0 0 8 20"/>',
  wheat: '<path d="M2 22 16 8M3.47 12.53 5 11l1.53 1.53a3.5 3.5 0 0 1 0 4.94L5 19l-1.53-1.53a3.5 3.5 0 0 1 0-4.94ZM7.47 8.53 9 7l1.53 1.53a3.5 3.5 0 0 1 0 4.94L9 15l-1.53-1.53a3.5 3.5 0 0 1 0-4.94ZM11.47 4.53 13 3l1.53 1.53a3.5 3.5 0 0 1 0 4.94L13 11l-1.53-1.53a3.5 3.5 0 0 1 0-4.94Z"/>',
  castle: '<path d="M22 20v-9H2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2Z"/><path d="M18 11V4H6v7M15 22v-4a3 3 0 0 0-3-3 3 3 0 0 0-3 3v4M22 11V9M2 11V9M6 4V2M18 4V2M10 4V2M14 4V2"/>',
};
const ic = (k) => '<svg class="i ic" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[k] + '</svg>';
// log = ส่งเข้ากระดิ่งแจ้งเตือน (imp = สำคัญ: บอทหยุด/ตาย/จอปิดเอง ฯลฯ) และอ่านออกเสียงผ่าน #log (aria-live)
const NOTI_MAX = 100;
let notis = [], notiUnread = 0;
try { notis = JSON.parse(lsGet('lumivaraNoti') || '[]'); notiUnread = Number(lsGet('lumivaraNotiUnread')) || 0; } catch (_) {}
if (!Array.isArray(notis)) notis = [];
function renderNoti() {
  const b = $('notiBadge');
  b.hidden = !notiUnread;
  b.textContent = notiUnread > 99 ? '99+' : notiUnread;
  $('notiBtn').setAttribute('aria-label', 'การแจ้งเตือน' + (notiUnread ? ' ยังไม่อ่าน ' + notiUnread : ''));
  $('notiEmpty').hidden = !!notis.length;
  if (!$('notiPop').matches(':popover-open')) return;
  const ol = $('notiList');
  ol.textContent = '';
  for (const x of notis) {
    const li = document.createElement('li'), t = document.createElement('time'), s = document.createElement('span');
    li.className = x.imp ? 'imp' : '';
    t.textContent = x.t; s.textContent = x.text;
    li.append(t, s);
    ol.appendChild(li);
  }
}
function log(text, imp) {
  logEl.textContent = text;
  notis.unshift({ t: new Date().toLocaleTimeString('th-TH', { hour12: false }), text, imp: !!imp });
  if (notis.length > NOTI_MAX) notis.length = NOTI_MAX;
  if ($('notiPop').matches(':popover-open')) notiUnread = 0; else notiUnread++;
  lsSet('lumivaraNoti', JSON.stringify(notis)); lsSet('lumivaraNotiUnread', String(notiUnread));
  renderNoti();
}
const fail = (err) => log('เชื่อมต่อ server ไม่ได้: ' + err);
const rowOf = (el) => el.closest('.row');

// ป้าย 📁 บอกว่าจอนี้ (ชื่อจอ) ใช้โฟลเดอร์ข้อมูลไหน เช่น AFK_01 → 📁 Instance1
function setFolder(row, dir) {
  const el = row.querySelector('.folder');
  el.innerHTML = ic('folder') + '<span></span>'; // ครั้งเดียวต่อแถว
  el.lastChild.textContent = dir.split(/[\\/]/).pop();
  el.title = 'โฟลเดอร์ข้อมูลจอนี้: ' + dir;
}

const MENU_W = 240; // ต้องตรงกับ .menu width ใน style.css
// เมนูวางตำแหน่งตายตัวบนจอ — เลื่อนหน้าแล้วปิดเมนูไป ไม่ให้ลอยค้างห่างจากแถว
// (การเลื่อนข้างในเมนูเองไม่ปิด)
addEventListener('scroll', (e) => { if (!e.target.closest?.('.menu')) document.querySelectorAll('.menu:popover-open').forEach((m) => m.hidePopover()); }, true);

// --- สร้างหน้าจากการตั้งค่า ---
function addRow(n, cfg) {
  const row = $('rowTpl').content.firstElementChild.cloneNode(true);
  row.dataset.n = n;
  row.querySelector('.num').textContent = n;
  setFolder(row, cfg.dirs[n]);
  const inp = row.querySelector('.title-input');
  inp.value = cfg.titles[n] || 'Lumivara #' + n;
  row.querySelector('.auto-cb').checked = cfg.autoStart.includes(n);
  row.querySelector('.wb-cb').checked = cfg.worldBoss.includes(n);
  // launcher รุ่นก่อน (ยังไม่รีสตาร์ต) ไม่ส่ง farm มา — หน้าต้องยังโหลดได้
  // รายการแผนที่โหลดตอนเปิดเมนู (fillMaps) — ก่อนนั้นใส่แค่แผนที่ที่ตั้งไว้ (ชื่อเป็น id) ให้ค่าไม่หาย
  const farm = (cfg.farm || {})[n], fm = row.querySelector('.farm-map');
  if (farm) {
    fm.add(new Option(farm.area, farm.area));
    fm.value = farm.area; row.querySelector('.farm-x').value = farm.x ?? ''; row.querySelector('.farm-y').value = farm.y ?? '';
    row.querySelector('.farm-auto').checked = farm.auto;
  }
  // เมนู ⋮ = popover (ลอยอยู่ชั้นบนสุด ไม่โดนตัดขอบ คลิกข้างนอก/Esc ปิดเอง) วางใต้ปุ่ม ชิดขวา
  const more = row.querySelector('.more-btn'), menu = row.querySelector('.menu');
  more.popoverTargetElement = menu;
  menu.addEventListener('beforetoggle', (e) => {
    more.classList.toggle('on', e.newState === 'open');
    if (e.newState !== 'open') return;
    fillMaps(fm);
    const b = more.getBoundingClientRect();
    menu.style.left = Math.max(8, b.right - MENU_W) + 'px';
    menu.style.top = b.bottom + 4 + 'px';
  });
  menu.addEventListener('toggle', (e) => { // ต้องรู้ความสูงจริงก่อน: ใต้ปุ่มพอ → ใต้ปุ่ม, ไม่พอ → ด้านที่มีที่มากกว่า; สูงเกิน → max-height + เลื่อนในเมนู
    if (e.newState !== 'open') return;
    const b = more.getBoundingClientRect(), M = 8;
    menu.style.maxHeight = '';
    const h = menu.offsetHeight, below = innerHeight - b.bottom - 4 - M, above = b.top - 4 - M;
    const down = h <= below || below >= above, room = Math.max(120, down ? below : above), hh = Math.min(h, room);
    menu.style.maxHeight = room + 'px';
    menu.style.top = Math.min(Math.max(M, down ? b.bottom + 4 : b.top - 4 - hh), innerHeight - M - hh) + 'px';
  });
  rowList.appendChild(row);
  // ย้ายชื่อเดิมที่เคยเก็บในเบราว์เซอร์ (รุ่นก่อน) ไป config.json ครั้งเดียว
  const old = lsGet('lumivaraTitle_' + n);
  if (!cfg.titles[n] && old && old.trim()) { inp.value = old; saveTitle(inp); }
  return row;
}

// + เพิ่มจอ: server ให้เบอร์ที่เคยลบไว้กลับมาก่อน ไม่งั้นเบอร์ใหม่ — ต่อแถวท้ายสุด ไม่โหลดหน้าใหม่
function addScreen() {
  const btn = $('addScreen');
  btn.disabled = true;
  post('/add-screen')
    .then((data) => {
      if (!data.ok) return log(data.error);
      return get('/config').then((cfg) => {
        const row = addRow(data.n, cfg);
        row.classList.add('row-enter');
        renderDmgScreens();
        row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        log('เพิ่มจอที่ ' + data.n + ' แล้ว');
        refreshStatus();
      });
    })
    .catch(fail)
    .finally(() => { btn.disabled = false; });
}

// ลบจอ (ปุ่มในแถว): ยืนยันก่อน แล้วซ่อนแถวนั้น — ไม่ลบโฟลเดอร์ข้อมูล
function removeScreen(n, btn) {
  const name = nameOf(n);
  if (!confirm('ลบจอที่ ' + n + ' "' + name + '" ออกจากหน้านี้?\n\nโฟลเดอร์ข้อมูล (ล็อกอิน/ตัวละคร) ยังเก็บไว้ไม่ถูกลบ\nกด "+ เพิ่มจอ" เพื่อเอาจอนี้กลับมาได้')) return;
  btn.disabled = true;
  post('/remove/' + n)
    .then((data) => {
      if (!data.ok) { btn.disabled = false; return log(data.error); }
      const row = rowOf(btn);
      log('ลบจอที่ ' + n + ' "' + name + '" ออกจากหน้าแล้ว (ข้อมูลยังอยู่)');
      if (dmg.n === n) { dmg.n = ''; lsSet('lumivaraDmgScreen', ''); }
      const done = () => { if (row.isConnected) { row.remove(); renderDmgScreens(); refreshStatus(); } };
      // ปิด "Animation effects" ใน Windows (= prefers-reduced-motion) → ลบทันที
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return done();
      // หุบจากความสูงจริงของแถว + จางออก — ตั้งเวลาสำรองไว้เผื่อแท็บอยู่เบื้องหลัง (แอนิเมชันหยุดเดิน)
      row.style.overflow = 'hidden';
      row.style.pointerEvents = 'none';
      row.animate(
        [{ opacity: 1, height: row.offsetHeight + 'px' },
          { opacity: 0, height: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '-8px' }],
        { duration: 180, easing: 'ease-out' }
      ).finished.then(done, done);
      setTimeout(done, 300);
    })
    .catch((err) => { btn.disabled = false; fail(err); });
}

function showDiscord(set) {
  $('discordInfo').textContent = set ? 'ตั้ง webhook ไว้แล้ว (เก็บในเครื่องนี้ ไม่แสดง URL) — ส่งจาก launcher แม้ปิดหน้านี้' : 'ยังไม่ได้ตั้ง · สร้างใน Discord: ตั้งค่าช่อง → Integrations → Webhooks → New Webhook → Copy Webhook URL';
  $('discordTest').disabled = $('discordClear').disabled = !set;
}
function fillSettings(cfg) {
  notifyEv = cfg.notifyEvents || notifyEv;
  const body = $('evBody');
  body.textContent = '';
  for (const ev of cfg.notifyEventList || []) {
    const tr = body.insertRow();
    tr.insertCell().textContent = ev.label;
    for (const ch of ['discord', 'browser']) {
      const cb = Object.assign(document.createElement('input'), { type: 'checkbox', checked: notifyEv[ch].includes(ev.key) });
      cb.dataset.ch = ch; cb.dataset.key = ev.key; cb.setAttribute('aria-label', ev.label + ' — ' + (ch === 'discord' ? 'Discord' : 'เบราว์เซอร์/เสียง'));
      tr.insertCell().appendChild(cb);
    }
  }
  for (const v of cfg.bwChoices || [0]) $('cfgBotWatch').add(new Option(v ? v + ' นาที' : 'ปิด', v, false, v === cfg.botWatchMin));
  showDiscord(cfg.discordSet);
  $('cfgExePath').value = cfg.exePath;
  $('cfgInstancesDir').value = cfg.instancesDir;
  for (const v of cfg.fpsChoices) {
    const o = new Option(v ? v + ' FPS' : 'ไม่จำกัด (ค่าเดิม)', v, false, v === cfg.hiddenFps);
    $('cfgFps').appendChild(o);
  }
  $('addScreen').title = 'เพิ่มจอต่อท้าย — ได้จอที่เคยลบไว้กลับมาก่อน (สูงสุด ' + cfg.maxInstances + ' จอ)';
}

// --- สถานะ ---
const openNow = new Set(); // เลขจอ (string) ที่เปิดอยู่ จาก /status ล่าสุด
const dgDays = {}; // เลขจอ → dgDay ของจอ (รอบดันที่ลงแล้ววันนี้; undefined = client เก่า)
const verOf = {}; // เวอร์ชันโค้ดหน้าต่างเกมของแต่ละจอ (0 = ปิด)
let clientVersion = 1; // เวอร์ชันโค้ดหน้าต่างเกมที่ launcher ต้องการ (จาก /config)

// st = สถานะจาก /status (null = จอปิดอยู่)
function setRowState(n, st) {
  n = String(n);
  if (st) openNow.add(n); else openNow.delete(n);
  verOf[n] = st ? st.ver || 1 : 0;
  dgRun[n] = st && st.dungeonLast && st.dungeonLast.run ? st.dungeonLast.run : null;
  dgDays[n] = st ? st.dgDay : undefined;
  const row = rowList.querySelector('.row[data-n="' + n + '"]');
  if (!row) return;
  const btn = row.querySelector('.toggle-btn');
  btn.dataset.state = st ? 'open' : 'closed';
  btn.setAttribute('aria-checked', st ? 'true' : 'false');
  btn.title = btn.ariaLabel = (st ? 'ปิดจอ ' : 'เปิดจอ ') + n;
  if (btn.dataset.want === btn.dataset.state) { delete btn.dataset.want; btn.classList.remove('busy'); } // /status ยืนยันแล้ว
  row.classList.toggle('is-open', !!st); // แถบสถานะซ้ายของการ์ด: เขียว = เปิดอยู่
  const on = st ? { pip: st.pip, fullscreen: st.fullscreen, toggleHide: st.hidden, mute: st.muted || st.hidden } : {};
  row.querySelectorAll('[data-act]').forEach((b) => {
    b.disabled = !st || (st.hidden && (b.dataset.act === 'pip' || b.dataset.act === 'fullscreen'));
    b.classList.toggle('on', !!on[b.dataset.act]);
  });
  const hb = row.querySelector('[data-act="toggleHide"]'), hid = !!(st && st.hidden); // ไอคอนสองแบบอยู่ใน template แล้ว สลับด้วย data-alt
  hb.toggleAttribute('data-alt', hid);
  hb.title = hb.ariaLabel = hid ? 'แสดงหน้าต่าง (F8)' : 'ซ่อนหน้าต่าง (F8)';
  row.querySelector('[data-act="mute"]').textContent = st && st.muted ? 'เปิดเสียง' : 'ปิดเสียง';
  row.querySelector('.backup-btn').disabled = !!st;
  row.querySelector('.remove-btn').disabled = !!st; // ลบได้เฉพาะตอนปิดจอ
  if (st && typeof st.paused === 'boolean') { if (st.paused) paused.add(n); else paused.delete(n); }
  const isPz = paused.has(n);
  row.classList.toggle('paused', isPz);
  row.querySelector('.pause-tag').hidden = !isPz;
  const pb = row.querySelector('.pause-btn');
  pb.classList.toggle('paused', isPz);
  pb.toggleAttribute('data-alt', isPz);
  pb.title = pb.ariaLabel = isPz ? 'ให้ auto ทำงานต่อ' : 'หยุด auto';
  const db = row.querySelector('.dg-daily'), dwhy = !st ? 'เปิดจอนี้ก่อน' : isPz ? 'จอนี้หยุด auto อยู่' : dgRun[n] ? 'กำลังลงดันอยู่' : '';
  db.disabled = !!dwhy;
  db.title = dwhy ? 'ลง Daily ตอนนี้ไม่ได้: ' + dwhy : 'ลง Daily ตอนนี้: ลงทุกดันที่เหลือโควตาวันนี้ ดันละ 1 รอบ ด้วยระดับที่ตั้งไว้ (ไม่เปลี่ยนค่าที่บันทึกไว้)';
  // เวอร์ชันโค้ดหน้าต่างเกมของจอนี้ (ขวาของชื่อจอ) — สีส้มถ้าเก่ากว่าที่ launcher ต้องการ
  const ver = row.querySelector('.ver');
  ver.textContent = st ? 'v' + (st.ver || 1) : '';
  ver.classList.toggle('old', !!st && (st.ver || 1) < clientVersion);
  ver.title = st ? 'โค้ดหน้าต่างเกม v' + (st.ver || 1) + ' (launcher ต้องการ v' + clientVersion + ')' : 'เวอร์ชันโค้ดหน้าต่างเกมของจอนี้ (แสดงเมื่อจอเปิดอยู่)';
  const stats = row.querySelector('.stats');
  // ส่วนป้าย (badge) กับตัวเลข (nums) แยกกัน — ตัวเลขเปลี่ยนทุก 2 วินาที แต่ป้ายสร้างใหม่เฉพาะตอนสถานะเปลี่ยน
  // (เดิมสร้างปุ่มใหม่ทุกรอบ ถ้ารอบอัปเดตมาตรงกลางการคลิก ปุ่มเดิมหายไปและการคลิกหายเงียบ)
  if (!stats.firstChild) stats.innerHTML = '<span class="badge"></span><span class="nums"></span>';
  const badge = stats.querySelector('.badge'), nums = stats.querySelector('.nums');
  // จอที่เปิดไว้ก่อนอัปเดตยังรันโค้ดเก่า — คำสั่งใหม่ (เช่น AFK) ใช้ไม่ได้จนกว่าจะปิด-เปิดใหม่
  // กดป้ายนี้ = ปิดแล้วเปิดจอใหม่ให้อัตโนมัติ (launcher ทำทั้งลำดับ)
  const mode = !st ? '' : restarting.has(n) ? 'restarting' : (st.ver || 1) < clientVersion ? 'outdated' : '';
  if (badge.dataset.mode !== mode) {
    badge.dataset.mode = mode;
    badge.innerHTML = mode === 'restarting' ? '<span class="warn">⟳ กำลังปิด-เปิดใหม่…</span> · '
      : mode === 'outdated' ? '<button class="update-btn" title="จอนี้เปิดไว้ก่อนอัปเดต ยังใช้โค้ดหน้าต่างเกมรุ่นเก่า — คลิกเพื่อปิดแล้วเปิดใหม่ให้อัตโนมัติ (ข้อมูลล็อกอินไม่หาย)">⟳ ปิด-เปิดใหม่</button> · '
      : '';
  }
  if (!st) {
    if (prevSt[n] && !expectClose.has(n) && !restarting.has(n)) notify('จอ "' + nameOf(n) + '" ปิดไปเอง', 'closed');
    delete prevSt[n]; expectClose.delete(n);
    row.querySelector('.live').textContent = ''; nums.textContent = ''; stats.title = ''; botAlerts.delete(n); lastBot[n] = null; row.classList.remove('bot-alert'); return;
  }
  // สถานะบอท (Auto Play) จาก #bot-status ในเกม: ▶ ทำงาน · ■ หยุด (แดง = เพิ่งหยุดจากที่เคยทำงาน → แจ้งเตือน) · 🌙 หน้าประหยัดพลังงาน
  const bot = st.bot;
  if (lastBot[n] === 'running' && bot === 'stopped' && !isPz && !st.botQuiet) { // จอที่หยุด auto อยู่ = ผู้ใช้คุมเอง ไม่ต้องแจ้ง
    botAlerts.add(n);
    notify('บอทจอ "' + nameOf(n) + '" หยุดทำงาน', 'botStop');
  }
  if (bot === 'running' || isPz) botAlerts.delete(n);
  // แจ้งเฉพาะตอนสถานะเปลี่ยน (รอบแรกที่เห็นจอ = แค่จำไว้)
  const pv = prevSt[n], dgf = st.dungeonLast;
  if (pv) {
    if (st.botStopLong && !pv.long && !isPz) notify('บอทจอ "' + nameOf(n) + '" หยุดค้างนานเกิน 2 นาทีระหว่างดัน/บอส/งานของ launcher', 'botStop');
    if (st.dead && !pv.dead && st.area !== 'breach') notify('ตัวละครจอ "' + nameOf(n) + '" ตาย', 'dead');
    if (st.recovering && !pv.recovering) notify('จอ "' + nameOf(n) + '" ค้าง กำลังกู้คืน', 'recover');
    const who = 'จอ "' + nameOf(n) + '" ';
    if (dgf && dgf.at !== pv.dgAt && !dgRun[n]) { // ผลสุดท้ายของงานดัน (ระหว่างรันข้าม)
      if (!dgf.ok) notify(who + 'ลงดันไม่ได้: ' + dgf.msg, /ตั๋ว|Ticket|Silver/.test(dgf.msg) ? 'dgTicket' : 'dgFail');
      else if (/^ลงดันครบ/.test(dgf.msg)) notify(who + dgf.msg, 'dgDone');
    }
    const wbf = st.worldBossLast, ff = st.farmLast;
    if (wbf && wbf.at !== pv.wbAt) {
      if (!wbf.ok) notify(who + 'เข้า World Boss ไม่สำเร็จ: ' + wbf.msg, 'wbFail');
      else if (/^เข้ามิติ/.test(wbf.msg)) notify(who + wbf.msg, 'wbOk');
    }
    if (ff && !ff.ok && ff.at !== pv.farmAt) notify(who + 'ไปจุดฟาร์มไม่สำเร็จ: ' + ff.msg, 'farmFail');
  }
  prevSt[n] = { long: !!st.botStopLong, dead: !!st.dead, recovering: !!st.recovering, dgAt: dgf && dgf.at, wbAt: (st.worldBossLast || {}).at, farmAt: (st.farmLast || {}).at };
  if (bot) lastBot[n] = bot;
  row.classList.toggle('bot-alert', botAlerts.has(n)); // แดง = บอทเพิ่งหยุด
  const botHtml = bot === 'running' ? '<span class="bot on" title="Auto Play ทำงานอยู่">▶</span> '
    : bot === 'stopped' ? '<span class="bot ' + (botAlerts.has(n) ? 'alert' : 'off') + '" title="Auto Play หยุดอยู่' + (botAlerts.has(n) ? ' — เพิ่งหยุดจากที่เคยทำงาน' : '') + '">■</span> ' : '';
  const bwl = st.botWatchLast;
  if (bwl && bwl.at !== bwSeen[n]) { // ระบบแก้บอทให้ — ลงกระดิ่ง (ครั้งแรกที่เห็นหลังเปิดหน้า ไม่ลงซ้ำ)
    if (n in bwSeen) { notify('จอ "' + nameOf(n) + '": ' + bwl.msg, bwl.ok ? 'botFixed' : 'botStuck'); }
    bwSeen[n] = bwl.at;
  }
  const afk = st.autoAfkLast, wb = st.worldBossLast, farm = st.farmLast, dg = st.dungeonLast;
  if (dgDialog.open && dgDialog.dataset.n === String(n)) { showDgStatus(dg); showDgLeft(st.dgDay); }
  nums.innerHTML = botHtml + (st.saver ? '<span title="อยู่หน้าประหยัดพลังงาน (Battery saver)">' + ic('moon') + '</span> ' : '')
    + st.mem + ' MB · CPU ' + st.cpu + '%'
    + (st.recovering ? ' · <span class="warn">กำลังกู้คืน…</span>' : st.recoveries ? ' · <span class="warn">กู้คืน ' + st.recoveries + '</span>' : '')
    + (bwl && bwl.ok && Date.now() - bwl.at < 600000 ? ' · <span title="' + bwl.msg.replace(/["<>]/g, '') + '">' + ic('wrench') + ' แก้บอทให้</span>' : '')
    + (afk && !afk.ok ? ' · <span class="warn" title="AFK อัตโนมัติไม่สำเร็จ: ' + afk.msg.replace(/"/g, '') + '">' + ic('xcircle') + ' AFK</span>' : '')
    + (st.area === 'breach' ? ' · <span title="อยู่ในมิติ World Boss">' + ic('skull') + ' บอสโลก</span>' : '')
    + (st.worldBossQuota ? ' · <span'
      + ' title="World Boss วันนี้ (นับใหม่เที่ยงคืนเวลาไทย) · ' + (st.worldBossQuota.src === 'game' ? 'ตัวเลขจากเกม' : 'launcher นับเอง (ยังไม่ได้อ่านจากเกม)')
      + (st.worldBossQuota.used >= st.worldBossQuota.limit ? ' · ได้รางวัลครบแล้ว แต่ยังเข้าทุกรอบ' : '') + '">WB ' + st.worldBossQuota.used + '/' + st.worldBossQuota.limit + '</span>' : '')
    + (wb && !wb.ok ? ' · <span class="warn" title="เข้า World Boss ไม่สำเร็จ: ' + wb.msg.replace(/["<>]/g, '') + '">' + ic('xcircle') + ' WB</span>' : '')
    + (farm && farm.running ? ' · <span title="กำลังไปจุดฟาร์ม">' + ic('wheat') + ' กำลังไปจุด…</span>'
      : farm && !farm.ok ? ' · <span class="warn" title="ไปจุดฟาร์มไม่สำเร็จ: ' + farm.msg.replace(/["<>]/g, '') + '">' + ic('xcircle') + ' ฟาร์ม</span>' : '')
    + (dg && dg.run ? ' · <span title="' + dg.msg.replace(/["<>]/g, '') + '">' + ic('castle') + ' ดัน ' + dg.run.done + '/' + dg.run.total + '</span>'
      : dg && !dg.ok ? ' · <span class="warn" title="ลงดันไม่สำเร็จ: ' + dg.msg.replace(/["<>]/g, '') + '">' + ic('xcircle') + ' ดัน</span>' : '');
  stats.title = (bot ? 'Auto Play: ' + (bot === 'running' ? 'ทำงาน' : 'หยุด') + ' · ' : '') + (st.saver ? 'หน้าประหยัดพลังงาน · ' : '') + stats.textContent.replace(/^[▶■\s]+/u, '')
    + (afk ? '\nAFK อัตโนมัติล่าสุด ' + new Date(afk.at).toLocaleTimeString('th-TH') + ': ' + afk.msg : '')
    + (wb ? '\nWorld Boss ล่าสุด ' + new Date(wb.at).toLocaleTimeString('th-TH') + ': ' + wb.msg : '')
    + (farm ? '\nจุดฟาร์มล่าสุด ' + new Date(farm.at).toLocaleTimeString('th-TH') + ': ' + farm.msg : '')
    + (dg ? '\nดันเจี้ยนล่าสุด ' + new Date(dg.at).toLocaleTimeString('th-TH') + ': ' + dg.msg : '');
}

let lastOpenKey = '';

// แจ้งเตือนบอทหยุด: จอที่ Auto Play เพิ่งเปลี่ยนจากทำงาน → หยุด (หายเมื่อกลับมาทำงานหรือปิดจอ) · แสดงจำนวนในชื่อแท็บเบราว์เซอร์ด้วย
const lastBot = {}, botAlerts = new Set();
const paused = new Set(); // จอที่หยุด auto อยู่ (ตั้งจาก cfg.paused แล้วซิงก์จาก /status)
const bwSeen = {}; // n → เวลาของ botWatchLast ที่แสดงแล้ว (ไม่เติมตอนเปิดหน้า: เห็นครั้งแรก = แค่จำ)
const prevSt = {}, expectClose = new Set(); // สถานะรอบก่อนของแต่ละจอ / จอที่ผู้ใช้สั่งปิดเอง (ไม่แจ้งว่าปิดไปเอง)

// --- แจ้งเตือน: Notification API + เสียง WebAudio (ไม่มีไฟล์เสียง) · เปิด/ปิดใน "ตั้งค่า" เก็บใน localStorage
const notif = { on: lsGet('lumivaraNotify') === '1', sound: lsGet('lumivaraSound') === '1' };
let audioCtx = null;
function beep() {
  try {
    audioCtx = audioCtx || new AudioContext();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.value = 880; g.gain.value = 0.15;
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + 0.25);
  } catch (_) {}
}
let notifyEv = { discord: [], browser: [] }; // เหตุการณ์ที่เลือกไว้ (จาก cfg.notifyEvents)
// กระดิ่ง (log) เก็บทุกข้อความ · เสียง/แจ้งเตือนเบราว์เซอร์เฉพาะเหตุการณ์ที่ติ๊กไว้ในตาราง (key ว่าง = ส่งเสมอ)
function notify(text, key) {
  log(text, true);
  if (key && !notifyEv.browser.includes(key)) return;
  if (notif.sound) beep();
  if (notif.on && window.Notification && Notification.permission === 'granted') new Notification('Lumivara Multi-Launcher', { body: text });
}
function showNotifInfo() {
  $('notifInfo').textContent = !window.Notification ? 'เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือน'
    : notif.on && Notification.permission === 'denied' ? 'เบราว์เซอร์ไม่อนุญาตการแจ้งเตือน — เปิดได้ที่ไอคอนข้างช่อง URL แล้วโหลดหน้าใหม่' : '';
}
function setPaused(n, on) {
  return post('/pause/' + n, { on }).then((data) => {
    if (!data.ok) return log(data.error);
    if (on) paused.add(n); else paused.delete(n);
    log(on ? 'จอที่ ' + n + ' หยุด auto ชั่วคราว (ฟาร์ม/World Boss/ดัน/AFK) — กดอีกครั้งให้ทำงานต่อ' : 'จอที่ ' + n + ' กลับมาทำงานอัตโนมัติตามที่ตั้งไว้');
    refreshStatus();
  }).catch(fail);
}
const BASE_TITLE = document.title;
function updateAlertTitle() {
  document.title = (botAlerts.size ? '(' + botAlerts.size + ' บอทหยุด) ' : '') + BASE_TITLE;
}

function refreshStatus() {
  get('/status')
    .then((data) => {
      let open = 0, mem = 0, cpu = 0, running = 0, online = null;
      outdatedNow = [];
      Object.keys(data).forEach((n) => {
        setRowState(n, data[n]);
        if (data[n]) {
          open++; mem += data[n].mem; cpu += data[n].cpu;
          if (data[n].bot === 'running') running++;
          if (typeof data[n].online === 'number') online = Math.max(online || 0, data[n].online); // ทุกจอเห็นเลขเดียวกัน
          if ((data[n].ver || 1) < clientVersion) outdatedNow.push(n);
        }
      });
      // การ์ดตัวเลขบนสุด
      $('kpiOpen').textContent = open;
      $('kpiOpenOf').textContent = 'จาก ' + rowList.children.length + ' จอ';
      $('kpiBot').textContent = running;
      $('kpiAlert').textContent = botAlerts.size;
      $('kpiAlertCard').classList.toggle('active', botAlerts.size > 0);
      $('kpiMem').textContent = (mem / 1024).toFixed(1);
      $('kpiCpu').textContent = cpu.toFixed(1);
      $('kpiOnline').textContent = online === null ? '–' : online.toLocaleString('en-US');
      updateAlertTitle();
      renderFooter();
      // จอเปิด/ปิดเปลี่ยน → อัปเดต ● ○ ในตัวเลือกจอของแถบดาเมจ (ไม่สร้างใหม่ทุกรอบ — dropdown ที่เปิดค้างจะได้ไม่ปิดเอง)
      const openKey = [...openNow].sort().join();
      if (openKey !== lastOpenKey) { lastOpenKey = openKey; renderDmgScreens(); }
      // ปุ่ม "อัปเดตจอที่เก่า (N)" แสดงเมื่อมีจอใช้โค้ดหน้าต่างเกมรุ่นเก่า
      const ub = $('updateAll');
      ub.hidden = !outdatedNow.length && !updatingAll;
      if (!updatingAll) ub.textContent = '⟳ อัปเดตจอที่เก่า (' + outdatedNow.length + ')';
      if (open && !displaySelect.options.length) loadDisplays();
    })
    .catch(() => {});
}

// รายชื่อจอภาพ (ต้องมีจอเกมเปิดอยู่อย่างน้อย 1 จอ) — แสดงตัวเลือกเมื่อมีมากกว่า 1 จอ
function loadDisplays() {
  get('/displays').then((list) => {
    if (!Array.isArray(list) || !list.length) return;
    displaySelect.innerHTML = '';
    const saved = lsGet('lumivaraDisplay');
    for (const d of list) {
      const selected = saved ? String(d.id) === saved : d.primary;
      displaySelect.appendChild(new Option(d.label + (d.primary ? ' — จอหลัก' : ''), d.id, false, selected));
    }
    displaySelect.hidden = list.length < 2;
  }).catch(() => {});
}

// --- คำสั่งของแต่ละจอ ---
// ชื่อจอเก็บใน config.json — แก้แล้วบันทึกทันที (ถ้าจอเปิดอยู่ title หน้าต่างเปลี่ยนตาม)
function saveTitle(inp) {
  const n = rowOf(inp).dataset.n;
  return post('/title/' + n, { title: inp.value })
    .then((data) => {
      if (!data.ok) return log('จอที่ ' + n + ': ' + data.error);
      inp.value = data.title;
      renderDmgScreens();
      log('จอที่ ' + n + ': ตั้งชื่อ "' + data.title + '" แล้ว');
    })
    .catch(fail);
}

function openInstance(n) {
  return post('/launch/' + n, { pip: startPip.checked })
    .then((data) => {
      log(data.ok ? 'กำลังเปิดจอที่ ' + n : 'จอที่ ' + n + ' ผิดพลาด: ' + data.error);      setTimeout(refreshStatus, 1500);
    })
    .catch(fail);
}

function instanceAction(n, act) {
  return post('/instance/' + n + '/' + act)
    .then((data) => {
      if (!data.ok) return log('จอที่ ' + n + ' ทำคำสั่งไม่สำเร็จ: ' + data.error);
      setRowState(n, act === 'quit' ? null : data.state);
      if (act === 'quit') log('ปิดจอที่ ' + n + ' แล้ว');
    })
    .catch(fail);
}

// ปิด-เปิดจอใหม่เพื่อใช้โค้ดหน้าต่างเกมล่าสุด (กดจากป้าย "⟳ ปิด-เปิดใหม่")
const restarting = new Set();
let outdatedNow = [], updatingAll = false;

// "⟳ อัปเดตจอที่เก่า (N)": ปิด-เปิดใหม่ทุกจอที่ใช้โค้ดเก่า ทีละจอตามลำดับแถว (ไม่ให้เครื่องอืดจากเปิดพร้อมกัน)
async function restartOutdated() {
  const order = Array.from(rowList.children, (r) => r.dataset.n);
  const todo = order.filter((n) => outdatedNow.includes(n));
  if (!todo.length || updatingAll) return;
  if (!confirm('ปิดแล้วเปิดใหม่ ' + todo.length + ' จอที่ใช้โค้ดเก่า ทีละจอ?\n' + todo.map(nameOf).join(', ') + '\nเกมในจอเหล่านี้จะโหลดใหม่ (ข้อมูลล็อกอินไม่หาย)')) return;
  updatingAll = true;
  const ub = $('updateAll');
  ub.disabled = true;
  const failed = [];
  for (const [i, n] of todo.entries()) {
    ub.textContent = '⟳ กำลังอัปเดต ' + (i + 1) + '/' + todo.length + ' …';
    restarting.add(n);
    refreshStatus();
    try {
      const data = await post('/restart/' + n);
      if (!data.ok) failed.push(nameOf(n) + ' (' + data.error + ')');
    } catch (err) { failed.push(nameOf(n) + ' (' + err + ')'); }
    restarting.delete(n);
  }
  updatingAll = false;
  ub.disabled = false;
  log(failed.length ? 'อัปเดตแล้ว ' + (todo.length - failed.length) + '/' + todo.length + ' จอ · ไม่สำเร็จ: ' + failed.join(', ') : 'อัปเดตครบ ' + todo.length + ' จอแล้ว');
  setTimeout(refreshStatus, 1500);
}
function restartScreen(n) {
  if (restarting.has(n)) return;
  if (!confirm('ปิดแล้วเปิดจอ "' + nameOf(n) + '" ใหม่ เพื่อใช้โค้ดล่าสุด?\nเกมในจอนี้จะโหลดใหม่ (ข้อมูลล็อกอินไม่หาย)')) return;
  restarting.add(n);
  log('กำลังปิด-เปิดจอ "' + nameOf(n) + '" ใหม่…');
  refreshStatus();
  post('/restart/' + n)
    .then((data) => log(data.ok ? 'เปิดจอ "' + nameOf(n) + '" ใหม่แล้ว' : 'ปิด-เปิดจอ "' + nameOf(n) + '" ใหม่ไม่สำเร็จ: ' + data.error))
    .catch(fail)
    .finally(() => { restarting.delete(n); setTimeout(refreshStatus, 1500); });
}

function backup(n, btn) {
  btn.disabled = true;
  log('กำลังสำรองข้อมูลจอที่ ' + n + '…');
  post('/backup/' + n).then((data) => {
    log(data.ok ? 'สำรองข้อมูลจอที่ ' + n + ' ไว้ที่ ' + data.path : 'สำรองจอที่ ' + n + ' ไม่สำเร็จ: ' + data.error);
  }).catch(fail).finally(refreshStatus);
}

// ปุ่มในแถว (ใช้ event delegation — แถวสร้างทีหลัง)
rowList.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn || btn.classList.contains('more-btn')) return;
  const n = rowOf(btn).dataset.n;
  const menu = btn.closest('.menu');
  if (menu) menu.hidePopover(); // กดคำสั่งในเมนูแล้วปิดเมนู
  if (btn.classList.contains('pause-btn') || btn.classList.contains('pause-tag')) {
    setPaused(n, !paused.has(n));
  } else if (btn.classList.contains('toggle-btn')) {
    if (btn.classList.contains('busy')) return;
    btn.classList.add('busy'); // สวิตช์จางจนกว่า /status ยืนยัน (หรือครบ 25 วิ)
    btn.dataset.want = btn.dataset.state === 'open' ? 'closed' : 'open';
    setTimeout(() => { delete btn.dataset.want; btn.classList.remove('busy'); }, 25000);
    if (btn.dataset.state === 'open') { expectClose.add(n); instanceAction(n, 'quit'); }
    else openInstance(n);
  } else if (btn.classList.contains('backup-btn')) {
    backup(n, btn);
  } else if (btn.classList.contains('remove-btn')) {
    removeScreen(n, btn);
  } else if (btn.classList.contains('update-btn')) {
    restartScreen(n);
  } else if (btn.classList.contains('dg-daily')) {
    dgDaily(n).catch(fail);
  } else if (btn.classList.contains('dg-open')) {
    openDungeon(n);
  } else if (btn.classList.contains('farm-go')) {
    post('/farmgo/' + n).then((data) => log(data.ok ? 'จอที่ ' + n + ' กำลังไปจุดฟาร์ม…' : 'ไปจุดฟาร์มไม่ได้: ' + data.error)).catch(fail).finally(refreshStatus);
  } else if (btn.classList.contains('dmg-btn')) {
    dmg.n = n; lsSet('lumivaraDmgScreen', n); setDmgPanel(true);
  } else if (btn.dataset.act) {
    instanceAction(n, btn.dataset.act);
  }
});

rowList.addEventListener('change', (e) => {
  const el = e.target;
  if (el.classList.contains('title-input')) saveTitle(el);
  if (el.classList.contains('auto-cb')) {
    const n = rowOf(el).dataset.n;
    post('/autostart/' + n, { on: el.checked }).then((data) => {
      log(data.ok
        ? (el.checked ? 'จอที่ ' + n + ' จะเปิดเองเมื่อเปิด launcher' : 'ยกเลิกเปิดอัตโนมัติจอที่ ' + n)
        : data.error);
    }).catch(fail);
  }
  if (el.matches('.farm-map, .farm-x, .farm-y, .farm-auto')) saveFarm(rowOf(el));
  if (el.classList.contains('wb-cb')) {
    const n = rowOf(el).dataset.n;
    post('/worldboss/' + n, { on: el.checked }).then((data) => {
      log(data.ok
        ? (el.checked ? 'จอที่ ' + n + ' จะเข้า World Boss เองเมื่อบอสเปิด' : 'ยกเลิกเข้า World Boss เองจอที่ ' + n)
        : data.error);
    }).catch(fail);
  }
});

// รายการแผนที่ทั้งหมดจากเกม (GET /maps — launcher ขอจากจอที่เปิดอยู่) · ยังไม่มีจอเปิด/launcher รุ่นเก่า → ลองใหม่ตอนเปิดเมนูครั้งหน้า
let mapList = null;
function fillMaps(sel) {
  if (sel.dataset.filled) return;
  (mapList ? Promise.resolve(mapList) : get('/maps').then((d) => (d.ok ? (mapList = d.maps) : null))).then((maps) => {
    if (!maps || sel.dataset.filled) return;
    const cur = sel.value;
    sel.length = 1;
    for (const m of maps) sel.add(new Option(m.name + (m.sub ? ' — ' + m.sub : ''), m.id));
    if (cur && !maps.some((m) => m.id === cur)) sel.add(new Option(cur, cur));
    sel.value = cur;
    sel.dataset.filled = '1';
  }).catch(() => {});
}

// จุดฟาร์ม: บันทึกเมื่อเลือกแผนที่และกรอก x,y ครบ (แผนที่ "ไม่ตั้ง" = ลบ)
function saveFarm(row) {
  const n = row.dataset.n, q = (c) => row.querySelector(c);
  const area = q('.farm-map').value, x = q('.farm-x').value, y = q('.farm-y').value;
  if ((x === '') !== (y === '')) return; // กรอกไม่ครบ — รอ (ว่างทั้งคู่ = เลือกแค่แผนที่ เริ่มฟาร์มตรงที่เข้าแผนที่)
  post('/farm/' + n, { area, x: x === '' ? null : Number(x), y: y === '' ? null : Number(y), auto: q('.farm-auto').checked }).then((data) => {
    if (!data.ok) return log('ตั้งจุดฟาร์มไม่ได้: ' + data.error);
    log(data.farm ? 'จุดฟาร์มจอที่ ' + n + ': ' + q('.farm-map').selectedOptions[0].text + (data.farm.x === null ? ' (ไม่เลือกจุด)' : ' ' + data.farm.x + ',' + data.farm.y)
      + (data.farm.auto ? ' · กลับจุดเอง' : '') : 'ยกเลิกจุดฟาร์มจอที่ ' + n);
  }).catch(fail);
}

// --- ดันเจี้ยน: หน้าต่างตั้งค่าต่อจอ (dialog ใช้ร่วมกัน · รายการดัน/ระดับมาจากเกมผ่าน GET /dungeons) ---
const dgDialog = $('dgDialog');
let dgList = null;
function showDgStatus(dg) {
  $('dgStatus').textContent = dg ? (dg.ok ? '' : 'ไม่สำเร็จ: ') + dg.msg + ' (' + new Date(dg.at).toLocaleTimeString('th-TH') + ')' : '';
  $('dgStatus').classList.toggle('warn', !!dg && !dg.ok);
  $('dgStop').disabled = !(dg && dg.run);
}
// รอบที่เหลือวันนี้ต่อดัน จาก dgDay ของจอ (client v20) — สูตรเดียวกับเกม: วันที่ไม่ใช่วันนี้ (เวลาไทย) = ยังไม่ได้ลง · ไม่มีข้อมูล = ไม่โชว์
const dgLeft = (day, k) => day === undefined ? null : Math.max(0, 10 - (day && day.day === new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10) ? Number(day[k]) || 0 : 0)); // null = ไม่รู้ (client เก่า)
function showDgLeft(day) { // undefined = client เก่า (ไม่โชว์) · null = ยังไม่เคยลง
  $('dgTiers').querySelectorAll('.dg-left').forEach((el) => {
    const l = dgLeft(day, el.dataset.kind);
    el.textContent = l === null ? '' : 'วันนี้เหลือ ' + l + '/10';
    el.classList.toggle('warn', l === 0);
  });
}
// ปุ่มในเมนู ⋮ "ลง Daily ตอนนี้": ลงทุกดันที่ยังเหลือโควตาวันนี้ด้วยระดับที่บันทึกไว้ — ถามยืนยันเสมอ (ใช้ตั๋วจริง) · ไม่แก้โหมดที่บันทึกไว้
async function dgDaily(n) {
  if (!dgList) dgList = await get('/dungeons').catch(() => null);
  if (!dgList || !dgList.ok) return log('อ่านรายการดันเจี้ยนไม่ได้: ' + ((dgList && dgList.error) || 'launcher รุ่นเก่า — ปิดแล้วเปิด launcher ใหม่'));
  const todo = dgList.kinds.filter((k) => dgLeft(dgDays[n], k.id) !== 0);
  if (!todo.length) return log('จอที่ ' + n + ' วันนี้ลงครบทุกดันแล้ว', true);
  const part = (k) => { const l = dgLeft(dgDays[n], k.id); return k.name + (l === null ? '' : ' เหลือ ' + l + '/10'); };
  if (!confirm('ลง Daily ' + todo.length + ' ดัน (' + todo.map(part).join(', ') + ') บนจอ "' + nameOf(n) + '"?\n\nใช้ Dungeon Ticket ดันละ 1 ใบ (ตั๋วหมดจะซื้อด้วย Silver) · ใช้ระดับที่ตั้งไว้ใน "ตั้งค่าดันเจี้ยน" · World Boss มาก่อนถ้าเปิดอยู่ · ไม่เปลี่ยนค่าที่บันทึกไว้')) return;
  const data = await post('/dungeongo/' + n, { mode: 'daily' });
  log(data.ok ? 'จอที่ ' + n + ' เริ่มลง Daily แล้ว' : 'ลง Daily ไม่ได้: ' + data.error, !data.ok);
  refreshStatus();
}
// แท็บ: ลงดันเดียว = เห็นแค่ดันที่เลือก + ระดับของดันนั้น + จำนวนรอบ · Daily = ระดับของทุกดัน (ค่าที่ตั้งไว้ไม่หายเมื่อสลับ)
function dgMode() {
  const one = dgDialog.querySelector('[name=dgMode]:checked').value === 'count';
  $('dgOne').hidden = !one;
  $('dgModeHint').textContent = one ? 'ลงดันที่เลือกซ้ำตามจำนวนรอบ แล้วหยุด' : 'ลงทีละดัน ดันละ 1 รอบ ครบทุกดัน แล้วหยุด';
  $('dgTiers').querySelectorAll('label').forEach((l) => { l.hidden = one && l.dataset.kind !== $('dgKind').value; });
}
dgDialog.querySelectorAll('[name=dgMode]').forEach((r) => r.addEventListener('change', dgMode));
$('dgKind').addEventListener('change', dgMode);
async function openDungeon(n) {
  const [list, cfg] = await Promise.all([dgList ? dgList : get('/dungeons'), get('/config')]).catch((e) => { fail(e); return []; });
  if (!list || !list.ok) return log('อ่านรายการดันเจี้ยนไม่ได้: ' + ((list && list.error) || 'launcher รุ่นเก่า — ปิดแล้วเปิด launcher ใหม่'));
  dgList = list;
  const set = (cfg.dungeon || {})[n] || {};
  dgDialog.dataset.n = n;
  $('dgTitle').textContent = 'ดันเจี้ยน — จอที่ ' + n + ' ' + (cfg.titles[n] || '');
  const kind = $('dgKind');
  kind.length = 0;
  for (const k of list.kinds) kind.add(new Option(k.name, k.id));
  kind.value = set.kind || list.kinds[0].id;
  $('dgCount').value = set.count || 1;
  dgDialog.querySelector(`[name=dgMode][value=${set.mode === 'daily' ? 'daily' : 'count'}]`).checked = true;
  $('dgTime').value = set.time || '';
  const box = $('dgTiers');
  box.textContent = '';
  for (const k of list.kinds) {
    const lab = document.createElement('label'), sel = document.createElement('select');
    sel.dataset.kind = k.id;
    sel.add(new Option('ระดับที่เกมแนะนำ', ''));
    for (const g of ['easy', 'hard']) {
      const og = document.createElement('optgroup');
      og.label = g === 'easy' ? 'ระดับง่าย' : 'ระดับปกติ';
      for (const t of list.tiers.filter((x) => x.group === g)) {
        for (const m of t.maps) og.appendChild(new Option(m.name + (t.lo ? ' (แมพ Lv.' + t.lo + '–' + t.hi + ')' : ''), m.id));
      }
      sel.appendChild(og);
    }
    sel.value = (set.tiers || {})[k.id] || '';
    lab.dataset.kind = k.id;
    const left = document.createElement('small');
    left.className = 'dg-left';
    left.dataset.kind = k.id;
    lab.append('ระดับของ ' + k.name, left, sel);
    box.appendChild(lab);
  }
  dgMode();
  showDgStatus(null);
  dgDialog.showModal();
  refreshStatus();
}
function saveDungeon() {
  const n = dgDialog.dataset.n, tiers = {};
  dgDialog.querySelectorAll('#dgTiers select').forEach((s) => { if (s.value) tiers[s.dataset.kind] = s.value; });
  const body = { mode: dgDialog.querySelector('[name=dgMode]:checked').value, kind: $('dgKind').value,
    count: Math.min(10, Math.max(1, Number($('dgCount').value) || 1)), tiers, time: $('dgTime').value };
  return post('/dungeon/' + n, body).then((data) => {
    log(data.ok ? 'บันทึกดันเจี้ยนจอที่ ' + n + (data.dungeon.time ? ' · เริ่มเองทุกวัน ' + data.dungeon.time : '') : 'บันทึกดันเจี้ยนไม่ได้: ' + data.error);
    return data.ok;
  });
}
$('dgSave').onclick = () => saveDungeon().catch(fail);
$('dgGo').onclick = () => saveDungeon().then((ok) => ok && post('/dungeongo/' + dgDialog.dataset.n)
  .then((data) => log(data.ok ? 'จอที่ ' + dgDialog.dataset.n + ' เริ่มลงดันแล้ว' : 'เริ่มลงดันไม่ได้: ' + data.error))).catch(fail).finally(refreshStatus);
$('dgStop').onclick = () => post('/dungeonstop/' + dgDialog.dataset.n).then(() => log('จอที่ ' + dgDialog.dataset.n + ' จะหยุดหลังจบรอบนี้')).catch(fail);
$('dgClear').onclick = () => post('/dungeon/' + dgDialog.dataset.n, {}).then((data) => { log(data.ok ? 'ลบการตั้งค่าดันเจี้ยนจอที่ ' + dgDialog.dataset.n : data.error); dgDialog.close(); }).catch(fail);

// --- ย้ายลำดับแถว (ลากที่ ⋮⋮ หรือคลิก ⋮⋮ แล้วกด ↑ / ↓) ---
// เปลี่ยนแค่ลำดับที่แสดง/จัดเรียง/เปิดทั้งหมด — จอที่ N ยังใช้ข้อมูลและพอร์ตเดิม ย้ายได้แม้จอเปิดอยู่
function saveOrder() {
  const order = Array.from(rowList.children, (r) => Number(r.dataset.n));
  renderDmgScreens();
  post('/order', { order })
    .then((data) => log(data.ok ? 'บันทึกลำดับจอแล้ว: ' + order.join(', ') : data.error))
    .catch(fail);
}

let dragged = null;
// ให้ลากได้เฉพาะตอนจับที่ ⋮⋮ (ไม่งั้นลากเลือกข้อความในช่องชื่อไม่ได้)
rowList.addEventListener('pointerdown', (e) => {
  const handle = e.target.closest('.handle');
  if (handle) rowOf(handle).draggable = true;
});
rowList.addEventListener('pointerup', (e) => {
  const row = e.target.closest('.row');
  if (row && !dragged) row.draggable = false; // คลิก ⋮⋮ เฉยๆ ไม่ได้ลาก
});
rowList.addEventListener('dragstart', (e) => {
  dragged = e.target.closest('.row');
  if (!dragged) return;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', dragged.dataset.n);
  dragged.classList.add('dragging');
});
rowList.addEventListener('dragover', (e) => {
  if (!dragged) return;
  e.preventDefault();
  const over = e.target.closest('.row');
  if (!over || over === dragged) return;
  const box = over.getBoundingClientRect();
  rowList.insertBefore(dragged, e.clientY < box.top + box.height / 2 ? over : over.nextElementSibling);
});
rowList.addEventListener('drop', (e) => e.preventDefault());
rowList.addEventListener('dragend', () => {
  if (!dragged) return;
  dragged.classList.remove('dragging');
  dragged.draggable = false;
  dragged = null;
  saveOrder();
});
rowList.addEventListener('keydown', (e) => {
  const handle = e.target.closest('.handle');
  if (!handle || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  e.preventDefault();
  const row = rowOf(handle);
  const sibling = e.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling;
  if (!sibling) return;
  rowList.insertBefore(row, e.key === 'ArrowUp' ? sibling : sibling.nextElementSibling);
  handle.focus();
  saveOrder();
});

// --- แถบข้าง 📊 ดาเมจ ---
// ทุกดาเมจที่ตัวละครของจอที่เลือกตีเข้าเป้า + สรุปแยกสกิล (ข้อมูลจาก client/damage-meter.js ผ่าน GET /damage/<n>)
// เปิดจากปุ่ม 📊 ในแถว (เลือกจอนั้นให้) หรือแท็บมุมขวาบน · อ่านข้อมูลเฉพาะตอนแถบเปิดอยู่
const nameOf = (n) => { const i = rowList.querySelector('.row[data-n="' + n + '"] .title-input'); return i ? i.value : 'จอ ' + n; };
const fmt = (v) => Math.round(v).toLocaleString('en-US');
const skillName = (s) => String(s).replace(/^attack(?= |$)/, 'ตีปกติ'); // attack = ตีปกติ (รวมใน "attack → ระเบิด…")
const DMG_ROWS = 1500; // จำนวนแถวสูงสุดในรายการ (เก่ากว่านี้ตัดทิ้งจากหน้าเว็บ)
const dmg = { n: lsGet('lumivaraDmgScreen') || '', since: 0, resets: -1, recent: [], timer: 0 };

// ตัวเลือกจอ ตามลำดับแถวและชื่อปัจจุบัน — เรียกใหม่เมื่อเปลี่ยนชื่อ/ย้ายลำดับ/เพิ่ม-ลดจอ/จอเปิด-ปิด
function renderDmgScreens() {
  const sel = $('dmgScreen');
  const keep = dmg.n;
  sel.textContent = '';
  for (const row of rowList.children) {
    const n = row.dataset.n;
    sel.appendChild(new Option((openNow.has(n) ? '● ' : '○ ') + n + '. ' + nameOf(n), n, false, n === keep));
  }
  if (!keep && sel.options.length) dmg.n = sel.value;
  for (const row of rowList.children) row.classList.toggle('dmg-sel', isDmgOpen() && row.dataset.n === dmg.n);
}

const isDmgOpen = () => !$('dmgPanel').hidden;

// แท็บ "จอ" / "สถิติ" / "ดรอป" · เปิดหน้าเว็บใหม่เริ่มที่ "จอ" เสมอ
const VIEWS = [['screens', 'tabScreens', 'viewScreens'], ['stats', 'tabStats', 'dmgPanel'], ['drops', 'tabDrops', 'viewDrops']];
let view = 'screens';
function setView(v) {
  view = VIEWS.some((x) => x[0] === v) ? v : 'screens';
  for (const [name, tab, panel] of VIEWS) {
    $(panel).hidden = name !== view;
    $(tab).setAttribute('aria-selected', String(name === view));
  }
  window.scrollTo(0, 0);
  clearTimeout(dmg.timer);
  renderDmgScreens();
  if (view === 'stats') dmgSelect(dmg.n, true);
  if (view === 'drops') loadDrops();
}

// ตารางดรอป tier VI (มอน Lv.121 ขึ้นไป) — /drops.json เป็นไฟล์ในเครื่อง ไม่เรียกเซิร์ฟเวอร์เกม · วิธีอัปเดต: docs/ui.md
// [ชื่อหมวด, ไอคอน, { ช่องใน Wiki: ชื่อช่องย่อย }]
const DROP_CATS = [
  ['อาวุธ', 'sword', { 'Right hand': '' }],
  ['มือซ้าย', 'shield', { 'Left hand': '' }],
  ['หัว', 'crown', { 'Upper head': 'หัวบน', 'Middle head': 'หัวกลาง', 'Lower head': 'หัวล่าง' }],
  ['ชุดเกราะ', 'shirt', { Body: '' }],
  ['ผ้าคลุม', 'cloak', { Garment: '' }],
  ['รองเท้า', 'boot', { Shoes: '' }],
  ['เครื่องประดับ', 'gem', { 'Accessory 1': 'ช่อง 1', 'Accessory 2': 'ช่อง 2' }],
];
let dropsLoaded = false;
async function loadDrops() {
  if (dropsLoaded) return;
  dropsLoaded = true;
  try {
    const d = await get('/drops.json');
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
    const pct = (p) => p + '%';
    const mobs = (side, showPct) => {
      const td = el('td');
      if (!side) { td.append(el('span', 'drop-sub', 'ไม่มี')); return td; }
      if (showPct) td.append(el('b', 'drop-pct', pct(side.pct)));
      if (side.from.length === d.leaders) { td.append(el('div', '', 'Leader ทุกตัว (Lv.121 ขึ้นไป)')); return td; }
      let box = td;
      if (side.from.length > 3) { // เท่ากันหลายตัว → พับไว้ กดดูรายชื่อ
        box = td.appendChild(el('details'));
        box.append(el('summary', '', 'เท่ากัน ' + side.from.length + ' ตัว'));
      }
      for (const [name, lv, map, slug] of side.from) {
        const a = el('a', '', name);
        a.href = 'https://www.lumivaraonline.com/wiki/#monsters/' + slug;
        a.target = '_blank'; a.rel = 'noopener noreferrer';
        const line = el('div');
        line.append(a, el('span', 'drop-sub', ' Lv.' + lv + ' · ' + map));
        box.append(line);
      }
      return td;
    };
    const table = $('dropTable');
    const chips = $('dropCats');
    const addChip = (html, n, body) => { // กดแล้วเหลือเฉพาะหมวดนั้น (body ว่าง = ทั้งหมด)
      const b = el('button');
      b.type = 'button';
      b.innerHTML = html + ' <span class="drop-count">' + n + '</span>';
      b.setAttribute('aria-pressed', String(!body));
      b.addEventListener('click', () => {
        for (const c of chips.children) c.setAttribute('aria-pressed', String(c === b));
        for (const t of table.tBodies) t.hidden = !!body && t !== body;
      });
      chips.append(b);
    };
    addChip('ทั้งหมด', d.items.length);
    for (const [cat, icon, slots] of DROP_CATS) {
      const order = Object.keys(slots);
      const items = d.items.filter((it) => it.slot in slots)
        .sort((x, y) => order.indexOf(x.slot) - order.indexOf(y.slot) || x.name.localeCompare(y.name));
      const body = table.appendChild(el('tbody'));
      addChip(ic(icon) + cat, items.length, body);
      const th = el('th');
      th.innerHTML = ic(icon) + cat + ' <span class="drop-count">' + items.length + ' ชิ้น</span>';
      th.colSpan = 4; th.scope = 'rowgroup';
      body.appendChild(el('tr', 'drop-slot')).append(th);
      for (const it of items) {
        const name = el('td');
        name.append(el('b', '', it.name));
        const sub = [slots[it.slot], it.job].filter(Boolean).join(' · ');
        if (sub) name.append(el('div', 'drop-sub', sub));
        const leader = mobs(it.leader, true);
        const row = (side, no) => { // 1 แถวต่อ 1 ตัวเลือก — ชื่อของกับ Leader คร่อมทั้งสองแถว
          const mob = mobs(side), rate = el('td');
          if (it.second) mob.prepend(el('div', 'drop-sub', 'ตัวเลือก ' + no));
          rate.append(el('b', 'drop-pct', pct(side.pct)), el('div', 'drop-sub', 'ราว 1 ใน ' + fmt(Math.round(100 / side.pct)) + ' ตัว'));
          return [mob, rate];
        };
        body.appendChild(el('tr')).append(name, ...row(it.best, 1), leader);
        if (it.second) {
          name.rowSpan = leader.rowSpan = 2;
          body.appendChild(el('tr')).append(...row(it.second, 2));
        }
      }
    }
    $('dropNote').textContent = 'เฉพาะ tier VI (มอน Lv.121 ขึ้นไป) ตัวเลือก 1 = ดรอปมากที่สุด ตัวเลือก 2 = รองลงมา · อาวุธแต่ละชนิดมีโอกาสดรอปค่าเดียว จึงมีตัวเลือกเดียว · ข้อมูลจาก Wiki วันที่ '
      + new Date(d.date).toLocaleDateString('th-TH', { dateStyle: 'medium' }) + ' · Wiki ยังไม่ระบุที่ดรอปของ ' + d.none.join(', ');
    table.hidden = false;
  } catch (_) {
    dropsLoaded = false; // เปิดแท็บใหม่ = ลองอีกครั้ง
    $('dropNote').textContent = 'โหลดข้อมูลดรอปไม่ได้';
  }
}
const setDmgPanel = (open) => setView(open ? 'stats' : 'screens');


// เปลี่ยนจอที่ดู → ล้างรายการแล้วอ่านใหม่ตั้งแต่ต้น
function dmgSelect(n, force) {
  if (!force && n === dmg.n) return;
  dmg.n = String(n);
  lsSet('lumivaraDmgScreen', dmg.n);
  dmg.since = 0; dmg.resets = -1; dmg.recent = [];
  $('dmgLog').textContent = '';
  renderDmgScreens();
  clearTimeout(dmg.timer);
  dmgPoll();
}

function dmgCell(text, cls) {
  const s = document.createElement('span');
  s.textContent = text;
  if (cls) s.className = cls;
  return s;
}

function dmgAddRows(log, names) {
  const box = $('dmgLog');
  const frag = document.createDocumentFragment();
  for (const x of log) {
    const row = document.createElement('div');
    row.className = 'hit' + (x.crit ? ' crit' : '');
    row.dataset.mob = x.mob;
    const t = new Date(x.t);
    row.append(
      dmgCell(t.toLocaleTimeString('th-TH', { hour12: false }), 't'),
      dmgCell(skillName(x.skill), 's'),
      dmgCell(fmt(x.dmg) + '', 'd'),
      dmgCell(names[x.mob] || '…', 'm' + (names[x.mob] ? '' : ' noname')),
    );
    frag.prepend(row);
  }
  box.prepend(frag);
  while (box.children.length > DMG_ROWS) box.lastChild.remove();
  // ชื่อมอนมาตอนมันตาย — เติมให้แถวก่อนหน้าที่ยังไม่มีชื่อ
  for (const el of box.querySelectorAll('.noname')) {
    const name = names[el.parentElement.dataset.mob];
    if (name) { el.textContent = name; el.classList.remove('noname'); }
  }
}

function dmgRender(d) {
  let total = 0, hits = 0, crits = 0, best = 0;
  const skills = Object.entries(d.skills).sort((a, b) => b[1].dmg - a[1].dmg);
  for (const [, s] of skills) { total += s.dmg; hits += s.hits; crits += s.crits; best = Math.max(best, s.best); }
  const secs = d.first ? Math.max(1, (d.last - d.first) / 1000) : 0;
  dmg.recent = dmg.recent.filter((r) => d.now - r.t <= 10000);
  $('dmgTotal').textContent = fmt(total);
  $('dmgDps10').textContent = fmt(dmg.recent.reduce((a, r) => a + r.dmg, 0) / 10);
  $('dmgHits').textContent = fmt(hits);
  $('dmgCrit').textContent = hits ? Math.round((crits / hits) * 100) + '%' : '–';
  $('dmgDps').textContent = secs ? fmt(total / secs) : '–';
  $('dmgBest').textContent = best ? fmt(best) : '–';

  const box = $('dmgSkills');
  box.textContent = '';
  if (!skills.length) box.appendChild(dmgCell('ยังไม่มีข้อมูล', 'side-note'));
  for (const [id, s] of skills) {
    const share = total ? (s.dmg / total) * 100 : 0;
    const card = document.createElement('div');
    card.className = 'skill';
    const top = document.createElement('div');
    top.className = 'skill-top';
    top.append(dmgCell(skillName(id), 'skill-name'), dmgCell(fmt(s.dmg), 'skill-total'), dmgCell(share.toFixed(0) + '%', 'skill-share'));
    const bar = document.createElement('div');
    bar.className = 'skill-bar';
    bar.appendChild(document.createElement('i')).style.width = share + '%';
    const info = dmgCell(fmt(s.hits) + ' ครั้ง · เฉลี่ย ' + fmt(s.dmg / s.hits) + ' · สูงสุด ' + fmt(s.best) + ' · คริ ' + Math.round((s.crits / s.hits) * 100) + '%', 'skill-info');
    card.append(top, bar, info);
    box.appendChild(card);
  }
  dmgRenderKills(d.kills || {});
  dmgRenderEcon(d.econ, d.now);
  fitNumbers();
}

// ตัวเลขในการ์ดสถิติที่ยาวเกินการ์ด (เช่น ดาเมจรวมหลักหมื่นล้าน) → ลดขนาดตัวอักษรลงจนพอดี ตัวที่พอดีอยู่แล้วใช้ขนาดปกติ
function fitNumbers() {
  if (!isDmgOpen()) return;
  for (const el of document.querySelectorAll('.stat-kpis b, .dmg-tiles b')) {
    el.style.fontSize = '';
    if (el.scrollWidth <= el.clientWidth) continue;
    let size = parseFloat(getComputedStyle(el).fontSize) * (el.clientWidth / el.scrollWidth);
    el.style.fontSize = Math.max(12, Math.floor(size)) + 'px';
    while (el.scrollWidth > el.clientWidth && size > 12) el.style.fontSize = Math.floor(--size) + 'px';
  }
}
window.addEventListener('resize', fitNumbers);

// รายได้: EXP/ชม., silver/นาที (ของ misc ที่เก็บได้ × ราคาขายร้านค้า) เฉลี่ยตั้งแต่ได้ของ/EXP ครั้งแรก
function dmgRenderEcon(e, now) {
  const mins = e && e.since ? Math.max(1, (now - e.since) / 60000) : 0;
  const rate = (v, per) => (mins ? fmt((v / mins) * per) : '–');
  $('ecoBase').textContent = e ? rate(e.baseExp, 60) : '–';
  $('ecoJob').textContent = e ? rate(e.jobExp, 60) : '–';
  $('ecoSilver').textContent = e ? rate(e.silver, 1) : '–';
  $('ecoKills').textContent = e ? rate(e.kills, 60) : '–';
  $('ecoInfo').textContent = !e ? 'จอนี้ใช้โค้ดเก่า — กด ⟳ ปิด-เปิดใหม่' : !mins ? 'ยังไม่มีข้อมูล — รอฆ่ามอน/เก็บของ'
    : 'รวม ' + fmt(e.baseExp) + ' Base · ' + fmt(e.jobExp) + ' Job · ' + fmt(e.silver) + ' Silver ใน ' + Math.round(mins) + ' นาที'
      + (e.priced ? '' : ' (ยังโหลดราคาไอเท็มไม่ได้)');
  const box = $('ecoItems');
  box.textContent = '';
  for (const it of (e ? e.items : []).sort((a, b) => b.silver - a.silver || b.n - a.n)) {
    const row = document.createElement('div');
    row.append(dmgCell(it.name, 'n'), dmgCell('×' + fmt(it.n), 'q'), dmgCell(it.price === null ? '?' : fmt(it.silver), 's'));
    row.title = it.price === null ? it.id : it.id + ' · ' + fmt(it.price) + ' Silver/ชิ้น';
    box.appendChild(row);
  }
}

// ฆ่ามอน: แต่ละชื่อมอน = จำนวนตัวที่เราฆ่า + เฉลี่ยต่อตัว: ใช้สกิลไหนกี่ครั้ง (นับรวมที่พลาด), ดาเมจ, เวลา
function dmgRenderKills(kills) {
  const box = $('dmgKills');
  box.textContent = '';
  const list = Object.entries(kills).sort((a, b) => b[1].kills - a[1].kills);
  if (!list.length) box.appendChild(dmgCell('ยังไม่ได้ฆ่ามอน (นับเฉพาะตัวที่เราเก็บเอง)', 'side-note'));
  const avg = (v, k) => (v / k).toFixed(1).replace(/\.0$/, '');
  for (const [name, k] of list) {
    const card = document.createElement('div');
    card.className = 'skill';
    const top = document.createElement('div');
    top.className = 'skill-top';
    const uses = Object.values(k.hits).reduce((a, v) => a + v, 0);
    top.append(dmgCell(name, 'skill-name'), dmgCell(avg(uses, k.kills) + ' ครั้ง/ตัว', 'skill-total'), dmgCell('×' + k.kills, 'skill-share'));
    const per = Object.entries(k.hits).sort((a, b) => b[1] - a[1]).map(([s, v]) => skillName(s) + ' ' + avg(v, k.kills)).join(' · ');
    card.append(top, dmgCell(per, 'kill-skills'),
      dmgCell('ดาเมจเฉลี่ย ' + fmt(k.dmg / k.kills) + ' · ' + avg(k.ms / 1000, k.kills) + ' วิ/ตัว' + (k.extra ? ' · ระเบิด/การ์ด ' + Math.round(k.extra / k.dmg * 100) + '%' : ''), 'skill-info'));
    box.appendChild(card);
  }
}

async function dmgPoll() {
  if (!isDmgOpen() || !dmg.n) return;
  const n = dmg.n;
  try {
    const d = await get('/damage/' + n + '?since=' + dmg.since);
    if (n !== dmg.n) return; // เปลี่ยนจอระหว่างรอ
    if (!d.ok) {
      $('dmgMsg').textContent = openNow.has(n) ? d.error : 'จอนี้ปิดอยู่ — เปิดจอแล้วไปตีมอนได้เลย';
      return;
    }
    $('dmgMsg').textContent = d.seq ? '' : 'ยังไม่มีดาเมจ — ไปตีมอนในเกมได้เลย';
    // เกมโหลดใหม่ (seq เริ่มใหม่) หรือกดเริ่มนับใหม่ → ล้างรายการแล้วอ่านใหม่ตั้งแต่ต้นในรอบถัดไป
    if (d.seq < dmg.since || d.resets !== dmg.resets) {
      const stale = dmg.since > 0;
      $('dmgLog').textContent = ''; dmg.recent = []; dmg.resets = d.resets;
      if (stale) { dmg.since = 0; return; }
    }
    if (d.log.length) {
      dmg.since = d.log[d.log.length - 1].i;
      for (const x of d.log) dmg.recent.push({ t: x.t, dmg: x.dmg });
    }
    dmgAddRows(d.log, d.names);
    dmgRender(d);
  } catch (_) {
    $('dmgMsg').textContent = 'เชื่อมต่อ launcher ไม่ได้';
  } finally {
    if (n === dmg.n && isDmgOpen()) dmg.timer = setTimeout(dmgPoll, 1000);
  }
}

VIEWS.forEach(([name, tab], i) => {
  $(tab).addEventListener('click', () => { if (view !== name) setView(name); });
  // ← / → สลับแท็บเมื่อแท็บมีโฟกัส
  $(tab).addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const next = VIEWS[(i + (e.key === 'ArrowRight' ? 1 : VIEWS.length - 1)) % VIEWS.length];
    setView(next[0]);
    $(next[1]).focus();
  });
});
$('dmgScreen').addEventListener('change', (e) => dmgSelect(e.target.value));
$('dmgOnlyCrit').addEventListener('change', (e) => $('dmgLog').classList.toggle('only-crit', e.target.checked));
// 🐞 บันทึกข้อมูลดีบัก (เหตุการณ์ดาเมจ/การ์ดล่าสุด) ของจอที่เลือกเป็นไฟล์ — ใช้ตอนดาเมจบางแบบไม่ถูกนับ
$('dmgDebug').addEventListener('click', () => {
  if (!dmg.n) return;
  post('/dmgdebug/' + dmg.n)
    .then((data) => alert(data.ok ? 'บันทึก ' + data.count + ' เหตุการณ์ไว้ที่ ' + data.path : 'บันทึกไม่สำเร็จ: ' + data.error))
    .catch(fail);
});
$('dmgReset').addEventListener('click', () => {
  if (!dmg.n || !confirm('ล้างตัวเลขดาเมจของจอ "' + nameOf(dmg.n) + '" แล้วเริ่มนับใหม่?')) return;
  post('/instance/' + dmg.n + '/dmgReset').then((data) => { if (!data.ok) $('dmgMsg').textContent = data.error; }).catch(fail);
});

// --- ตัวเลขสดในแถวจอ: DPS 10 วิ · Base EXP/ชม. · Silver/นาที (ทุก 5 วิ, เฉพาะจอที่เปิดและเป็น client v11+) ---
const LIVE_MIN_VER = 11;
const short = (v) => (v >= 1e6 ? (v / 1e6).toFixed(v >= 1e7 ? 0 : 1) + 'M' : v >= 1e4 ? Math.round(v / 1e3) + 'K' : fmt(v));
function liveCell(row, d) {
  const box = row.querySelector('.live');
  const e = d && d.econ, mins = e && e.since ? Math.max(1, (d.now - e.since) / 60000) : 0;
  const parts = [[d ? short(d.dps10) : '–', 'DPS'], [mins ? short((e.baseExp / mins) * 60) : '–', 'EXP/ชม.'], [mins ? short(e.silver / mins) : '–', 'S/นาที']];
  box.textContent = '';
  for (const [v, label] of parts) {
    const span = document.createElement('span');
    span.append(Object.assign(document.createElement('b'), { textContent: v }), ' ' + label);
    box.appendChild(span);
  }
}
async function liveTick() {
  if (view === 'screens') {
    for (const row of rowList.children) {
      const n = row.dataset.n;
      if (!openNow.has(n)) continue;
      if (verOf[n] < LIVE_MIN_VER) { row.querySelector('.live').textContent = ''; continue; }
      const d = await get('/damage/' + n + '?summary=1').catch(() => null);
      if (openNow.has(n)) liveCell(row, d && d.ok ? d : null);
    }
  }
  setTimeout(liveTick, 5000);
}

// --- ปุ่มด้านล่างและการตั้งค่า ---
startPip.checked = lsGet('lumivaraStartPip') === '1';
startPip.addEventListener('change', () => lsSet('lumivaraStartPip', startPip.checked ? '1' : ''));
displaySelect.addEventListener('change', () => lsSet('lumivaraDisplay', displaySelect.value));

$('addScreen').addEventListener('click', addScreen);

$('updateAll').addEventListener('click', restartOutdated);

$('openAll').addEventListener('click', () => {
  const closed = Array.from(rowList.querySelectorAll('.toggle-btn')).filter((b) => b.dataset.state !== 'open');
  closed.forEach((btn, idx) => setTimeout(() => openInstance(rowOf(btn).dataset.n), idx * 500));
});

$('toggleAll').addEventListener('click', () => post('/toggle-all').then(refreshStatus).catch(fail));

$('muteAll').addEventListener('click', () => post('/mute-all').then((data) => {
  log(data.muted ? 'ปิดเสียงทุกจอแล้ว' : 'เปิดเสียงทุกจอแล้ว');
  refreshStatus();
}).catch(fail));

$('tileAll').addEventListener('click', () => post('/tile-all', { display: displaySelect.value || null }).then((data) => {
  log(data.count ? 'จัดเรียง ' + data.count + ' จอแล้ว' : 'ไม่มีจอที่เปิดและแสดงอยู่');
  refreshStatus();
}).catch(fail));

$('pauseAll').addEventListener('click', () => {
  const on = ![...rowList.children].every((r) => paused.has(r.dataset.n)); // มีจอที่ยังทำงานอยู่ → หยุดทั้งหมด ไม่งั้นเริ่มทั้งหมด
  post('/pause-all', { on }).then(() => {
    log(on ? 'หยุด auto ทุกจอแล้ว' : 'ให้ทุกจอทำงานอัตโนมัติต่อแล้ว');
    return get('/config').then((cfg) => { paused.clear(); (cfg.paused || []).forEach((n) => paused.add(String(n))); refreshStatus(); });
  }).catch(fail);
});

$('cfgNotify').checked = notif.on;
$('cfgSound').checked = notif.sound;
$('cfgNotify').addEventListener('change', (e) => {
  notif.on = e.target.checked; lsSet('lumivaraNotify', notif.on ? '1' : '');
  if (notif.on && window.Notification && Notification.permission === 'default') Notification.requestPermission().then(showNotifInfo); // ขออนุญาตตอนผู้ใช้ติ๊กเท่านั้น
  else showNotifInfo();
});
$('cfgSound').addEventListener('change', (e) => {
  notif.sound = e.target.checked; lsSet('lumivaraSound', notif.sound ? '1' : '');
  if (notif.sound) { audioCtx = audioCtx || new AudioContext(); beep(); } // เสียงทดสอบ + ปลดล็อกเสียงด้วยการคลิก
});
showNotifInfo();

$('quitAll').addEventListener('click', () => {
  if (!confirm('ปิดเกมทุกจอ?')) return;
  openNow.forEach((n) => expectClose.add(n));
  post('/quit-all').then(() => { log('ปิดทุกจอแล้ว'); refreshStatus(); }).catch(fail);
});

$('shutdown').addEventListener('click', () => {
  post('/shutdown')
    .then(() => log('ปิด launcher แล้ว ปิดแท็บนี้ได้เลย (จอเกมที่เปิดไปแล้วไม่ถูกปิดตาม)'))
    .catch(() => log('ปิด launcher แล้ว (หรือ server ปิดไปก่อนตอบกลับ)'));
});

$('saveConfig').addEventListener('click', () => {
  post('/config', { exePath: $('cfgExePath').value.trim(), instancesDir: $('cfgInstancesDir').value.trim() })
    .then((data) => { $('cfgLog').textContent = data.ok ? 'บันทึกแล้ว (มีผลกับการเปิดจอครั้งถัดไป)' : 'บันทึกไม่สำเร็จ: ' + data.error; })
    .catch(fail);
});

$('evBody').addEventListener('change', () => { // ตารางเหตุการณ์: ส่งทั้งชุดทุกครั้งที่ติ๊ก
  const pick = (ch) => [...$('evBody').querySelectorAll('input[data-ch="' + ch + '"]:checked')].map((c) => c.dataset.key);
  const next = { discord: pick('discord'), browser: pick('browser') };
  post('/settings', { notifyEvents: next }).then((d) => { if (d.ok) notifyEv = next; else log(d.error); }).catch(fail);
});

$('cfgBotWatch').addEventListener('change', (e) => {
  post('/settings', { botWatchMin: Number(e.target.value) }).then((data) => {
    $('cfgLog').textContent = data.ok ? 'บอทหยุดนาน: ' + e.target.selectedOptions[0].textContent + (e.target.value > 0 ? ' → กด Start ให้ → รีเฟรช → แจ้งเตือน' : '') : data.error;
  }).catch(fail);
});

// Discord webhook: URL เก็บฝั่ง server เท่านั้น ช่องกรอกเป็น password และล้างหลังบันทึก
const discordPost = (url) => post('/discord', { url }).then((d) => { $('cfgDiscord').value = ''; if (d.ok) showDiscord(d.discordSet); $('discordInfo').textContent = d.ok ? $('discordInfo').textContent : d.error; }).catch(fail);
$('discordSave').addEventListener('click', () => { const u = $('cfgDiscord').value.trim(); if (u) discordPost(u); });
$('discordClear').addEventListener('click', () => { if (confirm('ลบ URL webhook Discord?')) discordPost(''); });
$('discordTest').addEventListener('click', () => {
  $('discordInfo').textContent = 'กำลังส่ง…';
  post('/discord-test').then((d) => { $('discordInfo').textContent = d.ok ? 'ส่งทดสอบแล้ว — ดูใน Discord' : 'ส่งไม่สำเร็จ: ' + d.error; }).catch(fail);
});

$('cfgFps').addEventListener('change', (e) => {
  post('/settings', { hiddenFps: Number(e.target.value) }).then((data) => {
    $('cfgLog').textContent = data.ok ? 'ตั้งเฟรมเรตตอนซ่อนเป็น ' + e.target.selectedOptions[0].textContent + ' แล้ว' : data.error;
  }).catch(fail);
});

// --- เริ่มทำงาน ---
get('/config')
  .then((cfg) => {
    clientVersion = cfg.clientVersion || 1;
    const lv = cfg.launcher || {};
    $('appVersion').textContent = 'Launcher v' + (lv.version || '?') + (lv.build ? ' · build ' + lv.build : '') + ' · client v' + clientVersion;
    fillSettings(cfg);
    (cfg.paused || []).forEach((n) => paused.add(String(n)));
    for (const n of cfg.order) addRow(n, cfg);
    setView('screens');
    document.body.classList.remove('loading'); // แสดงหน้าเมื่อแถวครบแล้ว — ไม่เห็นหน้าว่างแล้วแถวเด้งเข้ามา
    refreshStatus();
    setInterval(refreshStatus, 2000);
    setTimeout(liveTick, 1500);
  })
  .catch((err) => { document.body.classList.remove('loading'); fail(err); });

// --- กระดิ่งแจ้งเตือน (popover ใต้ปุ่ม ชิดขวา) ---
$('notiPop').addEventListener('beforetoggle', (e) => {
  if (e.newState !== 'open') return;
  const r = $('notiBtn').getBoundingClientRect();
  $('notiPop').style.top = r.bottom + 6 + 'px';
  $('notiPop').style.right = Math.max(8, innerWidth - r.right) + 'px';
});
$('notiPop').addEventListener('toggle', (e) => {
  if (e.newState !== 'open') return;
  notiUnread = 0; lsSet('lumivaraNotiUnread', '0'); // เปิดรายการ = อ่านแล้ว
  renderNoti();
});
$('notiClear').addEventListener('click', () => { notis = []; notiUnread = 0; lsSet('lumivaraNoti', '[]'); lsSet('lumivaraNotiUnread', '0'); renderNoti(); });
renderNoti();

// --- เมนู ☰ (ขวาบน): ตั้งค่า / คีย์ลัด เปิดเป็น dialog (Esc ปิด) ---
$('mainMenu').addEventListener('beforetoggle', (e) => {
  if (e.newState !== 'open') return;
  const r = $('menuBtn').getBoundingClientRect();
  $('mainMenu').style.top = r.bottom + 6 + 'px';
  $('mainMenu').style.right = Math.max(8, innerWidth - r.right) + 'px';
});
$('mainMenu').addEventListener('click', (e) => {
  const b = e.target.closest('[data-open]');
  if (!b) return;
  $('mainMenu').hidePopover();
  $(b.dataset.open).showModal();
});

// --- footer: ตารางเวลาวันนี้ (ไม่ยิง API ใด ๆ — คิดจากนาฬิกาเครื่องกับ cfg ของ launcher เอง) ---
// ponytail: บอสเกิดทุก 3 ชม. ตรงชั่วโมงที่หาร 3 ลงตัว (เวลาไทย) เปิดประตู 5.5 นาที ตามที่อ่านจากเกมเมื่อ 2026-12-19
// ถ้าเกมเปลี่ยนรอบ/ระยะเวลา ต้องมาแก้ BOSS_EVERY_H / BOSS_OPEN_MS ตรงนี้
const BOSS_EVERY_H = 3, BOSS_OPEN_MS = 5.5 * 60000, TH_OFFSET_MS = 7 * 3600000;
let footCfg = {};
const dgRun = {}; // เลขจอ → { done, total } ถ้ากำลังลงดัน (จาก /status ใน setRowState)
function minText(ms) { const m = Math.ceil(ms / 60000); return m >= 60 ? Math.floor(m / 60) + ' ชม. ' + (m % 60) + ' นาที' : m + ' นาที'; }
function renderFooter() {
  const now = Date.now(), round = BOSS_EVERY_H * 3600000, start = Math.floor((now + TH_OFFSET_MS) / round) * round - TH_OFFSET_MS;
  const hh = (t) => String(new Date(t + TH_OFFSET_MS).getUTCHours()).padStart(2, '0') + ':00';
  $('ftBossT').textContent = now - start < BOSS_OPEN_MS ? 'บอสเปิดอยู่ ปิดใน ' + minText(BOSS_OPEN_MS - (now - start))
    : 'บอสรอบถัดไป ' + hh(start + round) + ' (อีก ' + minText(start + round - now) + ')';
  const parts = [];
  for (const n of Object.keys(footCfg.dungeon || {})) {
    const t = footCfg.dungeon[n] && footCfg.dungeon[n].time;
    if (!t || !rowList.querySelector('.row[data-n="' + n + '"]')) continue;
    parts.push(nameOf(n) + (dgRun[n] ? ' ลงดัน ' + dgRun[n].done + '/' + dgRun[n].total : ' ' + t));
  }
  $('ftDungeonT').textContent = parts.length ? parts.join(' · ') : '';
}
function loadFooter() { get('/config').then((cfg) => { footCfg = cfg; renderFooter(); }).catch(() => {}); }
loadFooter();
setInterval(loadFooter, 30000);
