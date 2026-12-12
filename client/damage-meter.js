// ตัวนับดาเมจ — ฉีดเข้าหน้าเกมก่อนสคริปต์เกมรัน (ผ่าน CDP เหมือน visibility-spoof.js)
// อ่านอย่างเดียว: ฟังข้อความที่เซิร์ฟเวอร์ส่งมาทาง WebSocket ของเกม ไม่ส่ง/ไม่แก้อะไรในเกม
// เก็บทุกดาเมจที่ตัวเราตีเข้าเป้า ไว้ใน window.__lvDmg ให้ main.cjs อ่านไปแสดงใน web console
//
// รูปแบบข้อความเกม (ดูจากเกมจริง 2026-12-12): snapshot.events เป็น array แบบย่อ [shapeId, ...ค่า]
// ชื่อฟิลด์ของแต่ละ shape ส่งมาครั้งเดียวใน snapshot.es = [[shapeId, "type", "x", "y", "player", "mob", "damage", ...]]
// (shape ต่างกันในแต่ละการเชื่อมต่อ ต้องจำต่อ socket) · player 0 = ตัวเรา, อื่น ๆ = ผู้เล่นอื่น (เลข n)
// hit ที่มี incoming = ดาเมจที่เราโดน (ไม่นับ) · ชื่อมอนมาตอน defeat (หลังตีครั้งสุดท้าย)
// เหตุการณ์ hit ไม่บอกสกิล → ใช้สกิลล่าสุดของเรา (event skill/casting) ภายใน SKILL_WINDOW_MS ไม่งั้นนับเป็นตีปกติ
(() => {
  if (window.__lvDmg) return;
  const MAX_LOG = 5000, SKILL_WINDOW_MS = 1500;
  const d = window.__lvDmg = { seq: 0, resets: 0, log: [], skills: {}, names: {}, first: 0, last: 0 };
  let lastSkill = '', lastSkillAt = 0;

  d.reset = () => {
    d.log = []; d.skills = {}; d.first = d.last = 0; d.resets++;
  };

  function record(e) {
    const now = Date.now();
    const skill = e.skill || (now - lastSkillAt < SKILL_WINDOW_MS ? lastSkill : 'attack');
    d.log.push({ i: ++d.seq, t: now, dmg: e.damage, crit: !!e.critical, mob: e.mob, skill });
    if (d.log.length > MAX_LOG) d.log.splice(0, d.log.length - MAX_LOG);
    const s = d.skills[skill] || (d.skills[skill] = { hits: 0, dmg: 0, crits: 0, best: 0 });
    s.hits++; s.dmg += e.damage; if (e.critical) s.crits++; if (e.damage > s.best) s.best = e.damage;
    if (!d.first) d.first = now;
    d.last = now;
  }

  function onMessage(shapes, ev) {
    if (typeof ev.data !== 'string' || ev.data.indexOf('"events"') < 0) return;
    const msg = JSON.parse(ev.data);
    for (const [id, ...fields] of msg.es || []) shapes[id] = fields;
    for (const raw of msg.events || []) {
      let e = raw;
      if (Array.isArray(raw)) {
        e = {};
        (shapes[raw[0]] || []).forEach((k, i) => { e[k] = raw[i + 1]; });
      }
      if (!e || e.player !== 0) continue;
      if ((e.type === 'skill' || e.type === 'casting') && e.skill) { lastSkill = e.skill; lastSkillAt = Date.now(); }
      else if (e.type === 'defeat' && e.name) {
        if (Object.keys(d.names).length > 2000) d.names = {}; // เลขมอนวนใช้ใหม่ได้ ไม่ต้องเก็บนาน
        d.names[e.mob] = e.name;
      }
      else if (e.type === 'hit' && !e.incoming && e.damage > 0) record(e);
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
