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
  function renderList() {
    const box = $("#lineList");
    const list = orders.slice().sort((a, b) => (a.date === b.date ? (a.at < b.at ? 1 : -1) : a.date < b.date ? 1 : -1));
    const sales = list.reduce((a, o) => a + o.amount, 0);
    const ship = list.reduce((a, o) => a + o.ship, 0);
    const sheets = { A5: 0, A3: 0 };
    list.forEach((o) => { sheets[o.job] = (sheets[o.job] || 0) + o.qty + (o.free || 0); });
    const freeAll = list.reduce((a, o) => a + (o.free || 0), 0);
    $("#lineExport").disabled = !list.length;
    if (!list.length) { box.innerHTML = `<p class="hint">ยังไม่มีออเดอร์ Line ของ${esc(label($("#lineMonth").value))}</p>`; return; }
    const closed = closedMonths[$("#lineMonth").value];
    const pend = list.filter((o) => !o.pay).length;
    box.innerHTML = `
      ${closed ? `<p class="line-closed">🔒 ปิดยอดคอมเดือนนี้แล้ว (โดย ${esc(closed.by)}) · แก้ได้เฉพาะเจ้าของร้าน</p>` : ""}
      <div class="line-total">
        <div><b>${money(sales)}</b><span>ยอดขาย ${list.length} ออเดอร์</span></div>
        <div><b>${sheets.A5.toLocaleString("th-TH")} / ${sheets.A3.toLocaleString("th-TH")}</b><span>แผ่น A5 / A3${freeAll ? ` (รวมแถม ${freeAll})` : ""}</span></div>
        <div><b>${money(ship)}</b><span>ค่าส่ง (ไม่นับในยอด)</span></div>
      </div>
      <p class="line-paystat">✅ ตรวจยอดโอนแล้ว ${list.length - pend} · ⏳ รอตรวจ ${pend} <span class="muted">(เจ้าของร้านตรวจกับ statement ธนาคาร)</span></p>
      <ul class="line-list">${list.map((o) => { const can = (!window.AUTH || window.AUTH.canTouch(o.by)) && (!closed || isOwner()); return `
        <li class="${editing === o.id ? "editing" : ""}">
          <${can ? `button type="button" data-edit="${esc(o.id)}" title="แตะเพื่อแก้ไข"` : `div title="กรอกโดย ${esc(o.by)} (แก้ได้เฉพาะคนกรอกหรือเจ้าของร้าน)"`} class="line-row">
            <span class="line-date">${esc(dayLabel(o.date))}</span>
            <span class="line-main"><b>${esc(o.customer)}</b><span class="muted">${esc(o.job)}${o.type ? " · " + esc(o.type) : ""} · ${o.qty} แผ่น × ${money(o.unit)}${o.free ? ` · 🎁 แถม ${o.free}` : ""}${o.ship ? ` · ส่ง ${money(o.ship)}` : ""}${o.by ? ` · โดย ${esc(o.by)}` : ""}</span>
              <span class="line-badges">${o.pay ? `<i class="ok">✅ ตรวจยอดโอนแล้ว</i>` : `<i class="wait">⏳ รอตรวจยอดโอน</i>`}${o.slip ? `<i>🧾 มีสลิป</i>` : ""}${o.paid != null && Math.abs(o.paid - r2(o.amount + (o.vat || 0) + o.ship)) > 0.009 ? `<i class="warn">โอน ${money(o.paid)}</i>` : ""}${o.refund ? `<i class="warn">↩️ คืน ${money(o.refund)}</i>` : ""}</span></span>
            <span class="line-amt">${money(o.amount)}</span>
          </${can ? "button" : "div"}>
          ${can ? `<button type="button" class="line-del" data-del="${esc(o.id)}" aria-label="ลบ">✕</button>` : `<span class="line-del" aria-hidden="true"></span>`}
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

  function renderSum() {
    const qty = num($("#lineQty").value), unit = num($("#lineUnit").value), ship = num($("#lineShip").value) || 0, free = num($("#lineFree").value) || 0;
    const amt = qty > 0 && unit >= 0 ? qty * unit : 0;
    const vat = r2(amt * VAT);
    const due = r2(amt + vat + ship);
    $("#lineSum").innerHTML = amt || ship
      ? `ยอดขาย <b>${money(amt)}</b>${vat ? ` + VAT ${money(vat)}` : ""}${ship ? ` + ค่าส่ง ${money(ship)}` : ""}${vat || ship ? ` = ลูกค้าจ่าย <b>${money(due)}</b>` : ""}${free ? `<br>🎁 แถม ${free} แผ่น (ไม่คิดเงิน) · ส่งทั้งหมด ${qty + free} แผ่น` : ""}`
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
    if (r && !shipTouched && qty > 0 && (r.free || r.ship != null)) $("#lineShip").value = r.free ? "" : r.ship;
    if (!r) note.textContent = "";
    else {
      const label = `เรท ${job()}${r.all ? "" : " " + typeValue()}${r.min > 0 ? ` (${r.min}+ แผ่น)` : ""} = ${r.unit} บาท/แผ่น${r.free ? " · ส่งฟรี" : r.ship ? ` · ค่าส่ง ${r.ship} บาท` : ""}`;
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
    setType("");
    $("#lineDate").value = keepDate && date ? date : ymd(new Date());
    editing = null;
    unitTouched = false;
    shipTouched = false;
    paidTouched = false;
    setSlip("");
    if ($("#linePaidAt")) $("#linePaidAt").value = nowLocal();
    if ($("#lineRefund")) $("#lineRefund").hidden = true;
    $("#lineSave").textContent = "บันทึกออเดอร์";
    $("#lineCancel").hidden = true;
    $("#lineRateNote").textContent = "";
    renderSum();
  }

  function startEdit(id) {
    const o = orders.find((x) => x.id === id);
    if (!o) return;
    editing = id;
    $("#lineCustomer").value = o.customer;
    document.querySelectorAll('input[name="lineJob"]').forEach((r) => { r.checked = r.value === o.job; });
    setType(o.type);
    $("#lineQty").value = o.qty;
    $("#lineFree").value = o.free || "";
    $("#lineUnit").value = o.unit;
    $("#lineShip").value = o.ship || "";
    $("#lineDate").value = o.date;
    paidTouched = o.paid != null;
    $("#linePaid").value = o.paid != null ? o.paid : "";
    $("#linePaidAt").value = o.paidAt ? o.paidAt.replace(" ", "T") : "";
    setSlip("", o.slip);
    $("#lineRefund").hidden = false;
    $("#lineRefund").textContent = o.refund ? `↩️ คืนเงินแล้ว ${money(o.refund)} (แก้)` : "↩️ บันทึกคืนเงิน";
    unitTouched = true; shipTouched = true; // ออเดอร์เก่า: คงราคาเดิมไว้ จนกว่าจะกด "ใช้ราคาตามเรท"
    suggestUnit();
    $("#lineSave").textContent = "บันทึกการแก้ไข";
    $("#lineCancel").hidden = false;
    renderSum();
    renderList();
    $("#lineForm").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function save(e) {
    e.preventDefault();
    const order = {
      id: editing || "",
      date: $("#lineDate").value,
      customer: $("#lineCustomer").value.trim(),
      job: job(),
      type: typeValue(),
      qty: num($("#lineQty").value),
      free: num($("#lineFree").value) || 0,
      unit: num($("#lineUnit").value),
      ship: num($("#lineShip").value) || 0,
      paid: $("#linePaid").value === "" ? "" : num($("#linePaid").value),
      paidAt: $("#linePaidAt").value || "",
    };
    order.vat = r2(order.qty * order.unit * VAT);
    if (slipData) order.slipData = slipData;
    if (!order.job) { toast("เลือกงาน A5 หรือ A3"); return; }
    if (!order.type) { toast("เลือกประเภทสติกเกอร์"); return; }
    if (!(order.qty > 0) || !(order.unit >= 0) || !(order.free >= 0)) { toast("ใส่จำนวนแผ่นและราคาให้ถูกต้อง"); return; }
    if (order.paid !== "" && !(order.paid >= 0)) { toast("ยอดโอนไม่ถูกต้อง"); return; }
    const btn = $("#lineSave");
    btn.disabled = true;
    const was = btn.textContent;
    btn.textContent = "กำลังบันทึก…";
    try {
      await post({ action: "line_save", by: currentName(), order });
      toast(editing ? "✅ แก้ไขออเดอร์แล้ว" : `✅ บันทึกออเดอร์ ${order.customer} ${money(order.qty * order.unit)}`);
      prices[order.job + "|" + order.type] = order.unit;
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
    const o = orders.find((x) => x.id === id);
    if (!o || !confirm(`ลบออเดอร์ของ ${o.customer} (${o.qty} แผ่น ${money(o.amount)})?`)) return;
    try {
      await post({ action: "line_delete", id, by: currentName() });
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
    list.forEach((o, i) => dash.push(["Line", `${o.date} 00:00`, `LINE${o.date.replace(/-/g, "")}-${i + 1}`, o.customer, o.job, o.qty, o.amount, 0, o.amount]));
    const tq = list.reduce((a, o) => a + o.qty, 0), tg = Math.round(list.reduce((a, o) => a + o.amount, 0) * 100) / 100;
    dash.push(["", "", "", "", "Line Subtotal", tq, tg, 0, tg]);
    // แผ่น 2: รายละเอียดครบทุกช่อง
    const detail = [["วันที่", "ลูกค้า", "งาน", "ประเภทสติกเกอร์", "จำนวนแผ่น (คิดเงิน)", "แถม (แผ่น)", "ราคาต่อหน่วย", "ยอดขาย (ไม่รวมค่าส่ง)", "ค่าส่ง", "รวมค่าส่ง", "บันทึกโดย", "ยอดโอน", "เวลาโอน", "ตรวจยอดโอน", "คืนเงิน"]];
    list.forEach((o) => detail.push([o.date, o.customer, o.job, o.type, o.qty, o.free || 0, o.unit, o.amount, o.ship, o.total, o.by,
      o.paid != null ? o.paid : "", o.paidAt || "", o.pay === "bank" ? "ตรงกับธนาคาร" : o.pay === "manual" ? "เจ้าของยืนยัน" : "รอตรวจ", o.refund || ""]));
    const ts = Math.round(list.reduce((a, o) => a + o.ship, 0) * 100) / 100;
    detail.push(["รวม", "", "", "", tq, list.reduce((a, o) => a + (o.free || 0), 0), "", tg, ts, Math.round((tg + ts) * 100) / 100, "", "", "", "", ""]);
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
        <label><span>เวลาโอน (ตามสลิป)</span><input id="linePaidAt" type="datetime-local" /></label>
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
    $("#lineSlip").addEventListener("change", async (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = "";
      if (!f) return;
      try { setSlip(await shrink(f)); } catch { toast("อ่านรูปสลิปไม่ได้"); }
    });
    refund.addEventListener("click", refundDialog);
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
    const o = orders.find((x) => x.id === editing);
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
        await post({ action: "line_refund", id: o.id, amount: amt, note });
        toast(amt ? `บันทึกคืนเงิน ${money(amt)} แล้ว` : "ยกเลิกการคืนเงินแล้ว");
        resetForm(true);
        await load();
      } catch (err) { toast("บันทึกไม่สำเร็จ: " + err.message); }
    });
    d.showModal();
  }
  const css = document.createElement("style");
  css.textContent = `
    .line-pay { display: grid; gap: 8px; padding: 12px; border-radius: 14px; background: var(--bg); }
    .line-pay-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr); gap: 8px; }
    .line-pay-grid label { display: grid; gap: 4px; }
    .line-pay-grid input { min-width: 0; width: 100%; }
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
    @media (max-width: 380px) { .line-pay-grid { grid-template-columns: 1fr; } }
  `;
  document.head.appendChild(css);

  // ---------------- init ----------------
  buildPay();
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
