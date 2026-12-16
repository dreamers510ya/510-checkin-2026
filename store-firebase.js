/* 報到資料庫：Firebase Firestore（和互動網站同一個專案，但資料放在 checkin/ 底下，互不影響）
 *
 *  checkin/{eventId}/control/public     目前開放的場次（任何人可讀）
 *  checkin/{eventId}/control/directory  單位名稱與各單位姓名清單（任何人可讀，用來查詢；不含桌號、葷素）
 *  checkin/{eventId}/units/{unitId}     單一單位的人員（任何人可「單筆」讀，不能整批列出）
 *  checkin/{eventId}/guests/{guestId}   完整名單（只有工作人員）
 *  checkin/{eventId}/checkins/{場次_guestId}  報到紀錄（任何人可單筆讀；賓客只能新增自己目前場次的一筆）
 */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, onSnapshot, serverTimestamp, arrayUnion, arrayRemove
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const CK = window.CK, cfg = CK.cfg;
// 用獨立名稱，登入狀態不會和同網域的互動網站控制台（dream510）互相帶過來
const app = initializeApp(cfg.firebase, "checkin");
const isStaffPage = /admin\.html$/i.test(location.pathname);
let db;
if (isStaffPage) {
  // 後台：開啟本機暫存，網路斷掉時仍可操作，恢復後自動同步
  try { db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
  catch (e) { console.warn("本機暫存無法開啟，改用一般模式", e); db = getFirestore(app); }
} else {
  db = getFirestore(app);
}
const auth = getAuth(app);
const E = cfg.eventId;
const pubRef = () => doc(db, "checkin", E, "control", "public");
const dirRef = () => doc(db, "checkin", E, "control", "directory");
const unitRef = id => doc(db, "checkin", E, "units", id);
const guestRef = id => doc(db, "checkin", E, "guests", id);
const ciRef = (s, g) => doc(db, "checkin", E, "checkins", s + "_" + g);
const guestsCol = () => collection(db, "checkin", E, "guests");
const ciCol = () => collection(db, "checkin", E, "checkins");

const err = (code, msg) => Object.assign(new Error(msg || code), { code });
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(err("offline")), ms))]);
const ms = t => (t && t.toMillis ? t.toMillis() : (t ? Date.now() : 0));
const publicMember = g => ({ id: g.id, name: g.name, role: g.role, lunchTable: g.lunchTable, diet: g.diet, pmTable: g.pmTable, group: g.group, lead: !!g.lead });

let guestCache = new Map();   // 後台用：目前的完整名單

async function commitOps(ops, onProgress) {
  let done = 0;
  for (let i = 0; i < ops.length; i += 400) {
    const b = writeBatch(db);
    for (const op of ops.slice(i, i + 400)) op(b);
    await b.commit();
    done = Math.min(ops.length, i + 400);
    if (onProgress) onProgress(done, ops.length);
  }
}

function unitOps(guests) {
  // 依名單重建每個單位的公開資料與單位清單
  const byUnit = new Map();
  for (const g of guests) {
    if (!byUnit.has(g.unit)) byUnit.set(g.unit, []);
    byUnit.get(g.unit).push(g);
  }
  const ops = [];
  const dir = [];
  for (const [unit, list] of byUnit) {
    const id = CK.unitId(unit);
    list.sort((a, b) => (a.order || 0) - (b.order || 0));
    dir.push({ id, name: unit, people: list.map(g => g.name) });
    ops.push(b => b.set(unitRef(id), { unit, members: list.map(publicMember) }));
  }
  ops.push(b => b.set(dirRef(), { units: dir, updatedAt: serverTimestamp() }));
  return { ops, unitIds: new Set(dir.map(d => d.id)) };
}

