/* 本機預覽用的「模擬資料庫」：資料存在這台電腦的瀏覽器裡，不會寫進真正的 Firebase。
 * 同一台電腦開好幾個分頁（賓客頁、後台）會互相同步，方便試用。 */
const CK = window.CK;
const KEY = "ck-mock-v4";
const listeners = new Set();
const delay = (ms = 250) => new Promise(r => setTimeout(r, ms));
const err = code => Object.assign(new Error(code), { code });

function seed() {
  const units = ["天使協會", "台灣一起夢想公益協會", "希望基金會", "夢想關懷協會", "陽光家園協會", "幸福小站", "愛心手作坊", "向日葵社福協會",
    "彩虹兒少中心", "微光身障服務協會", "暖心送餐協會", "山海部落關懷協會", "長青樂齡協會", "大樹下兒童之家", "小太陽教育基金會"];
  const fam = "王李陳林張黃吳劉蔡楊許鄭謝洪郭";
  const giv = ["大明", "小美", "志豪", "佩君", "家豪", "雅婷", "怡君", "建宏", "淑芬", "俊傑", "美玲", "宗翰", "欣怡", "冠宇", "雅雯"];
  const groups = CK.cfg.groups.map(g => g.name);
  const diets = ["葷", "葷", "葷", "素", "蛋奶素"];
  const guests = [];
  let n = 0, table = 1;
  units.forEach((u, ui) => {
    const k = 1 + (ui % 3);
    for (let i = 0; i < k; i++) {
      const pm = (ui + i) % 4 !== 3;
      guests.push({ unit: u, name: fam[n % 15] + giv[(n * 7) % 15], role: "夥伴", phone: n % 4 === 2 ? "" : "09" + String(12345678 + n * 1117).slice(0, 2) + "-" + String(100000 + n * 3271).slice(1, 4) + "-" + String(1000 + n * 37).slice(1), lunchTable: String(table), diet: diets[n % 5],
        pmTable: pm ? String(20 + (n % 12)) : "", group: pm ? groups[n % 3] : "", lead: pm && n % 5 === 0, note: "" });
      n++;
    }
    if (ui % 2) table++;
  });
  // 表演單位：多 12 位表演者
  for (let i = 0; i < 12; i++) {
    guests.push({ unit: "希望基金會", name: fam[(i + 3) % 15] + giv[(i * 4 + 2) % 15], role: "表演者", lunchTable: "40", diet: diets[i % 5],
      pmTable: i < 6 ? "41" : "", group: i < 6 ? "心靈充電" : "", note: "" });
  }
  // 贊助企業（只參加午宴）
  [["好鄰居科技股份有限公司", "陳經理"], ["好鄰居科技股份有限公司", "林協理"], ["暖心食品", "王總監"]].forEach(([u, nm], i) =>
    guests.push({ unit: u, name: nm, role: "企業", phone: "", lunchTable: "50", diet: diets[i % 5], pmTable: "", group: "", note: "" }));
  const g = {};
  guests.forEach((x, i) => { const id = CK.guestId(x.unit, x.name); g[id] = Object.assign({ id, order: i + 1 }, x); });
  return { session: "lunch", guests: g, checkins: {} };
}

function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.guests) return s; } catch (e) {}
  const s = seed(); save(s, true); return s;
}
function save(s, quiet) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {}
  if (!quiet) listeners.forEach(f => f());
}
window.addEventListener("storage", e => { if (e.key === KEY) listeners.forEach(f => f()); });
function listen(f) { listeners.add(f); setTimeout(f, 0); return () => listeners.delete(f); }

function units(s) {
  const by = new Map();
  Object.values(s.guests).sort((a, b) => a.order - b.order).forEach(g => {
    if (!by.has(g.unit)) by.set(g.unit, []);
    by.get(g.unit).push(g);
  });
  return by;
}
const pub = g => ({ id: g.id, name: g.name, role: g.role, lunchTable: g.lunchTable, diet: g.diet, pmTable: g.pmTable, group: g.group, lead: !!g.lead });

let authUser = null; const authCbs = new Set();
try { if (sessionStorage.getItem("ck-mock-auth")) authUser = { email: sessionStorage.getItem("ck-mock-auth") }; } catch (e) {}

