// หน้า "ยอดขาย": ยอดขายรายเดือน (บาท) + แถบความคืบหน้าเทียบเป้า
// ยอดเดือนปัจจุบัน = ยอดรายวันที่แอดมินอัปจากไฟล์ออเดอร์ Shopee/TikTok (+ Line ที่กรอก)
// พอไฟล์สรุปของ Dashboard มาถึง Drive (หลังวันที่ 15 เดือนถัดไป) จะใช้ยอดของ Dashboard แทน และแสดงผลเทียบให้แอดมิน
(() => {
  "use strict";

  const CFG = window.APP_CONFIG;
  const API = (CFG.SHEET_API_URL || "").trim();
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const baht = (n) => "฿" + Math.round(Number(n) || 0).toLocaleString("th-TH");
  const TH_MONTH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const TH_MONTH_FULL = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
  const monthLabel = (m, full) => {
    const [y, mo] = m.split("-").map(Number);
    return `${(full ? TH_MONTH_FULL : TH_MONTH)[mo - 1]} ${full ? y + 543 : String(y + 543).slice(2)}`;
  };
  const ymOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

  let months = []; // [{month, gross, orders, channels, target}]

  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.remove("has-action");
    el.classList.add("show");
    clearTimeout(toast.t);
    toast.t = setTimeout(() => el.classList.remove("show"), 2800);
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

  // แสดงข้อมูลชุดล่าสุดที่เคยโหลดไว้ในเครื่องทันที แล้วค่อยดึงของใหม่จากชีตมาแทน
  const LS_CACHE = "sales_cache_v1";
  let loading = null;

  function apply(data) {
    months = data.months.map((m) => {
      const final = Number(m.gross) || 0;
      const daily = Number(m.dailyGross) || 0;
      return { ...m, final, finalOrders: m.orders, daily, gross: final > 0 ? final : daily, source: final > 0 ? "dashboard" : daily > 0 ? "daily" : "" };
    });
    applyDefaultTarget();
    const t = data.syncedAt ? new Date(data.syncedAt) : null;
    $("#salesSyncInfo").textContent = data.sync && data.sync.error
      ? "ดึงจาก Drive ไม่สำเร็จ: " + data.sync.error
      : t ? `ดึงจาก Drive ล่าสุด ${t.toLocaleString("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "";
    render();
  }

  function showCached() {
    try {
      const c = JSON.parse(localStorage.getItem(LS_CACHE));
      if (c && Array.isArray(c.months)) { apply(c); $("#salesNow").classList.add("stale"); return true; }
    } catch {}
    return false;
  }

  async function pull(showToast, force) {
    if (!API) { $("#salesNow").innerHTML = `<p class="hint">ยังไม่ได้ตั้งค่า Google Sheet</p>`; return; }
    if (loading && !force) return loading;
    const hadCache = !months.length && showCached();
    loading = (async () => {
      try {
        const res = await fetch(`${API}?action=sales_list${force ? "&force=1" : ""}`);
        const data = await res.json();
        if (!data.ok || !Array.isArray(data.months)) throw new Error();
        try { localStorage.setItem(LS_CACHE, JSON.stringify(data)); } catch {}
        apply(data);
        $("#salesNow").classList.remove("stale");
        if (showToast) toast("อัปเดตแล้ว");
      } catch {
        if (hadCache || months.length) { toast("โหลดยอดล่าสุดไม่สำเร็จ แสดงข้อมูลที่โหลดไว้ก่อนหน้า"); return; }
        $("#salesNow").innerHTML = `<p class="pack-warn">โหลดยอดขายไม่สำเร็จ ลองกดรีเฟรชอีกครั้ง</p>`;
        $("#salesList").innerHTML = "";
      } finally {
        loading = null;
      }
    })();
    return loading;
  }


  // เป้ากลางจาก config: ใช้กับเดือนที่ยังไม่ได้ตั้งเป้าเอง ตั้งแต่ SALES_TARGET_FROM เป็นต้นไป
  function applyDefaultTarget() {
    const tiers = [].concat(CFG.SALES_TARGET || []).map(Number).filter((n) => n > 0).sort((a, b) => a - b);
    const from = CFG.SALES_TARGET_FROM || "0000-00";
    if (!tiers.length) return;
    const thisMonth = ymOf(new Date());
    if (thisMonth >= from && !months.some((m) => m.month === thisMonth)) months.push({ month: thisMonth, gross: 0, orders: 0, channels: {}, target: 0 });
    for (const m of months) {
      if (m.target > 0 || m.month < from) continue;
      // เป้าปัจจุบัน = ขั้นแรกที่ยังไม่ถึง (ถึงทุกขั้นแล้ว = ขั้นสุดท้าย)
      m.target = tiers.find((t) => m.gross < t) || tiers[tiers.length - 1];
      m.passed = tiers.filter((t) => t < m.target);
      m.defaultTarget = true;
    }
    months.sort((a, b) => (a.month < b.month ? -1 : 1));
  }

  // เวลาอัปไฟล์ยอดรายวันล่าสุด เช่น "วันนี้ 18:05 น." / "เมื่อวาน 17:40 น." / "24 พ.ย. 18:02 น."
  function uploadedLabel(m) {
    if (!m.dailyAtIso) return m.dailyAt || "-";
    const d = new Date(m.dailyAtIso);
    if (isNaN(d)) return m.dailyAt || "-";
    const time = d.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" }) + " น.";
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const day = new Date(d); day.setHours(0, 0, 0, 0);
    const diff = Math.round((today - day) / 864e5);
    if (diff === 0) return "วันนี้ " + time;
    if (diff === 1) return "เมื่อวาน " + time;
    return d.toLocaleDateString("th-TH", { day: "numeric", month: "short" }) + " " + time;
  }

  // ---------------- แยกยอดงาน A5 / A3 ----------------
  // Dashboard: ใช้ค่าที่สรุปจากไฟล์ (finalSplit) · รายวัน: Shopee แยกตามช่องทาง, TikTok/Line ใช้ a3 ที่คำนวณจากรายการ
  function splitOf(m) {
    if (m.source === "dashboard" && m.finalSplit) {
      // ไฟล์สรุปที่ไม่มีรายการ TikTok: ยอด TikTok ที่ยังไม่แยกคือ A5 ทั้งหมด
      const sp = { ...m.finalSplit };
      const tk = Number((m.channels || {})["TikTok Shop"]) || 0;
      if (sp.other > 0 && tk > 0) { const mv = Math.min(sp.other, tk); sp.a5 += mv; sp.other -= mv; }
      return sp;
    }
    if (m.source !== "daily") return null;
    let a5 = 0, a3 = 0, other = 0;
    for (const [n, c] of Object.entries(m.dailyChannels || {})) {
      const g = Number(c.g) || 0;
      if (/A3$/.test(n)) a3 += g;
      else if (/A5$/.test(n)) a5 += g;
      else if (c.a3 != null) { a3 += Number(c.a3) || 0; a5 += g - (Number(c.a3) || 0); }
      else if (/^TikTok/i.test(n)) a5 += g; // TikTok ขายเฉพาะงาน A5
      else other += g;
    }
    return { a5, a3, other };
  }

  function splitBlock(sp, compact) {
    if (!sp) return "";
    const tot = sp.a5 + sp.a3 + (sp.other || 0);
    if (!(tot > 0) || !(sp.a5 + sp.a3 > 0)) return "";
    const pct = (v) => Math.round((v / tot) * 100);
    if (compact) return `<small class="sales-split-mini">A5 ${baht(sp.a5)} · A3 ${baht(sp.a3)}</small>`;
    return `
      <div class="sales-split">
        <div class="sales-split-bar" aria-hidden="true">
          <span class="a5" style="width:${(sp.a5 / tot) * 100}%"></span><span class="a3" style="width:${(sp.a3 / tot) * 100}%"></span>${sp.other > 0 ? `<span class="ot" style="width:${(sp.other / tot) * 100}%"></span>` : ""}
        </div>
        <div class="sales-split-legend">
          <span><i class="a5"></i>งาน A5 <b>${baht(sp.a5)}</b> <small>${pct(sp.a5)}%</small></span>
          <span><i class="a3"></i>งาน A3 <b>${baht(sp.a3)}</b> <small>${pct(sp.a3)}%</small></span>
          ${sp.other > 0.5 ? `<span><i class="ot"></i>ยังไม่แยก <b>${baht(sp.other)}</b></span>` : ""}
        </div>
      </div>`;
  }

  // ---------------- staff view ----------------
  function progressBar(gross, target, paceRatio, passed) {
    const pct = target > 0 ? (gross / target) * 100 : 0;
    const shown = Math.min(pct, 100);
    const pace = paceRatio != null ? Math.min(paceRatio * 100, 100) : null;
    return `
      <div class="sales-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}">
        <div class="sales-bar-fill ${pct >= 100 ? "done" : ""}" style="width:${shown}%"></div>
        ${(passed || []).map((t) => `<div class="sales-bar-tier" style="left:${(t / target) * 100}%"><span>${(t / 1000).toLocaleString("th-TH")}K</span></div>`).join("")}
        ${pace != null && pct < 100 ? `<div class="sales-bar-pace" style="left:${pace}%" title="ควรถึงวันนี้"></div>` : ""}
      </div>`;
  }

  function render() {
    const now = new Date();
    const thisMonth = ymOf(now);
    const cur = months.find((m) => m.month === thisMonth);
    const withSales = months.filter((m) => m.gross > 0);
    const latest = withSales[withSales.length - 1];
    const box = $("#salesNow");

    // การ์ดบน: เดือนนี้ (ถ้ามียอดหรือมีเป้า) ไม่งั้นแสดงเดือนล่าสุดที่มียอด
    const show = cur && (cur.gross > 0 || cur.target > 0) ? cur : latest;
    if (!show) {
      box.innerHTML = `<h2>ยอดขาย</h2><p class="hint">ยังไม่มีข้อมูลยอดขาย ระบบดึงจากไฟล์สรุปยอดขายใน Google Drive (โฟลเดอร์ sales-dashboard › data)</p>`;
    } else {
      const isCur = show.month === thisMonth;
      const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      const pace = isCur ? now.getDate() / daysInMonth : null;
      const pct = show.target > 0 ? Math.round((show.gross / show.target) * 100) : null;
      const left = show.target > 0 ? Math.max(show.target - show.gross, 0) : 0;
      box.innerHTML = `
        <div class="sales-now-head">
          <span class="sales-eyebrow">${isCur ? "เดือนนี้" : "เดือนล่าสุด"} · ${esc(monthLabel(show.month, true))}</span>
        </div>
        <div class="sales-big">${baht(show.gross)}</div>
        <p class="sales-src">${show.source === "dashboard" ? "✓ ยอดยืนยันจาก Dashboard" : show.source === "daily" ? `ยอดรายวัน · อัปไฟล์ล่าสุด ${esc(uploadedLabel(show))}` : ""}</p>
        ${splitBlock(splitOf(show))}
        ${show.target > 0 ? `
          ${show.passed && show.passed.length ? `<div class="sales-cheer">🎉 ทะลุเป้า ${baht(show.passed[show.passed.length - 1])} แล้ว! เป้าใหม่ ${baht(show.target)}</div>` : ""}
          ${progressBar(show.gross, show.target, pace, show.passed)}
          <div class="sales-meta">
            <span><b>${pct}%</b> ของเป้า ${baht(show.target)}</span>
            <span>${left > 0 ? `อีก ${baht(left)}` : "🎉 ถึงเป้าแล้ว"}</span>
          </div>
          ${isCur ? `<p class="hint">ขีดสีเขียวบนแถบ = ยอดที่ควรถึงภายในวันนี้ (วันที่ ${now.getDate()} จาก ${daysInMonth} วัน)</p>` : ""}`
        : `<p class="hint">ยังไม่ได้ตั้งเป้าของเดือนนี้</p>`}
        ${isCur && !(show.gross > 0) ? `<p class="hint">ยอดเดือนนี้จะขึ้นเมื่อแอดมินอัปไฟล์ออเดอร์หรือกรอกออเดอร์ Line</p>` : ""}`;
    }

    // รายการย้อนหลัง (ใหม่ → เก่า)
    const list = months.filter((m) => m.gross > 0).slice().reverse();
    const max = Math.max(1, ...list.map((m) => Math.max(m.gross, m.target || 0)));
    $("#salesList").innerHTML = list.length
      ? list.map((m) => {
          const pct = m.target > 0 ? Math.round((m.gross / m.target) * 100) : null;
          return `
          <div class="sales-row">
            <span class="sales-month">${esc(monthLabel(m.month))}${m.source === "daily" ? `<small>รายวัน</small>` : ""}</span>
            <div class="sales-track">
              <div class="sales-fill ${pct != null && pct >= 100 ? "done" : ""}" style="width:${(m.gross / max) * 100}%"></div>
              ${m.target > 0 ? `<div class="sales-target-mark" style="left:${(m.target / max) * 100}%" title="เป้า ${baht(m.target)}"></div>` : ""}
            </div>
            <span class="sales-val">${baht(m.gross)}${splitBlock(splitOf(m), true)}${pct != null ? `<small class="${pct >= 100 || (m.passed && m.passed.length) ? "ok" : ""}">${pct >= 100 ? "✓ ถึงเป้า" : m.passed && m.passed.length ? `✓ ทะลุ ${Math.round(m.passed[m.passed.length - 1] / 1000)}K · ${pct}% ของ ${Math.round(m.target / 1000)}K` : pct + "% ของเป้า"}</small>` : ""}</span>
          </div>`;
        }).join("")
      : `<p class="hint">ยังไม่มีข้อมูล</p>`;

    renderTargetMonths();
    renderCompare();
  }

  function currentName() {
    if (window.AUTH && window.AUTH.name()) return window.AUTH.name();
    for (const k of ["pack_employee_v1", "meter_employee_v1"]) {
      try { const v = JSON.parse(localStorage.getItem(k)); if (v) return v; } catch {}
    }
    return "";
  }

  // ---------------- admin: target ----------------
  function renderTargetMonths() {
    const sel = $("#salesTargetMonth");
    const keep = sel.value;
    const now = new Date();
    const opts = new Set();
    for (let i = -1; i <= 2; i++) opts.add(ymOf(new Date(now.getFullYear(), now.getMonth() + i, 1)));
    months.forEach((m) => opts.add(m.month));
    const list = [...opts].sort().reverse();
    sel.innerHTML = list.map((m) => `<option value="${m}">${esc(monthLabel(m, true))}</option>`).join("");
    sel.value = keep && list.includes(keep) ? keep : ymOf(now);
    fillTarget();
  }

  function fillTarget() {
    const m = months.find((x) => x.month === $("#salesTargetMonth").value);
    $("#salesTargetValue").value = m && m.target && !m.defaultTarget ? String(m.target) : "";
    const tiers = [].concat(CFG.SALES_TARGET || []);
    $("#salesTargetValue").placeholder = tiers.length ? `ค่าปกติ ${tiers.map((t) => Number(t).toLocaleString("th-TH")).join(" → ")}` : "เช่น 250000";
  }

  async function saveTarget(e) {
    e.preventDefault();
    const month = $("#salesTargetMonth").value;
    const target = Number(String($("#salesTargetValue").value).replace(/[,\s฿]/g, ""));
    if (!(target >= 0)) { toast("ใส่เป้าเป็นตัวเลข"); return; }
    const btn = e.submitter || $("#salesTargetForm button");
    btn.disabled = true;
    try {
      await post({ action: "sales_target", month, target, by: currentName() });
      toast(`ตั้งเป้า ${monthLabel(month, true)} = ${baht(target)}`);
      await pull();
    } catch (err) {
      toast("บันทึกไม่สำเร็จ: " + err.message);
    } finally {
      btn.disabled = false;
    }
  }

  const EST_KEY = "ยอดประมาณทั้งเดือน";

  // ---------------- admin: เทียบยอดรายวันกับ Dashboard ----------------
  function renderCompare() {
    const box = $("#salesCompare");
    const now = new Date();
    const rows = months.filter((m) => m.daily > 0 || m.final > 0).slice().reverse();
    const due = (m) => { const [y, mo] = m.month.split("-").map(Number); return now >= new Date(y, mo, 16); }; // วันที่ 16 ของเดือนถัดไป
    const items = rows.filter((m) => m.daily > 0 && (m.final > 0 || due(m)));
    if (!items.length) { box.innerHTML = `<p class="hint">ยังไม่มีเดือนที่ต้องเทียบ</p>`; return; }
    box.innerHTML = items.map((m) => {
      if (!(m.final > 0)) return `<div class="sales-cmp warn"><b>${esc(monthLabel(m.month, true))}</b> ถึงกำหนดเทียบแล้ว แต่ยังไม่มีไฟล์ของ Dashboard ใน Drive (ยอดรายวัน ${baht(m.daily)})</div>`;
      const names = [...new Set([...Object.keys(m.channels || {}), ...Object.keys(m.dailyChannels || {})])];
      // เทียบเฉพาะช่องทางที่มียอดรายวัน (Line มาจากออเดอร์ที่แอดมินกรอก)
      const cmpNames = names.filter((n) => m.dailyChannels[n]);
      // ยอดประมาณทั้งเดือน (ไม่แยกช่องทาง) เทียบกับยอดรวมทั้งหมดของ Dashboard
      const totalOnly = Object.keys(m.dailyChannels || {}).length === 1 && m.dailyChannels[EST_KEY];
      const finalCmp = totalOnly ? m.final : cmpNames.reduce((a, n) => a + (Number(m.channels[n]) || 0), 0);
      const diff = m.daily - finalCmp;
      const pct = finalCmp ? (diff / finalCmp) * 100 : 0;
      const ok = Math.abs(diff) < 1;
      return `<div class="sales-cmp ${ok ? "ok" : "warn"}">
        <div class="row-between"><b>${esc(monthLabel(m.month, true))}</b><span>${ok ? "✓ ตรงกัน" : `ต่าง ${diff > 0 ? "+" : ""}${baht(diff).replace("฿-", "-฿")} (${pct > 0 ? "+" : ""}${pct.toFixed(1)}%)`}</span></div>
        <div class="table-wrap"><table class="sum-table">
          <thead><tr><th>ช่องทาง</th><th>รายวัน</th><th>Dashboard</th><th>ต่าง</th></tr></thead>
          <tbody>${(totalOnly ? [] : names).map((n) => {
            const f = Number(m.channels[n]) || 0;
            if (!m.dailyChannels[n]) return `<tr class="muted"><td>${esc(n)}</td><td>ไม่ได้อัปรายวัน</td><td>${baht(f)}</td><td>ไม่นับ</td></tr>`;
            const d = m.dailyChannels[n].g || 0;
            return `<tr><td>${esc(n)}</td><td>${baht(d)}</td><td>${baht(f)}</td><td>${Math.abs(d - f) < 1 ? "–" : (d - f > 0 ? "+" : "") + Math.round(d - f).toLocaleString("th-TH")}</td></tr>`;
          }).join("")}
          <tr><td><b>รวมที่เทียบ</b></td><td><b>${baht(m.daily)}</b></td><td><b>${baht(finalCmp)}</b></td><td><b>${ok ? "–" : (diff > 0 ? "+" : "") + Math.round(diff).toLocaleString("th-TH")}</b></td></tr></tbody>
        </table></div>
        <p class="hint">ตอนนี้แอปแสดงยอดของ Dashboard สำหรับเดือนนี้</p>
      </div>`;
    }).join("");
  }

  // ---------------- admin: อัปยอดรายวัน ----------------
  const XLSX_URL = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
  let daily = null; // { months: { 'YYYY-MM': { channel: {g,o} } }, notes: [] }

  function loadScript(src) {
    return new Promise((ok, fail) => {
      if ([...document.scripts].some((x) => x.src === src)) return ok();
      const el = document.createElement("script");
      el.src = src;
      el.onload = ok;
      el.onerror = () => fail(new Error("โหลดตัวอ่าน Excel ไม่สำเร็จ เช็คอินเทอร์เน็ต"));
      document.head.appendChild(el);
    });
  }

  async function readDailyFiles(files) {
    const prev = $("#dailyPreview");
    prev.innerHTML = `<p class="hint">กำลังอ่านไฟล์…</p>`;
    const merged = {};
    const notes = [];
    const late = []; // ไฟล์ที่ไม่ได้เริ่มวันที่ 1 ของเดือน
    const thisMonth = ymOf(new Date());
    for (const f of files) {
      try {
        let rows;
        if (/\.xlsx$/i.test(f.name)) {
          await loadScript(XLSX_URL);
          const wb = window.XLSX.read(await f.arrayBuffer(), { type: "array" });
          rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: "" });
        } else {
          rows = window.DailyParse.parseCsv(await f.text());
        }
        const r = window.DailyParse.parseRows(rows);
        if (r.error) { notes.push(`⚠️ ${f.name}: ${r.error}`); continue; }
        for (const [month, day] of Object.entries(r.firstDay || {})) {
          if (day > 1 && (month === thisMonth || r.months[month])) late.push({ platform: r.platform, file: f.name, month, day });
        }
        for (const [month, chans] of Object.entries(r.months)) {
          merged[month] = merged[month] || {};
          for (const [name, v] of Object.entries(chans)) merged[month][name] = v;
        }
        notes.push(`${r.platform}: ${r.orders} ออเดอร์ (ไม่นับยกเลิก ${r.skipped.cancelled}${r.skipped.unpaid ? `, ยังไม่ชำระ ${r.skipped.unpaid}` : ""})`);
      } catch (err) {
        notes.push(`⚠️ ${f.name}: อ่านไม่ได้ (${err.message || err})`);
      }
    }
    daily = { months: merged, notes, late };
    renderDaily();
  }

  function renderDaily() {
    const prev = $("#dailyPreview");
    const mons = { ...((daily && daily.months) || {}) };
    const keys = Object.keys(mons).sort();
    const late = (daily && daily.late) || [];
    $("#dailySend").disabled = !keys.length || late.length > 0;
    if (!keys.length) { prev.innerHTML = daily ? daily.notes.map((n) => `<p class="hint">${esc(n)}</p>`).join("") : ""; return; }
    prev.innerHTML = `
      ${daily ? `<p class="hint">${daily.notes.map(esc).join(" · ")}</p>` : ""}
      ${late.length ? `<div class="pack-warn daily-late">⚠️ <b>ไฟล์ไม่ได้เริ่มวันที่ 1 ของเดือน</b>
        <ul>${late.map((l) => `<li>${esc(l.platform)}: ออเดอร์แรกในไฟล์คือวันที่ ${l.day} ${esc(monthLabel(l.month, true))}</li>`).join("")}</ul>
        ยอดที่อัปจะแทนที่ยอดทั้งเดือนของช่องทางนั้น ถ้าส่งไฟล์นี้ ยอดวันที่ 1–${late[0].day - 1} จะหายไป ควร export ใหม่ตั้งแต่วันที่ 1
        <label class="daily-late-ok"><input type="checkbox" id="dailyLateOk" /> ไม่มีออเดอร์ก่อนหน้านี้จริง ส่งได้</label></div>` : ""}
      ${keys.map((k) => {
        const chans = mons[k];
        const old = (months.find((m) => m.month === k) || {}).dailyChannels || {};
        const all = { ...old, ...chans };
        const total = Object.values(all).reduce((a, c) => a + (c.g || 0), 0);
        return `<div class="table-wrap"><table class="sum-table">
          <thead><tr><th>${esc(monthLabel(k, true))}</th><th>ยอด</th><th>ออเดอร์</th></tr></thead>
          <tbody>${Object.entries(all).map(([n, c]) => `<tr><td>${esc(n)}${chans[n] ? "" : ` <span class="muted">(ค่าเดิม)</span>`}</td><td>${baht(c.g)}</td><td>${c.o || "–"}</td></tr>`).join("")}
          <tr><td><b>รวมทั้งเดือน</b></td><td><b>${baht(total)}</b></td><td></td></tr></tbody>
        </table></div>`;
      }).join("")}`;
    $("#dailySend").onclick = () => sendDaily(mons);
    const ok = $("#dailyLateOk");
    if (ok) ok.onchange = () => { $("#dailySend").disabled = !ok.checked; };
  }

  async function sendDaily(mons) {
    const btn = $("#dailySend");
    btn.disabled = true;
    btn.textContent = "กำลังส่ง…";
    try {
      await post({ action: "sales_daily", by: currentName(), months: Object.entries(mons).map(([month, channels]) => ({ month, channels })) });
      toast("✅ อัปยอดวันนี้แล้ว");
      daily = null;
      $("#dailyFile").value = "";
      $("#dailyPreview").innerHTML = `<p class="hint">✅ อัปยอดเรียบร้อย</p>`;
      await pull();
    } catch (err) {
      toast("ส่งไม่สำเร็จ: " + err.message);
      btn.disabled = false;
    } finally {
      btn.textContent = "ส่งยอดวันนี้";
    }
  }

  // ---------------- init ----------------
  $("#dailyFile").addEventListener("change", (e) => { if (e.target.files.length) readDailyFiles([...e.target.files]); });

  // หน้าเว็บ (index.html) อาจยังเป็นเวอร์ชันเก่าที่เบราว์เซอร์จำไว้ ถ้าไม่มีปุ่มก็ข้ามไป ไม่ให้ทั้งหน้าค้าง
  let dash = $("#salesDashLink");
  if (!dash && CFG.SALES_DASHBOARD_URL) {
    // หน้าเว็บที่เครื่องจำไว้ยังไม่มีปุ่ม → สร้างปุ่มเองต่อจากการ์ดยอดขายแต่ละเดือน
    dash = document.createElement("a");
    dash.id = "salesDashLink";
    dash.className = "card sales-dash-link";
    dash.innerHTML = `<span class="sales-dash-ico" aria-hidden="true">📊</span>
      <span class="sales-dash-text"><b>เปิดแดชบอร์ดเวอร์ชั่นเต็ม</b><small>กราฟ ยอดรายวัน สินค้าขายดี ออเดอร์ ยกเลิก/คืนเงิน ภูมิภาค</small></span>
      <span class="sales-dash-go" aria-hidden="true">↗</span>`;
    // สไตล์สำรอง เผื่อไฟล์ styles.css ในเครื่องยังเป็นตัวเก่า
    if (!document.getElementById("salesDashCss")) {
      const st = document.createElement("style");
      st.id = "salesDashCss";
      st.textContent = `.sales-dash-link{display:flex;align-items:center;gap:14px;text-decoration:none;color:var(--text);border:2px solid var(--primary)}
        .sales-dash-ico{font-size:1.8rem;line-height:1}.sales-dash-text{display:flex;flex-direction:column;gap:2px;flex:1;min-width:0}
        .sales-dash-text b{color:var(--primary);font-size:1.02rem}.sales-dash-text small{color:var(--muted);font-size:.8rem}
        .sales-dash-go{font-size:1.3rem;color:var(--primary);font-weight:700}`;
      document.head.appendChild(st);
    }
    const listCard = $("#salesList") && $("#salesList").closest(".card");
    if (listCard) listCard.after(dash); else dash = null;
  }
  if (dash && CFG.SALES_DASHBOARD_URL) { dash.href = CFG.SALES_DASHBOARD_URL; dash.hidden = false; }
  $("#salesRefresh").addEventListener("click", () => pull(true));
  $("#salesSyncNow").addEventListener("click", async (e) => {
    e.target.disabled = true;
    e.target.textContent = "กำลังดึง…";
    await pull(true, true);
    e.target.disabled = false;
    e.target.textContent = "⟳ ดึงจาก Drive ตอนนี้";
  });
  $("#salesTargetMonth").addEventListener("change", fillTarget);
  $("#salesTargetForm").addEventListener("submit", saveTarget);
  renderTargetMonths();
  window.addEventListener("viewchange", (e) => {
    if (e.detail === "sales") pull();
  });
  // ออเดอร์ Line เปลี่ยน → ดึงยอดใหม่
  window.addEventListener("salesdirty", async () => { try { if (loading) await loading; } catch {} pull(); });
  window.SalesMonthLabel = monthLabel;
  // โหลดล่วงหน้าตั้งแต่เปิดแอป เปิดแท็บยอดขายแล้วจะขึ้นทันที
  showCached();
  setTimeout(() => pull(), 1500);
})();