const store = {
  mock: false,

  /* ---------- 賓客頁 ---------- */
  watchSession(cb, onErr) {
    return onSnapshot(pubRef(), s => cb({ session: (s.exists() && s.data().session) || "closed" }),
      e => onErr && onErr(e));
  },
  async getDirectory() {
    const s = await withTimeout(getDoc(dirRef()), 15000);
    return s.exists() ? (s.data().units || []) : [];
  },
  async getUnit(id) {
    const s = await withTimeout(getDoc(unitRef(id)), 15000);
    return s.exists() ? { id, unit: s.data().unit, members: s.data().members || [] } : null;
  },
  watchCheckins(session, ids, cb) {
    const state = {};
    const uns = ids.map(g => onSnapshot(ciRef(session, g), s => {
      if (s.exists()) state[g] = { ts: ms(s.data().ts), by: s.data().by }; else delete state[g];
      cb(Object.assign({}, state));
    }, () => {}));
    return () => uns.forEach(u => u());
  },
  async checkIn(session, gid) {
    if (navigator.onLine === false) throw err("offline");
    try {
      await withTimeout(setDoc(ciRef(session, gid), { g: gid, s: session, by: "self", ts: serverTimestamp() }), 12000);
      return { ts: Date.now() };
    } catch (e) {
      if (e.code === "offline") throw e;
      // 被規則擋下：可能已經報到過，或場次剛切換
      const ex = await getDoc(ciRef(session, gid)).catch(() => null);
      if (ex && ex.exists()) throw err("already");
      const pub = await getDoc(pubRef()).catch(() => null);
      if (pub && (pub.data() || {}).session !== session) throw err("closed");
      throw e;
    }
  },

  /* ---------- 後台 ---------- */
  onAuth(cb) { return onAuthStateChanged(auth, u => cb(u ? { email: u.email } : null)); },
  async signIn(acct, pw) {
    const email = acct.includes("@") ? acct : acct + "@" + cfg.staffDomain;
    await signInWithEmailAndPassword(auth, email, pw);
  },
  signOut() { return signOut(auth); },
  setSession(s) { return setDoc(pubRef(), { session: s, updatedAt: serverTimestamp() }); },

  watchGuests(cb, onErr) {
    return onSnapshot(guestsCol(), snap => {
      guestCache = new Map(snap.docs.map(d => [d.id, Object.assign({ id: d.id }, d.data())]));
      cb([...guestCache.values()].sort((a, b) => (a.order || 0) - (b.order || 0)));
    }, e => onErr && onErr(e));
  },
  watchAllCheckins(cb, onErr, onSync) {
    return onSnapshot(ciCol(), { includeMetadataChanges: true }, snap => {
      const map = {};
      snap.docs.forEach(d => { const x = d.data({ serverTimestamps: "estimate" }); map[d.id] = { g: x.g, s: x.s, by: x.by, ts: ms(x.ts) }; });
      cb(map);
      if (onSync) onSync({ offline: snap.metadata.fromCache, pending: snap.metadata.hasPendingWrites });
    }, e => onErr && onErr(e));
  },

  // 匯入名單：整份取代。同一單位＋姓名的人代號不變，已有的報到紀錄會保留
  async importGuests(rows, onProgress) {
    const ops = [];
    const keep = new Set();
    const list = rows.map((r, i) => Object.assign({}, r, { id: CK.guestId(r.unit, r.name), order: i + 1 }));
    for (const g of list) {
      keep.add(g.id);
      const { id, ...data } = g;
      const prev = guestCache.get(id);   // 重新匯入時保留「臨時取消」標記
      data.cancel = (prev && prev.cancel) || [];
      ops.push(b => b.set(guestRef(id), data));
    }
    for (const id of guestCache.keys()) if (!keep.has(id)) ops.push(b => b.delete(guestRef(id)));
    const u = unitOps(list);
    ops.push(...u.ops);
    for (const g of guestCache.values()) {
      const uid = CK.unitId(g.unit);
      if (!u.unitIds.has(uid)) { u.unitIds.add(uid); ops.push(b => b.delete(unitRef(uid))); }
    }
    await commitOps(ops, onProgress);
    return { count: list.length };
  },

  async saveGuest(g) {
    const isNew = !g.id;
    const id = g.id || CK.guestId(g.unit, g.name);
    if (isNew && guestCache.has(id)) throw err("dup", "同一單位已經有這個姓名");
    const prev = guestCache.get(id);
    const order = g.order || (prev && prev.order) || (Math.max(0, ...[...guestCache.values()].map(x => x.order || 0)) + 1);
    const data = { unit: g.unit, name: g.name, phone: g.phone || "", taxId: g.taxId || "", email: g.email || "", role: g.role, lunchTable: g.lunchTable, diet: g.diet, pmTable: g.pmTable, group: g.group, lead: !!(g.lead && g.group), note: g.note || "", cancel: (prev && prev.cancel) || [], order };
    const next = new Map(guestCache); next.set(id, Object.assign({ id }, data));
    const ops = [b => b.set(guestRef(id), data)];
    const u = unitOps([...next.values()]);
    ops.push(...u.ops);
    if (prev && !u.unitIds.has(CK.unitId(prev.unit))) ops.push(b => b.delete(unitRef(CK.unitId(prev.unit))));
    await commitOps(ops);
    return id;
  },
  async deleteGuest(id) {
    const prev = guestCache.get(id);
    const next = new Map(guestCache); next.delete(id);
    const ops = [b => b.delete(guestRef(id))];
    const u = unitOps([...next.values()]);
    ops.push(...u.ops);
    if (prev && !u.unitIds.has(CK.unitId(prev.unit))) ops.push(b => b.delete(unitRef(CK.unitId(prev.unit))));
    ops.push(b => b.delete(ciRef("lunch", id)), b => b.delete(ciRef("pm", id)));
    await commitOps(ops);
  },
  staffCheckIn(s, g) {
    // 代為報到時順便解除這個場次的「臨時取消」
    const b = writeBatch(db);
    b.set(ciRef(s, g), { g, s, by: "staff", ts: serverTimestamp() });
    if (((guestCache.get(g) || {}).cancel || []).includes(s)) b.update(guestRef(g), { cancel: arrayRemove(s) });
    return b.commit();
  },
  // 臨時取消（分場次）：on = true 標記取消，false 恢復
  setCancel(s, g, on) { return updateDoc(guestRef(g), { cancel: on ? arrayUnion(s) : arrayRemove(s) }); },
  cancelCheckIn(s, g) { return deleteDoc(ciRef(s, g)); },
  async clearCheckins(keys, onProgress) {
    await commitOps(keys.map(k => b => b.delete(doc(db, "checkin", E, "checkins", k))), onProgress);
  }
};

export default store;
