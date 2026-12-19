// ตัวนับดาเมจ — ฉีดเข้าหน้าเกมก่อนสคริปต์เกมรัน (ผ่าน CDP เหมือน visibility-spoof.js)
// อ่านอย่างเดียว: ฟังข้อความที่เซิร์ฟเวอร์ส่งมาทาง WebSocket ของเกม ไม่ส่ง/ไม่แก้อะไรในเกม
// เก็บทุกดาเมจที่ตัวเราตีเข้าเป้า ไว้ใน window.__lvDmg ให้ main.cjs อ่านไปแสดงใน web console
//
// รูปแบบข้อความเกม (ดูจากเกมจริง 2026-12-12): snapshot.events เป็น array แบบย่อ [shapeId, ...ค่า]
// ชื่อฟิลด์ของแต่ละ shape ส่งมาครั้งเดียวใน snapshot.es = [[shapeId, "type", "x", "y", "player", "mob", "damage", ...]]
// (shape ต่างกันในแต่ละการเชื่อมต่อ ต้องจำต่อ socket) · player 0 = ตัวเรา, อื่น ๆ = ผู้เล่นอื่น (เลข n)
// hit ที่มี incoming = ดาเมจที่เราโดน (ไม่นับ) · ชื่อมอนมาตอน defeat (หลังตีครั้งสุดท้าย)
// ที่มาของดาเมจ (ฟิลด์ที่ client เกมอ่านจาก hit): skill (+castId) = สกิล, dot = ดาเมจต่อเนื่อง, summon = ตัวที่เราเรียกออกมาตี,
//   double + hits[] = ตีเบิ้ล (damage = รวม) · ถ้า hit ไม่มี skill → ใช้สกิลล่าสุดของเรา (event skill/casting) ภายใน SKILL_WINDOW_MS
//   ไม่งั้นนับเป็นตีปกติ · ดาเมจจากการ์ด (เช่น Glitch Drone Card) ยังไม่รู้รูปแบบแน่ชัด — มี cardFx (เอฟเฟกต์การ์ด) แยกมา
// ดีบัก: เก็บเหตุการณ์ล่าสุดที่เกี่ยวกับดาเมจ/การ์ด (ทุกผู้เล่น) ไว้ใน d.debug ให้ปุ่ม 🐞 ในหน้า console บันทึกเป็นไฟล์ไว้ตรวจ
(() => {
  if (window.__lvDmg) return;
  const MAX_LOG = 5000, SKILL_WINDOW_MS = 1500, MAX_DEBUG = 600;
  const d = window.__lvDmg = { seq: 0, resets: 0, log: [], skills: {}, names: {}, first: 0, last: 0, debug: [], shapes: {} };
  let lastSkill = '', lastSkillAt = 0;
  // ฆ่ามอน: นับทุกครั้งที่เราตีโดนมอนแต่ละตัว (รวมพลาด) แยกตามสกิล จนเกิด defeat ของมอนตัวนั้น
  // pending[mob] = { t, dmg, hits: {skill: n} } · ฆ่าโดยเรา (defeat player 0) → รวมเข้า d.kills[ชื่อมอน]
  // มอนที่คนอื่นฆ่า/ตีค้างไว้ = ทิ้ง · d.kills[name] = { kills, dmg, ms, hits: {skill: รวมครั้ง} } (หารด้วย kills = เฉลี่ยต่อตัว)
  let pending = {};
  d.kills = {};
  // รายได้: EXP จาก defeat ที่เราฆ่า + ของที่ตัวเรา/สัตว์เลี้ยงเก็บ (pickup player 0, ไม่รวมอุปกรณ์) นับจำนวนต่อไอเท็ม
  // ราคา silver คิดตอนอ่าน (d.econView) จากตารางไอเท็มของเกมเอง: เฉพาะ kind "material" (ของ misc/วัตถุดิบ) × ราคาขายร้านค้า
  // since = เวลาเหตุการณ์รายได้แรก (ไม่นับช่วงก่อนเริ่มฟาร์ม)
  const newEcon = () => ({ since: 0, kills: 0, baseExp: 0, jobExp: 0, loot: {} });
  d.econ = newEcon();
  let items = null, itemsTry = 0;
  // ตารางไอเท็มอยู่ในโมดูลที่เกมโหลดแล้ว — import URL เดิมได้ instance เดิม (ไม่รันซ้ำ, อ่านอย่างเดียว)
  // เดิม /assets/skins-*.js, ตั้งแต่ 2026-12-19 ย้ายไป /assets/items-*.js จึงลองทุกโมดูลสองชื่อนี้
  // ชื่อ export ถูกย่อและเปลี่ยนทุก deploy จึงหาเอาจาก object ที่มี potion.kind === "usable"
  function loadItems() {
    if (items || Date.now() - itemsTry < 30000) return;
    itemsTry = Date.now();
    for (const el of document.querySelectorAll('link[href*="/assets/items-"],script[src*="/assets/items-"],link[href*="/assets/skins-"],script[src*="/assets/skins-"]')) {
      import(el.href || el.src).then((m) => {
        for (const v of Object.values(m)) if (!items && v && typeof v === 'object' && v.potion && v.potion.kind === 'usable') { items = v; return; }
      }).catch(() => {});
    }
  }
  function econMark() { if (!d.econ.since) d.econ.since = Date.now(); }
  d.econView = () => {
    loadItems();
    const e = d.econ, list = [];
    let silver = 0;
    for (const id in e.loot) {
      const it = items && items[id];
      if (items && (!it || it.kind !== 'material')) continue; // รู้ตารางแล้ว: เก็บเฉพาะ misc
      const price = it ? Number(it.sell ?? it.price) || 0 : null;
      const v = price === null ? 0 : price * e.loot[id];
      silver += v;
      list.push({ id, name: it ? it.name : id, n: e.loot[id], price, silver: v });
    }
    return { since: e.since, kills: e.kills, baseExp: e.baseExp, jobExp: e.jobExp, silver, priced: !!items, items: list };
  };
  // ชื่อคอมโบธาตุ (reaction) ตามเกม และชื่อการ์ดตามชนิดเอฟเฟกต์ (cardFx.card.kind)
  const REACTION = { vaporize: 'ระเหย', frozen: 'แช่แข็ง', wildfire: 'ไฟลาม', lava: 'ลาวา', crystal: 'ตกผลึก', eclipse: 'สุริยุปราคา' };
  const CARD = { refract: 'Holo Phantom (หักเห)', twin: 'twin (ยิงซ้ำ)', drones: 'Glitch Drone', riotSlam: 'Riot Synth', riotRaise: 'Riot Synth', rush: 'Chrome Hound', claw: 'Chrome Hound' };
  const rx = (k) => REACTION[k] || k || '';
  // ที่มาที่ละเอียดกว่า skill/dot (คิดใน onMessage ต่อชุดเหตุการณ์ แล้วเก็บไว้ที่ e._src):
  //  - blast: true = แรงระเบิดของคอมโบธาตุ (เช่น สุริยุปราคา แสง+มืด ระเบิดใส่มอนรอบ ๆ) → "<สกิลที่จุดคอมโบ> → ระเบิด<คอมโบ>"
  //    สกิลที่จุด = hit ล่าสุดของเราในชุดเดียวกันที่มี reaction (ระเบิดมาต่อท้าย hit นั้นทันที, ดาเมจ = 2/3 ของ hit นั้น)
  //  - การ์ด: cardFx ของเรามีจุดเป้า (card.to) — hit ของเราในชุดเดียวกันที่ "ไม่มีสกิล/ไม่ใช่ summon" และลงตรงจุดนั้น = ดาเมจจากการ์ด
  //    (เช่น Holo Phantom หักเหลำแสง 60% ใส่มอนข้าง ๆ) · hit ที่มีสกิลไม่นับเป็นการ์ด: สกิลวงกว้าง (arrowshower ฯลฯ)
  //    ลงจุดเดียวกันได้ตลอด เคยทำให้ติดป้ายการ์ดผิด · twin (ยิงสกิลซ้ำ) จึงนับรวมในสกิลนั้น
  //  - dot ที่ไม่มีสกิลแต่มี reaction (เช่น ลาวา) → "dot · <คอมโบ>"
  //  ระเบิด/การ์ด = ดาเมจทางอ้อม (e._indirect): ไม่นับเป็น "ครั้งที่ตี" ในสถิติฆ่ามอน/คริ แต่นับดาเมจ
  function sourceOf(e, fxPts, combo) {
    if (e.blast) return (combo || 'คอมโบ') + ' → ระเบิด' + rx(e.reaction);
    const card = !e.skill && e.summon === undefined && fxPts.get(e.x + ',' + e.y);
    if (card) return 'การ์ด ' + (CARD[card] || card);
    if (!e.skill && e.summon === undefined && e.dot && e.reaction) return 'dot · ' + rx(e.reaction);
    return '';
  }
  function skillOf(e, now) {
    if (e._src) return e._src;
    let skill = e.skill || (e.summon !== undefined ? 'summon' : e.dot ? 'dot' : now - lastSkillAt < SKILL_WINDOW_MS ? lastSkill : 'attack');
    if (e.skill && e.dot) skill += ' (dot)';
    return skill;
  }
  function trackHit(e) {
    if (e.mob === undefined) return;
    const now = Date.now(), skill = skillOf(e, now);
    const p = pending[e.mob] || (pending[e.mob] = { t: now, dmg: 0, hits: {} });
    p.dmg += e.damage > 0 ? e.damage : 0;
    if (e._indirect) { p.extra = (p.extra || 0) + (e.damage > 0 ? e.damage : 0); return; } // ระเบิด/การ์ด: ดาเมจเสริม ไม่ใช่ครั้งที่ตี
    p.hits[skill] = (p.hits[skill] || 0) + 1;
  }
  function onDefeat(e) {
    const p = pending[e.mob];
    delete pending[e.mob];
    if (!p || e.player !== 0 || !e.name) return;
    const k = d.kills[e.name] || (d.kills[e.name] = { kills: 0, dmg: 0, ms: 0, hits: {} });
    k.kills++; k.dmg += p.dmg; k.extra = (k.extra || 0) + (p.extra || 0); k.ms += Date.now() - p.t;
    for (const s in p.hits) k.hits[s] = (k.hits[s] || 0) + p.hits[s];
    const old = Date.now() - 120000; // มอนที่ตีค้างไว้นานเกิน 2 นาที (หนีไป/คนอื่นเก็บ) — ทิ้ง กันค้างในหน่วยความจำ
    for (const m in pending) if (pending[m].t < old) delete pending[m];
  }

  d.reset = () => {
    d.log = []; d.skills = {}; d.kills = {}; d.econ = newEcon(); pending = {}; d.first = d.last = 0; d.resets++;
  };

  function record(e) {
    const now = Date.now();
    const skill = skillOf(e, now);
    d.log.push({ i: ++d.seq, t: now, dmg: e.damage, crit: !!e.critical, mob: e.mob, skill });
    if (e._indirect) d.indirect = true;
    if (d.log.length > MAX_LOG) d.log.splice(0, d.log.length - MAX_LOG);
    const s = d.skills[skill] || (d.skills[skill] = { hits: 0, dmg: 0, crits: 0, best: 0, ...(e._indirect ? { indirect: true } : {}) });
    s.hits++; s.dmg += e.damage; if (e.critical) s.crits++; if (e.damage > s.best) s.best = e.damage;
    if (!d.first) d.first = now;
    d.last = now;
  }

  // จำนวนคนออนไลน์ทั้งเซิร์ฟ (ตัวเลข 👥 บนมินิแมปของเกม) — snapshot ส่ง online มาเฉพาะตอนค่าเปลี่ยน จึงจำค่าล่าสุดไว้
  d.online = null;
  function onMessage(shapes, ev) {
    if (typeof ev.data !== 'string' || ev.data.indexOf('"events"') < 0 && ev.data.indexOf('"online"') < 0 && ev.data.indexOf('"self"') < 0) return;
    const msg = JSON.parse(ev.data);
    if (typeof msg.online === 'number') d.online = msg.online;
    // snapshot.self ส่งมาเฉพาะค่าที่เปลี่ยน (เช่นเดินอยู่ถึงมี x,y) จึงอัปเดตทีละค่าที่มีมา
    const me = msg.self;
    if (me) {
      if (typeof me.area === 'string') d.area = me.area; // แผนที่ปัจจุบัน ("breach" = มิติ World Boss)
      // ตำแหน่งตัวละคร (px) ไว้คำนวณจุดคลิกบนฉาก และสถานะดันเจี้ยน (เวลาที่เหลือ, หีบ) — ออกจากดันแล้วล้างทิ้ง
      if (typeof me.x === 'number' && typeof me.y === 'number') d.self = [me.x, me.y];
      if ('depths' in me) d.depths = me.depths ? { ...(d.depths || {}), ...me.depths } : null; // ส่งมาบางส่วนได้ จึงรวมกับค่าเดิม
      if (typeof me.area === 'string' && !/^(depths|reef|grotto|wyrmcoil)$/.test(me.area)) d.depths = null;
      if (me.depthsDay) d.depthsDay = me.depthsDay; // รอบดันที่ลงแล้ววันนี้ ส่งมาเฉพาะตอนเปลี่ยน
    }
    for (const [id, ...fields] of msg.es || []) { shapes[id] = fields; d.shapes[id] = fields; }
    const fxPts = new Map(); // "x,y" → ชนิดการ์ด จาก cardFx ของเราในชุดนี้
    let combo = '';            // ที่มาของ hit ล่าสุดของเราที่จุดคอมโบธาตุ (ให้ blast ที่ตามมาอ้างถึง)
    for (const raw of msg.events || []) {
      let e = raw;
      if (Array.isArray(raw)) {
        e = {};
        (shapes[raw[0]] || []).forEach((k, i) => { e[k] = raw[i + 1]; });
      }
      if (!e) continue;
      // ดีบัก: ทุกเหตุการณ์ที่มีดาเมจ หรือเป็นของเรา (ยกเว้นอีโมต) หรือเป็นเอฟเฟกต์การ์ด
      if ((e.damage !== undefined || e.player === 0 || e.type === 'cardFx' || e.summon !== undefined) && e.type !== 'emote') {
        d.debug.push({ t: Date.now(), raw: Array.isArray(raw) ? raw : undefined, ...e });
        if (d.debug.length > MAX_DEBUG) d.debug.splice(0, d.debug.length - MAX_DEBUG);
      }
      if (e.player !== 0) continue;
      if (e.type === 'cardFx' && e.card) for (const p of e.card.to || []) fxPts.set(p.x + ',' + p.y, e.card.kind);
      if (e.type === 'hit' && !e.incoming) {
        const base = skillOf(e, Date.now()); // ที่มาพื้นฐาน (สกิล/summon/dot/ตีปกติ) ก่อนแยกละเอียด
        e._src = sourceOf(e, fxPts, combo);
        e._indirect = e.blast || (!!e._src && e._src.startsWith('การ์ด '));
        if (e.reaction && !e.blast) combo = base;
      }
      if ((e.type === 'skill' || e.type === 'casting') && e.skill) { lastSkill = e.skill; lastSkillAt = Date.now(); }
      else if (e.type === 'defeat' && e.name) {
        onDefeat(e);
        econMark(); d.econ.kills++; d.econ.baseExp += Number(e.baseExp) || 0; d.econ.jobExp += Number(e.jobExp) || 0;
        if (Object.keys(d.names).length > 2000) d.names = {}; // เลขมอนวนใช้ใหม่ได้ ไม่ต้องเก็บนาน
        d.names[e.mob] = e.name;
      }
      else if (e.type === 'pickup' && e.item && !e.equipment) {
        econMark(); d.econ.loot[e.item] = (d.econ.loot[e.item] || 0) + (Number(e.count) || 1);
      }
      else if (e.type === 'hit' && !e.incoming) {
        trackHit(e);
        if (e.damage > 0) record(e);
      }
    }
  }

  // ห่อ WebSocket: เพิ่มแค่ตัวฟังข้อความ พฤติกรรมอื่นเหมือนเดิมทุกอย่าง
  const Native = window.WebSocket;
  class WebSocket extends Native {
    constructor(...args) {
      super(...args);
      const shapes = {};
      this.addEventListener('message', (ev) => { try { onMessage(shapes, ev); } catch { /* ข้อความแปลก — ข้าม */ } });
    }
  }
  window.WebSocket = WebSocket;
})();
