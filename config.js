// ตั้งค่าแอพ — แก้ไขไฟล์นี้ไฟล์เดียวพอ
window.APP_CONFIG = {
  // URL ของ Google Apps Script Web App (ดูวิธีตั้งค่าใน README.md)
  // เว้นว่างไว้ = เก็บข้อมูลในเครื่องนี้อย่างเดียว
  SHEET_API_URL: "https://script.google.com/macros/s/AKfycbzkHwbBkbCB6pL6KxAlZovqAEYSpYILtshlACliL-CB1tSnm1H43yvjYb3d7v0ySfB8pA/exec",

  // รายชื่อพนักงาน
  EMPLOYEES: ["เบียร์", "ปาล์มมี่", "มิ้ว", "เตย"],

  // รายชื่อคนแพ็ค (แท็บเช็คแพ็ค) — ถ้าไม่ใส่ จะใช้ EMPLOYEES
  PACKERS: ["เบียร์", "ปาล์มมี่", "มิ้ว", "เตย", "เฟรนด์"],

  // เป้ายอดขายต่อเดือน (บาท) เป็นขั้น: ถึงขั้นแรกแล้วขยับไปขั้นถัดไป
  // ใช้กับเดือนนี้เป็นต้นไปที่ยังไม่ได้ตั้งเป้าเฉพาะเดือน
  SALES_TARGET: [300000, 500000],
  SALES_TARGET_FROM: "2026-11",

  // แดชบอร์ดยอดขายเวอร์ชั่นเต็ม (dashboard.html บนเว็บนี้ ไม่มีชื่อลูกค้า/เงินเดือน)
  // ข้อมูลเดือนใหม่ดึงจาก Google Drive อัตโนมัติ ถ้าแดชบอร์ดหลักเปลี่ยนหน้าตา ให้สร้างใหม่ด้วย tools/build_dashboard.py
  SALES_DASHBOARD_URL: "dashboard.html",

  // เรทราคาออเดอร์ Line (บาท/แผ่น) ใช้เติมราคาต่อหน่วย (และค่าส่ง) ให้อัตโนมัติตามจำนวนแผ่น
  // tiers: [จำนวนขั้นต่ำ, ราคาต่อแผ่น] เรียงจากมากไปน้อย · "*" = ทุกประเภท
  // freeShipFrom = ส่งฟรีตั้งแต่กี่แผ่น · shipBelow = ค่าส่งถ้าน้อยกว่านั้น (ไม่ใส่ = กรอกเอง)
  LINE_RATES: {
    A3: {
      freeShipFrom: 20,
      tiers: {
        "กระดาษเงา": [[300, 19], [100, 22], [50, 24], [10, 25], [0, 30]],
        "PP ด้าน": [[300, 23], [100, 26], [50, 28], [10, 29], [0, 35]],
        "PP เงา": [[300, 23], [100, 26], [50, 28], [10, 29], [0, 35]],
        "PP ใส": [[300, 23], [100, 26], [50, 28], [10, 29], [0, 35]],
      },
    },
    A5: {
      freeShipFrom: 15,
      shipBelow: 30,
      tiers: { "*": [[100, 10], [50, 11], [15, 12], [0, 15]] },
    },
  },

  // ปริ้นเพิ่ม: สติกเกอร์ทุกลายเป็น A5 (4 แผ่น = 1 A3) ยกเว้นการ์ดและลายใหญ่ · แต่ละลายปัดขึ้นเป็น A3 เต็มแผ่น
  PRINT_RULES: {
    a5PerA3: 4,      // สติกเกอร์ A5 กี่แผ่นต่อ A3
    cardsPerA3: 25,  // การ์ดกี่ใบต่อ A3 (ชื่อลายที่มี "25 ใบ" / "100 ใบ" = การ์ด)
    // ลายใหญ่ (ไม่ใช่ A5): ชื่อ SKU ตรงกับ match → perA3 = กี่ชิ้นต่อ 1 แผ่น A3
    big: [{ match: "^27-.*(8[.,]3\\s*x\\s*14|ใหญ่)", perA3: 1, label: "อุ้งเท้าแมวใหญ่" }],
  },

  // VAT ของออเดอร์ Line (0 = ราคายังไม่รวม VAT ยังไม่ได้จด) · จด VAT แล้วเปลี่ยนเป็น 0.07
  // ค่าคอม Line ไม่นับ VAT อยู่แล้ว (คิดจากยอดขายไม่รวมค่าส่งและ VAT)
  LINE_VAT_RATE: 0,

  // ประเภทวัสดุ (แต่ละประเภทมีทั้ง "สี" และ "ขาวดำ")
  MATERIALS: [
    { id: "pp_matte", name: "PP ด้าน", emoji: "🌫️", color: "#7c9cff" },
    { id: "pp_gloss", name: "PP เงา", emoji: "✨", color: "#ff8fb1" },
    { id: "paper_gloss", name: "กระดาษเงา", emoji: "📄", color: "#ffb84d" },
    { id: "pp_clear", name: "PP ใส", emoji: "💧", color: "#4cc9c0" },
    { id: "paper_art", name: "กระดาษอาร์ต", emoji: "🎨", color: "#b38cff" },
  ],
};

