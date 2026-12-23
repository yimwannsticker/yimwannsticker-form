// ออเดอร์ Line: แอดมินกรอกทีละออเดอร์ตอนขายได้ (ข้อมูลสะสมในชีต "ออเดอร์ไลน์" ไม่ต้องกรอกใหม่ตั้งแต่วันที่ 1)
// ยอดของเดือนรวมเข้ายอดขายทันที (ช่องทาง "Line") และ export เป็น Excel ไปใส่ Dashboard ได้
(() => {
  "use strict";

  const CFG = window.APP_CONFIG;
  const API = (CFG.SHEET_API_URL || "").trim();
  const XLSX_URL = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = (n) => "฿" + (Math.round((Number(n) || 0) * 100) / 100).toLocaleString("th-TH", { maximumFractionDigits: 2 });
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const ym = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const label = (m) => (window.SalesMonthLabel ? window.SalesMonthLabel(m, true) : m);
  const dayLabel = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("th-TH", { day: "numeric", month: "short" }); };
  const num = (v) => Number(String(v ?? "").replace(/[,\s฿]/g, ""));

  let orders = [];      // ออเดอร์ของเดือนที่เลือก
  let prices = {};      // "A5|ประเภท" → ราคาต่อหน่วยล่าสุด
  let editing = null;   // id ที่กำลังแก้
  let loadedMonth = "";
  let unitTouched = false;
  let shipTouched = false;
  let paidTouched = false;
  let slipData = "";    // รูปสลิป (data URL ย่อแล้ว) ที่จะอัปพร้อมออเดอร์
  let closedMonths = {};
  // 1 ออเดอร์มีได้หลายรายการ (เช่น A5 + A3 หรือหลายประเภท) · ช่องกรอกด้านบน = รายการที่กำลังกรอก
  let cart = [];        // รายการที่เพิ่มไว้แล้ว { id?, job, type, qty, free, unit }
  let editIdx = -1;     // ดึงรายการที่เท่าไหร่ของ cart ขึ้นมาแก้ (-1 = รายการใหม่)
  let editorId = "";    // รหัสแถวเดิมของรายการในช่องกรอก (ตอนแก้ออเดอร์เก่า)
  let serverMulti = false;
  const gid = (o) => o.group || o.id;
  const VAT = Number(CFG.LINE_VAT_RATE) || 0;
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const isOwner = () => !!(window.AUTH && window.AUTH.isOwner && window.AUTH.isOwner());

  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.remove("has-action");
    el.classList.add("show");
    clearTimeout(toast.t);
    toast.t = setTimeout(() => el.classList.remove("show"), 2800);
  }

  function currentName() {
    if (window.AUTH && window.AUTH.name()) return window.AUTH.name();
    for (const k of ["pack_employee_v1", "meter_employee_v1"]) {
      try { const v = JSON.parse(localStorage.getItem(k)); if (v) return v; } catch {}
    }
    return "";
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

  // ---------------- โหลด ----------------
  async function load(month) {
    month = month || $("#lineMonth").value || ym(new Date());
    if (!API) return;
    if (loadedMonth !== month) $("#lineList").innerHTML = `<p class="hint">กำลังโหลด…</p>`;
    try {
      const res = await fetch(`${API}?action=line_list&month=${month}`);
      const data = await res.json();
      if (!Array.isArray(data.orders)) throw new Error("old");
      if (($("#lineMonth").value || month) !== month) return;
      orders = data.orders;
      prices = data.prices || {};
      closedMonths = data.closed || {};
      serverMulti = data.multi === true;
      loadedMonth = month;
      $("#lineCustomers").innerHTML = (data.customers || []).map((c) => `<option value="${esc(c)}"></option>`).join("");
      $("#lineTypes").innerHTML = (data.types || []).filter((t) => !MATS.includes(t)).map((c) => `<option value="${esc(c)}"></option>`).join("");
      renderList();
    } catch (err) {
      $("#lineList").innerHTML = `<p class="pack-warn">${err.message === "old" ? "ต้องอัปเดตโค้ด Apps Script (Code.gs) ก่อน ถึงจะใช้ออเดอร์ Line ได้" : "โหลดออเดอร์ Line ไม่สำเร็จ ลองใหม่อีกครั้ง"}</p>`;
    }
  }

  function renderMonths() {
    const sel = $("#lineMonth");
    const keep = sel.value;
    const now = new Date();
    const opts = [];
    for (let i = 0; i < 6; i++) opts.push(ym(new Date(now.getFullYear(), now.getMonth() - i, 1)));
    sel.innerHTML = opts.map((m) => `<option value="${m}">${esc(label(m))}</option>`).join("");
    sel.value = keep && opts.includes(keep) ? keep : opts[0];
  }

  // ---------------- รายการ ----------------
  // รวมแถวที่อยู่กลุ่มเดียวกันเป็น 1 ออเดอร์
  function groupsOf(rows) {
    const map = new Map();
    rows.forEach((o) => {
      const k = gid(o);
      let g = map.get(k);
      if (!g) {
        g = { id: k, firstId: o.id, date: o.date, at: o.at, customer: o.customer, by: o.by, pay: o.pay, slip: o.slip, paid: o.paid, paidAt: o.paidAt,
          amount: 0, vat: 0, ship: 0, refund: 0, refundNote: "", items: [] };
        map.set(k, g);
      }
      g.items.push(o);
      g.amount = r2(g.amount + o.amount); g.vat = r2(g.vat + (o.vat || 0)); g.ship = r2(g.ship + (o.ship || 0)); g.refund = r2(g.refund + (o.refund || 0));
      if (o.refundNote) g.refundNote = o.refundNote;
      if (o.at > g.at) g.at = o.at;
    });
    return [...map.values()];
  }
  const itemLine = (o) => `${esc(o.job)}${o.type ? " · " + esc(o.type) : ""} · ${o.qty} แผ่น × ${money(o.unit)}${o.free ? ` · 🎁 แถม ${o.free}` : ""}`;

  function renderList() {
    const box = $("#lineList");
    const list = groupsOf(orders).sort((a, b) => (a.date === b.date ? (a.at < b.at ? 1 : -1) : a.date < b.date ? 1 : -1));
    const sales = orders.reduce((a, o) => a + o.amount, 0);
    const ship = orders.reduce((a, o) => a + o.ship, 0);
    const sheets = { A5: 0, A3: 0 };
    orders.forEach((o) => { sheets[o.job] = (sheets[o.job] || 0) + o.qty + (o.free || 0); });
    const freeAll = orders.reduce((a, o) => a + (o.free || 0), 0);
    $("#lineExport").disabled = !list.length;
    if (!list.length) { box.innerHTML = `<p class="hint">ยังไม่มีออเดอร์ Line ของ${esc(label($("#lineMonth").value))}</p>`; return; }
    const closed = closedMonths[$("#lineMonth").value];
    const pend = list.filter((g) => !g.pay).length;
    box.innerHTML = `
      ${closed ? `<p class="line-closed">🔒 ปิดยอดคอมเดือนนี้แล้ว (โดย ${esc(closed.by)}) · แก้ได้เฉพาะเจ้าของร้าน</p>` : ""}
      <div class="line-total">
        <div><b>${money(sales)}</b><span>ยอดขาย ${list.length} ออเดอร์</span></div>
        <div><b>${sheets.A5.toLocaleString("th-TH")} / ${sheets.A3.toLocaleString("th-TH")}</b><span>แผ่น A5 / A3${freeAll ? ` (รวมแถม ${freeAll})` : ""}</span></div>
        <div><b>${money(ship)}</b><span>ค่าส่ง (ไม่นับในยอด)</span></div>
      </div>
      <p class="line-paystat">✅ ตรวจยอดโอนแล้ว ${list.length - pend} · ⏳ รอตรวจ ${pend} <span class="muted">(เจ้าของร้านตรวจกับ statement ธนาคาร)</span></p>
      <ul class="line-list">${list.map((g) => {
        const can = (!window.AUTH || window.AUTH.canTouch(g.by)) && (!closed || isOwner());
        const multi = g.items.length > 1;
        const due = r2(g.amount + g.vat + g.ship);
        const meta = [multi ? "" : itemLine(g.items[0]), g.ship ? `ส่ง ${money(g.ship)}` : "", g.by ? `โดย ${esc(g.by)}` : ""].filter(Boolean).join(" · ");
        return `
        <li class="${editing === g.id ? "editing" : ""}">
          <${can ? `button type="button" data-edit="${esc(g.id)}" title="แตะเพื่อแก้ไข"` : `div title="กรอกโดย ${esc(g.by)} (แก้ได้เฉพาะคนกรอกหรือเจ้าของร้าน)"`} class="line-row">
            <span class="line-date">${esc(dayLabel(g.date))}</span>
            <span class="line-main"><b>${esc(g.customer)}</b>${multi ? `<span class="line-items">${g.items.map((o) => `<span>• ${itemLine(o)}</span>`).join("")}</span>` : ""}<span class="muted">${meta}</span>
              <span class="line-badges">${multi ? `<i>📦 ${g.items.length} รายการ</i>` : ""}${g.pay ? `<i class="ok">✅ ตรวจยอดโอนแล้ว</i>` : `<i class="wait">⏳ รอตรวจยอดโอน</i>`}${g.slip ? `<i>🧾 มีสลิป</i>` : ""}${g.paid != null && Math.abs(g.paid - due) > 0.009 ? `<i class="warn">โอน ${money(g.paid)}</i>` : ""}${g.refund ? `<i class="warn">↩️ คืน ${money(g.refund)}</i>` : ""}</span></span>
            <span class="line-amt">${money(g.amount)}</span>
          </${can ? "button" : "div"}>
          ${can ? `<button type="button" class="line-del" data-del="${esc(g.id)}" aria-label="ลบ">✕</button>` : `<span class="line-del" aria-hidden="true"></span>`}
        </li>`; }).join("")}
      </ul>
      <p class="hint">แตะที่ออเดอร์เพื่อแก้ไข</p>`;
    box.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", () => startEdit(b.dataset.edit)));
    box.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => remove(b.dataset.del)));
  }

  // ---------------- ฟอร์ม ----------------
  const job = () => (document.querySelector('input[name="lineJob"]:checked') || {}).value || "";
  const OTHER = "__other";
  const MATS = (CFG.MATERIALS || []).map((m) => m.name);

  // ประเภทสติกเกอร์: กดเลือกจากวัสดุเดียวกับหน้าบันทึกมิเตอร์ + "อื่นๆ" ให้พิมพ์เอง
  function renderTypes() {
    $("#lineTypeChips").innerHTML = (CFG.MATERIALS || []).map((m) => `
      <label style="--mc:${esc(m.color)}"><input type="radio" name="lineTypePick" value="${esc(m.name)}" /><span>${esc(m.emoji)} ${esc(m.name)}</span></label>`).join("")
      + `<label style="--mc:#9aa7a2"><input type="radio" name="lineTypePick" value="${OTHER}" /><span>✏️ อื่นๆ</span></label>`;
    document.querySelectorAll('input[name="lineTypePick"]').forEach((r) => r.addEventListener("change", () => {
      const other = r.value === OTHER;
      $("#lineType").hidden = !other;
      if (other) $("#lineType").focus();
      suggestUnit();
    }));
  }
  function typeValue() {
    const v = (document.querySelector('input[name="lineTypePick"]:checked') || {}).value || "";
    return v === OTHER ? $("#lineType").value.trim() : v;
  }
  function setType(t) {
    const pick = !t ? "" : MATS.includes(t) ? t : OTHER;
    document.querySelectorAll('input[name="lineTypePick"]').forEach((r) => { r.checked = r.value === pick; });
    $("#lineType").value = pick === OTHER ? t : "";
    $("#lineType").hidden = pick !== OTHER;
  }

  // ---------------- รายการในออเดอร์ ----------------
  const editorFilled = () => $("#lineQty").value !== "";
  function itemFromEditor() {
    return { id: editorId || "", job: job(), type: typeValue(), qty: num($("#lineQty").value), free: num($("#lineFree").value) || 0, unit: num($("#lineUnit").value) };
  }
  function editorError() {
    const it = itemFromEditor();
    if (!it.job) return "เลือกงาน A5 หรือ A3";
    if (!it.type) return "เลือกประเภทสติกเกอร์";
    if (!(it.qty > 0) || $("#lineUnit").value === "" || !(it.unit >= 0) || !(it.free >= 0)) return "ใส่จำนวนแผ่นและราคาให้ถูกต้อง";
    return "";
  }
  // รายการทั้งหมดของออเดอร์ = ที่เพิ่มไว้ + ที่กำลังกรอก (ถ้ากรอกจำนวนแล้ว)
  function allItems() {
    const out = cart.slice();
    if (editorFilled()) {
      const it = itemFromEditor();
      if (editIdx >= 0) out.splice(Math.min(editIdx, out.length), 0, it); else out.push(it);
    }
    return out;
  }
  function clearItem() {
    document.querySelectorAll('input[name="lineJob"]').forEach((r) => { r.checked = false; });
    setType("");
    ["#lineQty", "#lineFree", "#lineUnit"].forEach((s) => { $(s).value = ""; });
    editorId = "";
    editIdx = -1;
    unitTouched = false;
    $("#lineRateNote").textContent = "";
  }
  function loadItem(it, idx) {
    document.querySelectorAll('input[name="lineJob"]').forEach((r) => { r.checked = r.value === it.job; });
    setType(it.type);
    $("#lineQty").value = it.qty;
    $("#lineFree").value = it.free || "";
    $("#lineUnit").value = it.unit;
    editorId = it.id || "";
    editIdx = idx;
    unitTouched = true; // คงราคาเดิมไว้ จนกว่าจะกด "ใช้ราคาตามเรท"
  }
  // เก็บรายการในช่องกรอกเข้าออเดอร์ แล้วล้างช่องไว้กรอกรายการถัดไป
  function commitEditor() {
    const err = editorError();
    if (err) { toast(err); return false; }
    const it = itemFromEditor();
    if (editIdx >= 0) cart.splice(Math.min(editIdx, cart.length), 0, it); else cart.push(it);
    clearItem();
    renderCart();
    suggestShip();
    renderSum();
    return true;
  }
  function editItem(i) {
    const it = cart[i];
    if (!it) return;
    if (editorFilled() && !commitEditor()) return;
    const j = cart.indexOf(it);
    cart.splice(j, 1);
    loadItem(it, j);
    renderCart();
    suggestUnit();
    $("#lineItemHead").scrollIntoView({ behavior: "smooth", block: "center" });
  }
  function renderCart() {
    const box = $("#lineItems");
    box.hidden = !cart.length;
    box.innerHTML = cart.length ? `<span class="line-label">📦 รายการในออเดอร์นี้ (${cart.length})</span>` + cart.map((it, i) => `
      <div class="line-item-row">
        <button type="button" class="line-item-main" data-it="${i}" title="แตะเพื่อแก้รายการนี้"><span><b>${esc(it.job)}</b> ${esc(it.type)} · ${it.qty} แผ่น × ${money(it.unit)}${it.free ? ` · 🎁 ${it.free}` : ""}</span><b>${money(r2(it.qty * it.unit))}</b></button>
        <button type="button" class="line-item-del" data-itdel="${i}" aria-label="เอารายการนี้ออก">✕</button>
      </div>`).join("") : "";
    box.querySelectorAll("[data-it]").forEach((b) => b.addEventListener("click", () => editItem(Number(b.dataset.it))));
    box.querySelectorAll("[data-itdel]").forEach((b) => b.addEventListener("click", () => {
      cart.splice(Number(b.dataset.itdel), 1);
      if (editIdx > cart.length) editIdx = cart.length;
      renderCart(); suggestShip(); renderSum();
    }));
    const head = $("#lineItemHead");
    const n = editIdx >= 0 ? editIdx + 1 : cart.length + 1;
    head.hidden = !cart.length && editIdx < 0;
    head.innerHTML = editIdx >= 0 ? `✏️ แก้รายการที่ ${n}` : `➕ รายการที่ ${n} <span class="muted">(ถ้ามี · ไม่มีแล้วกดบันทึกได้เลย)</span>`;
    $("#lineAddItem").textContent = editIdx >= 0 ? "✓ เก็บรายการนี้" : "➕ เพิ่มอีกรายการ";
  }
  // ค่าส่งของทั้งออเดอร์: งานไหนถึงจำนวนส่งฟรี = ส่งฟรี · ไม่ถึง = ค่าส่งตามเรท (A5)
  function suggestShip() {
    if (shipTouched) return;
    const tot = {};
    allItems().forEach((it) => { if (it.job && it.qty > 0) tot[it.job] = (tot[it.job] || 0) + it.qty; });
    let free = false, ship = null;
    Object.keys(tot).forEach((j) => {
      const cfg = (CFG.LINE_RATES || {})[j];
      if (!cfg) return;
      if (cfg.freeShipFrom != null && tot[j] >= cfg.freeShipFrom) free = true;
      else if (cfg.shipBelow != null) ship = Math.max(ship || 0, cfg.shipBelow);
    });
    if (free) $("#lineShip").value = "";
    else if (ship != null) $("#lineShip").value = ship;
  }

  function renderSum() {
    const its = allItems().filter((it) => it.qty > 0 && it.unit >= 0);
    const ship = num($("#lineShip").value) || 0;
    const amt = r2(its.reduce((a, it) => a + it.qty * it.unit, 0));
    const vat = r2(its.reduce((a, it) => a + r2(it.qty * it.unit * VAT), 0));
    const free = its.reduce((a, it) => a + (it.free || 0), 0);
    const send = {};
    its.forEach((it) => { send[it.job] = (send[it.job] || 0) + it.qty + (it.free || 0); });
    const sendTxt = Object.keys(send).map((j) => `${j} ${send[j]}`).join(" · ");
    const due = r2(amt + vat + ship);
    $("#lineSum").innerHTML = amt || ship
      ? `${its.length > 1 ? `<span class="line-sum-n">${its.length} รายการ</span> ` : ""}ยอดขาย <b>${money(amt)}</b>${vat ? ` + VAT ${money(vat)}` : ""}${ship ? ` + ค่าส่ง ${money(ship)}` : ""}${vat || ship ? ` = ลูกค้าจ่าย <b>${money(due)}</b>` : ""}${free ? `<br>🎁 แถม ${free} แผ่น (ไม่คิดเงิน)` : ""}${free || its.length > 1 ? `${free ? " · " : "<br>"}ส่งทั้งหมด ${sendTxt} แผ่น` : ""}`
      : "";
    if ($("#linePaid") && !paidTouched) $("#linePaid").value = due ? due : "";
    if ($("#linePaid")) {
      const p = num($("#linePaid").value);
      $("#linePaidNote").textContent = $("#linePaid").value !== "" && due && Math.abs(p - due) > 0.009 ? `⚠️ ไม่ตรงกับยอดที่ต้องจ่าย ${money(due)}` : "";
    }
  }

  // ราคาต่อหน่วยอัตโนมัติ (แก้เองได้ แก้แล้วจะไม่ทับ):
  // 1) มีเรทราคา (config LINE_RATES) ของงาน+ประเภทนี้ → ใช้ขั้นราคาตามจำนวนแผ่น
  // 2) ไม่มีเรท → ใช้ราคาครั้งล่าสุดที่เคยขายงาน+ประเภทนี้
  function rateFor(j, t, qty) {
    const cfg = (CFG.LINE_RATES || {})[j];
    if (!cfg || !cfg.tiers) return null;
    const tiers = cfg.tiers["*"] || (t && cfg.tiers[t]); // "*" = ทุกประเภท ไม่ต้องรอเลือกประเภท
    if (!tiers) return null;
    const hit = tiers.find(([min]) => qty >= min) || tiers[tiers.length - 1];
    const free = cfg.freeShipFrom != null && qty >= cfg.freeShipFrom;
    return { unit: hit[1], min: hit[0], free, ship: free ? 0 : cfg.shipBelow, all: !!cfg.tiers["*"] };
  }
  // เรียกเมื่อผู้ใช้เปลี่ยนจำนวน/งาน/ประเภท (รวมตอนแก้ไขออเดอร์เก่า)
  function suggestUnit() {
    const qty = num($("#lineQty").value) || 0;
    const r = rateFor(job(), typeValue(), qty);
    const note = $("#lineRateNote");
    if (!unitTouched) {
      const p = r ? r.unit : prices[job() + "|" + typeValue()];
      if (p != null) $("#lineUnit").value = p;
    }
    suggestShip();
    if (!r) note.textContent = "";
    else {
      const shipTxt = cart.length ? "" : r.free ? " · ส่งฟรี" : r.ship ? ` · ค่าส่ง ${r.ship} บาท` : "";
      const label = `เรท ${job()}${r.all ? "" : " " + typeValue()}${r.min > 0 ? ` (${r.min}+ แผ่น)` : ""} = ${r.unit} บาท/แผ่น${shipTxt}`;
      const differs = num($("#lineUnit").value) !== r.unit;
      note.innerHTML = differs
        ? `${esc(label)} <button type="button" class="btn small ghost" id="lineUseRate">ใช้ราคาตามเรท</button>`
        : `✓ ราคาตาม${esc(label)}`;
      const b = $("#lineUseRate");
      if (b) b.onclick = () => { unitTouched = false; shipTouched = false; suggestUnit(); };
    }
    renderSum();
  }

  function resetForm(keepDate) {
    const date = $("#lineDate").value;
    $("#lineForm").reset();
    cart = [];
    clearItem();
    $("#lineDate").value = keepDate && date ? date : ymd(new Date());
    editing = null;
    shipTouched = false;
    paidTouched = false;
    setSlip("");
    if ($("#linePaidTime")) setPaidAt(nowLocal());
    if ($("#lineRefund")) $("#lineRefund").hidden = true;
    $("#lineSave").textContent = "บันทึกออเดอร์";
    $("#lineCancel").hidden = true;
    renderCart();
    renderSum();
  }

  function startEdit(id) {
    const g = groupsOf(orders).find((x) => x.id === id);
    if (!g) return;
    resetForm();
    editing = id;
    const its = g.items.map((o) => ({ id: o.id, job: o.job, type: o.type, qty: o.qty, free: o.free || 0, unit: o.unit }));
    if (its.length === 1) loadItem(its[0], -1); // รายการเดียว: ขึ้นในช่องกรอกเหมือนเดิม
    else cart = its;
    $("#lineCustomer").value = g.customer;
    $("#lineShip").value = g.ship || "";
    $("#lineDate").value = g.date;
    paidTouched = g.paid != null;
    $("#linePaid").value = g.paid != null ? g.paid : "";
    setPaidAt(g.paidAt || "");
    setSlip("", g.slip);
    $("#lineRefund").hidden = false;
    $("#lineRefund").textContent = g.refund ? `↩️ คืนเงินแล้ว ${money(g.refund)} (แก้)` : "↩️ บันทึกคืนเงิน";
    shipTouched = true; // ออเดอร์เก่า: คงค่าส่งเดิมไว้
    renderCart();
    suggestUnit();
    $("#lineSave").textContent = "บันทึกการแก้ไข";
    $("#lineCancel").hidden = false;
    renderSum();
    renderList();
    $("#lineForm").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function save(e) {
    e.preventDefault();
    if (editorFilled() || !cart.length) {
      const err = editorError();
      if (err) { toast((cart.length ? `รายการที่ ${editIdx >= 0 ? editIdx + 1 : cart.length + 1}: ` : "") + err); return; }
    }
    const items = allItems();
    if (items.length > 1 && !serverMulti) { toast("ต้องอัปเดตโค้ด Apps Script (Code.gs) ก่อน ถึงจะบันทึกหลายรายการได้"); return; }
    items.forEach((it) => { it.vat = r2(it.qty * it.unit * VAT); });
    const first = items[0];
    const order = {
      group: editing || "",
      id: items.length === 1 ? first.id || "" : "",
      date: $("#lineDate").value,
      customer: $("#lineCustomer").value.trim(),
      ship: num($("#lineShip").value) || 0,
      paid: $("#linePaid").value === "" ? "" : num($("#linePaid").value),
      paidAt: paidAtValue(),
      items,
      // ช่องแบบเก่า (เผื่อ Code.gs ยังไม่อัปเดต)
      job: first.job, type: first.type, qty: first.qty, free: first.free, unit: first.unit, vat: first.vat,
    };
    if (slipData) order.slipData = slipData;
    if (order.paid !== "" && !(order.paid >= 0)) { toast("ยอดโอนไม่ถูกต้อง"); return; }
    if (order.paidAt === null) { toast("เวลาโอนไม่ถูกต้อง ใส่แบบ 24 ชม. เช่น 14:05"); $("#linePaidTime").focus(); return; }
    const total = r2(items.reduce((a, it) => a + it.qty * it.unit, 0));
    const btn = $("#lineSave");
    btn.disabled = true;
    const was = btn.textContent;
    btn.textContent = "กำลังบันทึก…";
    try {
      await post({ action: "line_save", by: currentName(), order });
      toast(editing ? "✅ แก้ไขออเดอร์แล้ว" : `✅ บันทึกออเดอร์ ${order.customer} ${money(total)}${items.length > 1 ? ` (${items.length} รายการ)` : ""}`);
      items.forEach((it) => { prices[it.job + "|" + it.type] = it.unit; });
      const m = order.date.slice(0, 7);
      if ($("#lineMonth").value !== m && [...$("#lineMonth").options].some((x) => x.value === m)) $("#lineMonth").value = m;
      resetForm(true);
      await load();
      window.dispatchEvent(new Event("salesdirty"));
    } catch (err) {
      toast("บันทึกไม่สำเร็จ: " + err.message);
      btn.textContent = was;
    } finally {
      btn.disabled = false;
      if (btn.textContent === "กำลังบันทึก…") btn.textContent = was;
    }
  }

  async function remove(id) {
    const g = groupsOf(orders).find((x) => x.id === id);
    if (!g) return;
    const desc = g.items.map((o) => `${o.job} ${o.qty} แผ่น`).join(" + ");
    if (!confirm(`ลบออเดอร์ของ ${g.customer} (${desc} ${money(g.amount)})?`)) return;
    try {
      await post({ action: "line_delete", id: g.firstId, group: g.id, by: currentName() });
      toast("ลบแล้ว (สำเนาอยู่ในแท็บ ออเดอร์ไลน์-ลบแล้ว)");
      if (editing === id) resetForm();
      await load();
      window.dispatchEvent(new Event("salesdirty"));
    } catch (err) {
      toast("ลบไม่สำเร็จ: " + err.message);
    }
  }

  // ---------------- Export Excel ----------------
  function loadScript(src) {
    return new Promise((ok, fail) => {
      if (window.XLSX) return ok();
      const el = document.createElement("script");
      el.src = src;
      el.onload = ok;
      el.onerror = () => fail(new Error("โหลดตัวสร้าง Excel ไม่สำเร็จ เช็คอินเทอร์เน็ต"));
      document.head.appendChild(el);
    });
  }

  async function exportXlsx() {
    const month = $("#lineMonth").value;
    const list = orders.slice().sort((a, b) => (a.date === b.date ? (a.at < b.at ? -1 : 1) : a.date < b.date ? -1 : 1));
    if (!list.length) return;
    try {
      await loadScript(XLSX_URL);
    } catch (err) { toast(err.message); return; }
    const X = window.XLSX;
    // แผ่น 1: รูปแบบเดียวกับหมวด "-- Line --" ในไฟล์ full_month ของ Dashboard
    const dash = [["Platform", "Order Date", "Order ID", "Buyer", "SKU", "Quantity", "Gross", "Fee", "Net"]];
    const gi = new Map(); // เลขออเดอร์: รายการในออเดอร์เดียวกันใช้เลขเดียวกัน
    list.forEach((o) => { if (!gi.has(gid(o))) gi.set(gid(o), gi.size + 1); });
    const oid = (o) => `LINE${o.date.replace(/-/g, "")}-${gi.get(gid(o))}`;
    list.forEach((o) => dash.push(["Line", `${o.date} 00:00`, oid(o), o.customer, o.job, o.qty, o.amount, 0, o.amount]));
    const tq = list.reduce((a, o) => a + o.qty, 0), tg = Math.round(list.reduce((a, o) => a + o.amount, 0) * 100) / 100;
    dash.push(["", "", "", "", "Line Subtotal", tq, tg, 0, tg]);
    // แผ่น 2: รายละเอียดครบทุกช่อง
    const detail = [["วันที่", "ลูกค้า", "งาน", "ประเภทสติกเกอร์", "จำนวนแผ่น (คิดเงิน)", "แถม (แผ่น)", "ราคาต่อหน่วย", "ยอดขาย (ไม่รวมค่าส่ง)", "ค่าส่ง", "รวมค่าส่ง", "บันทึกโดย", "ยอดโอน", "เวลาโอน", "ตรวจยอดโอน", "คืนเงิน", "เลขออเดอร์"]];
    const seen = new Set(); // ยอดโอน/สถานะ แสดงที่แถวแรกของออเดอร์ (ไม่นับซ้ำ)
    list.forEach((o) => {
      const head = !seen.has(gid(o));
      seen.add(gid(o));
      detail.push([o.date, o.customer, o.job, o.type, o.qty, o.free || 0, o.unit, o.amount, o.ship, o.total, o.by,
        head && o.paid != null ? o.paid : "", head ? o.paidAt || "" : "", head ? (o.pay === "bank" ? "ตรงกับธนาคาร" : o.pay === "manual" ? "เจ้าของยืนยัน" : "รอตรวจ") : "", o.refund || "", oid(o)]);
    });
    const ts = Math.round(list.reduce((a, o) => a + o.ship, 0) * 100) / 100;
    detail.push(["รวม", "", "", "", tq, list.reduce((a, o) => a + (o.free || 0), 0), "", tg, ts, Math.round((tg + ts) * 100) / 100, "", "", "", "", "", `${gi.size} ออเดอร์`]);
    const wb = X.utils.book_new();
    const s1 = X.utils.aoa_to_sheet(dash);
    s1["!cols"] = [8, 16, 18, 22, 8, 10, 10, 6, 10].map((w) => ({ wch: w }));
    const s2 = X.utils.aoa_to_sheet(detail);
    s2["!cols"] = [11, 22, 6, 24, 12, 10, 12, 18, 8, 10, 12].map((w) => ({ wch: w }));
    X.utils.book_append_sheet(wb, s1, "Dashboard");
    X.utils.book_append_sheet(wb, s2, "รายละเอียด");
    X.writeFile(wb, `line_orders_${month}.xlsx`);
  }

  // ---------------- การโอนเงิน + สลิป (สร้างจาก JS: index.html ในมือถืออาจเป็นไฟล์เก่า) ----------------
  function nowLocal() { const d = new Date(); return `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; }
  function buildPay() {
    if ($("#linePay")) return;
    const shipLabel = $("#lineShip").closest("label");
    const box = document.createElement("div");
    box.className = "line-wide line-pay";
    box.id = "linePay";
    box.innerHTML = `
      <span class="line-label">💸 การโอนเงิน <span class="muted">(ใช้ตรวจกับยอดเข้าธนาคาร)</span></span>
      <div class="line-pay-grid">
        <label><span>ลูกค้าโอนมา (บาท)</span><input id="linePaid" type="number" inputmode="decimal" min="0" step="0.01" /></label>
        <label><span>เวลาโอน (24 ชม.)</span><input id="linePaidTime" type="text" inputmode="numeric" maxlength="5" placeholder="เช่น 14:05" autocomplete="off" /></label>
        <label class="line-pay-date"><span>วันที่โอน (ตามสลิป)</span><input id="linePaidDate" type="date" /></label>
      </div>
      <p class="line-paynote" id="linePaidNote"></p>
      <label class="btn ghost full file-btn line-slip-btn">📎 แนบสลิป (ถ่ายรูป/เลือกรูป)<input type="file" id="lineSlip" accept="image/*" hidden /></label>
      <p class="hint" id="lineSlipInfo"></p>`;
    shipLabel.parentNode.insertBefore(box, $("#lineRateNote"));
    const refund = document.createElement("button");
    refund.type = "button";
    refund.className = "btn ghost";
    refund.id = "lineRefund";
    refund.hidden = true;
    refund.textContent = "↩️ บันทึกคืนเงิน";
    $("#lineCancel").parentNode.insertBefore(refund, $("#lineCancel"));
    $("#linePaid").addEventListener("input", () => { paidTouched = $("#linePaid").value !== ""; renderSum(); });
    $("#linePaidTime").addEventListener("input", formatTime);
    $("#linePaidTime").addEventListener("blur", () => { const v = paidAtValue(); if (v) $("#linePaidTime").value = v.slice(11); });
    $("#lineSlip").addEventListener("change", async (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = "";
      if (!f) return;
      try { setSlip(await shrink(f)); } catch { toast("อ่านรูปสลิปไม่ได้"); }
    });
    refund.addEventListener("click", refundDialog);
  }
  // เวลาโอน: วันที่ + เวลา 24 ชม. แยกช่อง (ช่อง datetime ของมือถือบางเครื่องบังคับ AM/PM)
  function setPaidAt(v) {
    const m = String(v || "").match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
    $("#linePaidDate").value = m ? m[1] : "";
    $("#linePaidTime").value = m ? m[2] : "";
  }
  // "2026-11-03T14:05" · "" = ไม่ได้ใส่ · null = เวลาไม่ถูกต้อง
  function paidAtValue() {
    const d = $("#linePaidDate").value, t = $("#linePaidTime").value.trim();
    if (!t) return "";
    const m = t.match(/^(\d{1,2})[:.]?(\d{2})$/);
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
    const hhmm = `${pad(Number(m[1]))}:${m[2]}`;
    return `${d || $("#lineDate").value || ymd(new Date())}T${hhmm}`;
  }
  function formatTime(e) {
    const el = e.target;
    let dg = el.value.replace(/\D/g, "").slice(0, 4);
    if (dg.length >= 3) dg = dg.slice(0, dg.length - 2) + ":" + dg.slice(-2);
    // พิมพ์ 3 หลัก เช่น 905 = 09:05 · 4 หลัก 1405 = 14:05
    el.value = dg;
  }
  function setSlip(data, existing) {
    slipData = data || "";
    const info = $("#lineSlipInfo");
    if (!info) return;
    info.innerHTML = slipData ? `✅ แนบสลิปแล้ว (${Math.round((slipData.length * 3) / 4 / 1024)} KB) <button type="button" class="btn small ghost" id="lineSlipClear">เอาออก</button>`
      : existing ? `🧾 มีสลิปแล้ว · แนบใหม่เพื่อเปลี่ยน` : "";
    const c = $("#lineSlipClear");
    if (c) c.onclick = () => setSlip("", existing);
  }
  // ย่อรูปเหลือด้านยาว 1400px JPEG (สลิปอ่านออก ไฟล์เล็ก)
  function shrink(file) {
    return new Promise((ok, fail) => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1400 / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        ok(c.toDataURL("image/jpeg", 0.8));
      };
      img.onerror = fail;
      img.src = URL.createObjectURL(file);
    });
  }
  function refundDialog() {
    const o = groupsOf(orders).find((x) => x.id === editing);
    if (!o) return;
    const d = document.createElement("dialog");
    d.className = "line-dlg";
    d.innerHTML = `<form class="dialog-body" method="dialog">
      <h2>↩️ คืนเงินให้ลูกค้า</h2>
      <p class="muted">${esc(o.customer)} · ยอดขาย ${money(o.amount)}${o.ship ? ` + ส่ง ${money(o.ship)}` : ""}</p>
      <label><span>คืนเงิน (บาท) · ใส่ 0 = ยกเลิกการคืนเงิน</span><input name="amt" type="number" inputmode="decimal" min="0" step="0.01" value="${o.refund || ""}" /></label>
      <label><span>เหตุผล</span><input name="note" placeholder="เช่น พิมพ์ผิด ลูกค้าขอคืน" /></label>
      <p class="hint">ยอดคืนเงินจะถูกหักออกจากฐานค่าคอม และบันทึกในบันทึกการใช้งาน</p>
      <div class="dialog-actions"><button class="btn ghost" value="">ยกเลิก</button><button class="btn primary" value="ok">บันทึก</button></div>
    </form>`;
    document.body.appendChild(d);
    d.addEventListener("close", async () => {
      const ok = d.returnValue === "ok";
      const amt = num(d.querySelector("[name=amt]").value), note = d.querySelector("[name=note]").value.trim();
      d.remove();
      if (!ok) return;
      if (!(amt >= 0)) return toast("ยอดคืนเงินไม่ถูกต้อง");
      try {
        await post({ action: "line_refund", id: o.firstId, group: o.id, amount: amt, note });
        toast(amt ? `บันทึกคืนเงิน ${money(amt)} แล้ว` : "ยกเลิกการคืนเงินแล้ว");
        resetForm(true);
        await load();
      } catch (err) { toast("บันทึกไม่สำเร็จ: " + err.message); }
    });
    d.showModal();
  }
  // ช่องรายการในออเดอร์ + ปุ่มเพิ่มรายการ (สร้างจาก JS: index.html ในมือถืออาจเป็นไฟล์เก่า)
  function buildItems() {
    if ($("#lineItems")) return;
    const cust = $("#lineCustomer").closest("label");
    const box = document.createElement("div");
    box.className = "line-wide line-items-box";
    box.id = "lineItems";
    box.hidden = true;
    cust.after(box);
    const head = document.createElement("p");
    head.className = "line-wide line-item-head";
    head.id = "lineItemHead";
    head.hidden = true;
    box.after(head);
    // ลำดับ: จำนวน | แถม · ราคา | ปุ่มเพิ่มรายการ · เรท · ค่าส่ง | วันที่ · การโอน
    const unitL = $("#lineUnit").closest("label"), shipL = $("#lineShip").closest("label"), dateL = $("#lineDate").closest("label");
    const add = document.createElement("button");
    add.type = "button";
    add.className = "btn ghost line-add-item";
    add.id = "lineAddItem";
    add.textContent = "➕ เพิ่มอีกรายการ";
    unitL.after(add);
    add.after($("#lineRateNote"));
    $("#lineRateNote").after(shipL);
    shipL.after(dateL);
    dateL.classList.remove("line-wide");
    if ($("#linePay")) dateL.after($("#linePay"));
    // ตรวจเองตอนบันทึก (มีรายการในออเดอร์แล้ว ช่องกรอกว่างได้)
    ["#lineQty", "#lineUnit"].forEach((s) => { $(s).required = false; });
    document.querySelectorAll('input[name="lineJob"]').forEach((r) => { r.required = false; });
    add.addEventListener("click", () => {
      if (!editorFilled() && editIdx < 0) { toast("กรอกรายการนี้ก่อน (งาน ประเภท จำนวน ราคา)"); return; }
      if (commitEditor()) head.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }
  const css = document.createElement("style");
  css.textContent = `
    .line-items-box { display: grid; gap: 6px; }
    .line-items-box[hidden], .line-item-head[hidden] { display: none; }
    .line-item-row { display: grid; grid-template-columns: minmax(0, 1fr) 44px; gap: 6px; }
    .line-item-main { display: flex; justify-content: space-between; align-items: center; gap: 8px; text-align: left; font: inherit; color: var(--text);
      padding: 10px 12px; border-radius: 12px; border: 2px solid var(--border); background: var(--bg); cursor: pointer; }
    .line-item-main b:last-child { white-space: nowrap; }
    .line-item-del { border: 0; border-radius: 12px; background: var(--bg); color: var(--danger); font-size: 1.1rem; cursor: pointer; }
    .line-item-head { margin: 6px 0 0; padding-top: 10px; border-top: 2px dashed var(--border); font-weight: 700; }
    .line-add-item { align-self: end; height: auto; min-height: 48px; white-space: normal; line-height: 1.2; }
    .line-items { display: grid; gap: 1px; font-size: .9rem; margin: 2px 0; }
    .line-item-head .muted { font-weight: 400; font-size: .88rem; }
    .line-actions { flex-wrap: wrap; }
    .line-actions .btn { flex: 1 1 auto; height: auto; min-height: 48px; }
    .line-actions #lineSave { flex-basis: 100%; }
    .line-sum-n { display: inline-block; padding: 0 8px; border-radius: 999px; background: var(--bg); font-weight: 700; }
    .line-pay { display: grid; gap: 8px; padding: 12px; border-radius: 14px; background: var(--bg); }
    .line-pay-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 8px; }
    .line-pay-grid label { display: grid; gap: 4px; }
    .line-pay-grid input { min-width: 0; width: 100%; }
    .line-pay-grid .line-pay-date { grid-column: 1 / -1; }
    #linePaidTime { font-variant-numeric: tabular-nums; letter-spacing: .04em; }
    .line-paynote { margin: 0; color: var(--danger); font-size: .9rem; min-height: 0; }
    .line-paynote:empty { display: none; }
    .line-slip-btn { height: auto; min-height: 48px; }
    #lineSlipInfo { margin: 0; }
    #lineSlipInfo:empty { display: none; }
    .line-badges { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 3px; }
    .line-badges i { font-style: normal; font-size: .76rem; padding: 1px 7px; border-radius: 999px; background: var(--bg); color: var(--muted); white-space: nowrap; }
    .line-badges i.ok { color: var(--ok); }
    .line-badges i.wait { color: #a76b00; }
    .line-badges i.warn { color: var(--danger); }
    .line-paystat { margin: 6px 0 10px; font-size: .92rem; }
    .line-closed { margin: 0 0 10px; padding: 10px 12px; border-radius: 12px; background: #fff4cc; color: #5c4400; }
    .line-dlg { border: 0; border-radius: 20px; padding: 0; width: min(400px, calc(100vw - 32px)); background: var(--surface); color: var(--text); }
    .line-dlg::backdrop { background: rgba(0,0,0,.45); }
    .line-dlg label { display: grid; gap: 4px; margin-bottom: 10px; }
    .line-dlg input { font: inherit; font-size: 1.05rem; padding: 10px 12px; border-radius: 12px; border: 2px solid var(--border); background: var(--surface); color: var(--text); }
  `;
  document.head.appendChild(css);

  // ---------------- init ----------------
  buildPay();
  buildItems();
  renderMonths();
  renderTypes();
  resetForm();
  $("#lineForm").addEventListener("submit", save);
  $("#lineCancel").addEventListener("click", () => { resetForm(); renderList(); });
  ["#lineQty", "#lineUnit", "#lineShip", "#lineFree"].forEach((s) => $(s).addEventListener("input", renderSum));
  $("#lineQty").addEventListener("input", suggestUnit);
  $("#lineUnit").addEventListener("input", () => { unitTouched = $("#lineUnit").value !== ""; suggestUnit(); });
  $("#lineShip").addEventListener("input", () => { shipTouched = $("#lineShip").value !== ""; });
  $("#lineType").addEventListener("change", suggestUnit);
  document.querySelectorAll('input[name="lineJob"]').forEach((r) => r.addEventListener("change", suggestUnit));
  $("#lineMonth").addEventListener("change", () => load());
  $("#lineExport").addEventListener("click", exportXlsx);
  $("#lineAdmin").addEventListener("toggle", () => { if ($("#lineAdmin").open) load(); });
  window.addEventListener("viewchange", (e) => {
    if (e.detail === "sales") { renderMonths(); if ($("#lineAdmin").open) load(); }
  });
  if (window.matchMedia("(min-width: 900px)").matches) $("#lineAdmin").open = true;
})();

// โหลดหน้า "งานเสีย" (เผื่อมือถือยังจำ index.html เก่าที่ไม่มี waste.js ในรายการ)
if (!window.__wasteLoaded) {
  const s = document.createElement("script");
  s.src = "waste.js?t=" + Date.now();
  document.body.appendChild(s);
}