const store = {
  mock: true,
  watchSession(cb) { return listen(() => cb({ session: load().session })); },
  async getDirectory() { await delay(); return [...units(load())].map(([u, list]) => ({ id: CK.unitId(u), name: u, people: list.map(g => g.name) })); },
  async getUnit(id) {
    await delay();
    for (const [u, list] of units(load())) if (CK.unitId(u) === id) return { id, unit: u, members: list.map(pub) };
    return null;
  },
  watchCheckins(session, ids, cb) {
    return listen(() => {
      const s = load(), m = {};
      ids.forEach(g => { const c = s.checkins[session + "_" + g]; if (c) m[g] = { ts: c.ts, by: c.by }; });
      cb(m);
    });
  },
  async checkIn(session, gid) {
    await delay(400);
    const s = load();
    if (s.session !== session) throw err("closed");
    if (s.checkins[session + "_" + gid]) throw err("already");
    if (!s.guests[gid]) throw err("permission-denied");
    s.checkins[session + "_" + gid] = { g: gid, s: session, by: "self", ts: Date.now() };
    save(s);
    return { ts: Date.now() };
  },

  onAuth(cb) { authCbs.add(cb); setTimeout(() => cb(authUser), 0); return () => authCbs.delete(cb); },
  async signIn(acct, pw) {
    await delay();
    if (!pw) throw err("auth/invalid-credential");
    authUser = { email: acct.includes("@") ? acct : acct + "@" + CK.cfg.staffDomain };
    try { sessionStorage.setItem("ck-mock-auth", authUser.email); } catch (e) {}
    authCbs.forEach(f => f(authUser));
  },
  async signOut() { authUser = null; try { sessionStorage.removeItem("ck-mock-auth"); } catch (e) {} authCbs.forEach(f => f(null)); },
  async setSession(x) { const s = load(); s.session = x; save(s); },
  watchGuests(cb) { return listen(() => cb(Object.values(load().guests).sort((a, b) => a.order - b.order))); },
  watchAllCheckins(cb, onErr, onSync) {
    return listen(() => { cb(Object.assign({}, load().checkins)); if (onSync) onSync({ offline: false, pending: false }); });
  },
  async importGuests(rows, onProgress) {
    const s = load(); const g = {};
    rows.forEach((r, i) => { const id = CK.guestId(r.unit, r.name); g[id] = Object.assign({ id, order: i + 1, cancel: (s.guests[id] && s.guests[id].cancel) || [] }, r); });
    for (let i = 1; i <= 4; i++) { await delay(150); if (onProgress) onProgress(i * rows.length / 4, rows.length); }
    s.guests = g; save(s);
    return { count: rows.length };
  },
  async saveGuest(x) {
    await delay();
    const s = load();
    const id = x.id || CK.guestId(x.unit, x.name);
    if (!x.id && s.guests[id]) throw Object.assign(new Error("同一單位已經有這個姓名"), { code: "dup" });
    const prev = s.guests[id];
    const order = (prev && prev.order) || Math.max(0, ...Object.values(s.guests).map(v => v.order || 0)) + 1;
    s.guests[id] = Object.assign({ note: "", phone: "", taxId: "", email: "" }, x, { id, order, lead: !!(x.lead && x.group), cancel: (prev && prev.cancel) || [] });
    save(s); return id;
  },
  async deleteGuest(id) {
    await delay();
    const s = load(); delete s.guests[id]; delete s.checkins["lunch_" + id]; delete s.checkins["pm_" + id]; save(s);
  },
  async staffCheckIn(x, g) {
    const s = load(); s.checkins[x + "_" + g] = { g, s: x, by: "staff", ts: Date.now() };
    if (s.guests[g]) s.guests[g].cancel = (s.guests[g].cancel || []).filter(v => v !== x);
    save(s);
  },
  async setCancel(x, g, on) {
    await delay(); const s = load(); const v = s.guests[g]; if (!v) return;
    const c = (v.cancel || []).filter(k => k !== x); if (on) c.push(x); v.cancel = c; save(s);
  },
  async cancelCheckIn(x, g) { const s = load(); delete s.checkins[x + "_" + g]; save(s); },
  async clearCheckins(keys) { await delay(); const s = load(); keys.forEach(k => delete s.checkins[k]); save(s); },
  // 只有模擬資料有：重設成範例資料
  async resetDemo() { localStorage.removeItem(KEY); load(); listeners.forEach(f => f()); }
};
export default store;