// ---------------- ล็อคอิน (ห้ามแก้) ----------------
// ทุกคำขอไป Google Sheet จะรอจนล็อคอินแล้ว และแนบ token ของบัญชีที่ล็อคอินไปให้เอง
// หน้าล็อคอิน/ปุ่มออกจากระบบอยู่ใน auth.js
(() => {
  const API = (window.APP_CONFIG.SHEET_API_URL || "").trim();
  const KEY = "auth_v1";
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY)); } catch {}
  let resolve;
  const A = (window.AUTH = {
    token: (saved && saved.token) || "",
    user: (saved && saved.user) || null,
    rawFetch: window.fetch.bind(window),
  });
  A.ready = new Promise((r) => (resolve = r));
  if (A.token) resolve();
  const fire = () => window.dispatchEvent(new CustomEvent("authchange", { detail: A.user }));
  // legacy = Apps Script ยังเป็นโค้ดเก่า (ยังไม่มีล็อคอิน) → ใช้ชื่อที่เครื่องนี้เคยเลือกไว้ไปก่อน
  A.legacy = false;
  const legacyName = () => { for (const k of ["meter_employee_v1", "pack_employee_v1"]) { try { const v = JSON.parse(localStorage.getItem(k)); if (v) return v; } catch {} } return ""; };
  A.name = () => (A.user && A.user.name) || (A.legacy ? legacyName() : "");
  A.setLegacy = () => { A.legacy = true; resolve(); fire(); };
  A.isOwner = () => !!(A.user && A.user.owner);
  // แก้/ลบได้ถ้าเป็นของตัวเอง หรือเป็นเจ้าของร้าน (ไม่รู้ว่าใครทำ = ได้)
  A.canTouch = (who) => A.legacy || A.isOwner() || !who || who === A.name();
  A.set = (token, user) => {
    A.token = token || A.token;
    A.user = user;
    try { localStorage.setItem(KEY, JSON.stringify({ token: A.token, user })); } catch {}
    resolve();
    fire();
  };
  A.clear = () => {
    A.token = "";
    A.user = null;
    try { localStorage.removeItem(KEY); } catch {}
    A.ready = new Promise((r) => (resolve = r));
    fire();
  };
  window.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input && input.url;
    if (!API || !url || url.indexOf(API) !== 0 || /[?&]action=dash_files/.test(url)) return A.rawFetch(input, init);
    let opt = init;
    if (init && typeof init.body === "string" && /"action":"auth_(request|verify)"/.test(init.body)) return A.rawFetch(input, init);
    await A.ready;
    const used = A.token;
    let u = url;
    if (((init && init.method) || "GET").toUpperCase() === "GET") u += (u.includes("?") ? "&" : "?") + "token=" + encodeURIComponent(used);
    else if (init && typeof init.body === "string") {
      try { const b = JSON.parse(init.body); b.token = used; opt = Object.assign({}, init, { body: JSON.stringify(b) }); } catch {}
    }
    const res = await A.rawFetch(u, opt);
    try { const j = await res.clone().json(); if (j && j.auth && A.token === used) A.clear(); } catch {}
    return res;
  };
  if (!window.__authUiLoaded) {
    const s = document.createElement("script");
    s.src = "auth.js?t=" + Date.now();
    (document.body || document.head).appendChild(s);
  }
})();
