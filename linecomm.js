// ค่าคอม Line: การ์ดสรุปค่าคอม (แอดมินที่ได้คอม + เจ้าของร้าน) และเครื่องมือเจ้าของร้าน
// ตรวจยอดโอนกับ statement ธนาคารทั้งเดือนในครั้งเดียว · ดูเฉพาะรายการที่ไม่ตรง · ปิดยอดเดือน
// ไฟล์ statement อ่านในเครื่องนี้เท่านั้น ไม่ส่งขึ้นชีต (ส่งแค่ "อ้างอิง" สั้นๆ ของรายการที่ตรงกัน)
(() => {
  "use strict";
  if (window.LineComm) return;
  const CFG = window.APP_CONFIG || {};
  const API = (CFG.SHEET_API_URL || "").trim();
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (n) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString("th-TH", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const baht = (n) => "฿" + num(n);
  const pad = (n) => String(n).padStart(2, "0");
  const XLSX_URL = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
  const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
  const monthName = (m) => { const [y, mo] = m.split("-").map(Number); return new Date(y, mo - 1, 1).toLocaleDateString("th-TH", { month: "long", year: "numeric" }); };
  const dayTH = (s) => { const [y, m, d] = s.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("th-TH", { day: "numeric", month: "short" }); };
  const when = (iso) => (iso ? new Date(iso).toLocaleString("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
  const closeDay = (m) => { const [y, mo] = m.split("-").map(Number); return new Date(y, mo, 5).toLocaleDateString("th-TH", { day: "numeric", month: "long" }); };

  function toast(msg) {
    const el = $("#toast"); if (!el) return;
    el.textContent = msg; el.classList.remove("has-action"); el.classList.add("show");
    clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("show"), 3000);
  }
  async function get(params) {
    const res = await fetch(`${API}?${new URLSearchParams(params)}`);
    const d = await res.json();
    if (!d.ok) throw new Error(d.auth ? "ล็อคอินก่อน" : d.error === "unknown action" || d.records ? "ต้องอัปเดตโค้ด Apps Script (Code.gs) ก่อน" : d.error || "โหลดไม่สำเร็จ");
    return d;
  }
  async function post(body) {
    let res;
    try { res = await fetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) }); }
    catch { throw new Error(navigator.onLine ? "ติดต่อ Google Sheet ไม่ได้" : "ไม่มีอินเทอร์เน็ต"); }
    const d = await res.json().catch(() => ({ ok: false, error: "ตอบกลับผิดรูปแบบ" }));
    if (!d.ok) throw new Error(d.error === "unknown action" ? "ต้องอัปเดตโค้ด Apps Script (Code.gs) ก่อน" : d.error || "ไม่สำเร็จ");
    return d;
  }
  function ask(title, html, buttons, input) {
    return new Promise((resolve) => {
      const d = document.createElement("dialog");
      d.className = "me-ask";
      d.innerHTML = `<div class="dialog-body"><h2>${esc(title)}</h2>${html ? `<p>${html}</p>` : ""}
        ${input ? `<input class="lc-ask-input" type="${input.type || "text"}" placeholder="${esc(input.placeholder || "")}" />` : ""}
        <div class="me-ask-btns">${buttons.map((b) => `<button type="button" class="btn ${b.cls || "ghost"}" data-v="${esc(b.v)}">${esc(b.label)}</button>`).join("")}</div></div>`;
      document.body.appendChild(d);
      const done = (v) => { const val = input ? $(".lc-ask-input", d).value : null; d.close(); d.remove(); resolve(input ? (v ? val : null) : v); };
      d.addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (b) done(b.dataset.v); });
      d.addEventListener("cancel", (e) => { e.preventDefault(); done(""); });
      d.showModal ? d.showModal() : d.setAttribute("open", "");
      if (input) setTimeout(() => $(".lc-ask-input", d).focus(), 50);
    });
  }
  function loadScript(src, test) {
    return new Promise((ok, fail) => {
      if (test()) return ok();
      const el = document.createElement("script");
      el.src = src; el.onload = ok; el.onerror = () => fail(new Error("โหลดตัวอ่านไฟล์ไม่สำเร็จ เช็คอินเทอร์เน็ต"));
      document.head.appendChild(el);
    });
  }

  // ---------------- สรุปค่าคอม ----------------
  function summaryHTML(d) {
    const changed = d.closed && Math.abs(d.closed.base - d.base) > 0.009;
    const tierRows = d.tiers.map((t) => `<tr><td>${num(t.from)}–${t.to == null ? "ขึ้นไป" : num(t.to)}</td><td>${num(t.part)} × ${t.rate}%</td><td><b>${num(t.comm)}</b></td></tr>`).join("");
    return `
      <div class="lc-status ${d.closed ? "closed" : ""}">${d.closed
        ? `🔒 ปิดยอดแล้ว โดย ${esc(d.closed.by)} · ${esc(when(d.closed.at))}`
        : `🕐 ยังไม่ปิดยอด · ปิดยอดวันที่ ${esc(closeDay(d.month))} จ่ายพร้อมเงินเดือน`}</div>
      ${changed ? `<p class="lc-warn">⚠️ ยอดเปลี่ยนหลังปิด: ตอนปิด ฐาน ${baht(d.closed.base)} คอม ${baht(d.closed.commission)} · ตอนนี้ ฐาน ${baht(d.base)} คอม ${baht(d.commission)}</p>` : ""}
      <div class="lc-big"><span>ค่าคอม Line ${esc(monthName(d.month))}</span><b>${baht(d.closed && !changed ? d.closed.commission : d.commission)}</b></div>
      <table class="lc-calc">
        <tr><td>ยอดขายที่ตรวจยอดโอนแล้ว (${d.counted} ออเดอร์)</td><td>${baht(d.sales)}</td></tr>
        ${d.refund ? `<tr><td>หัก คืนเงินลูกค้า</td><td>−${baht(d.refund)}</td></tr>` : ""}
        <tr class="lc-base"><td>ฐานคิดค่าคอม <small>(ไม่รวมค่าส่งและ VAT)</small></td><td>${baht(d.base)}</td></tr>
      </table>
      ${tierRows ? `<table class="lc-tiers"><thead><tr><th>ช่วงยอดขาย</th><th>คิด</th><th>บาท</th></tr></thead><tbody>${tierRows}</tbody>
        <tfoot><tr><td colspan="2">รวมค่าคอม</td><td><b>${num(d.commission)}</b></td></tr></tfoot></table>` : ""}
      ${d.pending ? `<p class="lc-pend">⏳ รอตรวจยอดโอน ${d.pending} ออเดอร์ (${baht(d.pendingAmount)}) — ยังไม่นับในค่าคอมจนกว่าเจ้าของร้านจะตรวจ</p>` : ""}`;
  }

  async function renderCard(el, month) {
    el.innerHTML = `<p class="hint">กำลังโหลด…</p>`;
    try {
      const d = await get({ action: "line_comm", month });
      el.innerHTML = summaryHTML(d);
    } catch (err) { el.innerHTML = `<p class="pack-warn">${esc(err.message)}</p>`; }
  }

  // ---------------- เจ้าของร้าน: ตรวจยอดโอน + ปิดยอด ----------------
  let ownerMonth = "";
  let data = null;      // ผลจาก line_comm
  let deposits = null;  // จาก statement
  let match = null;     // ผลจับคู่

  async function renderOwner(el, month) {
    ownerMonth = month;
    el.innerHTML = `<p class="hint">กำลังโหลด…</p>`;
    try { data = await get({ action: "line_comm", month }); }
    catch (err) { el.innerHTML = `<p class="pack-warn">${esc(err.message)}</p>`; return; }
    if (ownerMonth !== month) return;
    data.orders = groupOrders(data.orders || []);
    if (deposits) match = matchAll(data.orders, deposits);
    draw(el);
  }

  function draw(el) {
    const d = data;
    const pend = d.orders.filter((o) => !o.pay);
    const flags = flagsOf(d);
    el.innerHTML = `
      ${summaryHTML(d)}
      <div class="lc-step">
        <h3>1. ตรวจยอดโอนกับธนาคาร</h3>
        <p class="hint">ดาวน์โหลด statement ของบัญชีที่ลูกค้า Line โอนเข้า (Excel / CSV / PDF จากแอพธนาคาร) แล้วเลือกไฟล์ ระบบจะจับคู่ยอดเงิน+เวลากับออเดอร์ให้เอง
          ไฟล์อ่านในเครื่องนี้เท่านั้น ไม่ถูกเก็บ</p>
        <label class="btn ghost full file-btn lc-file">🏦 เลือกไฟล์ statement<input type="file" id="lcFile" accept=".xlsx,.xls,.csv,.pdf,text/csv,application/pdf" hidden /></label>
        <div id="lcMatch">${matchHTML(pend)}</div>
      </div>
      <div class="lc-step">
        <h3>2. สิ่งที่ควรดู ${flags.length ? `<span class="lc-count">${flags.length}</span>` : ""}</h3>
        ${flags.length ? `<ul class="lc-flags">${flags.map((f) => `<li><b>${esc(f.title)}</b><span>${f.html}</span></li>`).join("")}</ul>`
          : `<p class="hint">ไม่มีอะไรผิดปกติ (ไม่มีการแก้/ลบออเดอร์ ราคาตามเรท ไม่มีบันทึกย้อนหลัง)</p>`}
      </div>
      <div class="lc-step">
        <h3>3. ปิดยอดเดือน</h3>
        ${d.closed ? `<p class="hint">ปิดแล้ว แอดมินแก้ออเดอร์ของเดือนนี้ไม่ได้ ถ้าต้องแก้ ให้เปิดยอดใหม่ แก้ แล้วปิดอีกครั้ง</p>
            <button type="button" class="btn ghost full" data-lc="reopen">🔓 เปิดยอดใหม่</button>`
          : `<p class="hint">ปิดแล้วค่าคอมจะไม่เปลี่ยน และแอดมินแก้/ลบออเดอร์ของเดือนนี้ไม่ได้อีก</p>
            <button type="button" class="btn primary full big" data-lc="close">🔒 ปิดยอด ${esc(monthName(d.month))} · คอม ${baht(d.commission)}</button>`}
      </div>`;
    $("#lcFile", el).addEventListener("change", (e) => onFile(e, el));
    el.onclick = (e) => onClick(e, el);
  }

  // 1 ออเดอร์มีได้หลายรายการ (หลายแถว กลุ่มเดียวกัน) → รวมเป็น 1 ออเดอร์ต่อการโอน 1 ครั้ง
  function groupOrders(rows) {
    const map = new Map();
    rows.forEach((r) => {
      const k = r.group || r.id;
      let g = map.get(k);
      if (!g) {
        g = Object.assign({}, r, { id: k, group: k, amount: 0, vat: 0, ship: 0, refund: 0, items: [] });
        map.set(k, g);
      }
      g.amount = Math.round((g.amount + r.amount) * 100) / 100;
      g.vat = Math.round((g.vat + (r.vat || 0)) * 100) / 100;
      g.ship = Math.round((g.ship + (r.ship || 0)) * 100) / 100;
      g.refund = Math.round((g.refund + (r.refund || 0)) * 100) / 100;
      if (r.refundNote && !g.refundNote) g.refundNote = r.refundNote;
      g.edits = Math.max(g.edits || 0, r.edits || 0);
      g.items.push(r);
    });
    return [...map.values()].map((g) => Object.assign(g, { expected: g.paid != null ? g.paid : Math.round((g.amount + g.vat + g.ship) * 100) / 100 }));
  }
  const itemsText = (o) => (o.items && o.items.length > 1 ? o.items.map((i) => `${i.job} ${i.qty}`).join(" + ") : "");

  function matchHTML(pend) {
    if (!match) {
      return pend.length ? `<p class="lc-pend">⏳ รอตรวจ ${pend.length} ออเดอร์</p>` : `<p class="lc-ok">✅ ตรวจยอดโอนครบทุกออเดอร์แล้ว</p>`;
    }
    const m = match;
    const row = (o, extra) => `<li><span class="lc-o"><b>${esc(o.customer)}</b><span class="muted">${esc(dayTH(o.date))}${itemsText(o) ? " · " + esc(itemsText(o)) : ""}${o.paidAt ? " · โอน " + esc(o.paidAt.slice(11)) : ""} · ยอดที่ต้องโอน ${baht(o.expected)}</span></span>${extra || ""}</li>`;
    return `
      <p class="lc-src">อ่านจาก statement: เงินเข้า ${m.depositCount} รายการ (${esc(m.range)})</p>
      ${m.pairs.length ? `<div class="lc-box ok"><h4>✅ ตรงกับธนาคาร ${m.pairs.length} ออเดอร์ (${baht(m.pairs.reduce((s, p) => s + p.o.amount, 0))})</h4>
        <ul class="lc-list">${m.pairs.map((p) => row(p.o, `<span class="lc-ref">${esc(p.d.date.slice(8))}/${esc(p.d.date.slice(5, 7))} ${esc(p.d.time || "")} ${baht(p.d.amount)}</span>`)).join("")}</ul>
        <button type="button" class="btn primary full" data-lc="confirmall">ยืนยันทั้ง ${m.pairs.length} ออเดอร์</button></div>` : ""}
      ${m.orphans.length ? `<div class="lc-box bad"><h4>⚠️ ไม่พบเงินเข้าที่ตรงกัน ${m.orphans.length} ออเดอร์ — ดูเฉพาะพวกนี้</h4>
        <ul class="lc-list">${m.orphans.map((o) => row(o, `<span class="lc-acts">${o.slip ? `<a class="btn small ghost" href="${esc(o.slip)}" target="_blank" rel="noopener">🧾 สลิป</a>` : `<span class="muted lc-noslip">ไม่มีสลิป</span>`}
          <button type="button" class="btn small ghost" data-lc="manual" data-id="${esc(o.id)}">ยืนยันเอง</button></span>`)).join("")}</ul>
        <p class="hint">เช่น ลูกค้าโอนรวมหลายออเดอร์ โอนยอดไม่ตรง จ่ายเงินสด หรือยังไม่ได้รับเงินจริง</p></div>` : ""}
      ${m.extra.length ? `<details class="lc-box"><summary>เงินเข้าที่ไม่ตรงกับออเดอร์ Line ${m.extra.length} รายการ (อาจเป็นช่องทางอื่น หรือออเดอร์ที่ลืมกรอก)</summary>
        <ul class="lc-list">${m.extra.slice(0, 80).map((x) => `<li><span class="lc-o"><b>${baht(x.amount)}</b><span class="muted">${esc(dayTH(x.date))} ${esc(x.time || "")} ${esc(x.desc || "")}</span></span></li>`).join("")}</ul></details>` : ""}
      ${!m.pairs.length && !m.orphans.length ? `<p class="lc-ok">✅ ไม่มีออเดอร์รอตรวจ</p>` : ""}`;
  }

  // ---------------- สิ่งที่ควรดู ----------------
  function rateFor(job, type, qty) {
    const cfg = (CFG.LINE_RATES || {})[job];
    if (!cfg || !cfg.tiers) return null;
    const tiers = cfg.tiers["*"] || (type && cfg.tiers[type]);
    if (!tiers) return null;
    return (tiers.find(([min]) => qty >= min) || tiers[tiers.length - 1])[1];
  }
  function flagsOf(d) {
    const out = [];
    const os = d.orders;
    const amts = os.map((o) => o.amount).sort((a, b) => a - b);
    const median = amts.length ? amts[Math.floor(amts.length / 2)] : 0;
    os.forEach((o) => {
      const who = `${esc(o.customer)} · ${esc(dayTH(o.date))} · ${baht(o.amount)} · โดย ${esc(o.by || "-")}`;
      if (o.edits) out.push({ title: `แก้หลังบันทึก ${o.edits} ครั้ง`, html: who });
      (o.items || [o]).forEach((it) => {
        const r = rateFor(it.job, it.type, it.qty);
        if (r != null && it.unit < r - 0.001) out.push({ title: `ราคาต่ำกว่าเรท ${it.job} (${num(it.unit)} < ${num(r)} บาท/แผ่น)`, html: who });
      });
      const created = o.created ? new Date(o.created) : null;
      if (created) {
        const [y, m, dd] = o.date.split("-").map(Number);
        const late = Math.floor((created - new Date(y, m - 1, dd, 23, 59)) / 86400000);
        if (late >= 2) out.push({ title: `บันทึกย้อนหลัง ${late} วัน`, html: who });
      }
      if (os.length >= 5 && median && o.amount > Math.max(median * 4, 3000)) out.push({ title: "ยอดสูงกว่าปกติมาก", html: who });
      if (o.paid != null && Math.abs(o.paid - (o.amount + (o.vat || 0) + o.ship)) > 0.009) out.push({ title: `ยอดโอน ${baht(o.paid)} ไม่ตรงกับยอดออเดอร์ ${baht(o.amount + (o.vat || 0) + o.ship)}`, html: who });
      if (o.refund) out.push({ title: `คืนเงิน ${baht(o.refund)}`, html: `${who}${o.refundNote ? " · " + esc(o.refundNote) : ""}` });
    });
    (d.deleted || []).forEach((x) => out.push({ title: "ออเดอร์ถูกลบ", html: `${esc(x.customer)} · ${baht(x.amount)}${x.by ? " · ลบโดย " + esc(x.by) : ""}` }));
    return out;
  }

  // ---------------- อ่าน statement ----------------
  async function onFile(e, el) {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    $("#lcMatch", el).innerHTML = `<p class="hint">กำลังอ่าน ${esc(f.name)}…</p>`;
    try {
      deposits = /\.pdf$/i.test(f.name) || f.type === "application/pdf" ? await readPdf(f) : await readSheet(f);
      if (!deposits.length) throw new Error("ไม่พบรายการเงินเข้าในไฟล์นี้ ลองไฟล์ Excel/CSV หรือส่งตัวอย่างไฟล์ให้ปรับตัวอ่าน");
      match = matchAll(data.orders, deposits);
      $("#lcMatch", el).innerHTML = matchHTML(data.orders.filter((o) => !o.pay));
    } catch (err) {
      deposits = null; match = null;
      $("#lcMatch", el).innerHTML = `<p class="pack-warn">${esc(err.message || "อ่านไฟล์ไม่ได้")}</p>`;
    }
  }

  // วันที่: 05/11/2026, 05-11-69, 2026-11-05, 5/11/2569, เลข serial ของ Excel
  function parseDate(v) {
    if (v == null || v === "") return "";
    if (typeof v === "number" && v > 30000 && v < 80000) {
      const d = new Date(Math.round((v - 25569) * 86400000));
      return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    }
    if (v instanceof Date) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
    const s = String(v).trim();
    let m = s.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) { let y = +m[1]; if (y > 2400) y -= 543; return `${y}-${pad(m[2])}-${pad(m[3])}`; }
    m = s.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
    if (!m) return "";
    let y = +m[3];
    if (y < 100) y = y >= 50 ? 2500 + y - 543 : 2000 + y;
    else if (y > 2400) y -= 543;
    if (+m[2] > 12) return "";
    return `${y}-${pad(m[2])}-${pad(m[1])}`;
  }
  const parseTime = (v) => { const m = String(v ?? "").match(/(\d{1,2})[:.](\d{2})/); return m && +m[1] < 24 ? `${pad(m[1])}:${m[2]}` : ""; };
  const money = (v) => { if (typeof v === "number") return v; const s = String(v ?? "").replace(/[,\s฿]/g, ""); return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN; };
  const IN = /รับโอน|โอนเข้า|รับเงิน|เงินเข้า|ฝาก|deposit|transfer\s*in|credit|incoming|รับชำระ/i;
  const OUT = /ถอน|โอนออก|จ่าย|ชำระเงิน|withdraw|debit|payment|ซื้อ|ค่าธรรมเนียม/i;

  async function readSheet(file) {
    await loadScript(XLSX_URL, () => window.XLSX);
    let wb;
    if (/\.(csv|txt)$/i.test(file.name) || /csv|text/.test(file.type)) {
      // CSV: อ่านเป็นข้อความเอง (ไทย UTF-8 หรือ Windows-874) และไม่ให้แปลงวันที่แบบอเมริกัน
      const buf = await file.arrayBuffer();
      let text = new TextDecoder("utf-8").decode(buf);
      if ((text.match(/\uFFFD/g) || []).length > 3) { try { text = new TextDecoder("windows-874").decode(buf); } catch {} }
      wb = window.XLSX.read(text.replace(/^\uFEFF/, ""), { type: "string", raw: true });
    } else {
      wb = window.XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: false });
    }
    const out = [];
    wb.SheetNames.forEach((name) => {
      const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: "" });
      // หาแถวหัวตาราง
      let h = -1, cols = {};
      for (let i = 0; i < Math.min(rows.length, 40); i++) {
        const r = rows[i].map((c) => String(c).trim());
        const find = (re) => r.findIndex((c) => re.test(c));
        const date = find(/^(วันที่|date|วันที่ทำรายการ|transaction date|วัน)/i);
        const dep = find(/ฝาก|เงินเข้า|deposit|credit|รับเงิน/i);
        const amt = find(/จำนวนเงิน|amount/i);
        if (date >= 0 && (dep >= 0 || amt >= 0)) {
          h = i;
          cols = { date, dep, amt, time: find(/^(เวลา|time)/i), wd: find(/ถอน|เงินออก|withdraw|debit/i), desc: find(/รายการ|รายละเอียด|description|ประเภท|ช่องทาง|detail/i) };
          break;
        }
      }
      if (h < 0) return;
      for (let i = h + 1; i < rows.length; i++) {
        const r = rows[i];
        const date = parseDate(r[cols.date]);
        if (!date) continue;
        const desc = cols.desc >= 0 ? String(r[cols.desc] || "") : "";
        let amount = NaN;
        if (cols.dep >= 0) amount = money(r[cols.dep]);
        else if (cols.amt >= 0) {
          const a = money(r[cols.amt]);
          const wd = cols.wd >= 0 ? money(r[cols.wd]) : NaN;
          if (a > 0 && !(wd > 0) && (IN.test(desc) || !OUT.test(desc))) amount = a;
        }
        if (!(amount > 0)) continue;
        out.push({ date, time: parseTime(cols.time >= 0 ? r[cols.time] : r[cols.date]), amount: Math.round(amount * 100) / 100, desc: desc.slice(0, 60) });
      }
    });
    return out;
  }

  async function readPdf(file) {
    await loadScript(PDFJS + "pdf.min.js", () => window.pdfjsLib);
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.js";
    const bytes = new Uint8Array(await file.arrayBuffer());
    let doc, password;
    for (;;) {
      try { doc = await window.pdfjsLib.getDocument({ data: bytes.slice(), password }).promise; break; }
      catch (err) {
        if (err && err.name === "PasswordException") {
          password = await ask("ไฟล์มีรหัสผ่าน", "ใส่รหัสเปิดไฟล์ statement (ระบบไม่เก็บรหัสนี้)", [{ v: "", label: "ยกเลิก" }, { v: "ok", label: "เปิดไฟล์", cls: "primary" }], { type: "password" });
          if (password == null) throw new Error("ยกเลิกแล้ว");
          continue;
        }
        throw new Error("อ่าน PDF ไม่ได้");
      }
    }
    const lines = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const byY = new Map();
      tc.items.forEach((it) => {
        const y = Math.round(it.transform[5] / 3);
        if (!byY.has(y)) byY.set(y, []);
        byY.get(y).push({ x: it.transform[4], w: it.width || 0, s: it.str });
      });
      // ต่อชิ้นข้อความตามตำแหน่ง (ภาษาไทยใน PDF มักแตกเป็นชิ้นๆ) เว้นวรรคเฉพาะที่มีช่องว่างจริง
      [...byY.entries()].sort((a, b) => b[0] - a[0]).forEach(([, items]) => {
        let ln = "", end = null;
        items.sort((a, b) => a.x - b.x).forEach((i) => {
          if (end != null && i.x - end > 1.5) ln += " ";
          ln += i.s;
          end = Math.max(end ?? 0, i.x + i.w);
        });
        lines.push(ln.replace(/\s+/g, " ").trim());
      });
    }
    const out = [];
    lines.forEach((ln) => {
      const date = parseDate(ln.slice(0, 14));
      const key = ln.replace(/\s+/g, "");
      if (!date || !IN.test(key)) return;
      if (OUT.test(key) && !/รับโอน|โอนเข้า|รับเงิน|เงินเข้า|ฝาก/.test(key)) return;
      const rest = ln.replace(/^\S+\s*/, "");
      const amts = (rest.match(/\d{1,3}(?:,\d{3})*\.\d{2}/g) || []).map((x) => Number(x.replace(/,/g, "")));
      if (!amts.length) return;
      out.push({ date, time: parseTime(rest.slice(0, 12)), amount: amts[0], desc: ln.replace(/\d{1,3}(?:,\d{3})*\.\d{2}/g, "").slice(0, 60) });
    });
    return out;
  }

  // ---------------- จับคู่ ----------------
  // ยอดเงินต้องตรงเป๊ะ · มีเวลาโอนทั้งสองฝั่ง: ห่างไม่เกิน 90 นาที · ไม่มีเวลา: วันที่โอนอยู่ระหว่าง 1 วันก่อน ถึง 3 วันหลังวันที่ออเดอร์
  function matchAll(orders, deps) {
    const todo = orders.filter((o) => !o.pay);
    const toMin = (date, time) => { const [y, m, d] = date.split("-").map(Number); const [hh, mm] = (time || "12:00").split(":").map(Number); return new Date(y, m - 1, d, hh, mm).getTime() / 60000; };
    const cands = [];
    todo.forEach((o, oi) => deps.forEach((d, di) => {
      if (Math.abs(d.amount - o.expected) > 0.009) return;
      let score;
      if (o.paidAt && d.time) {
        score = Math.abs(toMin(d.date, d.time) - toMin(o.paidAt.slice(0, 10), o.paidAt.slice(11)));
        if (score > 90) return;
      } else {
        const ref = (o.paidAt || o.date).slice(0, 10);
        const days = Math.round((toMin(d.date, "12:00") - toMin(ref, "12:00")) / 1440);
        if (days < -1 || days > 3) return;
        score = 1000 + Math.abs(days) * 1440;
      }
      cands.push({ oi, di, score });
    }));
    cands.sort((a, b) => a.score - b.score);
    const usedO = new Set(), usedD = new Set(), pairs = [];
    cands.forEach((c) => { if (usedO.has(c.oi) || usedD.has(c.di)) return; usedO.add(c.oi); usedD.add(c.di); pairs.push({ o: todo[c.oi], d: deps[c.di] }); });
    const [y, m] = ownerMonth.split("-").map(Number);
    const lo = `${ownerMonth}-01`, hiD = new Date(y, m, 3), hi = `${hiD.getFullYear()}-${pad(hiD.getMonth() + 1)}-${pad(hiD.getDate())}`;
    const dates = deps.map((d) => d.date).sort();
    return {
      pairs, orphans: todo.filter((_, i) => !usedO.has(i)),
      extra: deps.filter((d, i) => !usedD.has(i) && d.date >= lo && d.date <= hi),
      depositCount: deps.length, range: dates.length ? `${dayTH(dates[0])} – ${dayTH(dates[dates.length - 1])}` : "",
    };
  }

  // ---------------- ปุ่ม ----------------
  async function onClick(e, el) {
    const b = e.target.closest("[data-lc]");
    if (!b) return;
    const act = b.dataset.lc;
    try {
      if (act === "confirmall") {
        b.disabled = true;
        const items = match.pairs.map((p) => ({ id: p.o.id, method: "bank", ref: `${p.d.date} ${p.d.time || ""} ${p.d.amount} ${p.d.desc || ""}`.trim() }));
        const r = await post({ action: "admin_line_confirm", items });
        toast(`ยืนยันแล้ว ${r.count} ออเดอร์`);
        return renderOwner(el, ownerMonth);
      }
      if (act === "manual") {
        const o = data.orders.find((x) => x.id === b.dataset.id);
        const note = await ask("ยืนยันยอดโอนเอง", `${esc(o.customer)} · ${baht(o.expected)}<br>ใช้เมื่อเห็นเงินเข้าจริงแล้ว เช่น โอนรวมหลายออเดอร์ หรือจ่ายเงินสด`,
          [{ v: "", label: "ยกเลิก" }, { v: "ok", label: "ยืนยัน", cls: "primary" }], { placeholder: "หมายเหตุ เช่น โอนรวม 2 ออเดอร์ / เงินสด" });
        if (note == null) return;
        await post({ action: "admin_line_confirm", items: [{ id: o.id, method: "manual", ref: note || "เจ้าของยืนยันเอง" }] });
        toast("ยืนยันแล้ว");
        return renderOwner(el, ownerMonth);
      }
      if (act === "close") {
        const d = data;
        const ok = await ask(`ปิดยอด ${monthName(d.month)}?`, `ฐาน ${baht(d.base)} · ค่าคอม <b>${baht(d.commission)}</b>${d.pending ? `<br>⚠️ ยังมี ${d.pending} ออเดอร์รอตรวจ (${baht(d.pendingAmount)}) จะไม่ถูกนับ` : ""}`,
          [{ v: "", label: "ยังไม่ปิด" }, { v: "y", label: "ปิดยอด", cls: "primary" }]);
        if (!ok) return;
        await post({ action: "admin_line_close", month: d.month });
        toast("ปิดยอดแล้ว");
        return renderOwner(el, ownerMonth);
      }
      if (act === "reopen") {
        const ok = await ask("เปิดยอดใหม่?", "แอดมินจะแก้ออเดอร์ของเดือนนี้ได้อีก จนกว่าจะปิดยอดอีกครั้ง", [{ v: "", label: "ไม่" }, { v: "y", label: "เปิดยอดใหม่", cls: "danger-fill" }]);
        if (!ok) return;
        await post({ action: "admin_line_reopen", month: data.month });
        toast("เปิดยอดใหม่แล้ว");
        return renderOwner(el, ownerMonth);
      }
    } catch (err) { b.disabled = false; toast(err.message); }
  }

  window.LineComm = { renderCard, renderOwner, _parseDate: parseDate, _matchAll: (o, d, m) => { ownerMonth = m; return matchAll(o, d); } };

  const css = document.createElement("style");
  css.textContent = `
  .lc-status { padding: 9px 12px; border-radius: 12px; background: var(--bg); font-size: .92rem; }
  .lc-status.closed { background: #e6f5ec; color: #1d6b3f; }
  .lc-warn { padding: 9px 12px; border-radius: 12px; background: color-mix(in srgb, var(--danger) 12%, var(--surface)); color: var(--danger); font-size: .92rem; }
  .lc-big { display: grid; justify-items: center; padding: 14px 0 6px; }
  .lc-big span { color: var(--muted); }
  .lc-big b { font-size: 2.4rem; color: var(--primary); line-height: 1.2; }
  .lc-calc, .lc-tiers { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: .95rem; }
  .lc-calc td { padding: 6px 2px; border-top: 1px solid var(--border); }
  .lc-calc td:last-child, .lc-tiers td:last-child, .lc-tiers th:last-child { text-align: right; white-space: nowrap; }
  .lc-calc .lc-base td { font-weight: 700; }
  .lc-calc small { font-weight: 400; color: var(--muted); }
  .lc-tiers th { text-align: left; font-weight: 400; color: var(--muted); font-size: .85rem; padding: 6px 2px; }
  .lc-tiers td { padding: 5px 2px; border-top: 1px solid var(--border); }
  .lc-tiers tfoot td { font-weight: 700; border-top: 2px solid var(--border); }
  .lc-pend { margin: 10px 0 0; padding: 9px 12px; border-radius: 12px; background: #fff4cc; color: #5c4400; font-size: .92rem; }
  .lc-ok { margin: 10px 0 0; color: var(--ok); font-weight: 600; }
  .lc-step { margin-top: 16px; padding-top: 14px; border-top: 2px dashed var(--border); }
  .lc-step h3 { margin: 0 0 6px; font-size: 1.08rem; display: flex; align-items: center; gap: 8px; }
  .lc-count { background: var(--danger); color: #fff; border-radius: 999px; font-size: .8rem; padding: 1px 8px; }
  .lc-file { height: auto; min-height: 52px; padding: 12px 16px; display: flex; align-items: center; justify-content: center; }
  .lc-src { font-size: .88rem; color: var(--muted); margin: 10px 0 6px; }
  .lc-box { border: 2px solid var(--border); border-radius: 14px; padding: 10px 12px; margin-top: 10px; }
  .lc-box.ok { border-color: color-mix(in srgb, var(--ok) 50%, var(--border)); }
  .lc-box.bad { border-color: color-mix(in srgb, var(--danger) 45%, var(--border)); }
  .lc-box h4 { margin: 0 0 6px; font-size: .98rem; }
  .lc-box summary { cursor: pointer; font-size: .92rem; }
  .lc-list { list-style: none; margin: 0 0 8px; padding: 0; display: grid; gap: 4px; max-height: 340px; overflow-y: auto; }
  .lc-list li { display: flex; align-items: center; gap: 8px; padding: 6px 0; border-top: 1px solid var(--border); }
  .lc-o { flex: 1; display: grid; min-width: 0; }
  .lc-o .muted { font-size: .84rem; overflow-wrap: anywhere; }
  .lc-ref { font-size: .82rem; color: var(--ok); white-space: nowrap; }
  .lc-acts { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; justify-content: flex-end; }
  .lc-noslip { font-size: .8rem; }
  .lc-flags { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
  .lc-flags li { display: grid; gap: 2px; padding: 8px 10px; border-radius: 12px; background: var(--bg); }
  .lc-flags li span { font-size: .86rem; color: var(--muted); }
  .lc-ask-input { font: inherit; font-size: 1.05rem; width: 100%; padding: 10px 12px; border-radius: 12px; border: 2px solid var(--border); background: var(--surface); color: var(--text); margin-bottom: 4px; }
  `;
  document.head.appendChild(css);
})();
