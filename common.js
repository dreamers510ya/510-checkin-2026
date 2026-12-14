/* 共用小工具（賓客頁、後台、說明圖都會用到） */
(function () {
  const cfg = window.CK_CONFIG;

  // 比對用：去空白、全形轉半形、臺→台、英文轉小寫
  function norm(s) {
    return String(s == null ? "" : s)
      .replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .replace(/　/g, " ")
      .replace(/臺/g, "台")
      .replace(/\s+/g, "")
      .toLowerCase();
  }

  // 由文字產生固定的短代號（同一個單位＋姓名，每次匯入都會得到同一個代號，報到紀錄不會不見）
  function hashId(prefix, text) {
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    const s = String(text);
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
      h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
    }
    return prefix + h1.toString(36).padStart(7, "0") + h2.toString(36).padStart(7, "0");
  }
  const guestId = (unit, name) => hashId("g", norm(unit) + "|" + norm(name));
  const unitId = unit => hashId("u", norm(unit));

  const sessionName = s => (cfg.sessions[s] && cfg.sessions[s].name) || "";
  const groupOf = name => cfg.groups.find(g => g.name === name) || null;
  const inSession = (g, s) => s === "lunch" ? true : !!(g.group || g.pmTable);
  const tableOf = (g, s) => s === "pm" ? g.pmTable : g.lunchTable;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function fmtTime(ms) {
    if (!ms) return "";
    const d = new Date(ms);
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }
  function guestUrl() {
    if (cfg.guestUrl) return cfg.guestUrl;
    return new URL("./", location.href).href.replace(/\?.*$/, "");
  }

  // 本機預覽（localhost）預設用「模擬資料」，不會寫進真正的 Firebase；網址加 ?live 才連真的
  const useMock = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && !/[?&]live\b/.test(location.search)
               || /[?&]mock\b/.test(location.search);

  window.CK = { cfg, norm, guestId, unitId, sessionName, groupOf, inSession, tableOf, esc, fmtTime, guestUrl, useMock };

  // 資料連線：等 store 載入完成
  window.CKStoreReady = new Promise(res => { window.__ckStoreResolve = res; });
})();
