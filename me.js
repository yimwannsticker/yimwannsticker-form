// หน้า "ของฉัน" (แตะชื่อมุมขวาบน): สรุปงานของฉันรายเดือน + ออกจากระบบ
// เจ้าของร้าน: จัดการผู้ใช้ · เครื่องที่ล็อคอิน (บังคับออก) · บันทึกการใช้งาน
(() => {
  "use strict";
  if (window.__meLoaded) return;
  window.__meLoaded = true;

  const A = window.AUTH;
  const API = ((window.APP_CONFIG || {}).SHEET_API_URL || "").trim();
  if (!A || !API) return;
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad = (n) => String(n).padStart(2, "0");
  const ym = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const num = (n) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString("th-TH", { maximumFractionDigits: 2 });
  const baht = (n) => "฿" + num(n);
  const monthName = (m) => { const [y, mo] = m.split("-").map(Number); return new Date(y, mo - 1, 1).toLocaleDateString("th-TH", { month: "long", year: "numeric" }); };
  const when = (iso) => (iso ? new Date(iso).toLocaleString("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "–");
  const STAFF = ["staff1", "staff2", "staff3"];

  let month = ym(new Date());
  let ownerTab = "users";
  let admin = null;          // {users, sessions}
  let editingUser = null;    // row | "new"
  let logFilter = { who: "", q: "" };

  function toast(msg) {
    const el = $("#toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.remove("has-action");
    el.classList.add("show");
    clearTimeout(toast.t);
    toast.t = setTimeout(() => el.classList.remove("show"), 2800);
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
  function ask(title, html, buttons) {
    return new Promise((resolve) => {
      const d = document.createElement("dialog");
      d.className = "me-ask";
      d.innerHTML = `<div class="dialog-body"><h2>${esc(title)}</h2>${html ? `<p>${html}</p>` : ""}
        <div class="me-ask-btns">${buttons.map((b) => `<button type="button" class="btn ${b.cls || "ghost"}" data-v="${esc(b.v)}">${esc(b.label)}</button>`).join("")}</div></div>`;
      document.body.appendChild(d);
      const done = (v) => { d.close(); d.remove(); resolve(v); };
      d.addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (b) done(b.dataset.v); });
      d.addEventListener("cancel", (e) => { e.preventDefault(); done(""); });
      d.showModal ? d.showModal() : d.setAttribute("open", "");
    });
  }

  // ---------------- หน้าจอ ----------------
  const view = document.createElement("main");
  view.id = "view-me";
  view.className = "view me-view";
  view.hidden = true;
  const anchor = $("#view-pack") || $("#view-sales") || $("main");
  anchor.parentNode.insertBefore(view, anchor.nextSibling);

  function open() {
    $$(".tab").forEach((x) => x.classList.remove("active"));
    ["#view-record", "#bottombar", "#view-history", "#view-pack", "#view-sales", "#view-waste"].forEach((s) => { if ($(s)) $(s).hidden = true; });
    view.hidden = false;
    window.dispatchEvent(new CustomEvent("viewchange", { detail: "me" }));
    window.scrollTo({ top: 0 });
    render();
  }
  window.MeView = { open };
  window.addEventListener("viewchange", (e) => { if (e.detail !== "me") view.hidden = true; });
  window.addEventListener("authchange", () => { admin = null; editingUser = null; if (!A.token) view.hidden = true; else if (!view.hidden) render(); });

  function render() {
    const u = A.user || {};
    const months = [0, 1, 2, 3, 4, 5].map((i) => { const d = new Date(); return ym(new Date(d.getFullYear(), d.getMonth() - i, 1)); });
    view.innerHTML = `
      <section class="card me-profile">
        <div class="me-avatar" aria-hidden="true">👤</div>
        <div class="me-id">
          <h2>${esc(u.name || "")}</h2>
          <p class="muted">${esc(u.email || "")}</p>
          <div class="me-badges">${u.owner ? `<span class="me-badge own">⭐ เจ้าของร้าน</span>` : ""}${u.staff ? `<span class="me-badge">งานเสีย: พนักงาน ${u.staff.slice(-1)}</span>` : ""}</div>
        </div>
        <button type="button" class="btn small danger" data-act="logout">ออกจากระบบ</button>
      </section>
      <section class="card">
        <div class="row-between me-head">
          <h2>ของฉัน</h2>
          <select id="meMonth" aria-label="เดือน">${months.map((m) => `<option value="${m}"${m === month ? " selected" : ""}>${monthName(m)}</option>`).join("")}</select>
        </div>
        <div id="meStats"><p class="hint">กำลังโหลด…</p></div>
      </section>
      ${u.lineComm ? `<section class="card"><h2>💰 ค่าคอม Line</h2><div id="meComm"><p class="hint">กำลังโหลด…</p></div>
        <p class="hint">นับเฉพาะออเดอร์ที่เจ้าของร้านตรวจยอดโอนกับธนาคารแล้ว · ไม่รวมค่าส่งและ VAT · หักยอดคืนเงิน</p></section>` : ""}
      ${u.owner ? `<section class="card me-owner">
        <h2>⭐ สำหรับเจ้าของร้าน</h2>
        <div class="me-seg" role="tablist">
          <button type="button" data-tab="users" class="${ownerTab === "users" ? "on" : ""}">👥 ผู้ใช้</button>
          <button type="button" data-tab="sessions" class="${ownerTab === "sessions" ? "on" : ""}">📱 เครื่องที่ล็อคอิน</button>
          <button type="button" data-tab="log" class="${ownerTab === "log" ? "on" : ""}">📜 บันทึกการใช้งาน</button>
          <button type="button" data-tab="comm" class="${ownerTab === "comm" ? "on" : ""}">💰 คอม Line</button>
        </div>
        <div id="meOwner"><p class="hint">กำลังโหลด…</p></div>
      </section>` : ""}`;
    loadStats();
    loadComm();
    if (u.owner) renderOwner();
  }

  async function loadStats() {
    const m = month;
    let d;
    try { d = await get({ action: "me_stats", month: m }); }
    catch (err) { if (m === month && $("#meStats")) $("#meStats").innerHTML = `<p class="pack-warn">${esc(err.message)}</p>`; return; }
    if (m !== month || !$("#meStats")) return;
    const fieldChips = Object.entries(d.printedFields || {}).sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `<span class="me-chip">${esc(k)} <b>${num(v)}</b></span>`).join("");
    const rate = d.wasteRate == null ? "" : `<small class="${d.wasteRate > 5 ? "me-bad" : ""}">${num(d.wasteRate)}% ของที่พิมพ์</small>`;
    $("#meStats").innerHTML = `
      <div class="me-tiles">
        <div class="me-tile"><span class="me-ico">🖨️</span><b>${num(d.printed)}</b><span>แผ่นที่พิมพ์</span><small>${d.printDays} วัน</small></div>
        <div class="me-tile"><span class="me-ico">📦</span><b>${num(d.packed)}</b><span>กล่องที่แพ็ค</span><small>${num(d.packedSheets)} แผ่น</small></div>
        <div class="me-tile"><span class="me-ico">🗑️</span><b>${d.user.staff ? num(d.wasteMine) : "–"}</b><span>งานเสียของฉัน (แผ่น A3)</span>${d.user.staff ? rate : `<small>ยังไม่มีรหัสงานเสีย</small>`}</div>
        <div class="me-tile"><span class="me-ico">💬</span><b>${num(d.line.orders)}</b><span>ออเดอร์ Line ที่กรอก</span><small>${baht(d.line.amount)}</small></div>
      </div>
      ${fieldChips ? `<div class="me-chips">${fieldChips}</div>` : ""}
      ${d.wasteMachineRecorded ? `<p class="hint">บันทึกงานเสียของเครื่องให้ ${num(d.wasteMachineRecorded)} แผ่น</p>` : ""}`;
  }

  function loadComm() {
    if ($("#meComm") && window.LineComm) window.LineComm.renderCard($("#meComm"), month);
  }

  // ---------------- เจ้าของร้าน ----------------
  async function renderOwner(force) {
    const box = $("#meOwner");
    if (!box) return;
    if (ownerTab === "log") return renderLog();
    if (ownerTab === "comm") {
      box.onclick = null;
      if (window.LineComm) window.LineComm.renderOwner(box, month);
      else box.innerHTML = `<p class="hint">กำลังโหลด…</p>`;
      return;
    }
    box.onclick = null;
    if (!admin || force) {
      box.innerHTML = `<p class="hint">กำลังโหลด…</p>`;
      try { admin = await get({ action: "admin_list" }); }
      catch (err) { if ($("#meOwner")) $("#meOwner").innerHTML = `<p class="pack-warn">${esc(err.message)}</p>`; return; }
      if (!$("#meOwner")) return;
    }
    if (ownerTab === "users") renderUsers();
    else renderSessions();
  }

  function renderUsers() {
    const box = $("#meOwner");
    const form = editingUser ? userForm(editingUser === "new" ? { row: 0, email: "", name: "", staff: "", active: true, owner: false, note: "" } : admin.users.find((u) => u.row === editingUser)) : "";
    box.innerHTML = `
      ${form}
      <ul class="me-list">${admin.users.map((u) => `
        <li class="${u.active ? "" : "off"}">
          <button type="button" class="me-row" data-user="${u.row}">
            <span class="me-main"><b>${esc(u.name || "(ไม่มีชื่อ)")}</b><span class="muted">${esc(u.email || "ยังไม่ใส่อีเมล")}</span></span>
            <span class="me-tags">${u.owner ? `<span class="me-badge own">เจ้าของ</span>` : ""}${u.lineComm ? `<span class="me-badge">คอม Line</span>` : ""}${u.staff ? `<span class="me-badge">${esc(u.staff)}</span>` : ""}${u.active ? "" : `<span class="me-badge off">ปิดสิทธิ์</span>`}</span>
          </button>
        </li>`).join("")}</ul>
      ${editingUser ? "" : `<button type="button" class="btn ghost full" data-act="newuser">➕ เพิ่มคน</button>`}
      <p class="hint">แก้แล้วมีผลภายใน 1 นาที · ปิดสิทธิ์ = เข้าแอพไม่ได้ทันที (ข้อมูลเก่ายังอยู่)</p>`;
  }

  function userForm(u) {
    if (!u) return "";
    const taken = Object.fromEntries(admin.users.filter((x) => x.row !== u.row && x.staff && x.email).map((x) => [x.staff, x.name]));
    return `<form class="me-form" id="meUserForm" autocomplete="off">
      <h3>${u.row ? "แก้ผู้ใช้" : "เพิ่มคน"}</h3>
      <label><span>ชื่อ (ใช้ในทุกบันทึก)</span><input name="name" value="${esc(u.name)}" required /></label>
      <label><span>อีเมล</span><input name="email" type="email" inputmode="email" autocapitalize="off" value="${esc(u.email)}" required /></label>
      <label><span>รหัสงานเสีย</span><select name="staff">
        <option value="">— ไม่มี —</option>
        ${STAFF.map((s) => `<option value="${s}"${u.staff === s ? " selected" : ""}${taken[s] ? " disabled" : ""}>พนักงาน ${s.slice(-1)} (${s})${taken[s] ? " · " + esc(taken[s]) : ""}</option>`).join("")}
      </select></label>
      <label class="me-check"><input type="checkbox" name="active"${u.active ? " checked" : ""} /> <span>ใช้งานได้ (เข้าแอพได้)</span></label>
      <label class="me-check"><input type="checkbox" name="owner"${u.owner ? " checked" : ""} /> <span>⭐ เจ้าของร้าน (แก้/ลบของทุกคน, จัดการผู้ใช้)</span></label>
      <label class="me-check"><input type="checkbox" name="lineComm"${u.lineComm ? " checked" : ""} /> <span>💰 ได้ค่าคอม Line (แอดมิน)</span></label>
      <label><span>หมายเหตุ</span><input name="note" value="${esc(u.note)}" /></label>
      <input type="hidden" name="row" value="${u.row || ""}" />
      <div class="me-form-btns">
        <button type="button" class="btn ghost" data-act="canceluser">ยกเลิก</button>
        <button type="submit" class="btn primary">บันทึก</button>
      </div>
    </form>`;
  }

  function renderSessions() {
    const box = $("#meOwner");
    const myEmail = (A.user && A.user.email) || "";
    box.innerHTML = admin.sessions.length ? `<ul class="me-list">${admin.sessions.map((s) => `
      <li><div class="me-row static">
        <span class="me-main"><b>${esc(s.name)}</b><span class="muted">${esc(s.device || "อุปกรณ์ไม่ทราบ")} · ล็อคอิน ${esc(when(s.at))}</span><span class="muted">ใช้ล่าสุด ${esc(when(s.seen))}</span></span>
        ${s.email === myEmail ? `<span class="me-badge">เครื่องของฉัน?</span>` : ""}
        <button type="button" class="btn small danger" data-kick="${esc(s.sid)}" data-name="${esc(s.name)}">บังคับออก</button>
      </div></li>`).join("")}</ul>
      <p class="hint">บังคับออก = เครื่องนั้นต้องล็อคอินใหม่ (มีผลภายใน 5 นาที)</p>`
      : `<p class="hint">ยังไม่มีเครื่องที่ล็อคอิน</p>`;
  }

  async function renderLog() {
    const box = $("#meOwner");
    const names = admin ? admin.users.map((u) => u.name).filter(Boolean) : [];
    if (!admin) { try { admin = await get({ action: "admin_list" }); } catch {} }
    const allNames = admin ? admin.users.map((u) => u.name).filter(Boolean) : names;
    box.innerHTML = `
      <div class="me-logbar">
        <select id="meLogWho" aria-label="คน"><option value="">ทุกคน</option>${allNames.map((n) => `<option${n === logFilter.who ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>
        <input id="meLogQ" placeholder="ค้นหา เช่น ลบ, เลขพัสดุ" value="${esc(logFilter.q)}" />
      </div>
      <div id="meLogList"><p class="hint">กำลังโหลด…</p></div>`;
    loadLog();
  }
  async function loadLog() {
    const key = JSON.stringify(logFilter);
    let d;
    try { d = await get({ action: "admin_log", who: logFilter.who, q: logFilter.q }); }
    catch (err) { if ($("#meLogList")) $("#meLogList").innerHTML = `<p class="pack-warn">${esc(err.message)}</p>`; return; }
    if (key !== JSON.stringify(logFilter) || !$("#meLogList")) return;
    const pretty = (s) => { try { return JSON.stringify(JSON.parse(s), null, 1); } catch { return s; } };
    $("#meLogList").innerHTML = d.items.length ? `<ul class="me-log">${d.items.map((it) => `
      <li><details>
        <summary><span class="me-log-time">${esc(when(it.at))}</span><b>${esc(it.name)}</b> ${esc(it.action)}<span class="muted me-log-detail">${esc(it.detail)}</span></summary>
        ${it.before ? `<div class="me-log-box"><span>ข้อมูลเดิม</span><pre>${esc(pretty(it.before))}</pre></div>` : ""}
        ${it.after ? `<div class="me-log-box"><span>ข้อมูลใหม่</span><pre>${esc(pretty(it.after))}</pre></div>` : ""}
        ${!it.before && !it.after ? `<p class="hint">ไม่มีรายละเอียดเพิ่ม</p>` : ""}
      </details></li>`).join("")}</ul><p class="hint">แสดงล่าสุด ${d.items.length} รายการ · ดูทั้งหมดได้ในแท็บ "บันทึกการใช้งาน" ของชีต</p>`
      : `<p class="hint">ไม่พบรายการ</p>`;
  }

  // ---------------- เหตุการณ์ ----------------
  view.addEventListener("change", (e) => {
    if (e.target.id === "meMonth") {
      month = e.target.value; $("#meStats").innerHTML = `<p class="hint">กำลังโหลด…</p>`; loadStats(); loadComm();
      if (ownerTab === "comm") renderOwner();
    }
    if (e.target.id === "meLogWho") { logFilter.who = e.target.value; loadLog(); }
  });
  view.addEventListener("input", (e) => {
    if (e.target.id !== "meLogQ") return;
    clearTimeout(loadLog.t);
    loadLog.t = setTimeout(() => { logFilter.q = e.target.value.trim(); loadLog(); }, 400);
  });
  view.addEventListener("submit", async (e) => {
    if (e.target.id !== "meUserForm") return;
    e.preventDefault();
    const f = e.target;
    const u = { row: Number(f.row.value) || 0, email: f.email.value.trim(), name: f.name.value.trim(), staff: f.staff.value,
      active: f.active.checked, owner: f.owner.checked, lineComm: f.lineComm.checked, note: f.note.value.trim() };
    const btn = $("button[type=submit]", f);
    btn.disabled = true; btn.textContent = "กำลังบันทึก…";
    try {
      await post({ action: "admin_user_save", u });
      toast("บันทึกแล้ว");
      editingUser = null;
      renderOwner(true);
    } catch (err) {
      btn.disabled = false; btn.textContent = "บันทึก";
      toast(err.message);
    }
  });
  view.addEventListener("click", async (e) => {
    const t = e.target.closest("[data-tab],[data-act],[data-user],[data-kick]");
    if (!t) return;
    if (t.dataset.tab) {
      ownerTab = t.dataset.tab; editingUser = null;
      $$(".me-seg button", view).forEach((b) => b.classList.toggle("on", b === t));
      return renderOwner();
    }
    if (t.dataset.user) { editingUser = Number(t.dataset.user); renderUsers(); $("#meUserForm").scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    if (t.dataset.kick) {
      const ok = await ask("บังคับออกจากระบบ?", `เครื่องของ <b>${esc(t.dataset.name)}</b> จะต้องล็อคอินใหม่`, [{ v: "", label: "ไม่" }, { v: "y", label: "บังคับออก", cls: "danger-fill" }]);
      if (!ok) return;
      t.disabled = true;
      try { await post({ action: "admin_kick", sid: t.dataset.kick }); toast("บังคับออกแล้ว"); renderOwner(true); }
      catch (err) { t.disabled = false; toast(err.message); }
      return;
    }
    const act = t.dataset.act;
    if (act === "newuser") { editingUser = "new"; renderUsers(); $("#meUserForm input[name=name]").focus(); }
    if (act === "canceluser") { editingUser = null; renderUsers(); }
    if (act === "logout") {
      const ok = await ask("ออกจากระบบ?", "ครั้งหน้าต้องใส่อีเมลและรหัสใหม่", [{ v: "", label: "ไม่" }, { v: "y", label: "ออกจากระบบ", cls: "danger-fill" }]);
      if (!ok) return;
      const tok = A.token;
      A.clear();
      try { await A.rawFetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "auth_logout", token: tok }) }); } catch {}
    }
  });

  // ค่าคอม Line (linecomm.js)
  if (!window.LineComm) {
    const sc = document.createElement("script");
    sc.src = "linecomm.js?t=" + Date.now();
    sc.onload = () => { if (!view.hidden) { loadComm(); if (ownerTab === "comm") renderOwner(); } };
    document.body.appendChild(sc);
  }

  // ---------------- สไตล์ ----------------
  const css = `
  .me-view { max-width: 720px; margin: 0 auto; padding: 14px 16px 40px; display: grid; gap: 14px; }
  .me-profile { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 14px; }
  .me-avatar { width: 56px; height: 56px; border-radius: 50%; background: var(--bg); display: grid; place-items: center; font-size: 1.8rem; }
  .me-id h2 { margin: 0; font-size: 1.35rem; }
  .me-id p { margin: 2px 0 6px; overflow-wrap: anywhere; font-size: .92rem; }
  .me-badges, .me-tags { display: flex; flex-wrap: wrap; gap: 6px; }
  .me-badge { font-size: .8rem; padding: 3px 9px; border-radius: 999px; background: var(--bg); border: 1px solid var(--border); color: var(--muted); white-space: nowrap; }
  .me-badge.own { background: #fff4cc; border-color: #f0d36b; color: #6b5000; }
  .me-badge.off { background: color-mix(in srgb, var(--danger) 12%, var(--surface)); color: var(--danger); border-color: transparent; }
  .me-head h2 { margin: 0; }
  .me-head select, .me-logbar select, .me-logbar input, .me-form input, .me-form select { font: inherit; font-size: 1rem; padding: 10px 12px; border-radius: 12px; border: 2px solid var(--border); background: var(--surface); color: var(--text); min-width: 0; }
  .me-tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-top: 12px; }
  @media (min-width: 640px) { .me-tiles { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
  .me-tile { display: grid; gap: 2px; padding: 14px; border-radius: 16px; background: var(--bg); }
  .me-tile .me-ico { font-size: 1.3rem; }
  .me-tile b { font-size: 1.7rem; line-height: 1.15; color: var(--primary); }
  .me-tile span { font-size: .9rem; }
  .me-tile small { color: var(--muted); }
  .me-tile small.me-bad { color: var(--danger); font-weight: 600; }
  .me-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
  .me-chip { font-size: .85rem; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--border); }
  .me-owner h2 { margin: 0 0 10px; }
  .me-seg { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; margin-bottom: 12px; }
  @media (min-width: 560px) { .me-seg { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
  .me-seg button { font: inherit; font-weight: 600; font-size: .9rem; padding: 10px 4px; border-radius: 12px; border: 2px solid var(--border); background: var(--surface); color: var(--muted); cursor: pointer; }
  .me-seg button.on { border-color: var(--primary); color: var(--primary); }
  .me-list { list-style: none; margin: 0 0 12px; padding: 0; display: grid; gap: 8px; }
  .me-list li.off { opacity: .6; }
  .me-row { font: inherit; width: 100%; display: flex; align-items: center; gap: 10px; text-align: left; padding: 12px 14px; border-radius: 14px; border: 1px solid var(--border); background: var(--surface); color: var(--text); cursor: pointer; }
  .me-row.static { cursor: default; }
  .me-main { flex: 1; display: grid; gap: 2px; min-width: 0; }
  .me-main .muted { font-size: .88rem; overflow-wrap: anywhere; }
  .me-form { display: grid; gap: 10px; padding: 14px; border-radius: 16px; border: 2px solid var(--primary); margin-bottom: 14px; }
  .me-form h3 { margin: 0; }
  .me-form label { display: grid; gap: 4px; font-size: .92rem; }
  .me-form label.me-check { display: flex; align-items: center; gap: 10px; font-size: 1rem; }
  .me-form .me-check input { width: 22px; height: 22px; }
  .me-form-btns { display: grid; grid-template-columns: 1fr 2fr; gap: 10px; }
  .me-logbar { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.6fr); gap: 8px; margin-bottom: 10px; }
  .me-log { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
  .me-log details { border: 1px solid var(--border); border-radius: 12px; padding: 8px 12px; }
  .me-log summary { cursor: pointer; display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: baseline; }
  .me-log-time { font-size: .82rem; color: var(--muted); min-width: 88px; }
  .me-log-detail { font-size: .85rem; flex-basis: 100%; overflow-wrap: anywhere; }
  .me-log-box { margin-top: 8px; }
  .me-log-box span { font-size: .8rem; color: var(--muted); }
  .me-log-box pre { margin: 2px 0 0; padding: 8px; border-radius: 8px; background: var(--bg); font-size: .78rem; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 240px; overflow: auto; }
  .me-ask { border: 0; border-radius: 20px; padding: 0; width: min(380px, calc(100vw - 32px)); background: var(--surface); color: var(--text); }
  .me-ask::backdrop { background: rgba(0,0,0,.45); }
  .me-ask h2 { margin: 0 0 8px; }
  .me-ask-btns { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 12px; }
  .btn.danger-fill { background: var(--danger); color: #fff; }
  @media (max-width: 420px) { .me-profile { grid-template-columns: auto 1fr; } .me-profile .btn { grid-column: 1 / -1; } }
  `;
  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);
})();
