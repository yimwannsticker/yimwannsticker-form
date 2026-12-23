// หน้าล็อคอินด้วยอีเมล: ใส่อีเมล → รับรหัส 6 หลักทางอีเมล → ใส่รหัส → ค้างไว้ในเครื่องนี้จนกด "ออกจากระบบ"
// ตัวแนบ token กับทุกคำขออยู่ใน config.js (window.AUTH)
(() => {
  "use strict";
  if (window.__authUiLoaded) return;
  window.__authUiLoaded = true;

  const A = window.AUTH;
  const API = ((window.APP_CONFIG || {}).SHEET_API_URL || "").trim();
  if (!A || !API) return;
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const LS_EMAIL = "auth_email_v1";
  let email = "";
  try { email = localStorage.getItem(LS_EMAIL) || ""; } catch {}
  let stage = "email"; // email | code
  let cooldownUntil = 0;
  let busy = false;

  async function call(body) {
    let res;
    try {
      res = await A.rawFetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) });
    } catch {
      throw new Error(navigator.onLine ? "ติดต่อระบบไม่ได้ ลองใหม่อีกครั้ง" : "ไม่มีอินเทอร์เน็ต");
    }
    const data = await res.json().catch(() => ({ ok: false, error: "ตอบกลับผิดรูปแบบ" }));
    if (data.error === "unknown action" || (data.auth && /auth_/.test(body.action))) throw new Error("ต้องอัปเดตโค้ด Apps Script (Code.gs) ก่อน");
    if (!data.ok) throw new Error(data.error || "ไม่ทราบสาเหตุ");
    return data;
  }

  // ---------------- หน้าล็อคอิน ----------------
  const gate = document.createElement("div");
  gate.id = "authGate";
  gate.className = "auth-gate";
  gate.hidden = true;
  document.body.appendChild(gate);

  function render(msg, isErr) {
    const logo = `<img class="auth-logo" src="icons/logo-mark.png" alt="" width="64" height="64" />`;
    if (stage === "email") {
      gate.innerHTML = `<form class="auth-box" id="authForm" autocomplete="on">
        ${logo}
        <h2>เข้าสู่ระบบ</h2>
        <p class="auth-sub">ใส่อีเมลของคุณ ระบบจะส่งรหัส 6 หลักไปให้</p>
        <input id="authEmail" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false"
          placeholder="อีเมลของคุณ" value="${esc(email)}" required />
        <p class="auth-msg${isErr ? " err" : ""}">${msg ? esc(msg) : ""}</p>
        <button class="btn primary full big" type="submit"${busy ? " disabled" : ""}>${busy ? "กำลังส่ง…" : "ส่งรหัสเข้าอีเมล"}</button>
      </form>`;
      setTimeout(() => { const i = $("#authEmail"); if (i && !email) i.focus(); }, 60);
    } else {
      const left = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
      gate.innerHTML = `<form class="auth-box" id="authForm" autocomplete="off">
        ${logo}
        <h2>ใส่รหัส 6 หลัก</h2>
        <p class="auth-sub">ส่งรหัสไปที่<br><b>${esc(email)}</b><br>แล้ว (ถ้าไม่เห็น ดูในโฟลเดอร์ จดหมายขยะ / Spam)</p>
        <input id="authCode" class="auth-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]*" placeholder="••••••" required />
        <p class="auth-msg${isErr ? " err" : ""}">${msg ? esc(msg) : ""}</p>
        <button class="btn primary full big" type="submit"${busy ? " disabled" : ""}>${busy ? "กำลังตรวจ…" : "เข้าสู่ระบบ"}</button>
        <div class="auth-links">
          <button type="button" class="auth-link" id="authResend"${left ? " disabled" : ""}>${left ? `ส่งรหัสใหม่ได้ใน ${left} วิ` : "ส่งรหัสใหม่"}</button>
          <button type="button" class="auth-link" id="authBack">เปลี่ยนอีเมล</button>
        </div>
      </form>`;
      setTimeout(() => { const i = $("#authCode"); if (i) i.focus(); }, 60);
      if (left) { clearTimeout(render.t); render.t = setTimeout(() => { if (stage === "code" && !busy) tickResend(); }, 1000); }
    }
  }
  function tickResend() {
    const b = $("#authResend");
    if (!b) return;
    const left = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
    b.disabled = left > 0;
    b.textContent = left ? `ส่งรหัสใหม่ได้ใน ${left} วิ` : "ส่งรหัสใหม่";
    if (left) render.t = setTimeout(tickResend, 1000);
  }

  async function requestCode() {
    busy = true;
    render();
    try {
      await call({ action: "auth_request", email });
      try { localStorage.setItem(LS_EMAIL, email); } catch {}
      cooldownUntil = Date.now() + 60000;
      busy = false;
      stage = "code";
      render("ส่งรหัสแล้ว เปิดอีเมลเพื่อดูรหัส");
    } catch (err) {
      busy = false;
      if (stage === "code") render(err.message, true);
      else render(err.message, true);
    }
  }

  async function verify(code) {
    busy = true;
    render();
    try {
      const ua = navigator.userAgent;
      const device = /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "อื่นๆ";
      const data = await call({ action: "auth_verify", email, code, device });
      busy = false;
      stage = "email";
      A.set(data.token, data.user);
    } catch (err) {
      busy = false;
      render(err.message, true);
    }
  }

  gate.addEventListener("submit", (e) => {
    e.preventDefault();
    if (busy) return;
    if (stage === "email") {
      email = ($("#authEmail").value || "").trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return render("อีเมลไม่ถูกต้อง", true);
      requestCode();
    } else {
      const code = ($("#authCode").value || "").replace(/\D/g, "");
      if (code.length !== 6) return render("ใส่รหัสให้ครบ 6 หลัก", true);
      verify(code);
    }
  });
  gate.addEventListener("input", (e) => {
    if (e.target.id !== "authCode") return;
    const v = e.target.value.replace(/\D/g, "").slice(0, 6);
    if (v !== e.target.value) e.target.value = v;
    if (v.length === 6 && !busy) verify(v);
  });
  gate.addEventListener("click", (e) => {
    if (e.target.id === "authBack") { stage = "email"; render(); }
    if (e.target.id === "authResend" && !busy && Date.now() >= cooldownUntil) requestCode();
  });

  // ---------------- ปุ่มชื่อผู้ใช้ + ออกจากระบบ ----------------
  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "auth-chip";
  chip.hidden = true;
  const brand = $(".brand") || $(".topbar");
  if (brand) brand.appendChild(chip);

  chip.addEventListener("click", () => {
    if (window.MeView) return window.MeView.open(); // หน้า "ของฉัน" (me.js)
    const d = document.createElement("dialog");
    d.className = "auth-dialog";
    d.innerHTML = `<div class="dialog-body">
      <h2>👤 ${esc(A.name())}</h2>
      <p class="auth-sub">${esc((A.user && A.user.email) || "")}</p>
      <p class="hint">ทุกอย่างที่บันทึกจากเครื่องนี้ จะเป็นชื่อ <b>${esc(A.name())}</b></p>
      <div class="auth-dlg-btns">
        <button type="button" class="btn ghost" data-v="">ปิด</button>
        <button type="button" class="btn danger-fill" data-v="out">ออกจากระบบ</button>
      </div></div>`;
    document.body.appendChild(d);
    const done = async (v) => {
      d.close(); d.remove();
      if (v !== "out") return;
      const tok = A.token;
      A.clear();
      try { await call({ action: "auth_logout", token: tok }); } catch {}
    };
    d.addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (b) done(b.dataset.v); });
    d.addEventListener("cancel", (e) => { e.preventDefault(); done(""); });
    d.showModal ? d.showModal() : d.setAttribute("open", "");
  });

  function sync() {
    const inn = !!A.token || A.legacy;
    gate.hidden = inn;
    document.documentElement.classList.toggle("auth-locked", !inn);
    chip.hidden = !inn;
    chip.hidden = !A.token;
    if (inn) chip.innerHTML = `<span aria-hidden="true">👤</span> ${esc(A.name())}`;
    else { stage = stage === "code" ? "code" : "email"; render(); }
  }
  window.addEventListener("authchange", sync);
  if (!A.token) {
    // ยังไม่ได้ล็อคอิน: เช็คก่อนว่า Apps Script มีระบบล็อคอินแล้วหรือยัง (โค้ดเก่า = ใช้แบบเดิมไปก่อน)
    gate.hidden = false;
    gate.innerHTML = `<div class="auth-box"><p class="auth-sub">กำลังโหลด…</p></div>`;
    A.rawFetch(`${API}?action=auth_me`).then((r) => r.json()).then((d) => {
      if (d && !d.auth && Array.isArray(d.records)) A.setLegacy();
      else sync();
    }).catch(() => sync());
  } else sync();

  // อัปเดตชื่อ/รหัสงานเสียล่าสุดจากชีต (แอดมินอาจแก้) · token ใช้ไม่ได้แล้ว → กลับหน้าล็อคอินเอง
  if (A.token) {
    fetch(`${API}?action=auth_me`).then((r) => r.json()).then((d) => {
      if (d && d.ok && d.user) A.set(null, d.user);
    }).catch(() => {});
  }

  // แถบเมนูไอคอนด้านล่าง (มือถือ)
  if (!window.__navLoaded) {
    const s = document.createElement("script");
    s.src = "nav.js?t=" + Date.now();
    document.body.appendChild(s);
  }

  // หน้า "ของฉัน" + เครื่องมือเจ้าของร้าน
  if (!window.__meLoaded) {
    const s = document.createElement("script");
    s.src = "me.js?t=" + Date.now();
    document.body.appendChild(s);
  }

  // ---------------- สไตล์ ----------------
  const css = `
  .auth-gate { position: fixed; inset: 0; z-index: 1000; background: var(--bg); overflow-y: auto; display: flex; align-items: flex-start; justify-content: center; padding: max(40px, 8vh) 16px 40px; }
  .auth-gate[hidden] { display: none; }
  html.auth-locked body { overflow: hidden; }
  .auth-box { width: 100%; max-width: 380px; background: var(--surface); border-radius: 22px; box-shadow: var(--shadow); padding: 26px 22px; display: grid; gap: 12px; text-align: center; }
  .auth-logo { margin: 0 auto 2px; border-radius: 16px; }
  .auth-box h2 { margin: 0; font-size: 1.5rem; }
  .auth-sub { margin: 0; color: var(--muted); line-height: 1.5; overflow-wrap: anywhere; }
  .auth-box input { font: inherit; font-size: 1.15rem; padding: 14px 16px; border-radius: 14px; border: 2px solid var(--border); background: var(--surface); color: var(--text); width: 100%; text-align: center; }
  .auth-box input:focus { outline: none; border-color: var(--primary); }
  .auth-box .auth-code { font-size: 2.1rem; font-weight: 700; letter-spacing: .45em; padding-left: calc(16px + .45em); }
  .auth-msg { margin: 0; min-height: 1.4em; color: var(--primary); font-size: .95rem; }
  .auth-msg.err { color: var(--danger); }
  .auth-box .btn.big { height: auto; min-height: 58px; font-size: 1.15rem; }
  .auth-links { display: flex; justify-content: space-between; gap: 8px; }
  .auth-link { font: inherit; background: none; border: 0; color: var(--primary); font-weight: 600; padding: 10px 4px; cursor: pointer; }
  .auth-link:disabled { color: var(--muted); font-weight: 400; cursor: default; }
  .auth-chip { margin-left: auto; font: inherit; font-weight: 600; font-size: .92rem; display: inline-flex; align-items: center; gap: 6px; padding: 8px 12px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface); color: var(--text); cursor: pointer; white-space: nowrap; max-width: 40vw; overflow: hidden; text-overflow: ellipsis; }
  .auth-chip[hidden] { display: none; }
  .auth-dialog { border: 0; border-radius: 20px; padding: 0; width: min(380px, calc(100vw - 32px)); background: var(--surface); color: var(--text); }
  .auth-dialog::backdrop { background: rgba(0,0,0,.45); }
  .auth-dialog h2 { margin: 0 0 4px; }
  .auth-dlg-btns { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 14px; }
  .btn.danger-fill { background: var(--danger); color: #fff; }
  #employeeList .emp[aria-disabled], #packEmployeeList .emp[aria-disabled] { cursor: default; }
  #employeeList .hint, #packEmployeeList .hint { align-self: center; margin: 0; }

/* แถบเมนู: มือถือ 2 แถว แถวละ 3 (ไม่ซ้อนกัน) · จอใหญ่ แถวเดียวขนาดตามตัวหนังสือ */
.tabs { overflow-x: auto; }
.tab { min-width: max-content; }
@media (max-width: 760px) {
  .tabs { display: grid !important; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 4px; overflow: visible; }
  .tab { min-width: 0 !important; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 9px 2px 10px !important; font-size: clamp(0.78rem, 3.9vw, 0.98rem) !important; }
  .tab .tab-ico { display: none; }
}
  `;
  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);
})();
