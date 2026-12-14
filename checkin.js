/* 賓客報到頁：掃 QR Code → 輸入單位 → 每個人各自按報到 → 歡迎小卡 */
(async function () {
  const CK = window.CK, cfg = CK.cfg, esc = CK.esc;
  const $ = id => document.getElementById(id);
  const store = await window.CKStoreReady;

  let session = null;          // lunch / pm / closed
  let directory = null;        // [{id, name}]
  let dirLoading = null;
  let unit = null;             // 目前打開的單位 {id, unit, members}
  let status = {};             // 目前場次的報到狀態 {guestId: {ts}}
  let unwatch = null;
  let focus = "";              // 用姓名搜尋時，要標出的人
  const busy = new Set();

  /* ---------- 小工具 ---------- */
  let toastT = 0;
  function toast(msg, ms = 3200) {
    const t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms);
  }
  const fmtTable = t => { const s = String(t || "").trim(); return /^\d$/.test(s) ? "0" + s : s; };
  const dietLabel = d => ({ "葷": "葷食", "素": "素食" }[d] || d || "");

  /* ---------- 場次 ---------- */
  store.watchSession(s => {
    const prev = session;
    session = s.session;
    const open = session === "lunch" || session === "pm";
    $("sessionText").textContent = open ? "現正報到：" + CK.sessionName(session) : "報到尚未開放";
    $("sessionTag").className = "hero-session " + (open ? "on" : "off");
    $("closedBox").hidden = open;
    $("searchCard").hidden = !open;
    $("results").hidden = !open;
    $("unitView").hidden = !open || !unit;
    if (prev !== session && unit && open) openUnit(unit.id, true);
    if (open && !directory) loadDirectory();
  }, e => {
    if (e && e.code === "permission-denied") { $("sessionText").textContent = "報到尚未開放"; $("sessionTag").className = "hero-session off"; $("closedBox").hidden = false; $("searchCard").hidden = true; return; }
    $("sessionText").textContent = "網路不穩，重新連線中…";
  });

  async function loadDirectory() {
    if (dirLoading) return dirLoading;
    dirLoading = store.getDirectory().then(d => { directory = d; renderResults(); return d; })
      .catch(() => { toast("網路不穩，名單載入失敗，請稍後再試"); })
      .finally(() => { dirLoading = null; });
    return dirLoading;
  }

  /* ---------- 查詢 ---------- */
  const q = $("q");
  let qT = 0;
  q.addEventListener("input", () => { $("qClear").hidden = !q.value; clearTimeout(qT); qT = setTimeout(renderResults, 120); });
  q.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); q.blur(); renderResults(); } });
  $("qClear").addEventListener("click", () => { q.value = ""; $("qClear").hidden = true; closeUnit(); renderResults(); q.focus(); });

  function renderResults() {
    const box = $("results");
    const key = CK.norm(q.value);
    if (unit) {
      if (key.length >= 2 && (CK.norm(unit.unit).includes(key) || unit.members.some(m => CK.norm(m.name).includes(key)))) { focus = key; renderUnit(); return; }
      closeUnit();
    }
    if (key.length < 2) { box.innerHTML = ""; return; }
    if (!directory) { box.innerHTML = '<p class="muted center">名單載入中…</p>'; loadDirectory(); return; }
    // 單位名稱符合的單位
    const unitHits = directory.filter(u => CK.norm(u.name).includes(key));
    const unitIds = new Set(unitHits.map(u => u.id));
    // 姓名符合的人（不重複列出已經因單位名稱符合的單位）
    const people = [];
    directory.forEach(u => (u.people || []).forEach(n => { if (CK.norm(n).includes(key) && !unitIds.has(u.id)) people.push({ id: u.id, unit: u.name, name: n }); }));
    const total = unitHits.length + people.length;
    if (!total) {
      box.innerHTML = '<div class="empty"><b>找不到「' + esc(q.value.trim()) + '」</b><span>請試試單位名稱或姓名裡的其他字，或洽報到桌工作人員</span></div>';
      return;
    }
    const onlyUnit = new Set([...unitIds, ...people.map(p => p.id)]);
    if (onlyUnit.size === 1) { openUnit([...onlyUnit][0], false, key); return; }
    const MAX = 30;
    box.innerHTML = '<p class="muted">找到 ' + total + ' 筆，請選擇：</p>' +
      unitHits.slice(0, MAX).map(u => '<button type="button" class="unit-btn" data-id="' + esc(u.id) + '"><span>' + esc(u.name) + '</span><i>›</i></button>').join("") +
      people.slice(0, Math.max(0, MAX - unitHits.length)).map(p => '<button type="button" class="unit-btn person-btn" data-id="' + esc(p.id) + '"><span><b>' + esc(p.name) + '</b><small>' + esc(p.unit) + '</small></span><i>›</i></button>').join("") +
      (total > MAX ? '<p class="muted center">還有 ' + (total - MAX) + ' 筆，請輸入更完整的名稱</p>' : "");
  }
  $("results").addEventListener("click", e => {
    const b = e.target.closest(".unit-btn"); if (b) openUnit(b.dataset.id, false, CK.norm(q.value));
  });

  /* ---------- 單位畫面 ---------- */
  async function openUnit(id, keepScroll, key) {
    if (!keepScroll) focus = key || "";
    const box = $("unitView");
    if (!keepScroll) { box.innerHTML = '<p class="muted center">載入中…</p>'; box.hidden = false; $("results").innerHTML = ""; }
    let u;
    try { u = await store.getUnit(id); } catch (e) { toast("網路不穩，請再試一次"); box.hidden = true; renderResults(); return; }
    if (!u) { toast("找不到這個單位，請洽報到桌"); box.hidden = true; return; }
    unit = u;
    if (unwatch) unwatch();
    status = {};
    const s = session;
    unwatch = store.watchCheckins(s, u.members.map(m => m.id), st => { if (s === session) { status = st; renderUnit(); } });
    renderUnit();
    if (!keepScroll) {
      q.blur();
      const hit = box.querySelector(".person.hit");
      (hit && !CK.norm(u.unit).includes(focus) ? hit : box).scrollIntoView({ behavior: "smooth", block: hit && !CK.norm(u.unit).includes(focus) ? "center" : "start" });
    }
  }
  function closeUnit() {
    if (unwatch) unwatch(); unwatch = null; unit = null; status = {};
    $("unitView").hidden = true; $("unitView").innerHTML = "";
  }

  function personCard(m) {
    const s = session;
    const ok = CK.inSession(m, s);
    const done = status[m.id];
    const table = fmtTable(CK.tableOf(m, s));
    const sub = s === "pm" ? (m.group ? '<span class="chip grp" style="--c:' + ((CK.groupOf(m.group) || {}).color || "#c9311f") + '">' + esc(m.group) + "</span>" : "")
                           : (m.diet ? '<span class="chip">' + esc(dietLabel(m.diet)) + "</span>" : "");
    let foot;
    if (!ok) foot = '<p class="p-note">未報名' + esc(CK.sessionName(s)) + '，如有疑問請洽報到桌</p>';
    else if (done) foot = '<p class="p-note ok">✓ 已報到 ' + CK.fmtTime(done.ts) + '</p><button type="button" class="btn-line" data-act="card" data-id="' + esc(m.id) + '">看歡迎卡</button>';
    else foot = '<p class="p-note">確認是您本人再按報到</p><button type="button" class="btn-go" data-act="go" data-id="' + esc(m.id) + '"' + (busy.has(m.id) ? " disabled" : "") + ">" + (busy.has(m.id) ? "報到中…" : "我要報到") + "</button>";
    const hit = focus && focus.length >= 2 && CK.norm(m.name).includes(focus);
    return '<article class="person' + (done ? " done" : "") + (ok ? "" : " out") + (hit ? " hit" : "") + '">' +
      '<div class="p-main"><p class="p-unit"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M15.5 4.8a3.3 3.3 0 0 1 0 6.4M18 14.8c2 .7 3.2 2.4 3.5 5.2"/></svg>' + esc(unit ? unit.unit : "") + '</p><div class="p-name"><b>' + esc(m.name) + "</b>" + (done ? '<span class="chip ok">已報到</span>' : "") + "</div>" +
      '<div class="p-sub">' + sub + "</div></div>" +
      (ok && table ? '<div class="p-table"><small>桌號 TABLE</small><b>' + esc(table) + "</b></div>" : "") +
      '<div class="p-foot">' + foot + "</div></article>";
  }

  function renderUnit() {
    if (!unit) return;
    const box = $("unitView");
    const partners = unit.members.filter(m => m.role !== "表演者");
    const performers = unit.members.filter(m => m.role === "表演者");
    const relevant = unit.members.filter(m => CK.inSession(m, session));
    const doneN = relevant.filter(m => status[m.id]).length;
    box.innerHTML =
      '<div class="unit-head"><button type="button" class="back" data-act="back">‹ 重新查詢</button>' +
      '<h2>' + esc(unit.unit) + '</h2><p class="muted">' + esc(CK.sessionName(session)) + "：已報到 " + doneN + " / " + relevant.length + " 位</p></div>" +
      (partners.length ? (performers.length ? '<h3 class="sec">夥伴</h3>' : "") + partners.map(personCard).join("") : "") +
      (performers.length ? '<h3 class="sec">表演者 <small>' + performers.length + " 位</small></h3>" + performers.map(personCard).join("") : "");
    box.hidden = false;
  }

  $("unitView").addEventListener("click", async e => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    if (b.dataset.act === "back") { closeUnit(); q.value = ""; $("qClear").hidden = true; renderResults(); window.scrollTo({ top: 0, behavior: "smooth" }); q.focus(); return; }
    const m = unit && unit.members.find(x => x.id === b.dataset.id); if (!m) return;
    if (b.dataset.act === "card") { showWelcome(m, session); return; }
    if (b.dataset.act === "go") {
      if (busy.has(m.id)) return;
      busy.add(m.id); renderUnit();
      const s = session;
      try {
        const r = await store.checkIn(s, m.id);
        status[m.id] = status[m.id] || { ts: r.ts };
        busy.delete(m.id); renderUnit();
        showWelcome(m, s);
      } catch (er) {
        busy.delete(m.id); renderUnit();
        if (er.code === "already") { toast(m.name + " 已經報到過了"); }
        else if (er.code === "closed") { toast("報到場次剛切換，請再按一次"); }
        else if (er.code === "offline") { toast("網路不穩，報到沒有完成。請換個位置再試，或洽報到桌工作人員", 6000); }
        else { toast("報到沒有成功，請洽報到桌工作人員"); console.error(er); }
      }
    }
  });

  /* ---------- 歡迎小卡 ---------- */
  const HEART = '<svg class="w-heart" viewBox="0 0 24 22" aria-label="愛心"><path d="M12 21.2 10.6 20C5.4 15.4 2 12.3 2 8.5 2 5.4 4.4 3 7.5 3c1.7 0 3.4.8 4.5 2.1C13.1 3.8 14.8 3 16.5 3 19.6 3 22 5.4 22 8.5c0 3.8-3.4 6.9-8.6 11.5L12 21.2Z"/></svg>';
  function letterHtml(kind, name, unitName) {
    // 格式說明見 config.js 的 letters
    const raw = (cfg.letters && cfg.letters[kind]) || "";
    const fill = t => esc(t).replace(/\{name\}/g, esc(name)).replace(/\{unit\}/g, esc(unitName || "")).replace(/\s*♥/g, " " + HEART);
    return raw.split(/\n\s*\n/).map(block => {
      const lines = block.split("\n").map(l => l.trim()).filter(Boolean);
      if (!lines.length) return "";
      if (lines.length === 1 && /^-{3,}$/.test(lines[0])) return '<div class="w-divider" aria-hidden="true">' + HEART + "</div>";
      if (lines.every(l => l.startsWith("# "))) return '<h3 class="w-ltitle">' + lines.map(l => fill(l.slice(2))).join("<br>") + "</h3>";
      const out = lines.map(l => {
        let m = l.match(/^\*\*(.+)\*\*$/);
        if (m) return '<span class="w-em">' + fill(m[1]) + "</span>";
        m = l.match(/^__(.+)__$/);
        if (m) return '<span class="w-strong">' + fill(m[1]) + "</span>";
        return fill(l);
      });
      return "<p>" + out.join("<br>") + "</p>";
    }).join("");
  }
  function showWelcome(m, s) {
    const card = $("welcomeCard");
    const table = fmtTable(CK.tableOf(m, s));
    const perf = m.role === "表演者", sponsor = m.role === "企業";
    const tag = perf ? '<em class="w-tag">表演者</em>' : sponsor ? '<em class="w-tag">贊助企業</em>' : "";
    const uName = unit ? unit.unit : "";
    const who = '<p class="w-who">' + esc(uName) + tag + '<span>' + esc(m.name) + "</span></p>";
    if (s === "pm") {
      const g = CK.groupOf(m.group) || { name: m.group || "下午大聚", color: "#8e1f2f", soft: "#f6e6e3" };
      card.className = "welcome-card pm";
      card.style.setProperty("--c", g.color); card.style.setProperty("--soft", g.soft);
      const SPARK = '<svg class="pm-spark" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 0c.8 5.2 4.8 9.2 10 10-5.2.8-9.2 4.8-10 10-.8-5.2-4.8-9.2-10-10 5.2-.8 9.2-4.8 10-10Z"/></svg>';
      card.innerHTML =
        '<header class="w-head">' +
          '<p class="pm-kicker">' + SPARK + "<span>下午大聚・主題小組</span>" + SPARK + "</p>" +
          '<h2 class="pm-group" id="wTitle">' + esc(g.name) + "</h2>" +
          '<svg class="pm-brush" viewBox="0 0 300 26" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="pmGold" x1="0" x2="1"><stop offset="0" stop-color="#e9b35f" stop-opacity=".35"/><stop offset=".45" stop-color="#e2a54a"/><stop offset="1" stop-color="#f0c27a" stop-opacity=".8"/></linearGradient></defs><path d="M4 21C60 9 150 4 230 7c28 1 50 3 66-5-10 10-34 13-62 13C160 14 80 15 6 24c-3 .3-4-2-2-3Z" fill="url(#pmGold)"/></svg>' +
          '<p class="pm-unit"><span>' + esc(unit ? unit.unit : "") + "</span>" + tag + "</p>" +
          '<p class="pm-name">' + esc(m.name) + "</p>" +
          (table ? '<div class="pm-table"><svg class="pm-chair" viewBox="0 0 24 28" aria-hidden="true"><path d="M6 13V6a6 6 0 0 1 12 0v7M4 13h16v5H4zM6 18l-1 8M18 18l1 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><i></i><small>您的桌號</small><b>' + esc(table) + '</b><svg class="pm-rays" viewBox="0 0 24 30" aria-hidden="true"><path d="M5 9 9 2M10 16l9-5M10 24l10 1" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg></div>' : "") +
        "</header>" +
        '<div class="w-letter">' + letterHtml("pm", m.name, uName) + "</div>";
    } else {
      card.className = "welcome-card lunch";
      card.style.removeProperty("--c"); card.style.removeProperty("--soft");
      card.innerHTML =
        '<header class="w-head">' +
          '<img class="w-title" src="assets/title_cream.webp" alt="2026 微型社福饗宴・一起夢想 作伙迎春團圓" width="1378" height="511">' + who.replace('class="w-who"', 'class="w-who" id="wTitle"') +
          '<div class="w-info">' +
            (table ? '<div class="w-box"><small>您的桌號</small><b>' + esc(table) + "</b></div>" : "") +
            (m.diet ? '<div class="w-box diet"><small>飲食習慣</small><b>' + esc(dietLabel(m.diet)) + "</b></div>" : "") +
          "</div>" +
        "</header>" +
        '<div class="w-letter">' + letterHtml(perf ? "performer" : sponsor ? "sponsor" : "lunch", m.name, uName) + "</div>";
    }
    $("welcome").hidden = false;
    $("welcome").scrollTop = 0;
    document.body.classList.add("lock");
    $("welcomeClose").focus({ preventScroll: true });
  }
  function closeWelcome() { $("welcome").hidden = true; document.body.classList.remove("lock"); }
  $("welcomeClose").addEventListener("click", closeWelcome);
  $("welcome").addEventListener("click", e => { if (e.target.id === "welcome") closeWelcome(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("welcome").hidden) closeWelcome(); });

  if (store.mock) toast("本機預覽：使用模擬資料，不會寫入正式資料庫", 4000);
})();
