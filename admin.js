/* 報到後台：場次切換、即時統計、名單與代為報到、匯入匯出、說明圖 */
(async function () {
  const CK = window.CK, cfg = CK.cfg, esc = CK.esc;
  const $ = id => document.getElementById(id);
  const store = await window.CKStoreReady;

  let guests = [];            // 完整名單
  let checkins = {};          // { "lunch_gxxx": {g, s, ts, by} }
  let liveSession = "closed"; // 賓客手機目前開放的場次
  let view = null;            // 後台查看的場次
  let tab = "stats";
  let fStatus = "all", fRole = "all";
  let unsubs = [];

  /* ---------- 小工具 ---------- */
  let toastT = 0;
  function toast(msg, ms = 2800) {
    const t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms);
  }
  const ci = (s, g) => checkins[s + "_" + g];
  // 臨時取消：有標記且還沒報到才算（取消後又來報到，就當作已到）
  const isCx = (g, s) => (g.cancel || []).includes(s) && !ci(s, g.id);
  const telHtml = p => p ? '<a class="tel" href="tel:' + esc(p.replace(/[^\d+]/g, "")) + '">' + esc(p) + "</a>" : "";
  const tableSort = (a, b) => { const x = parseFloat(a), y = parseFloat(b); return (isNaN(x) || isNaN(y)) ? String(a).localeCompare(String(b), "zh-Hant") : (x - y || String(a).localeCompare(String(b))); };
  let openTable = null;
  // 統編、Email（只在後台顯示）
  const extraHtml = g => [g.taxId ? "統編 " + esc(g.taxId) : "", g.email ? esc(g.email) : ""].filter(Boolean).map(x => '<small class="extra">' + x + "</small>").join("");
  const leadTag = (g, s) => s === "pm" && g.lead ? ' <em class="lead">桌長</em>' : "";
  const pct = (a, b) => b ? Math.round(a * 100 / b) : 0;
  const setSeg = (el, attr, val) => el.querySelectorAll("button").forEach(b => b.setAttribute("aria-checked", String(b.dataset[attr] === val)));
  const dietLabel = d => ({ "葷": "葷食", "素": "素食" }[d] || d || "");
  let xlsxP = null;
  const loadXLSX = () => xlsxP || (xlsxP = new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
    s.onload = () => res(window.XLSX); s.onerror = () => { xlsxP = null; rej(new Error("Excel 工具載入失敗，請確認網路")); };
    document.head.appendChild(s);
  }));

  /* ---------- 登入 ---------- */
  $("acct").value = cfg.staffAccount;
  store.onAuth(u => {
    $("login").hidden = !!u; $("app").hidden = !u;
    unsubs.forEach(f => f()); unsubs = [];
    if (u && !store.mock && u.email !== cfg.staffAccount + "@" + cfg.staffDomain) {
      $("login").hidden = false; $("app").hidden = true;
      $("loginErr").textContent = "這不是報到工作人員帳號，請用 " + cfg.staffAccount + " 登入";
      store.signOut(); return;
    }
    if (u) { $("who").textContent = u.email.split("@")[0]; start(); }
    else setTimeout(() => $("pw").focus(), 50);
  });
  $("loginForm").addEventListener("submit", async e => {
    e.preventDefault();
    $("loginErr").textContent = ""; $("loginBtn").disabled = true;
    try { await store.signIn($("acct").value.trim(), $("pw").value); $("pw").value = ""; }
    catch (er) { $("loginErr").textContent = /network/i.test(er.code || "") ? "網路連線失敗，請稍後再試" : "帳號或密碼不正確"; }
    finally { $("loginBtn").disabled = false; }
  });
  $("logout").addEventListener("click", () => { if (confirm("確定要登出嗎？")) store.signOut(); });

  function start() {
    unsubs.push(store.watchSession(s => {
      liveSession = s.session; setSeg($("sessionSeg"), "s", liveSession);
      if (!view) { view = liveSession === "pm" ? "pm" : "lunch"; setSeg($("viewSeg"), "v", view); }
    }, e => toast("讀不到場次設定：" + (e.code || e.message))));
    unsubs.push(store.watchGuests(list => { guests = list; render(); }, e => toast("讀不到名單：" + (e.code || e.message) + "（請確認 Firestore 規則已發布）", 6000)));
    unsubs.push(store.watchAllCheckins(m => { checkins = m; render(); }, e => toast("讀不到報到紀錄：" + (e.code || e.message), 6000), st => {
      const el = $("sync");
      if (store.mock) { el.textContent = "● 本機預覽（模擬資料）"; el.className = "sync wait"; }
      else if (st.offline) { el.textContent = "● 離線中：可繼續操作，恢復網路後自動同步"; el.className = "sync off"; }
      else if (st.pending) { el.textContent = "● 同步中…"; el.className = "sync wait"; }
      else { el.textContent = "● 已連線"; el.className = "sync on"; }
    }));
    if (store.mock) { $("sync").textContent = "● 本機預覽（模擬資料）"; $("resetDemo").hidden = false; }
    setTab(tab);
  }

  /* ---------- 場次 ---------- */
  $("sessionSeg").addEventListener("click", async e => {
    const b = e.target.closest("button"); if (!b || b.dataset.s === liveSession) return;
    const s = b.dataset.s;
    const msg = s === "closed" ? "確定要「關閉」報到嗎？賓客手機會顯示「報到尚未開放」。" : "確定要把賓客手機切換成「" + CK.sessionName(s) + "」報到嗎？";
    if (!confirm(msg)) return;
    try { await store.setSession(s); if (s !== "closed") { view = s; setSeg($("viewSeg"), "v", view); render(); } toast("已切換：" + (s === "closed" ? "關閉報到" : CK.sessionName(s))); }
    catch (er) { toast("切換失敗：" + (er.code || er.message)); }
  });
  $("viewSeg").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    view = b.dataset.v; setSeg($("viewSeg"), "v", view); render();
  });

  /* ---------- 分頁 ---------- */
  function setTab(t) {
    tab = t;
    $("tabs").querySelectorAll("button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab === t)));
    document.querySelectorAll(".tab").forEach(s => { s.hidden = s.id !== "tab-" + t; });
    render();
  }
  $("tabs").addEventListener("click", e => { const b = e.target.closest("button"); if (b) setTab(b.dataset.tab); });

  function render() {
    if (!view) return;
    if (tab === "stats") renderStats();
    else if (tab === "list") renderList();
    else if (tab === "poster") renderPoster();
  }

  /* ---------- 統計 ---------- */
  function counts(list, s) {
    const all = list.filter(g => CK.inSession(g, s));
    const cx = all.filter(g => isCx(g, s)).length;
    const exp = all.filter(g => !isCx(g, s));
    const done = exp.filter(g => ci(s, g.id)).length;
    return { exp: exp.length, done, left: exp.length - done, cx };
  }
  function statTable(rows) {
    return '<table class="mini"><thead><tr><th></th><th>應到</th><th>已到</th><th>未到</th><th>報到率</th></tr></thead><tbody>' +
      rows.map(r => '<tr' + (r.total ? ' class="total"' : "") + '><th>' + esc(r.label) + "</th><td>" + r.exp + "</td><td class=\"ok\">" + r.done + "</td><td class=\"no\">" + r.left + "</td><td>" +
        '<span class="bar"><i style="width:' + pct(r.done, r.exp) + '%"></i></span>' + pct(r.done, r.exp) + "%</td></tr>").join("") + "</tbody></table>";
  }
  function renderStats() {
    const s = view;
    const all = counts(guests, s);
    $("kpis").innerHTML =
      '<div class="kpi"><small>' + esc(CK.sessionName(s)) + " 應到</small><b>" + all.exp + "</b></div>" +
      '<div class="kpi ok"><small>已到</small><b>' + all.done + "</b><span>" + pct(all.done, all.exp) + "%</span></div>" +
      '<div class="kpi no"><small>未到</small><b>' + all.left + '</b><button type="button" class="link" id="goMissing">看未報到名單 ›</button></div>' +
      '<div class="kpi cx"><small>臨時取消</small><b>' + all.cx + '</b><button type="button" class="link" id="goCx">看名單 ›</button></div>';
    $("goMissing").onclick = () => { fStatus = "no"; setSeg($("fStatus"), "f", "no"); setTab("list"); };
    $("goCx").onclick = () => { fStatus = "cx"; setSeg($("fStatus"), "f", "cx"); setTab("list"); };
    renderTables(s);
    $("statRole").innerHTML = statTable([
      ...cfg.roles.map(r => Object.assign({ label: r }, counts(guests.filter(g => (g.role || "夥伴") === r), s))), Object.assign({ label: "合計", total: true }, all)]);
    if (s === "lunch") {
      $("stat2Title").textContent = "葷素（午宴）";
      const rows = cfg.diets.map(d => Object.assign({ label: dietLabel(d) }, counts(guests.filter(g => g.diet === d), s)));
      const other = guests.filter(g => !cfg.diets.includes(g.diet));
      if (other.length) rows.push(Object.assign({ label: "未填" }, counts(other, s)));
      $("statSecond").innerHTML = statTable(rows);
    } else {
      $("stat2Title").textContent = "主題小組（下午大聚）";
      const rows = cfg.groups.map(gr => Object.assign({ label: gr.name }, counts(guests.filter(g => g.group === gr.name), s)));
      const noGroup = guests.filter(g => CK.inSession(g, "pm") && !cfg.groups.some(gr => gr.name === g.group));
      if (noGroup.length) rows.push(Object.assign({ label: "未分組" }, counts(noGroup, s)));
      $("statSecond").innerHTML = statTable(rows);
    }
    const byId = new Map(guests.map(g => [g.id, g]));
    const recent = Object.values(checkins).filter(c => c.s === s && byId.has(c.g)).sort((a, b) => b.ts - a.ts).slice(0, 12);
    $("recent").innerHTML = recent.length ? recent.map(c => {
      const g = byId.get(c.g);
      return "<li><time>" + CK.fmtTime(c.ts) + "</time><b>" + esc(g.name) + "</b><span>" + esc(g.unit) + (g.role && g.role !== "夥伴" ? "・" + esc(g.role) : "") + "</span>" + (c.by === "staff" ? '<em>工作人員代報</em>' : "") + "</li>";
    }).join("") : '<li class="muted">還沒有人報到</li>';
  }

  /* ---------- 名單 ---------- */
  $("lq").addEventListener("input", () => renderList());
  $("fStatus").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; fStatus = b.dataset.f; setSeg($("fStatus"), "f", fStatus); renderList(); });
  $("fRole").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; fRole = b.dataset.r; setSeg($("fRole"), "r", fRole); renderList(); });
  setSeg($("fStatus"), "f", fStatus); setSeg($("fRole"), "r", fRole);

  function renderList() {
    if (tab !== "list") return;
    const s = view, key = CK.norm($("lq").value);
    const rows = guests.filter(g => {
      if (!CK.inSession(g, s)) return false;
      if (fRole !== "all" && (g.role || "夥伴") !== fRole) return false;
      const d = !!ci(s, g.id), x = isCx(g, s);
      if (fStatus === "yes" && !d) return false;
      if (fStatus === "no" && (d || x)) return false;
      if (fStatus === "cx" && !x) return false;
      if (key && !CK.norm(g.unit + g.name + (g.phone || "") + (g.taxId || "") + (g.email || "")).includes(key)) return false;
      return true;
    });
    const notIn = guests.filter(g => !CK.inSession(g, s)).length;
    $("listCount").textContent = CK.sessionName(s) + "：共 " + rows.length + " 位" + (fStatus === "no" ? "未報到" : fStatus === "yes" ? "已報到" : fStatus === "cx" ? "臨時取消" : "") +
      (s === "pm" && notIn ? "（另有 " + notIn + " 位沒有參加下午大聚，不列出）" : "");
    const col = s === "pm" ? "主題小組" : "葷素";
    $("list").innerHTML = "<thead><tr><th>單位</th><th>姓名</th><th>聯絡電話</th><th>身分</th><th>桌號</th><th>" + col + "</th><th>狀態</th><th></th></tr></thead><tbody>" +
      (rows.length ? rows.slice(0, 600).map(g => {
        const c = ci(s, g.id), x = isCx(g, s);
        return '<tr class="' + (c ? "yes" : x ? "cx" : "") + '"><td>' + esc(g.unit) + "</td><td><b>" + esc(g.name) + "</b>" + leadTag(g, s) + (g.note ? '<small class="note">' + esc(g.note) + "</small>" : "") + "</td><td>" + telHtml(g.phone) + extraHtml(g) + "</td><td>" + esc(g.role || "夥伴") + "</td><td>" + esc(CK.tableOf(g, s) || "") + "</td><td>" + esc(s === "pm" ? g.group : dietLabel(g.diet)) + "</td>" +
          "<td>" + statusHtml(c, x) + "</td>" +
          '<td class="acts">' + actsHtml(g, c, x) + "</td></tr>";
      }).join("") : '<tr><td colspan="8" class="muted center">沒有符合的資料</td></tr>') + "</tbody>";
  }
  function statusHtml(c, x) {
    return c ? '<span class="st yes">✓ ' + CK.fmtTime(c.ts) + (c.by === "staff" ? " 代報" : "") + "</span>" : x ? '<span class="st cx">臨時取消</span>' : '<span class="st no">未到</span>';
  }
  function actsHtml(g, c, x) {
    const b = (act, cls, txt) => '<button type="button" class="btn ' + cls + ' sm" data-act="' + act + '" data-id="' + g.id + '">' + txt + "</button>";
    return (c ? b("cancel", "ghost", "取消報到") : x ? b("uncx", "ghost", "恢復") + b("in", "primary", "代為報到") : b("in", "primary", "代為報到") + b("cx", "cxbtn", "臨時取消")) +
      b("edit", "ghost", "編輯");
  }
  async function onAct(e) {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const g = guests.find(x => x.id === b.dataset.id); if (!g) return;
    const s = view;
    if (b.dataset.act === "edit") return openEdit(g);
    if (b.dataset.act === "in") {
      b.disabled = true;
      try { await store.staffCheckIn(s, g.id); toast(g.name + "：" + CK.sessionName(s) + "已報到"); }
      catch (er) { toast("報到失敗：" + (er.code || er.message)); b.disabled = false; }
    }
    if (b.dataset.act === "cancel") {
      if (!confirm("確定要取消「" + g.unit + " " + g.name + "」的" + CK.sessionName(s) + "報到嗎？")) return;
      try { await store.cancelCheckIn(s, g.id); toast("已取消報到"); } catch (er) { toast("取消失敗：" + (er.code || er.message)); }
    }
    if (b.dataset.act === "cx") {
      if (!confirm("確定把「" + g.unit + " " + g.name + "」標記為" + CK.sessionName(s) + "「臨時取消」嗎？\n（會從應到人數扣掉；按錯可以按「恢復」）")) return;
      b.disabled = true;
      try { await store.setCancel(s, g.id, true); toast(g.name + "：" + CK.sessionName(s) + "臨時取消"); } catch (er) { toast("標記失敗：" + (er.code || er.message)); b.disabled = false; }
    }
    if (b.dataset.act === "uncx") {
      b.disabled = true;
      try { await store.setCancel(s, g.id, false); toast(g.name + "：已恢復，改回未到"); } catch (er) { toast("恢復失敗：" + (er.code || er.message)); b.disabled = false; }
    }
  }
  $("list").addEventListener("click", onAct);
  $("tableDetail").addEventListener("click", e => {
    if (e.target.closest("[data-close]")) { openTable = null; renderTables(view); return; }
    onAct(e);
  });

  /* ---------- 各桌 ---------- */
  function renderTables(s) {
    const by = new Map();
    guests.filter(g => CK.inSession(g, s)).forEach(g => {
      const t = CK.tableOf(g, s) || "未排桌";
      if (!by.has(t)) by.set(t, []);
      by.get(t).push(g);
    });
    const keys = [...by.keys()].sort(tableSort);
    if (openTable && !by.has(openTable)) openTable = null;
    $("tables").innerHTML = keys.length ? keys.map(t => {
      const c = counts(by.get(t), s);
      const cls = c.exp && c.done === c.exp ? "full" : c.done ? "part" : "";
      return '<button type="button" class="tb ' + cls + (openTable === t ? " on" : "") + '" data-t="' + esc(t) + '"><small>' + (t === "未排桌" ? "" : "第") + "</small><b>" + esc(t) + "</b><small>" + (t === "未排桌" ? "" : "桌") + "</small>" +
        "<span>" + c.done + " / " + c.exp + "</span>" + (c.cx ? "<em>取消 " + c.cx + "</em>" : "") + "</button>";
    }).join("") : '<p class="muted">還沒有名單</p>';
    const box = $("tableDetail");
    if (!openTable) { box.hidden = true; box.innerHTML = ""; return; }
    const list = by.get(openTable);
    const c = counts(list, s);
    const order = g => ci(s, g.id) ? 2 : isCx(g, s) ? 1 : 0;
    box.hidden = false;
    box.innerHTML = '<div class="td-head"><b>' + (openTable === "未排桌" ? "未排桌" : "第 " + esc(openTable) + " 桌") + "</b><span>共 " + list.length + " 位・應到 " + c.exp + "・已到 " + c.done + "・<span class=\"no\">未到 " + c.left + "</span>" + (c.cx ? "・臨時取消 " + c.cx : "") + '</span><button type="button" class="btn ghost sm" data-close>收起</button></div>' +
      '<table class="list compact"><tbody>' + list.slice().sort((a, b) => order(a) - order(b)).map(g => {
        const ck = ci(s, g.id), x = isCx(g, s);
        return '<tr class="' + (ck ? "yes" : x ? "cx" : "") + '"><td>' + statusHtml(ck, x) + "</td><td><b>" + esc(g.name) + "</b>" + leadTag(g, s) + (g.role && g.role !== "夥伴" ? ' <small class="muted">' + esc(g.role) + "</small>" : "") + "</td><td>" + esc(g.unit) + "</td><td>" + telHtml(g.phone) + '</td><td class="acts">' + actsHtml(g, ck, x) + "</td></tr>";
      }).join("") + "</tbody></table>";
  }
  $("tables").addEventListener("click", e => {
    const b = e.target.closest("[data-t]"); if (!b) return;
    openTable = openTable === b.dataset.t ? null : b.dataset.t;
    renderTables(view);
    if (openTable) $("tableDetail").scrollIntoView({ behavior: "smooth", block: "nearest" });
  });

  /* ---------- 編輯 ---------- */
  const dlg = $("editDlg"), form = $("editForm");
  const opts = (list, blank) => (blank ? '<option value="">' + blank + "</option>" : "") + list.map(v => '<option value="' + esc(v) + '">' + esc(v) + "</option>").join("");
  form.role.innerHTML = opts(cfg.roles);
  form.diet.innerHTML = opts(cfg.diets, "（未填）");
  form.group.innerHTML = opts(cfg.groups.map(g => g.name), "（不參加下午）");
  let editing = null;
  function openEdit(g) {
    editing = g || null;
    $("editTitle").textContent = g ? "編輯賓客" : "新增賓客";
    $("delGuest").hidden = !g; $("editErr").textContent = "";
    const v = g || { unit: "", name: "", phone: "", taxId: "", email: "", role: "夥伴", lunchTable: "", diet: cfg.diets[0], pmTable: "", group: "", note: "" };
    ["unit", "name", "phone", "taxId", "email", "role", "lunchTable", "diet", "pmTable", "group", "note"].forEach(k => { form[k].value = v[k] || ""; });
    form.lead.checked = !!v.lead;
    form.unit.readOnly = form.name.readOnly = false;
    dlg.showModal();
  }
  $("addGuest").addEventListener("click", () => openEdit(null));
  form.addEventListener("submit", async e => {
    if (e.submitter && e.submitter.value === "cancel") return;
    e.preventDefault();
    const v = {};
    ["unit", "name", "phone", "taxId", "email", "role", "lunchTable", "diet", "pmTable", "group", "note"].forEach(k => { v[k] = form[k].value.trim(); });
    v.lead = form.lead.checked;
    if (v.lead && !v.group) { $("editErr").textContent = "桌長要有參加下午大聚（填下午桌號和主題小組）"; return; }
    if (!v.unit || !v.name) { $("editErr").textContent = "單位和姓名一定要填"; return; }
    if ((v.pmTable && !v.group) || (!v.pmTable && v.group)) { $("editErr").textContent = "參加下午大聚的人，下午桌號和主題小組都要填；不參加就兩個都留白"; return; }
    const dup = guests.find(x => x.id !== (editing && editing.id) && CK.norm(x.unit) === CK.norm(v.unit) && CK.norm(x.name) === CK.norm(v.name));
    if (dup) { $("editErr").textContent = "這個單位已經有同名的人了"; return; }
    if (editing) v.id = editing.id;
    $("saveGuest").disabled = true;
    try { await store.saveGuest(v); dlg.close(); toast("已儲存"); }
    catch (er) { $("editErr").textContent = "儲存失敗：" + (er.message || er.code); }
    finally { $("saveGuest").disabled = false; }
  });
  $("delGuest").addEventListener("click", async () => {
    if (!editing || !confirm("確定要刪除「" + editing.unit + " " + editing.name + "」嗎？他的報到紀錄也會一起刪除。")) return;
    try { await store.deleteGuest(editing.id); dlg.close(); toast("已刪除"); } catch (er) { $("editErr").textContent = "刪除失敗：" + (er.code || er.message); }
  });

  /* ---------- 匯入 ---------- */
  const HEAD = { "桌長": "lead", "下午桌長": "lead", "單位": "unit", "單位名稱": "unit", "姓名": "name", "聯絡電話": "phone", "電話": "phone", "手機": "phone", "行動電話": "phone", "聯絡手機": "phone", "統編": "taxId", "統一編號": "taxId", "Email": "email", "email": "email", "EMAIL": "email", "E-mail": "email", "e-mail": "email", "電子郵件": "email", "信箱": "email", "身分": "role", "身份": "role", "午宴桌號": "lunchTable", "葷素": "diet", "下午桌號": "pmTable", "主題小組": "group", "小組": "group", "備註": "note" };
  const DIET = { "葷": "葷", "葷食": "葷", "素": "素", "素食": "素", "全素": "素", "蛋奶素": "蛋奶素", "奶蛋素": "蛋奶素" };
  let pending = null;
  $("file").addEventListener("change", async e => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    const box = $("importPreview");
    box.innerHTML = '<p class="muted">讀取中…</p>';
    try {
      const XLSX = await loadXLSX();
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
      const ws = wb.Sheets["賓客名單"] || wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" });
      parseRows(raw, f.name);
    } catch (er) { box.innerHTML = '<p class="err">讀不到這個檔案：' + esc(er.message) + "</p>"; }
  });
  function parseRows(raw, fname) {
    const box = $("importPreview");
    const hi = raw.findIndex(r => r.some(c => HEAD[String(c).trim()] === "unit") && r.some(c => HEAD[String(c).trim()] === "name"));
    if (hi < 0) { box.innerHTML = '<p class="err">找不到「單位」「姓名」欄位，請使用名單範本的格式。</p>'; return; }
    const map = raw[hi].map(c => HEAD[String(c).replace(/\s/g, "")] || null);
    const rows = [], errs = [], seen = new Map();
    raw.slice(hi + 1).forEach((r, i) => {
      const line = hi + i + 2;
      const v = { unit: "", name: "", phone: "", taxId: "", email: "", role: "", lunchTable: "", diet: "", pmTable: "", group: "", lead: "", note: "" };
      map.forEach((k, j) => { if (k) v[k] = String(r[j] == null ? "" : r[j]).trim(); });
      if (/^9\d{8}$/.test(v.phone)) v.phone = "0" + v.phone;
      if (/^\d{1,7}$/.test(v.taxId)) v.taxId = v.taxId.padStart(8, "0");   // 統編開頭的 0 被 Excel 吃掉時補回   // Excel 把手機當數字時會吃掉開頭的 0
      v.lead = /^(是|y|yes|v|ｖ|✓|✔|o|ｏ|1|true|桌長)$/i.test(v.lead);   // 桌長欄填「是」
      if (!Object.values(v).some(Boolean)) return;
      v.unit = v.unit.replace(/\s+/g, " ");
      const e = [];
      if (!v.unit) e.push("沒有單位");
      if (!v.name) e.push("沒有姓名");
      v.role = v.role || "夥伴";
      if (!cfg.roles.includes(v.role)) e.push("身分「" + v.role + "」不是 " + cfg.roles.join("／"));
      if (v.diet) { if (DIET[v.diet]) v.diet = DIET[v.diet]; else e.push("葷素「" + v.diet + "」看不懂"); }
      if (!v.lunchTable) e.push("沒有午宴桌號");
      if (v.group && !cfg.groups.some(g => g.name === v.group)) e.push("主題小組「" + v.group + "」不是 " + cfg.groups.map(g => g.name).join("／"));
      if (v.pmTable && !v.group) e.push("有下午桌號但沒有主題小組");
      if (v.group && !v.pmTable) e.push("有主題小組但沒有下午桌號");
      if (v.lead && !v.group) e.push("是桌長但沒有參加下午大聚");
      const k = CK.norm(v.unit) + "|" + CK.norm(v.name);
      if (v.unit && v.name) { if (seen.has(k)) e.push("和第 " + seen.get(k) + " 列重複（同單位同姓名）"); else seen.set(k, line); }
      if (e.length) errs.push("第 " + line + " 列（" + (v.unit || "?") + " " + (v.name || "?") + "）：" + e.join("、"));
      else rows.push(v);
    });
    const units = new Set(rows.map(r => CK.norm(r.unit)));
    // 名稱只差空白、台臺的單位，提醒統一寫法
    const variants = new Map();
    rows.forEach(r => { const k = CK.norm(r.unit); if (!variants.has(k)) variants.set(k, new Set()); variants.get(k).add(r.unit); });
    const warn = [...variants.values()].filter(s => s.size > 1).map(s => "單位寫法不一致：" + [...s].join("、") + "（會當成同一個單位）");
    const byRole = cfg.roles.map(r => r + " " + rows.filter(x => x.role === r).length + " 位").join("、");
    const pm = rows.filter(r => r.group).length;
    const keep = rows.filter(r => { const id = CK.guestId(r.unit, r.name); return ci("lunch", id) || ci("pm", id); }).length;
    pending = errs.length ? null : rows;
    box.innerHTML =
      '<div class="preview"><p><b>' + esc(fname) + "</b></p>" +
      '<ul class="sum"><li>共 <b>' + rows.length + "</b> 位、<b>" + units.size + "</b> 個單位</li><li>" + byRole + "</li><li>參加下午大聚 " + pm + " 位（桌長 " + rows.filter(r => r.lead).length + " 位）</li>" +
      (guests.length ? "<li>目前名單 " + guests.length + " 位會被取代" + (keep ? "，其中 " + keep + " 位已有的報到紀錄會保留" : "") + "</li>" : "") + "</ul>" +
      (warn.length ? '<ul class="warn">' + warn.map(w => "<li>" + esc(w) + "</li>").join("") + "</ul>" : "") +
      (errs.length ? '<p class="err">有 ' + errs.length + ' 列需要修正，修正後請重新選擇檔案：</p><ul class="errs">' + errs.slice(0, 50).map(x => "<li>" + esc(x) + "</li>").join("") + (errs.length > 50 ? "<li>…還有 " + (errs.length - 50) + " 列</li>" : "") + "</ul>"
        : '<button class="btn primary" id="doImport" type="button">確認匯入（取代目前名單）</button><p class="muted" id="importProg"></p>') + "</div>";
    if (!errs.length) $("doImport").onclick = doImport;
  }
  async function doImport() {
    if (!pending) return;
    if (guests.length && !confirm("確定要用這份 Excel 取代目前的名單（" + guests.length + " 位）嗎？")) return;
    $("doImport").disabled = true;
    try {
      const r = await store.importGuests(pending, (a, b) => { $("importProg").textContent = "寫入中… " + Math.round(a * 100 / b) + "%"; });
      $("importPreview").innerHTML = '<p class="ok-msg">✓ 已匯入 ' + r.count + " 位賓客</p>";
      pending = null;
    } catch (er) { $("importProg").textContent = "匯入失敗：" + (er.code || er.message); $("doImport").disabled = false; }
  }

  /* ---------- 匯出 ---------- */
  $("exportBtn").addEventListener("click", async () => {
    try {
      const XLSX = await loadXLSX();
      const t = c => c ? new Date(c.ts).toLocaleString("zh-TW", { hour12: false }) : "";
      const rows = guests.map(g => {
        const a = ci("lunch", g.id), b = ci("pm", g.id), inPm = CK.inSession(g, "pm");
        const st = (c, s) => c ? "已到" : isCx(g, s) ? "臨時取消" : "未到";
        return { "單位": g.unit, "姓名": g.name, "聯絡電話": g.phone || "", "統編": g.taxId || "", "Email": g.email || "", "身分": g.role || "夥伴", "午宴桌號": g.lunchTable, "葷素": g.diet,
          "午宴報到": st(a, "lunch"), "午宴報到時間": t(a), "午宴報到方式": a ? (a.by === "staff" ? "工作人員代報" : "本人") : "",
          "下午桌號": g.pmTable, "主題小組": g.group, "桌長": g.lead ? "是" : "", "下午報到": inPm ? st(b, "pm") : "不參加", "下午報到時間": t(b), "下午報到方式": b ? (b.by === "staff" ? "工作人員代報" : "本人") : "",
          "備註": g.note || "" };
      });
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(rows);
      ws["!cols"] = [22, 10, 14, 10, 26, 8, 9, 8, 9, 20, 12, 9, 10, 6, 9, 20, 12, 20].map(w => ({ wch: w }));
      XLSX.utils.book_append_sheet(wb, ws, "報到名單");
      const st = [["場次", "身分", "應到", "已到", "未到", "臨時取消"]];
      ["lunch", "pm"].forEach(s => {
        [...cfg.roles.map(r => [r, g => (g.role || "夥伴") === r]), ["合計", () => true]].forEach(([l, f]) => {
          const c = counts(guests.filter(f), s); st.push([CK.sessionName(s), l, c.exp, c.done, c.left, c.cx]);
        });
      });
      st.push([]); st.push(["午宴葷素", "", "應到", "已到", "未到"]);
      cfg.diets.forEach(d => { const c = counts(guests.filter(g => g.diet === d), "lunch"); st.push(["", dietLabel(d), c.exp, c.done, c.left]); });
      st.push([]); st.push(["下午主題小組", "", "應到", "已到", "未到"]);
      cfg.groups.forEach(gr => { const c = counts(guests.filter(g => g.group === gr.name), "pm"); st.push(["", gr.name, c.exp, c.done, c.left]); });
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(st), "統計");
      const tb = [["場次", "桌號", "應到", "已到", "未到", "臨時取消", "未到名單"]];
      ["lunch", "pm"].forEach(s => {
        const by = new Map();
        guests.filter(g => CK.inSession(g, s)).forEach(g => { const t = CK.tableOf(g, s) || "未排桌"; if (!by.has(t)) by.set(t, []); by.get(t).push(g); });
        [...by.keys()].sort(tableSort).forEach(t => {
          const l = by.get(t), c = counts(l, s);
          tb.push([CK.sessionName(s), t, c.exp, c.done, c.left, c.cx, l.filter(g => !ci(s, g.id) && !isCx(g, s)).map(g => g.name).join("、")]);
        });
      });
      const wsT = XLSX.utils.aoa_to_sheet(tb); wsT["!cols"] = [10, 8, 6, 6, 6, 8, 40].map(w => ({ wch: w }));
      XLSX.utils.book_append_sheet(wb, wsT, "各桌");
      const d = new Date(), p = n => String(n).padStart(2, "0");
      XLSX.writeFile(wb, "報到名單_" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "_" + p(d.getHours()) + p(d.getMinutes()) + ".xlsx");
    } catch (er) { toast("匯出失敗：" + er.message); }
  });

  /* ---------- 清除 ---------- */
  document.querySelectorAll("[data-clear]").forEach(b => b.addEventListener("click", async () => {
    const w = b.dataset.clear;
    const keys = Object.keys(checkins).filter(k => w === "all" || k.startsWith(w + "_"));
    if (!keys.length) { toast("沒有可以清除的紀錄"); return; }
    const label = w === "all" ? "全部" : CK.sessionName(w);
    const ans = prompt("將刪除「" + label + "」共 " + keys.length + " 筆報到紀錄，刪除後無法復原。\n確定的話請輸入「清除」兩個字：");
    if (ans !== "清除") { if (ans !== null) toast("輸入不正確，沒有清除"); return; }
    try { await store.clearCheckins(keys); toast("已清除 " + keys.length + " 筆"); } catch (er) { toast("清除失敗：" + (er.code || er.message)); }
  }));
  $("resetDemo").addEventListener("click", async () => { if (store.resetDemo && confirm("把本機預覽的資料重設成範例資料？")) { await store.resetDemo(); toast("已重設"); } });

  /* ---------- 說明圖 ---------- */
  function renderPoster() {
    const u = CK.guestUrl();
    $("guestUrl").textContent = u; $("openGuest").href = u;
  }
  $("copyUrl").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(CK.guestUrl()); toast("已複製網址"); } catch (e) { toast("複製失敗，請手動選取網址"); }
  });
})();
