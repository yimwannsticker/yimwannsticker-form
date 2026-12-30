// บันทึกงานเสีย (สิ้นเดือน): หนึ่งคำถามต่อหนึ่งหน้า กดแล้วไปต่ออัตโนมัติ ไม่ต้องพิมพ์
// เก็บในชีต "งานเสีย" เป็นรหัสภาษาอังกฤษ (ระบบอื่นอ่านต่อ) · ไม่เก็บชื่อจริง ใช้ staff1/2/3/machine
// สร้างแท็บและหน้าจอจาก JS ทั้งหมด (index.html / styles.css ในมือถืออาจเป็นไฟล์เก่าที่จำไว้)
(() => {
  "use strict";
  if (window.__wasteLoaded) return;
  window.__wasteLoaded = true;

  const CFG = window.APP_CONFIG || {};
  const API = (CFG.SHEET_API_URL || "").trim();
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad = (n) => String(n).padStart(2, "0");
  const ym = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const r2 = (n) => Math.round(Number(n) * 100) / 100;
  const fmt = (n) => r2(n).toLocaleString("th-TH", { maximumFractionDigits: 2 });

  // ---------------- ป้ายภาษาไทย ↔ รหัสที่เก็บ ----------------
  const WHO = [
    ["staff1", "พนักงาน 1", "👤"],
    ["staff2", "พนักงาน 2", "👤"],
    ["staff3", "พนักงาน 3", "👤"],
    ["machine", "เครื่อง", "🖨️"],
  ];
  const CAUSES = {
    human: [["diecut_reversed", "ใส่ไดคัทกลับด้าน", "🔄"], ["wrong_file", "ปรินท์ผิดไฟล์", "📄"], ["other", "อื่นๆ", "✏️"]],
    machine: [["color_off", "สีเพี้ยน", "🎨"], ["paper_jam", "กระดาษติด", "🧻"], ["other", "อื่นๆ", "✏️"]],
  };
  const MATS = [
    ["pp_matte", "PP กันน้ำ ด้าน", "🌫️"],
    ["pp_gloss", "PP กันน้ำ เงา", "✨"],
    ["pp_clear", "PP กันน้ำ ใส", "💧"],
    ["paper_gloss", "กระดาษ เงา", "📄"],
  ];
  const COLORS = [["color", "พิมพ์สี", "🌈"], ["bw", "ขาวดำ", "⚫"]];
  const ALL_CAUSES = Object.fromEntries([...CAUSES.human, ...CAUSES.machine].map((c) => [c[0], c[1]]));
  const nameOf = (list, id) => (list.find((x) => x[0] === id) || [id, id])[1];
  const typeOf = (who) => (who === "machine" ? "machine" : "human");
  // ผู้ใช้ที่ล็อคอิน: f.who = "me" (งานเสียของฉัน) หรือ "machine" · ในชีตเก็บเป็น staff1/2/3/machine
  const me = () => (window.AUTH && window.AUTH.user) || {};
  const myStaff = () => (/^staff[123]$/.test(me().staff || "") ? me().staff : "");
  const whoCode = (w) => (w === "me" ? myStaff() : w);
  let staffNames = {}; // staff1 → ชื่อ (จากชีต "ผู้ใช้")
  const printedBy = {}; // month → { ชื่อ: แผ่นที่พิมพ์, _total }
  const costsBy = {};   // month → { วัสดุ: { color, bw } } บาท/แผ่น A3 (เจ้าของร้านเท่านั้น)
  const baht = (n) => "฿" + r2(n).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // ต้นทุนของรายการ (null = ยังไม่มีต้นทุนของวัสดุ/สีนี้)
  function costOf(o, costs) {
    const c = costs && costs[o.material];
    const u = c ? c[o.color] : null;
    return u == null ? null : o.sheets_a3 * u;
  }
  function moneyOf(list, costs) {
    let sum = 0, missing = 0;
    const miss = {};
    list.forEach((o) => {
      const c = costOf(o, costs);
      if (c == null) { missing += o.sheets_a3; miss[o.material] = 1; } else sum += c;
    });
    return { sum, missing, miss: Object.keys(miss) };
  }
  const whoLabel = (code) => code === "machine" ? "เครื่อง" : (staffNames[code] ? `${nameOf(WHO, code)} · ${staffNames[code]}` : nameOf(WHO, code));
  let ownerEditWho = "";
  const fWhoLabel = () => (ownerEditWho && f.who === "me" ? whoLabel(ownerEditWho) : f.who === "me" ? `ของฉัน (${me().name || ""})` : f.who === "machine" ? "เครื่อง" : "");
  const canEdit = (o) => (window.AUTH && window.AUTH.isOwner && window.AUTH.isOwner()) || o.who === "machine" || (myStaff() && o.who === myStaff());
  const monthName = (m) => {
    const [y, mo] = m.split("-").map(Number);
    return new Date(y, mo - 1, 1).toLocaleDateString("th-TH", { month: "long", year: "numeric" });
  };
  // วันที่ 1–10 = เดือนที่เพิ่งจบ ไม่งั้นเดือนนี้
  function defaultMonth() {
    const d = new Date();
    return d.getDate() <= 10 ? ym(new Date(d.getFullYear(), d.getMonth() - 1, 1)) : ym(d);
  }
  function monthChoices() {
    const d = new Date();
    return [0, 1, 2, 3].map((i) => ym(new Date(d.getFullYear(), d.getMonth() - i, 1)));
  }

  const STEPS = ["month", "who", "cause", "material", "color", "qty", "summary"];
  const blank = () => ({ month: defaultMonth(), who: "", cause: "", note: "", material: "", color: "", qty: "", unit: "a3" });
  let f = blank();
  let step = 0;
  let editingId = "";      // recorded_at ของรายการที่กำลังแก้
  let backToSummary = false;
  let mode = "add";        // add | list | done
  const cache = {};        // month → items
  let listMonth = defaultMonth();

  // ---------------- สร้างแท็บ + หน้าจอ ----------------
  function mount() {
    const tabs = $(".tabs");
    if (!tabs || $("#view-waste")) return;
    const tab = document.createElement("button");
    tab.className = "tab";
    tab.dataset.view = "waste";
    tab.setAttribute("role", "tab");
    tab.innerHTML = `<span class="tab-ico" aria-hidden="true">🗑️</span> งานเสีย`;
    tabs.appendChild(tab);

    const view = document.createElement("main");
    view.id = "view-waste";
    view.className = "view waste-view";
    view.hidden = true;
    view.innerHTML = `
      <div class="wz-mode" role="tablist">
        <button type="button" data-mode="add" class="on">➕ บันทึกงานเสีย</button>
        <button type="button" data-mode="list">📋 งานเสียเดือนนี้</button>
      </div>
      <section class="card wz-card" id="wzCard"></section>`;
    const anchor = $("#view-pack") || $("#view-sales");
    anchor.parentNode.insertBefore(view, anchor.nextSibling);

    tab.addEventListener("click", () => {
      $$(".tab").forEach((x) => x.classList.toggle("active", x === tab));
      ["#view-record", "#bottombar", "#view-history", "#view-pack", "#view-sales", "#view-me"].forEach((s) => { if ($(s)) $(s).hidden = true; });
      view.hidden = false;
      window.dispatchEvent(new CustomEvent("viewchange", { detail: "waste" }));
      window.scrollTo({ top: 0 });
      render();
    });
    // แท็บอื่นของแอพไม่รู้จักหน้านี้: ซ่อนเองเมื่อเปลี่ยนแท็บ
    window.addEventListener("viewchange", (e) => {
      if (e.detail === "waste") return;
      view.hidden = true;
      tab.classList.remove("active");
    });
    $$(".wz-mode button", view).forEach((b) => b.addEventListener("click", () => {
      if (b.dataset.mode === "add") { if (mode !== "add") startNew(); }
      else { listMonth = f.month || listMonth; mode = "list"; render(); }
    }));
    $("#wzCard").addEventListener("click", onClick);
    $("#wzCard").addEventListener("input", onInput);
  }

  function toast(msg) {
    const el = $("#toast");
    if (!el) return alert(msg);
    el.textContent = msg;
    el.classList.remove("has-action");
    el.classList.add("show");
    clearTimeout(toast.t);
    toast.t = setTimeout(() => el.classList.remove("show"), 2800);
  }

  // กล่องถาม (ปุ่มใหญ่) คืนค่า value ของปุ่มที่กด หรือ "" ถ้ายกเลิก
  function ask(title, text, buttons) {
    return new Promise((resolve) => {
      const d = document.createElement("dialog");
      d.className = "wz-ask";
      d.innerHTML = `<div class="dialog-body"><h2>${esc(title)}</h2>${text ? `<p>${text}</p>` : ""}
        <div class="wz-ask-btns">${buttons.map((b) => `<button type="button" class="btn ${b.cls || "ghost"}" data-v="${esc(b.v)}">${esc(b.label)}</button>`).join("")}</div></div>`;
      document.body.appendChild(d);
      const done = (v) => { d.close(); d.remove(); resolve(v); };
      d.addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (b) done(b.dataset.v); });
      d.addEventListener("cancel", (e) => { e.preventDefault(); done(""); });
      if (d.showModal) d.showModal(); else d.setAttribute("open", "");
    });
  }

  // ---------------- ข้อมูล ----------------
  async function load(month, force) {
    if (!API) throw new Error("ยังไม่ได้ตั้งค่า Google Sheet");
    if (cache[month] && !force) return cache[month];
    let data;
    try {
      const res = await fetch(`${API}?action=waste_list&month=${month}`);
      data = await res.json();
    } catch {
      throw new Error(navigator.onLine ? "โหลดข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง" : "ไม่มีอินเทอร์เน็ต");
    }
    if (!Array.isArray(data.items)) throw new Error(data.auth ? "ล็อคอินก่อน" : "ต้องอัปเดตโค้ด Apps Script (Code.gs) ก่อน ถึงจะใช้งานเสียได้");
    if (data.names) staffNames = data.names;
    printedBy[month] = data.printed || null;
    costsBy[month] = data.costs || null; // มีเฉพาะบัญชีเจ้าของร้าน
    cache[month] = data.items;
    return data.items;
  }

  async function post(body) {
    if (!API) throw new Error("ยังไม่ได้ตั้งค่า Google Sheet");
    let res;
    try {
      res = await fetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) });
    } catch {
      throw new Error(navigator.onLine ? "ติดต่อ Google Sheet ไม่ได้" : "ไม่มีอินเทอร์เน็ต");
    }
    const data = await res.json().catch(() => ({ ok: false, error: "ตอบกลับผิดรูปแบบ" }));
    if (data.error === "unknown action") throw new Error("ต้องอัปเดตโค้ด Apps Script (Code.gs) ก่อน");
    if (!data.ok) throw new Error(data.error || "ไม่ทราบสาเหตุ");
    return data;
  }

  // ---------------- จำนวน ----------------
  function qtyNum() { const n = Number(String(f.qty).replace(/[,\s]/g, "")); return isFinite(n) ? n : 0; }
  function sheetsA3() { return f.unit === "a5" ? r2(qtyNum() / 4) : r2(qtyNum()); }

  // ---------------- หน้าจอ ----------------
  function render() {
    $$(".wz-mode button").forEach((b) => b.classList.toggle("on", b.dataset.mode === (mode === "list" ? "list" : "add")));
    const card = $("#wzCard");
    if (mode === "list") return renderList(card);
    if (mode === "done") return renderDone(card);
    const s = STEPS[step];
    const head = `<div class="wz-top">
        ${step > 0 ? `<button type="button" class="wz-back" data-act="back">‹ ย้อนกลับ</button>` : `<span></span>`}
        <span class="wz-prog">${editingId ? "แก้ไขรายการ · " : ""}ขั้นที่ ${step + 1}/${STEPS.length}</span>
      </div>
      <div class="wz-dots">${STEPS.map((_, i) => `<i class="${i < step ? "done" : i === step ? "now" : ""}"></i>`).join("")}</div>`;
    let body = "";
    if (s === "month") {
      const opts = monthChoices();
      if (!opts.includes(f.month)) opts.push(f.month);
      body = `<h2 class="wz-q">งานเสียของเดือนไหน?</h2>
        <div class="wz-opts">${opts.map((m) => btn("month", m, monthName(m), m === defaultMonth() ? "📅" : "🗓️", m === f.month)).join("")}</div>`;
    } else if (s === "who") {
      const ok = !!myStaff();
      body = `<h2 class="wz-q">งานเสียของใคร?</h2>
        <div class="wz-opts two">
          ${ok ? btn("who", "me", `ของฉัน (${me().name || ""})`, "🙋", f.who === "me")
            : `<button type="button" class="wz-opt" disabled><span class="wz-emo" aria-hidden="true">🙋</span><span>ของฉัน</span></button>`}
          ${btn("who", "machine", "เครื่อง", "🖨️", f.who === "machine")}
        </div>
        ${ok ? "" : `<p class="hint">บัญชีนี้ยังไม่มีรหัสพนักงานงานเสีย (staff1/2/3) ให้แอดมินใส่ในชีต "ผู้ใช้" ก่อน · กรอกของเครื่องได้เลย</p>`}`;
    } else if (s === "cause") {
      const list = CAUSES[typeOf(whoCode(f.who))];
      body = `<h2 class="wz-q">เสียเพราะอะไร?</h2>
        <p class="wz-ctx">${esc(fWhoLabel())}</p>
        <div class="wz-opts">${list.map(([id, n, e]) => btn("cause", id, n, e, id === f.cause)).join("")}</div>
        ${f.cause === "other" ? `<label class="wz-note"><span>พิมพ์สาเหตุสั้นๆ (ไม่บังคับ)</span>
          <input id="wzNote" maxlength="120" value="${esc(f.note)}" placeholder="เช่น หมึกหยด" /></label>
          <button type="button" class="btn primary full wz-next" data-act="next">ถัดไป ›</button>` : ""}`;
    } else if (s === "material") {
      body = `<h2 class="wz-q">วัสดุอะไร?</h2>
        <div class="wz-opts two">${MATS.map(([id, n, e]) => btn("material", id, n, e, id === f.material)).join("")}</div>`;
    } else if (s === "color") {
      body = `<h2 class="wz-q">พิมพ์สี หรือ ขาวดำ?</h2>
        <div class="wz-opts two">${COLORS.map(([id, n, e]) => btn("color", id, n, e, id === f.color)).join("")}</div>`;
    } else if (s === "qty") {
      body = `<h2 class="wz-q">เสียกี่${f.unit === "a5" ? "ชิ้น A5" : "แผ่น A3"}?</h2>
        <div class="wz-unit" role="radiogroup">
          <button type="button" data-act="unit" data-v="a3" class="${f.unit === "a3" ? "on" : ""}">แผ่น A3</button>
          <button type="button" data-act="unit" data-v="a5" class="${f.unit === "a5" ? "on" : ""}">ชิ้น A5</button>
        </div>
        <div class="wz-qty">
          <button type="button" class="wz-pm" data-act="minus" aria-label="ลด">−</button>
          <input id="wzQty" inputmode="decimal" value="${esc(f.qty)}" placeholder="0" aria-label="จำนวน" />
          <button type="button" class="wz-pm" data-act="plus" aria-label="เพิ่ม">+</button>
        </div>
        <p class="wz-conv" id="wzConv">${convText()}</p>
        <button type="button" class="btn primary full wz-next" data-act="next">ถัดไป ›</button>`;
    } else if (s === "summary") {
      const rows = [
        ["month", "เดือน", monthName(f.month)],
        ["who", "ของใคร", fWhoLabel()],
        ["cause", "สาเหตุ", ALL_CAUSES[f.cause] + (f.cause === "other" && f.note ? ` (${f.note})` : "")],
        ["material", "วัสดุ", nameOf(MATS, f.material)],
        ["color", "สี", nameOf(COLORS, f.color)],
        ["qty", "จำนวน", `${fmt(sheetsA3())} แผ่น A3` + (f.unit === "a5" ? ` <small>(${fmt(qtyNum())} ชิ้น A5)</small>` : "")],
      ];
      body = `<h2 class="wz-q">ตรวจก่อนบันทึก 👀</h2>
        <div class="wz-sum">${rows.map(([k, l, v]) => `<button type="button" class="wz-sum-row" data-act="jump" data-v="${k}">
          <span>${l}</span><b>${k === "qty" ? v : esc(v)}</b><i aria-hidden="true">✏️</i></button>`).join("")}</div>
        <div class="wz-final">
          <button type="button" class="btn ghost" data-act="edit">แก้ไข</button>
          <button type="button" class="btn primary" data-act="save">บันทึก ✓</button>
        </div>`;
    }
    card.innerHTML = head + body;
    if (s === "qty") setTimeout(() => { const i = $("#wzQty"); if (i && !f.qty) i.focus(); }, 50);
  }

  function btn(field, v, label, emoji, on) {
    return `<button type="button" class="wz-opt${on ? " on" : ""}" data-pick="${field}" data-v="${esc(v)}">
      <span class="wz-emo" aria-hidden="true">${emoji}</span><span>${esc(label)}</span></button>`;
  }

  function convText() {
    if (f.unit !== "a5") return "";
    return qtyNum() > 0 ? `= <b>${fmt(sheetsA3())}</b> แผ่น A3 <small>(4 ชิ้น A5 = 1 แผ่น A3)</small>` : `<small>4 ชิ้น A5 = 1 แผ่น A3</small>`;
  }

  function renderDone(card) {
    card.innerHTML = `<div class="wz-done">
      <div class="wz-check">✓</div>
      <h2>บันทึกแล้ว</h2>
      <p class="wz-ctx">${esc(fWhoLabel())} · ${esc(monthName(f.month))}</p>
      <button type="button" class="btn primary full big" data-act="again">➕ เพิ่มอีกรายการ</button>
      <button type="button" class="btn ghost full" data-act="tolist">📋 ดูงานเสียเดือนนี้</button>
    </div>`;
  }

  async function renderList(card) {
    const opts = monthChoices();
    if (!opts.includes(listMonth)) opts.push(listMonth);
    card.innerHTML = `<div class="wz-list-head">
        <select id="wzMonth" aria-label="เดือน">${opts.map((m) => `<option value="${m}"${m === listMonth ? " selected" : ""}>${monthName(m)}</option>`).join("")}</select>
        <button type="button" class="btn small ghost" data-act="refresh">🔄</button>
      </div>
      <div id="wzList"><p class="hint">กำลังโหลด…</p></div>`;
    const month = listMonth;
    let items;
    try { items = await load(month); } catch (err) {
      if (listMonth === month && mode === "list") $("#wzList").innerHTML = `<p class="pack-warn">${esc(err.message)}</p>`;
      return;
    }
    if (listMonth !== month || mode !== "list" || !$("#wzList")) return;
    const total = items.reduce((s, o) => s + o.sheets_a3, 0);
    const printed = printedBy[month], costs = costsBy[month];
    const allPct = printed && printed._total ? (total / printed._total) * 100 : null;
    const money = costs && items.length ? moneyOf(items, costs) : null;
    let html = `<div class="wz-grand"><div><span>รวมทั้งเดือน</span><b>${fmt(total)}</b><span>แผ่น A3</span></div>
      ${allPct != null ? `<div class="wz-grand-sub">= <b class="${allPct > 5 ? "wz-bad" : ""}">${fmt(allPct)}%</b> ของแผ่นที่พิมพ์ทั้งเดือน (${fmt(printed._total)} แผ่น)</div>` : ""}
      ${money ? `<div class="wz-grand-money">คิดเป็นเงิน <b>${baht(money.sum)}</b><small>ต้นทุนวัสดุ + หมึก ตามแท็บ “ต้นทุนงานเสีย” · เห็นเฉพาะเจ้าของร้าน</small>
        ${money.missing ? `<small class="wz-warn">⚠️ ยังไม่มีต้นทุน: ${money.miss.map((m) => esc(nameOf(MATS, m))).join(", ")} (${fmt(money.missing)} แผ่น ไม่ได้นับเป็นเงิน)</small>` : ""}</div>` : ""}
    </div>`;
    html += rateTable(items, printed, costs);
    if (!items.length) html += `<p class="hint center">ยังไม่มีรายการของเดือนนี้</p>`;
    for (const [id, name, emo] of WHO) {
      const g = items.filter((o) => o.who === id);
      if (!g.length) continue;
      const sum = g.reduce((s, o) => s + o.sheets_a3, 0);
      const gm = costs ? moneyOf(g, costs) : null;
      html += `<div class="wz-group"><div class="wz-group-head"><b>${emo} ${esc(whoLabel(id))}</b><span>${fmt(sum)} แผ่น${gm ? ` · ${baht(gm.sum)}` : ""}</span></div>
        ${g.map((o) => `<div class="wz-item">
          <div class="wz-item-main">
            <b>${esc(ALL_CAUSES[o.cause] || o.cause)}</b>
            <span>${esc(nameOf(MATS, o.material))} · ${esc(nameOf(COLORS, o.color))}</span>
            ${o.note ? `<small>${esc(o.note)}</small>` : ""}
            ${o.recorded_by ? `<small class="wz-by">บันทึกโดย ${esc(o.recorded_by)}</small>` : ""}
          </div>
          <div class="wz-item-num">${fmt(o.sheets_a3)}<small>แผ่น${costs && costOf(o, costs) != null ? `<br>${baht(costOf(o, costs))}` : ""}</small></div>
          ${canEdit(o) ? `<div class="wz-item-act">
            <button type="button" class="btn small ghost" data-act="editrow" data-v="${esc(o.recorded_at)}">แก้ไข</button>
            <button type="button" class="btn small danger" data-act="delrow" data-v="${esc(o.recorded_at)}">ลบ</button>
          </div>` : ""}</div>`).join("")}</div>`;
    }
    html += `<button type="button" class="btn ghost full" data-act="csv"${items.length ? "" : " disabled"}>⬇️ ส่งออก CSV</button>`;
    $("#wzList").innerHTML = html;
  }

  // อัตรางานเสีย = งานเสีย ÷ แผ่นที่พิมพ์ในเดือน (จากบันทึกมิเตอร์) · เครื่อง เทียบกับยอดพิมพ์ทั้งร้าน
  function rateTable(items, printed, costs) {
    if (!printed || !printed._total) return "";
    const rows = [];
    const cell = (list) => (costs ? `<td class="wz-money">${baht(moneyOf(list, costs).sum)}</td>` : "");
    for (const [id] of WHO) {
      const w = items.filter((o) => o.who === id).reduce((s, o) => s + o.sheets_a3, 0);
      const name = id === "machine" ? "" : staffNames[id];
      if (id !== "machine" && !name && !w) continue;
      const p = id === "machine" ? printed._total : (name ? printed[name] || 0 : 0);
      const pct = p ? (w / p) * 100 : null;
      rows.push(`<tr><th>${esc(whoLabel(id))}</th><td>${fmt(w)}</td><td>${p ? fmt(p) : "–"}</td>
        <td class="${pct != null && pct > 5 ? "wz-bad" : ""}"><b>${pct == null ? "–" : fmt(pct) + "%"}</b>
        <span class="wz-bar"><i style="width:${Math.min(100, (pct || 0) * 10)}%"></i></span></td>${cell(items.filter((o) => o.who === id))}</tr>`);
    }
    if (!rows.length) return "";
    // รวมทั้งร้าน = งานเสียทุกกอง เทียบยอดพิมพ์ทั้งร้าน
    const all = items.reduce((s, o) => s + o.sheets_a3, 0);
    const ap = (all / printed._total) * 100;
    rows.push(`<tr class="wz-rate-total"><th>รวมทั้งร้าน</th><td>${fmt(all)}</td><td>${fmt(printed._total)}</td>
      <td class="${ap > 5 ? "wz-bad" : ""}"><b>${fmt(ap)}%</b><span class="wz-bar"><i style="width:${Math.min(100, ap * 10)}%"></i></span></td>${cell(items)}</tr>`);
    return `<div class="wz-rate"><h3>อัตรางานเสีย</h3>
      <table><thead><tr><th></th><th>เสีย</th><th>พิมพ์</th><th>%</th>${costs ? "<th>เงิน</th>" : ""}</tr></thead><tbody>${rows.join("")}</tbody></table>
      <p class="hint">เทียบกับแผ่นที่พิมพ์ในบันทึกมิเตอร์ของเดือนนี้ · เครื่องเทียบกับยอดพิมพ์ทั้งร้าน (${fmt(printed._total)} แผ่น)</p></div>`;
  }

  // ---------------- ไปขั้นต่อไป ----------------
  function go(next) {
    step = Math.max(0, Math.min(STEPS.length - 1, next));
    render();
    window.scrollTo({ top: 0 });
  }
  function advance() {
    if (backToSummary) { backToSummary = false; return go(STEPS.indexOf("summary")); }
    go(step + 1);
  }

  function startNew(keep) {
    const m = f.month, w = f.who;
    f = blank();
    if (keep) { f.month = m; f.who = w; }
    editingId = "";
    ownerEditWho = "";
    backToSummary = false;
    mode = "add";
    step = keep ? STEPS.indexOf("cause") : 0;
    render();
    if (API) load(f.month).catch(() => {});
  }

  async function onClick(e) {
    const pick = e.target.closest("[data-pick]");
    if (pick) {
      const k = pick.dataset.pick, v = pick.dataset.v;
      if (k === "who") ownerEditWho = "";
      if (k === "who" && typeOf(whoCode(v)) !== typeOf(whoCode(f.who)) && f.cause) { f.cause = ""; f.note = ""; }
      f[k] = v;
      if (k === "month" && API) load(v).catch(() => {}); // โหลดไว้เช็ครายการซ้ำ
      if (k === "cause" && v === "other") { render(); setTimeout(() => $("#wzNote") && $("#wzNote").focus(), 50); return; }
      if (k === "cause") f.note = "";
      if (k === "who" && !f.cause && backToSummary) { backToSummary = false; } // เปลี่ยนคน→ต้องเลือกสาเหตุใหม่
      return advance();
    }
    const a = e.target.closest("[data-act]");
    if (!a) return;
    const act = a.dataset.act;
    if (act === "back") { backToSummary = false; return go(step - 1); }
    if (act === "next") return nextFromInput();
    if (act === "unit") {
      if (f.unit !== a.dataset.v) {
        // แปลงตัวเลขที่ใส่ไว้ให้ตรงหน่วยใหม่
        const n = qtyNum();
        if (n > 0) f.qty = String(a.dataset.v === "a5" ? r2(n * 4) : r2(n / 4));
        f.unit = a.dataset.v;
      }
      return render();
    }
    if (act === "minus" || act === "plus") {
      const n = Math.max(0, r2(qtyNum() + (act === "plus" ? 1 : -1)));
      f.qty = n ? String(n) : "";
      $("#wzQty").value = f.qty;
      $("#wzConv").innerHTML = convText();
      return;
    }
    if (act === "jump") { backToSummary = true; return go(STEPS.indexOf(a.dataset.v)); }
    if (act === "edit") { backToSummary = false; return go(0); }
    if (act === "save") return save(a);
    if (act === "again") return startNew(true);
    if (act === "tolist") { listMonth = f.month; mode = "list"; return render(); }
    if (act === "refresh") { delete cache[listMonth]; return render(); }
    if (act === "csv") return exportCsv();
    if (act === "editrow") return editRow(a.dataset.v);
    if (act === "delrow") return deleteRow(a.dataset.v, a);
  }

  function onInput(e) {
    if (e.target.id === "wzNote") f.note = e.target.value;
    if (e.target.id === "wzQty") {
      f.qty = e.target.value.replace(/[^\d.]/g, "");
      if (f.qty !== e.target.value) e.target.value = f.qty;
      $("#wzConv").innerHTML = convText();
    }
  }
  document.addEventListener("change", (e) => { if (e.target.id === "wzMonth") { listMonth = e.target.value; render(); } });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.target.id === "wzQty" || e.target.id === "wzNote")) { e.preventDefault(); nextFromInput(); }
  });

  async function nextFromInput() {
    if (STEPS[step] === "cause") return advance();
    if (STEPS[step] !== "qty") return;
    const n = sheetsA3();
    if (!(qtyNum() > 0) || !(n > 0)) { toast("ใส่จำนวนที่มากกว่า 0"); $("#wzQty") && $("#wzQty").focus(); return; }
    if (n > 1000) {
      const ok = await ask("จำนวนเยอะมาก ใช่ไหม?", `งานเสีย <b>${fmt(n)}</b> แผ่น A3 ในรายการเดียว`,
        [{ v: "", label: "กลับไปแก้" }, { v: "ok", label: "ใช่ ถูกต้อง", cls: "primary" }]);
      if (!ok) return;
    }
    advance();
  }

  // ---------------- บันทึก ----------------
  async function save(button) {
    const item = { month: f.month, who: ownerEditWho && editingId ? ownerEditWho : f.who, cause: f.cause, material: f.material, color: f.color,
      sheets_a3: sheetsA3(), note: f.cause === "other" ? f.note.trim() : "" };
    const missing = ["month", "who", "cause", "material", "color"].find((k) => !item[k]);
    if (missing || !(item.sheets_a3 > 0)) { toast("ยังเลือกไม่ครบ"); return go(missing ? STEPS.indexOf(missing) : STEPS.indexOf("qty")); }
    const body = { action: "waste_save", item };
    if (editingId) body.id = editingId;
    // รายการซ้ำ (คน+สาเหตุ+วัสดุ+สี เดียวกันในเดือนเดียวกัน)
    let items = [];
    try { items = await load(item.month); } catch {}
    const dup = items.find((o) => o.recorded_at !== editingId && o.who === (/^staff/.test(item.who) ? item.who : whoCode(item.who)) && o.cause === item.cause && o.material === item.material && o.color === item.color);
    if (dup) {
      const v = await ask("มีรายการนี้อยู่แล้ว", `${esc(whoLabel(dup.who))} · ${esc(ALL_CAUSES[dup.cause])} · ${esc(nameOf(MATS, dup.material))} · ${esc(nameOf(COLORS, dup.color))}<br>บันทึกไว้แล้ว <b>${fmt(dup.sheets_a3)}</b> แผ่น A3`, [
        { v: "merge", label: `รวมกับรายการเดิม (= ${fmt(dup.sheets_a3 + item.sheets_a3)} แผ่น)`, cls: "primary" },
        { v: "new", label: "แยกเป็นรายการใหม่" },
        { v: "", label: "ยกเลิก" },
      ]);
      if (!v) return;
      if (v === "merge") {
        if (editingId) {
          // แก้รายการให้ซ้ำกับอีกรายการ → รวมเข้าไป แล้วลบรายการที่แก้
          body.merge_into = dup.recorded_at; delete body.id;
        } else body.merge_into = dup.recorded_at;
      }
    }
    button.disabled = true;
    button.textContent = "กำลังบันทึก…";
    try {
      await post(body);
      if (body.merge_into && editingId) await post({ action: "waste_delete", id: editingId });
      delete cache[item.month];
      editingId = "";
      backToSummary = false;
      mode = "done";
      render();
      load(item.month).catch(() => {});
    } catch (err) {
      button.disabled = false;
      button.textContent = "บันทึก ✓";
      toast("บันทึกไม่สำเร็จ: " + err.message);
    }
  }

  function editRow(id) {
    const o = (cache[listMonth] || []).find((x) => x.recorded_at === id);
    if (!o) return;
    if (!canEdit(o)) return;
    // เจ้าของร้านแก้ของคนอื่น: ระบบคงคนเดิมไว้ (ฝั่งเซิร์ฟเวอร์) · หน้าจอแสดงเป็นชื่อคนนั้น
    ownerEditWho = o.who !== "machine" && o.who !== myStaff() ? o.who : "";
    f = { month: o.month, who: o.who === "machine" ? "machine" : "me", cause: o.cause, note: o.note, material: o.material, color: o.color, qty: String(o.sheets_a3), unit: "a3" };
    editingId = id;
    backToSummary = false;
    mode = "add";
    step = STEPS.indexOf("summary");
    render();
    window.scrollTo({ top: 0 });
  }

  async function deleteRow(id, button) {
    const o = (cache[listMonth] || []).find((x) => x.recorded_at === id);
    if (!o) return;
    const ok = await ask("ลบรายการนี้?", `${esc(whoLabel(o.who))} · ${esc(ALL_CAUSES[o.cause])}<br>${esc(nameOf(MATS, o.material))} · ${esc(nameOf(COLORS, o.color))} · <b>${fmt(o.sheets_a3)}</b> แผ่น A3`,
      [{ v: "", label: "ไม่ลบ" }, { v: "del", label: "ลบเลย", cls: "danger" }]);
    if (!ok) return;
    button.disabled = true;
    try {
      await post({ action: "waste_delete", id });
      delete cache[listMonth];
      toast("ลบแล้ว");
      render();
    } catch (err) {
      button.disabled = false;
      toast("ลบไม่สำเร็จ: " + err.message);
    }
  }

  // ---------------- CSV ----------------
  const COLS = ["month", "type", "who", "cause", "material", "color", "sheets_a3", "note", "recorded_at"];
  function exportCsv() {
    const items = cache[listMonth] || [];
    if (!items.length) return toast("ไม่มีข้อมูลให้ส่งออก");
    const cell = (v) => { const s = String(v ?? ""); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const rows = items.map((o) => COLS.map((k) => cell(k === "type" ? (o.type || typeOf(o.who)) : o[k])).join(","));
    const csv = [COLS.join(","), ...rows].join("\r\n") + "\r\n";
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `waste_${listMonth}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------------- สไตล์ (ใส่จาก JS กัน styles.css เก่าในเครื่อง) ----------------
  const css = `
  .waste-view { max-width: 640px; margin: 0 auto; padding: 14px 16px 40px; }
  .wz-mode { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 12px; }
  .wz-mode button { font: inherit; font-weight: 600; font-size: 1rem; padding: 12px 8px; border-radius: 14px; border: 2px solid var(--border); background: var(--surface); color: var(--muted); cursor: pointer; }
  .wz-mode button.on { border-color: var(--primary); color: var(--primary); background: color-mix(in srgb, var(--primary) 8%, var(--surface)); }
  .wz-card { padding: 16px; }
  .wz-top { display: flex; justify-content: space-between; align-items: center; min-height: 36px; }
  .wz-back { font: inherit; font-size: 1.05rem; font-weight: 600; background: none; border: 0; color: var(--primary); padding: 6px 4px; cursor: pointer; }
  .wz-prog { color: var(--muted); font-size: .9rem; }
  .wz-dots { display: flex; gap: 6px; margin: 6px 0 14px; }
  .wz-dots i { flex: 1; height: 6px; border-radius: 3px; background: var(--border); }
  .wz-dots i.done { background: var(--primary); opacity: .45; }
  .wz-dots i.now { background: var(--primary); }
  .wz-q { font-size: 1.45rem; line-height: 1.3; margin: 4px 0 14px; }
  .wz-ctx { color: var(--muted); margin: -8px 0 12px; font-size: 1rem; }
  .wz-opts { display: grid; gap: 10px; }
  .wz-opts.two { grid-template-columns: 1fr 1fr; }
  .wz-opt { font: inherit; font-size: 1.2rem; font-weight: 600; display: flex; align-items: center; gap: 12px; min-height: 68px; padding: 12px 16px; border-radius: 16px; border: 2px solid var(--border); background: var(--surface); color: var(--text); text-align: left; cursor: pointer; -webkit-tap-highlight-color: transparent; }
  .wz-opts.two .wz-opt { flex-direction: column; justify-content: center; text-align: center; gap: 6px; min-height: 104px; }
  .wz-opt:active { transform: scale(.98); }
  .wz-opt:disabled { opacity: .45; cursor: default; }
  .wz-by { font-size: .82rem; }
  .wz-opt.on { border-color: var(--primary); background: color-mix(in srgb, var(--primary) 10%, var(--surface)); color: var(--primary); }
  .wz-emo { font-size: 1.7rem; line-height: 1; }
  .wz-note { display: grid; gap: 6px; margin-top: 14px; font-size: 1rem; }
  .wz-note input, .wz-qty input { font: inherit; border: 2px solid var(--border); border-radius: 14px; background: var(--surface); color: var(--text); }
  .wz-note input { font-size: 1.1rem; padding: 12px 14px; }
  .wz-next { margin-top: 16px; min-height: 56px; font-size: 1.15rem; }
  .wz-unit { display: grid; grid-template-columns: 1fr 1fr; background: var(--bg); border: 2px solid var(--border); border-radius: 14px; padding: 4px; gap: 4px; margin-bottom: 14px; }
  .wz-unit button { font: inherit; font-size: 1.05rem; font-weight: 600; padding: 10px; border: 0; border-radius: 10px; background: none; color: var(--muted); cursor: pointer; }
  .wz-unit button.on { background: var(--primary); color: #fff; }
  .wz-qty { display: grid; grid-template-columns: 72px 1fr 72px; gap: 10px; align-items: stretch; }
  .wz-pm { font: inherit; font-size: 2.2rem; font-weight: 600; border-radius: 16px; border: 2px solid var(--border); background: var(--surface); color: var(--primary); cursor: pointer; min-height: 76px; }
  .wz-pm:active { background: var(--bg); }
  .wz-qty input { font-size: 2.6rem; font-weight: 700; text-align: center; width: 100%; min-width: 0; padding: 6px; }
  .wz-conv { text-align: center; font-size: 1.15rem; min-height: 1.6em; margin: 10px 0 0; }
  .wz-conv small, .wz-sum small { color: var(--muted); font-weight: 400; }
  .wz-sum { display: grid; gap: 8px; }
  .wz-sum-row { font: inherit; display: grid; grid-template-columns: 74px 1fr auto; align-items: center; gap: 10px; text-align: left; padding: 12px 14px; border-radius: 14px; border: 2px solid var(--border); background: var(--surface); color: var(--text); cursor: pointer; }
  .wz-sum-row span { color: var(--muted); font-size: .95rem; }
  .wz-sum-row b { font-size: 1.25rem; }
  .wz-sum-row i { font-style: normal; opacity: .55; }
  .wz-final { display: grid; grid-template-columns: 1fr 2fr; gap: 10px; margin-top: 16px; }
  .wz-final .btn { min-height: 60px; font-size: 1.2rem; }
  .wz-done { text-align: center; padding: 10px 0; display: grid; gap: 12px; }
  .wz-done h2 { font-size: 1.6rem; margin: 0; }
  .wz-done .wz-ctx { margin: -6px 0 6px; }
  .wz-check { width: 84px; height: 84px; margin: 4px auto 0; border-radius: 50%; background: var(--ok); color: #fff; font-size: 3rem; font-weight: 700; display: grid; place-items: center; }
  .wz-done .btn.big { min-height: 62px; font-size: 1.2rem; }
  .wz-list-head { display: flex; gap: 8px; margin-bottom: 12px; }
  .wz-list-head select { flex: 1; font: inherit; font-size: 1.1rem; padding: 10px 12px; border-radius: 12px; border: 2px solid var(--border); background: var(--surface); color: var(--text); }
  .wz-grand { display: flex; align-items: baseline; justify-content: center; gap: 10px; padding: 14px; border-radius: 16px; background: color-mix(in srgb, var(--primary) 10%, var(--surface)); margin-bottom: 14px; }
  .wz-grand b { font-size: 2rem; color: var(--primary); }
  .wz-grand { flex-direction: column; align-items: center; gap: 4px; }
  .wz-grand > div:first-child { display: flex; align-items: baseline; justify-content: center; gap: 8px; flex-wrap: wrap; }
  .wz-grand-sub { font-size: .95rem; color: var(--muted); text-align: center; }
  .wz-grand-sub b, .wz-grand-money b { font-size: 1.1rem; }
  .wz-grand-sub b.wz-bad { color: var(--danger); }
  .wz-grand-money { text-align: center; padding-top: 8px; margin-top: 2px; border-top: 1px dashed var(--border); width: 100%; }
  .wz-grand-money b { font-size: 1.5rem; color: var(--danger); }
  .wz-grand-money small { display: block; color: var(--muted); font-size: .78rem; margin-top: 2px; }
  .wz-grand-money small.wz-warn { color: var(--danger); }
  .wz-rate .wz-money { white-space: nowrap; font-weight: 600; }
  .wz-rate tr.wz-rate-total th, .wz-rate tr.wz-rate-total td { border-top: 2px solid var(--border); font-weight: 700; }
  .wz-rate { border: 2px solid var(--border); border-radius: 16px; padding: 12px 14px; margin-bottom: 12px; }
  .wz-rate h3 { margin: 0 0 6px; font-size: 1.05rem; }
  .wz-rate table { width: 100%; border-collapse: collapse; font-size: .95rem; }
  .wz-rate th, .wz-rate td { padding: 6px 4px; text-align: right; white-space: nowrap; border-top: 1px solid var(--border); }
  .wz-rate thead th { border-top: 0; color: var(--muted); font-weight: 400; font-size: .85rem; }
  .wz-rate tbody th { text-align: left; font-weight: 600; white-space: normal; }
  .wz-rate td b { display: block; }
  .wz-bar { display: block; height: 5px; border-radius: 3px; background: var(--bg); margin-top: 3px; min-width: 60px; }
  .wz-bar i { display: block; height: 100%; border-radius: 3px; background: var(--primary); }
  .wz-bad b { color: var(--danger); }
  .wz-bad .wz-bar i { background: var(--danger); }
  .wz-group { border: 2px solid var(--border); border-radius: 16px; margin-bottom: 12px; overflow: hidden; }
  .wz-group-head { display: flex; justify-content: space-between; align-items: center; padding: 10px 14px; background: var(--bg); font-size: 1.1rem; }
  .wz-group-head span { font-weight: 700; color: var(--primary); }
  .wz-item { display: grid; grid-template-columns: 1fr auto; gap: 6px 10px; padding: 12px 14px; border-top: 1px solid var(--border); }
  .wz-item-main { display: grid; gap: 2px; }
  .wz-item-main span, .wz-item-main small { color: var(--muted); }
  .wz-item-num { font-size: 1.5rem; font-weight: 700; text-align: right; line-height: 1.1; }
  .wz-item-num small { display: block; font-size: .8rem; font-weight: 400; color: var(--muted); }
  .wz-item-act { grid-column: 1 / -1; display: flex; gap: 8px; justify-content: flex-end; }
  .wz-item-act .btn { min-width: 76px; }
  .wz-ask { border: 0; border-radius: 20px; padding: 0; max-width: min(420px, calc(100vw - 32px)); width: 100%; background: var(--surface); color: var(--text); }
  .wz-ask::backdrop { background: rgba(0,0,0,.45); }
  .wz-ask h2 { margin: 0 0 8px; font-size: 1.3rem; }
  .wz-ask p { margin: 0 0 14px; font-size: 1.05rem; line-height: 1.5; }
  .wz-ask-btns { display: grid; gap: 8px; }
  .wz-ask-btns .btn { min-height: 54px; height: auto; padding: 10px 14px; font-size: 1.08rem; width: 100%; white-space: normal; }
  .wz-ask .btn.danger { background: var(--danger); color: #fff; border-color: var(--danger); }
  .wz-card .btn:not(.small) { height: auto; min-height: 54px; padding: 10px 18px; font-size: 1.05rem; }
  `;
  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  window.addEventListener("authchange", () => { Object.keys(cache).forEach((k) => delete cache[k]); f = blank(); step = 0; editingId = ""; mode = "add"; if ($("#wzCard")) render(); });
  mount();
  render();
})();
