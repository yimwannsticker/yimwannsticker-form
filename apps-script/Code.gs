/**
 * Google Apps Script สำหรับเก็บข้อมูลมิเตอร์การพิมพ์ลง Google Sheet
 * วิธีติดตั้งดูใน README.md
 */

const SHEET_NAME = 'บันทึกมิเตอร์';
const TRASH_NAME = 'ถังขยะ';

// ต้องเรียงลำดับเหมือน MATERIALS ใน config.js
const FIELDS = [
  ['pp_matte__color', 'PP ด้าน - สี (แผ่น)'],
  ['pp_matte__bw', 'PP ด้าน - ขาวดำ (แผ่น)'],
  ['pp_gloss__color', 'PP เงา - สี (แผ่น)'],
  ['pp_gloss__bw', 'PP เงา - ขาวดำ (แผ่น)'],
  ['paper_gloss__color', 'กระดาษเงา - สี (แผ่น)'],
  ['paper_gloss__bw', 'กระดาษเงา - ขาวดำ (แผ่น)'],
  ['pp_clear__color', 'PP ใส - สี (แผ่น)'],
  ['pp_clear__bw', 'PP ใส - ขาวดำ (แผ่น)'],
  ['paper_art__color', 'กระดาษอาร์ต - สี (แผ่น)'],
  ['paper_art__bw', 'กระดาษอาร์ต - ขาวดำ (แผ่น)'],
];
const HEADER = ['Timestamp', 'พนักงาน'].concat(FIELDS.map(f => f[1]), ['รวม (แผ่น)', 'รายละเอียด', 'ID']);
const COL_ID = HEADER.length; // คอลัมน์ ID (ตำแหน่งเดียวกันทั้งชีตหลักและถังขยะ)
const TRASH_HEADER = HEADER.concat(['ลบเมื่อ', 'ลบโดย']);

function getSheet_(name, header) {
  name = name || SHEET_NAME;
  header = header || HEADER;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(header);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, header.length).setFontWeight('bold');
  }
  return sh;
}

function readRows_(sh, width) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, width).getValues().filter(r => r[COL_ID - 1]);
}

function toRecord_(r) {
  const totals = {};
  FIELDS.forEach((f, i) => { totals[f[0]] = Number(r[2 + i]) || 0; });
  let details = {};
  try { details = JSON.parse(r[HEADER.length - 2] || '{}'); } catch (err) {}
  return {
    id: String(r[COL_ID - 1]),
    ts: new Date(r[0]).toISOString(),
    employee: String(r[1]),
    totals: totals,
    details: details,
  };
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ================= ล็อคอินด้วยอีเมล (รหัส 6 หลัก) =================
// แท็บ "ผู้ใช้": อีเมล | ชื่อ (ใช้ในทุกบันทึก) | รหัสงานเสีย (staff1/staff2/staff3) | ใช้งานได้ (FALSE = ปิดสิทธิ์)
// แท็บ "ล็อคอิน": เก็บเฉพาะค่า hash ของ token (ไม่เก็บ token จริง) ลบแถว = บังคับออกจากระบบเครื่องนั้น
const USERS_NAME = 'ผู้ใช้';
const USERS_HEADER = ['อีเมล', 'ชื่อ', 'รหัสงานเสีย', 'ใช้งานได้', 'หมายเหตุ'];
const SESS_NAME = 'ล็อคอิน';
const SESS_HEADER = ['token_hash', 'อีเมล', 'ชื่อ', 'ล็อคอินเมื่อ', 'อุปกรณ์'];
const OTP_TTL = 600;      // รหัสใช้ได้ 10 นาที
const OTP_TRIES = 5;      // ใส่ผิดได้ 5 ครั้ง
const OTP_COOLDOWN = 60;  // ขอรหัสใหม่ได้ทุก 60 วินาที

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    if (p.action === 'dash_files') return json_(dashFiles_(p.since)); // แดชบอร์ดสาธารณะ (ไม่มีชื่อลูกค้า)
    const user = authUser_(p.token);
    if (!user) return json_({ ok: false, auth: true, error: 'auth' });
    if (p.action === 'auth_me') return json_({ ok: true, user: authPublic_(user) });
    return doGetInner_(e, user);
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (body.action === 'auth_request') return json_(authRequest_(body));
    if (body.action === 'auth_verify') return json_(authVerify_(body));
    const user = authUser_(body.token);
    if (!user) return json_({ ok: false, auth: true, error: 'auth' });
    if (body.action === 'auth_logout') return json_(authLogout_(body.token));
    delete body.token;
    // ชื่อคนทำ มาจากบัญชีที่ล็อคอินเท่านั้น (ไม่เชื่อชื่อที่ส่งมาจากเครื่อง)
    body.by = user.name;
    body.user = user;
    if (body.action === 'add' && body.record) body.record.employee = user.name;
    return doPostInner_(body, user);
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

function normEmail_(s) { return String(s || '').trim().toLowerCase(); }

function sha256_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)
    .map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
}

function usersSheet_() {
  return getSheet_(USERS_NAME, USERS_HEADER);
}

function usersMap_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('users_v1');
  if (hit) return JSON.parse(hit);
  const sh = usersSheet_();
  const last = sh.getLastRow();
  const map = {};
  if (last >= 2) {
    sh.getRange(2, 1, last - 1, 4).getValues().forEach(r => {
      const email = normEmail_(r[0]);
      const name = String(r[1] || '').trim();
      if (!email || !name) return;
      const off = r[3] === false || /^(false|no|ไม่|ปิด)$/i.test(String(r[3]).trim());
      map[email] = { email: email, name: name, staff: String(r[2] || '').trim().toLowerCase(), active: !off };
    });
  }
  cache.put('users_v1', JSON.stringify(map), 60); // แก้ชีตแล้วมีผลภายใน 1 นาที
  return map;
}

function authPublic_(u) {
  return { email: u.email, name: u.name, staff: /^staff[123]$/.test(u.staff) ? u.staff : '' };
}

function authRequest_(body) {
  const email = normEmail_(body.email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: 'อีเมลไม่ถูกต้อง' };
  const u = usersMap_()[email];
  if (!u || !u.active) return { ok: false, error: 'อีเมลนี้ยังไม่มีสิทธิ์เข้าแอพ ให้แอดมินเพิ่มในชีต "ผู้ใช้" ก่อน' };
  const cache = CacheService.getScriptCache();
  const key = 'otp_' + sha256_(email).slice(0, 40);
  if (cache.get(key + '_cd')) return { ok: false, wait: true, error: 'เพิ่งส่งรหัสไปแล้ว รอ 1 นาทีแล้วค่อยขอใหม่' };
  const code = String(Math.floor(100000 + Math.random() * 900000));
  cache.put(key, JSON.stringify({ code: code, tries: 0, exp: Date.now() + OTP_TTL * 1000 }), OTP_TTL);
  cache.put(key + '_cd', '1', OTP_COOLDOWN);
  MailApp.sendEmail({
    to: email,
    subject: 'รหัสเข้าแอพ Yimwann Sticker: ' + code,
    name: 'Yimwann Sticker',
    htmlBody: '<div style="font-family:sans-serif;font-size:16px">สวัสดี ' + u.name + '<br><br>รหัสเข้าแอพของคุณคือ<br>' +
      '<div style="font-size:34px;font-weight:bold;letter-spacing:6px;margin:12px 0">' + code + '</div>' +
      'ใช้ได้ภายใน 10 นาที ถ้าไม่ได้ขอรหัสนี้ ไม่ต้องทำอะไร</div>',
  });
  return { ok: true, name: u.name };
}

function authVerify_(body) {
  const email = normEmail_(body.email);
  const code = String(body.code || '').replace(/\D/g, '');
  const cache = CacheService.getScriptCache();
  const key = 'otp_' + sha256_(email).slice(0, 40);
  const raw = cache.get(key);
  if (!raw) return { ok: false, error: 'รหัสหมดอายุแล้ว กด "ส่งรหัสใหม่"' };
  const otp = JSON.parse(raw);
  if (otp.code !== code) {
    otp.tries += 1;
    if (otp.tries >= OTP_TRIES) { cache.remove(key); return { ok: false, error: 'ใส่รหัสผิดหลายครั้ง กด "ส่งรหัสใหม่"' }; }
    cache.put(key, JSON.stringify(otp), Math.max(1, Math.floor((otp.exp - Date.now()) / 1000)));
    return { ok: false, error: 'รหัสไม่ถูกต้อง (เหลือ ' + (OTP_TRIES - otp.tries) + ' ครั้ง)' };
  }
  cache.remove(key);
  const u = usersMap_()[email];
  if (!u || !u.active) return { ok: false, error: 'อีเมลนี้ไม่มีสิทธิ์เข้าแอพ' };
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    getSheet_(SESS_NAME, SESS_HEADER).appendRow([sha256_(token), u.email, u.name, new Date(), String(body.device || '').slice(0, 120)]);
  } finally {
    lock.releaseLock();
  }
  return { ok: true, token: token, user: authPublic_(u) };
}

// token → ผู้ใช้ (null = ไม่ได้ล็อคอิน / ถูกปิดสิทธิ์ / ถูกลบแถวล็อคอิน)
function authUser_(token) {
  if (!token || String(token).length < 40) return null;
  const hash = sha256_(token);
  const cache = CacheService.getScriptCache();
  let email = cache.get('sess_' + hash);
  if (!email) {
    const sh = getSheet_(SESS_NAME, SESS_HEADER);
    const last = sh.getLastRow();
    if (last < 2) return null;
    const rows = sh.getRange(2, 1, last - 1, 2).getValues();
    for (let i = 0; i < rows.length; i++) if (rows[i][0] === hash) { email = normEmail_(rows[i][1]); break; }
    if (!email) return null;
    cache.put('sess_' + hash, email, 300); // ลบแถวในแท็บ "ล็อคอิน" แล้วมีผลภายใน 5 นาที
  }
  const u = usersMap_()[email];
  return u && u.active ? u : null;
}

function authLogout_(token) {
  const hash = sha256_(token);
  CacheService.getScriptCache().remove('sess_' + hash);
  const sh = getSheet_(SESS_NAME, SESS_HEADER);
  const last = sh.getLastRow();
  if (last >= 2) {
    const rows = sh.getRange(2, 1, last - 1, 1).getValues();
    for (let i = rows.length - 1; i >= 0; i--) if (rows[i][0] === hash) sh.deleteRow(i + 2);
  }
  return { ok: true };
}

// รันฟังก์ชันนี้ 1 ครั้งใน Apps Script เพื่ออนุญาตให้ส่งอีเมล (และสร้างแท็บ "ผู้ใช้")
function authorizeMail() {
  usersSheet_();
  getSheet_(SESS_NAME, SESS_HEADER);
  Logger.log('ส่งอีเมลได้อีกวันนี้: ' + MailApp.getRemainingDailyQuota());
}

function doGetInner_(e, user) {
  try {
    if (e && e.parameter && e.parameter.action === 'pack_list') return json_(packList_());
    if (e && e.parameter && e.parameter.action === 'pack_search') return json_(packSearch_(e.parameter.q));
    if (e && e.parameter && e.parameter.action === 'line_list') return json_(lineList_(e.parameter.month));
    if (e && e.parameter && e.parameter.action === 'waste_list') return json_(wasteList_(e.parameter.month));
    if (e && e.parameter && e.parameter.action === 'sales_list') return json_(salesList_(e.parameter.force === '1'));
    const records = readRows_(getSheet_(), HEADER.length).map(toRecord_);
    const trash = readRows_(getSheet_(TRASH_NAME, TRASH_HEADER), TRASH_HEADER.length).map(r => {
      const rec = toRecord_(r);
      rec.deletedAt = new Date(r[HEADER.length]).toISOString();
      rec.deletedBy = String(r[HEADER.length + 1] || '');
      return rec;
    });
    return json_({ ok: true, records: records, trash: trash });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

function doPostInner_(body, user) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = getSheet_();

    if (body.action === 'add') {
      const r = body.record;
      if (findRow_(sh, r.id)) return json_({ ok: true, duplicate: true });
      const values = FIELDS.map(f => Number(r.totals[f[0]]) || 0);
      const total = values.reduce((a, b) => a + b, 0);
      sh.appendRow([new Date(r.ts), r.employee].concat(values, [total, JSON.stringify(r.details || {}), r.id]));
      return json_({ ok: true });
    }

    // ไม่ลบทิ้งจริง: ย้ายแถวไปแท็บ "ถังขยะ" เพื่อกู้คืนได้
    if (body.action === 'trash') {
      const row = findRow_(sh, body.id);
      if (!row) return json_({ ok: true, missing: true });
      const values = sh.getRange(row, 1, 1, HEADER.length).getValues()[0];
      getSheet_(TRASH_NAME, TRASH_HEADER).appendRow(values.concat([new Date(), body.by || '']));
      sh.deleteRow(row);
      return json_({ ok: true });
    }

    if (body.action === 'restore') {
      const trash = getSheet_(TRASH_NAME, TRASH_HEADER);
      const row = findRow_(trash, body.id);
      if (!row) return json_({ ok: true, missing: true });
      const values = trash.getRange(row, 1, 1, HEADER.length).getValues()[0];
      if (!findRow_(sh, body.id)) {
        sh.appendRow(values);
        if (sh.getLastRow() > 2) sh.getRange(2, 1, sh.getLastRow() - 1, HEADER.length).sort(1);
      }
      trash.deleteRow(row);
      return json_({ ok: true });
    }

    if (body.action === 'pack_upload') return json_(packUpload_(body));
    if (body.action === 'pack_done') return json_(packDone_(body));
    if (body.action === 'pack_undo') return json_(packUndo_(body));
    if (body.action === 'sales_upsert') return json_(salesUpsert_(body));
    if (body.action === 'sales_target') return json_(salesTarget_(body));
    if (body.action === 'sales_daily') return json_(salesDaily_(body));
    if (body.action === 'line_save') return json_(lineSave_(body));
    if (body.action === 'line_delete') return json_(lineDelete_(body));
    if (body.action === 'waste_save') return json_(wasteSave_(body));
    if (body.action === 'waste_delete') return json_(wasteDelete_(body));

    return json_({ ok: false, error: 'unknown action' });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function findRow_(sh, id) {
  const last = sh.getLastRow();
  if (last < 2 || !id) return 0;
  const ids = sh.getRange(2, COL_ID, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) return i + 2;
  }
  return 0;
}

// ================= เช็คก่อนแพ็ค =================
// แต่ละแถว = 1 กล่อง (1 เลขพัสดุ) อ่านมาจาก PDF ใบปะหน้าแบบมีรายละเอียดสินค้า

const PACK_NAME = 'เช็คแพ็ค';
const PACK_HEADER = ['เลขพัสดุ', 'Order ID', 'รายการ', 'จำนวนรวม (แผ่น)', 'อัปโหลดเมื่อ', 'อัปโหลดโดย',
  'แพ็คโดย', 'แพ็คเมื่อ', 'ข้อมูล (JSON)'];
const PACK_DAYS = 14; // ส่งรายการย้อนหลังกี่วันให้แอพ

function packSheet_() {
  return getSheet_(PACK_NAME, PACK_HEADER);
}

function packRows_(sh) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, PACK_HEADER.length).getValues();
}

function packFind_(sh, tracking) {
  const last = sh.getLastRow();
  if (last < 2 || !tracking) return 0;
  const ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (let i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]) === String(tracking)) return i + 2;
  }
  return 0;
}

function packList_() {
  const since = Date.now() - PACK_DAYS * 864e5;
  const orders = [];
  packRows_(packSheet_()).forEach(r => {
    if (!r[0]) return;
    const uploaded = new Date(r[4]);
    if (uploaded.getTime() < since && r[6]) return;
    let items = [];
    try { items = JSON.parse(r[8] || '[]'); } catch (err) {}
    orders.push({
      tracking: String(r[0]),
      orderId: String(r[1]),
      qty: Number(r[3]) || 0,
      items: items,
      uploadedAt: uploaded.toISOString(),
      packedBy: String(r[6] || ''),
      packedAt: r[7] ? new Date(r[7]).toISOString() : '',
    });
  });
  return { ok: true, orders: orders };
}

// ค้นหาว่าใครแพ็ค: ใส่เลขคำสั่งซื้อหรือเลขพัสดุ (ทั้งเลขหรือบางส่วนอย่างน้อย 4 ตัว)
// ค้นทุกแถวในชีต ไม่จำกัด 14 วัน รวมแถวที่ย้ายไปแท็บ "เช็คแพ็ค-ล้างแล้ว"
const PACK_CLEARED_NAME = 'เช็คแพ็ค-ล้างแล้ว';
function packSearch_(q) {
  const norm = v => String(v || '').replace(/^'/, '').replace(/\s+/g, '').toUpperCase();
  q = norm(q);
  if (q.length < 4) return { ok: true, results: [], error: 'พิมพ์อย่างน้อย 4 ตัว' };
  const results = [];
  const scan = (rows, cleared) => {
    for (let i = rows.length - 1; i >= 0 && results.length < 20; i--) {
      const r = rows[i];
      const t = norm(r[0]), o = norm(r[1]);
      if (!t) continue;
      if (t.indexOf(q) < 0 && o.indexOf(q) < 0) continue;
      let items = [];
      try { items = JSON.parse(r[8] || '[]'); } catch (err) {}
      results.push({
        tracking: String(r[0]),
        orderId: String(r[1]).replace(/^'/, ''),
        qty: Number(r[3]) || 0,
        items: items,
        uploadedAt: r[4] ? new Date(r[4]).toISOString() : '',
        uploadedBy: String(r[5] || ''),
        packedBy: String(r[6] || ''),
        packedAt: r[7] ? new Date(r[7]).toISOString() : '',
        exact: t === q || o === q,
        cleared: cleared,
      });
    }
  };
  scan(packRows_(packSheet_()), false);
  const cs = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PACK_CLEARED_NAME);
  if (cs && cs.getLastRow() > 1) scan(cs.getRange(2, 1, cs.getLastRow() - 1, PACK_HEADER.length).getValues(), true);
  results.sort((a, b) => (b.exact ? 1 : 0) - (a.exact ? 1 : 0));
  return { ok: true, results: results };
}

function packUpload_(body) {
  const sh = packSheet_();
  let added = 0, skipped = 0;
  (body.orders || []).forEach(o => {
    if (!o.tracking) return;
    if (packFind_(sh, o.tracking)) { skipped++; return; }
    const items = (o.items || []).map(it => ({ code: it.code || '', sku: it.sku || '', sellerSku: it.sellerSku || '', name: it.name || '', qty: Number(it.qty) || 0 }));
    const text = items.map(it => (it.sellerSku || it.sku) + ' ×' + it.qty).join(' | ');
    const qty = items.reduce((a, b) => a + b.qty, 0);
    sh.appendRow([String(o.tracking), "'" + String(o.orderId || ''), text, qty, new Date(), body.by || '', '', '', JSON.stringify(items)]);
    added++;
  });
  return { ok: true, added: added, skipped: skipped };
}

function packDone_(body) {
  const sh = packSheet_();
  const row = packFind_(sh, body.tracking);
  if (!row) return { ok: false, error: 'ไม่พบเลขพัสดุนี้' };
  const cur = sh.getRange(row, 7, 1, 2).getValues()[0];
  if (cur[0]) return { ok: true, already: true, packedBy: String(cur[0]), packedAt: new Date(cur[1]).toISOString() };
  sh.getRange(row, 7, 1, 2).setValues([[body.by || '', new Date()]]);
  return { ok: true };
}

function packUndo_(body) {
  const sh = packSheet_();
  const row = packFind_(sh, body.tracking);
  if (!row) return { ok: true, missing: true };
  sh.getRange(row, 7, 1, 2).clearContent();
  return { ok: true };
}

// ================= ยอดขายรายเดือน =================
// เก็บเฉพาะยอดรวมของแต่ละเดือน (ไม่มีข้อมูลลูกค้า) 1 แถว = 1 เดือน

const SALES_NAME = 'ยอดขายรายเดือน';
// คอลัมน์ B–D = ยอดจาก Dashboard (ไฟล์ full_month ใน Drive, สรุปหลังวันที่ 15 เดือนถัดไป)
// คอลัมน์ H–K = ยอดรายวันที่แอดมินอัปเอง (Gross จากไฟล์ออเดอร์ Shopee/TikTok + ยอด Line ที่กรอก)
const SALES_HEADER = ['เดือน', 'ยอดขาย Dashboard (บาท)', 'ออเดอร์ Dashboard', 'Dashboard แยกช่องทาง (JSON)', 'เป้า (บาท)', 'อัปเดตเมื่อ', 'อัปเดตโดย',
  'ยอดรายวัน (บาท)', 'ออเดอร์รายวัน', 'รายวันแยกช่องทาง (JSON)', 'อัปรายวันเมื่อ', 'Dashboard แยก A5/A3 (JSON)'];

function salesSheet_() {
  const sh = getSheet_(SALES_NAME, SALES_HEADER);
  if (sh.getLastColumn() < SALES_HEADER.length) {
    sh.getRange(1, 1, 1, SALES_HEADER.length).setValues([SALES_HEADER]).setFontWeight('bold');
  }
  sh.getRange('A:A').setNumberFormat('@'); // เก็บ "2026-11" เป็นข้อความ ไม่ให้กลายเป็นวันที่
  return sh;
}

function salesFind_(sh, month) {
  const last = sh.getLastRow();
  if (last < 2) return 0;
  const vals = sh.getRange(2, 1, last - 1, 1).getDisplayValues();
  for (let i = 0; i < vals.length; i++) if (String(vals[i][0]) === String(month)) return i + 2;
  return 0;
}

function salesList_(force) {
  let sync = null;
  try { sync = salesSyncFromDrive_(force); } catch (err) { sync = { error: String(err) }; }
  const sh = salesSheet_();
  const last = sh.getLastRow();
  const months = [];
  if (last >= 2) {
    // เวลาอัปไฟล์รายวันล่าสุด (คอลัมน์ K) อ่านค่าจริงเพื่อให้ได้ทั้งวันที่และเวลา
    const rawAt = sh.getRange(2, 11, last - 1, 1).getValues();
    sh.getRange(2, 1, last - 1, SALES_HEADER.length).getDisplayValues().forEach((r, i) => {
      const at = rawAt[i][0] instanceof Date ? rawAt[i][0].toISOString() : '';
      if (!r[0]) return;
      let channels = {};
      try { channels = JSON.parse(r[3] || '{}'); } catch (err) {}
      const num = v => Number(String(v).replace(/,/g, '')) || 0;
      let daily = {};
      try { daily = JSON.parse(r[9] || '{}'); } catch (err) {}
      let split = null;
      try { split = r[11] ? JSON.parse(r[11]) : null; } catch (err) {}
      months.push({ month: r[0], gross: num(r[1]), orders: num(r[2]), channels: channels, target: num(r[4]), updatedAt: r[5], updatedBy: r[6], finalSplit: split,
        dailyGross: num(r[7]), dailyOrders: num(r[8]), dailyChannels: daily, dailyAt: r[10] || '', dailyAtIso: at });
    });
  }
  // ยอด Line ที่แอดมินกรอกทีละออเดอร์ (ชีต "ออเดอร์ไลน์") รวมเข้ายอดรายวันของเดือนนั้น
  const line = lineTotals_();
  Object.keys(line).forEach(k => {
    let m = months.filter(x => x.month === k)[0];
    if (!m) { m = { month: k, gross: 0, orders: 0, channels: {}, target: 0, updatedAt: '', updatedBy: '', dailyGross: 0, dailyOrders: 0, dailyChannels: {}, dailyAt: '' }; months.push(m); }
    delete m.dailyChannels.Line;
    m.dailyChannels.Line = line[k];
    let g = 0, o = 0;
    Object.keys(m.dailyChannels).forEach(c => { g += Number(m.dailyChannels[c].g) || 0; o += Number(m.dailyChannels[c].o) || 0; });
    m.dailyGross = Math.round(g * 100) / 100;
    m.dailyOrders = o;
    if (!m.dailyAt) m.dailyAt = line[k].at || '';
  });
  months.sort((a, b) => a.month < b.month ? -1 : 1);
  const props = PropertiesService.getScriptProperties();
  return { ok: true, months: months, syncedAt: props.getProperty('SALES_SYNCED_AT') || '', sync: sync };
}

function salesUpsert_(body) {
  const sh = salesSheet_();
  let added = 0, updated = 0;
  (body.months || []).forEach(m => {
    if (!/^\d{4}-\d{2}$/.test(m.month || '')) return;
    const values = [m.month, Number(m.gross) || 0, Number(m.orders) || 0, JSON.stringify(m.channels || {})];
    const row = salesFind_(sh, m.month);
    if (row) {
      sh.getRange(row, 1, 1, 4).setValues([values]);
      if (m.split) sh.getRange(row, 12).setValue(JSON.stringify(m.split));
      sh.getRange(row, 6, 1, 2).setValues([[new Date(), body.by || '']]);
      updated++;
    } else {
      sh.appendRow(values.concat(['', new Date(), body.by || '', '', '', '', '', m.split ? JSON.stringify(m.split) : '']));
      added++;
    }
  });
  return { ok: true, added: added, updated: updated };
}

function salesTarget_(body) {
  if (!/^\d{4}-\d{2}$/.test(body.month || '')) return { ok: false, error: 'เดือนไม่ถูกต้อง' };
  const sh = salesSheet_();
  let row = salesFind_(sh, body.month);
  if (!row) {
    sh.appendRow([body.month, 0, 0, '{}', '', new Date(), body.by || '']);
    row = sh.getLastRow();
  }
  sh.getRange(row, 5).setValue(Number(body.target) || '');
  sh.getRange(row, 6, 1, 2).setValues([[new Date(), body.by || '']]);
  return { ok: true };
}

// ---------- ดึงยอดขายจาก Google Drive อัตโนมัติ ----------
// อ่านไฟล์สรุปยอดขายรายเดือน (*full_month*.csv) ในโฟลเดอร์ sales-dashboard/data
// อ่านใหม่เฉพาะไฟล์ที่เปลี่ยน และเช็คโฟลเดอร์อย่างมากทุก 10 นาที

const SALES_FOLDER_ID = '1RlF400ua4edfipIlRO_ExvbFp0IZpFd0';
const SALES_SYNC_EVERY_MIN = 180; // ไฟล์ Dashboard มาเดือนละครั้ง เช็คทุก 3 ชั่วโมงพอ (กดปุ่ม ⟳ เพื่อดึงทันทีได้)

function salesSyncFromDrive_(force) {
  const props = PropertiesService.getScriptProperties();
  const last = Number(props.getProperty('SALES_SYNC_TS') || 0);
  if (!force && Date.now() - last < SALES_SYNC_EVERY_MIN * 60000) return { skipped: true };
  props.setProperty('SALES_SYNC_TS', String(Date.now()));

  let seen = {};
  try { seen = JSON.parse(props.getProperty('SALES_FILES') || '{}'); } catch (err) {}
  // ตัวอ่านไฟล์เปลี่ยน (เพิ่มแยก A5/A3) → อ่านทุกไฟล์ใหม่หนึ่งครั้ง
  const PARSE_V = '2';
  if (props.getProperty('SALES_PARSE_V') !== PARSE_V) { force = true; props.setProperty('SALES_PARSE_V', PARSE_V); }
  const sh = salesSheet_();
  const it = DriveApp.getFolderById(SALES_FOLDER_ID).getFiles();
  const latest = {}; // เดือน → ไฟล์ล่าสุดของเดือนนั้น
  while (it.hasNext()) {
    const f = it.next();
    const name = f.getName();
    if (!/full_month/i.test(name) || !/\.csv$/i.test(name)) continue;
    const key = f.getId();
    const stamp = String(f.getLastUpdated().getTime());
    if (!force && seen[key] === stamp) continue;
    const r = salesParseCsv_(f.getBlob().getDataAsString('UTF-8'));
    seen[key] = stamp;
    if (!r) continue;
    if (!latest[r.month] || latest[r.month].stamp < stamp) latest[r.month] = { r: r, stamp: stamp };
  }
  const months = Object.keys(latest).map(k => latest[k].r);
  if (months.length) salesUpsert_({ by: 'Google Drive (อัตโนมัติ)', months: months });
  props.setProperty('SALES_FILES', JSON.stringify(seen));
  props.setProperty('SALES_SYNCED_AT', new Date().toISOString());
  return { updated: months.map(m => m.month) };
}

function salesParseCsv_(text) {
  const rows = Utilities.parseCsv(String(text).replace(/^\uFEFF/, ''));
  let month = '', gross = null, orders = 0;
  const channels = {};
  const rowSum = { tiktok: { a5: 0, a3: 0, n: 0 }, line: { a5: 0, a3: 0, n: 0 } };
  rows.forEach(r => {
    const plat = String(r[0] || '').trim();
    if (plat === 'TikTok Shop' || plat === 'Line') {
      const sku = String(r[4] || '').trim();
      const gr = Number(String(r[6] || '').replace(/,/g, '')) || 0;
      const is3 = plat === 'Line' ? /^A3$/i.test(sku) : salesClassify_(sku) === 'A3';
      const t = rowSum[plat === 'Line' ? 'line' : 'tiktok'];
      t[is3 ? 'a3' : 'a5'] += gr; t.n++;
    }
    const m = String(r[0] || '').match(/(\d{4}-\d{2})-\d{2}\s+to\s+\d{4}-\d{2}-\d{2}/);
    if (m && !month) month = m[1];
    const label = String(r[4] || '').trim();
    const g = Number(String(r[6] || '').replace(/,/g, ''));
    if (/Subtotal$/i.test(label) && g) channels[label.replace(/\s+Subtotal$/i, '').replace(/\s*-\s*/g, ' ')] = g;
    if (/^GRAND TOTAL$/i.test(label) && isFinite(g)) gross = g;
    const o = String(r[0] || '').match(/^Total orders:\s*(\d+)/i);
    if (o) orders = Number(o[1]);
  });
  if (!month) return null;
  if (gross === null) gross = Object.keys(channels).reduce((a, k) => a + channels[k], 0);
  // แยกยอดงาน A5 / A3: Shopee จากยอดรวมหมวด, TikTok/Line จากรายการออเดอร์ (ถ้าไฟล์มีรายการ)
  let a5 = channels['Shopee A5'] || 0, a3 = channels['Shopee A3'] || 0;
  if (rowSum.tiktok.n) { a5 += rowSum.tiktok.a5; a3 += rowSum.tiktok.a3; }
  else a5 += channels['TikTok Shop'] || 0; // TikTok ขายเฉพาะงาน A5
  if (rowSum.line.n) { a5 += rowSum.line.a5; a3 += rowSum.line.a3; }
  const r2 = v => Math.round(v * 100) / 100;
  const split = { a5: r2(a5), a3: r2(a3), other: r2(Math.max(0, gross - a5 - a3)) };
  return { month: month, gross: Math.round(gross * 100) / 100, orders: orders, channels: channels, split: split };
}

// เหมือน classifyA5A3 ใน daily-parse.js / build_full_month.ps1
function salesClassify_(sku) {
  if (!String(sku).trim()) return 'A5';
  const first = String(sku).split(';')[0].trim();
  if (/^\d+-/.test(first)) return 'A5';
  if (/PP/.test(sku) || String(sku).indexOf('กระดาษ') >= 0) return 'A3';
  return 'A5';
}

// กด Run ฟังก์ชันนี้หนึ่งครั้งในหน้า Apps Script เพื่ออนุญาตให้สคริปต์อ่านโฟลเดอร์ยอดขายใน Drive
// ผลที่ถูกต้อง: Execution log ขึ้นชื่อโฟลเดอร์ "data"
function authorizeDrive() {
  Logger.log(DriveApp.getFolderById(SALES_FOLDER_ID).getName());
}

// ---------- ยอดรายวันที่แอดมินอัปเอง ----------
// body.months = [{ month: '2026-11', channels: { 'Shopee A5': { g: 1234, o: 10 }, ... } }]
// อัปทีละช่องทางได้ ช่องทางที่ไม่ได้ส่งมาจะคงค่าเดิม
function salesDaily_(body) {
  const sh = salesSheet_();
  const out = [];
  (body.months || []).forEach(m => {
    if (!/^\d{4}-\d{2}$/.test(m.month || '')) return;
    let row = salesFind_(sh, m.month);
    if (!row) {
      sh.appendRow([m.month, '', '', '', '', new Date(), body.by || '']);
      row = sh.getLastRow();
    }
    let cur = {};
    try { cur = JSON.parse(sh.getRange(row, 10).getValue() || '{}'); } catch (err) {}
    Object.keys(m.channels || {}).forEach(k => {
      const c = m.channels[k] || {};
      cur[k] = { g: Math.round((Number(c.g) || 0) * 100) / 100, o: Number(c.o) || 0 };
      if (c.a3 != null) cur[k].a3 = Math.round((Number(c.a3) || 0) * 100) / 100;
    });
    let g = 0, o = 0;
    Object.keys(cur).forEach(k => { g += cur[k].g; o += cur[k].o; });
    sh.getRange(row, 8, 1, 4).setValues([[Math.round(g * 100) / 100, o, JSON.stringify(cur), new Date()]]);
    sh.getRange(row, 6, 1, 2).setValues([[new Date(), body.by || '']]);
    out.push({ month: m.month, gross: g, orders: o });
  });
  return { ok: true, months: out };
}


// ================= ออเดอร์ Line =================
// แอดมินกรอกทีละออเดอร์ตอนขายได้ ข้อมูลสะสมในชีต ไม่ต้องกรอกใหม่ตั้งแต่วันที่ 1
// ยอดขาย = จำนวนแผ่น × ราคาต่อหน่วย (ไม่รวมค่าส่ง เหมือน Shopee/TikTok)
const LINE_NAME = 'ออเดอร์ไลน์';
const LINE_HEADER = ['รหัส', 'วันที่', 'ลูกค้า', 'งาน', 'ประเภทสติกเกอร์', 'จำนวนแผ่น', 'ราคาต่อหน่วย', 'ค่าส่ง',
  'ยอดขาย (ไม่รวมค่าส่ง)', 'รวมค่าส่ง', 'บันทึกโดย', 'บันทึกเมื่อ', 'แผ่นแถม'];

function lineSheet_() {
  const sh = getSheet_(LINE_NAME, LINE_HEADER);
  sh.getRange('A:B').setNumberFormat('@'); // วันที่เก็บเป็นข้อความ 2026-11-24
  if (sh.getLastColumn() < LINE_HEADER.length) {
    sh.getRange(1, 1, 1, LINE_HEADER.length).setValues([LINE_HEADER]).setFontWeight('bold');
  }
  return sh;
}

function lineRows_(sh) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, LINE_HEADER.length).getValues();
}

function lineRec_(r) {
  const d = r[1] instanceof Date ? Utilities.formatDate(r[1], 'Asia/Bangkok', 'yyyy-MM-dd') : String(r[1]);
  return { id: String(r[0]), date: d, customer: String(r[2]), job: String(r[3]), type: String(r[4]),
    qty: Number(r[5]) || 0, unit: Number(r[6]) || 0, ship: Number(r[7]) || 0, amount: Number(r[8]) || 0, total: Number(r[9]) || 0,
    by: String(r[10] || ''), at: r[11] ? new Date(r[11]).toISOString() : '', free: Number(r[12]) || 0 };
}

function lineTotals_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(LINE_NAME);
  const out = {};
  if (!sh) return out;
  lineRows_(sh).forEach(r => {
    if (!r[0]) return;
    const o = lineRec_(r);
    const k = o.date.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(k)) return;
    const t = out[k] = out[k] || { g: 0, o: 0, a3: 0, at: '' };
    t.g = Math.round((t.g + o.amount) * 100) / 100;
    if (o.job === 'A3') t.a3 = Math.round((t.a3 + o.amount) * 100) / 100;
    t.o += 1;
    if (o.at > t.at) t.at = o.at;
  });
  Object.keys(out).forEach(k => {
    if (out[k].at) out[k].at = Utilities.formatDate(new Date(out[k].at), 'Asia/Bangkok', 'dd/MM/yyyy');
  });
  return out;
}

// month = 'YYYY-MM' → ออเดอร์ของเดือนนั้น + รายชื่อลูกค้า/ประเภทที่เคยกรอก (ไว้ให้เลือกซ้ำ)
function lineList_(month) {
  const rows = lineRows_(lineSheet_()).filter(r => r[0]).map(lineRec_);
  const customers = {}, types = {}, prices = {};
  rows.forEach(o => {
    if (o.customer) customers[o.customer] = o.date;
    if (o.type) types[o.type] = o.date;
    if (o.type && o.job) prices[o.job + '|' + o.type] = o.unit; // ราคาล่าสุดของประเภทนี้
  });
  const byDate = obj => Object.keys(obj).sort((a, b) => obj[a] < obj[b] ? 1 : -1);
  return { ok: true, month: month || '',
    orders: rows.filter(o => !month || o.date.slice(0, 7) === month),
    customers: byDate(customers).slice(0, 300), types: byDate(types).slice(0, 200), prices: prices };
}

function lineSave_(body) {
  const o = body.order || {};
  const date = String(o.date || '');
  const qty = Number(o.qty), unit = Number(o.unit), ship = Number(o.ship) || 0, free = Number(o.free) || 0;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'วันที่ไม่ถูกต้อง' };
  if (!String(o.customer || '').trim()) return { ok: false, error: 'ใส่ชื่อลูกค้า' };
  if (o.job !== 'A5' && o.job !== 'A3') return { ok: false, error: 'เลือกงาน A5 หรือ A3' };
  if (!(qty > 0)) return { ok: false, error: 'จำนวนแผ่นต้องมากกว่า 0' };
  if (!(unit >= 0)) return { ok: false, error: 'ราคาต่อหน่วยไม่ถูกต้อง' };
  if (!(free >= 0)) return { ok: false, error: 'จำนวนแผ่นแถมไม่ถูกต้อง' };
  const amount = Math.round(qty * unit * 100) / 100;
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = lineSheet_();
    const id = o.id ? String(o.id) : 'L' + Date.now();
    const row = [id, date, String(o.customer).trim(), o.job, String(o.type || '').trim(), qty, unit, ship, amount,
      Math.round((amount + ship) * 100) / 100, body.by || '', new Date(), free];
    if (o.id) {
      const r = lineFind_(sh, o.id);
      if (!r) return { ok: false, error: 'ไม่พบออเดอร์นี้ (อาจถูกลบไปแล้ว)' };
      sh.getRange(r, 1, 1, row.length).setValues([row]);
    } else {
      sh.appendRow(row);
    }
    return { ok: true, order: lineRec_(row) };
  } finally {
    lock.releaseLock();
  }
}

function lineFind_(sh, id) {
  const last = sh.getLastRow();
  if (last < 2) return 0;
  const ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return 0;
}

function lineDelete_(body) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = lineSheet_();
    const r = lineFind_(sh, body.id);
    if (!r) return { ok: true, missing: true };
    // เก็บสำเนาไว้ในถังขยะของออเดอร์ไลน์ก่อนลบ
    const trash = getSheet_(LINE_NAME + '-ลบแล้ว', LINE_HEADER.concat(['ลบโดย', 'ลบเมื่อ']));
    trash.appendRow(sh.getRange(r, 1, 1, LINE_HEADER.length).getValues()[0].concat([body.by || '', new Date()]));
    sh.deleteRow(r);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}


// ================= งานเสีย (บันทึกสิ้นเดือน) =================
// 1 แถว = 1 รายการ ชื่อคอลัมน์และค่าเป็นรหัสภาษาอังกฤษ (ระบบอื่นอ่านต่อ ห้ามเปลี่ยน)
// recorded_at ใช้เป็นรหัสของแถวด้วย (แก้ไขรายการแล้วยังเก็บเวลาเดิม)
const WASTE_NAME = 'งานเสีย';
const WASTE_HEADER = ['month', 'type', 'who', 'cause', 'material', 'color', 'sheets_a3', 'note', 'recorded_at'];
const WASTE_WIDTH = WASTE_HEADER.length + 1; // + recorded_by (ชื่อคนกรอก ต่อท้าย ไม่อยู่ใน CSV)
const WASTE_CAUSES = {
  human: ['diecut_reversed', 'wrong_file', 'other'],
  machine: ['color_off', 'paper_jam', 'other'],
};
const WASTE_WHO = ['staff1', 'staff2', 'staff3', 'machine'];
const WASTE_MATERIALS = ['pp_matte', 'pp_gloss', 'pp_clear', 'paper_gloss'];
const WASTE_COLORS = ['color', 'bw'];

function wasteSheet_() {
  const sh = getSheet_(WASTE_NAME, WASTE_HEADER.concat(['recorded_by']));
  if (sh.getLastColumn() < WASTE_WIDTH) sh.getRange(1, WASTE_WIDTH).setValue('recorded_by').setFontWeight('bold');
  sh.getRange('A:A').setNumberFormat('@'); // month เก็บเป็นข้อความ 2026-11
  sh.getRange('I:I').setNumberFormat('@'); // recorded_at เก็บเป็นข้อความ ISO
  return sh;
}

function wasteRows_(sh) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, WASTE_WIDTH).getValues();
}

function wasteRec_(r) {
  const txt = (v, fmt) => v instanceof Date ? Utilities.formatDate(v, 'Asia/Bangkok', fmt) : String(v || '');
  return { month: txt(r[0], 'yyyy-MM'), type: String(r[1]), who: String(r[2]), cause: String(r[3]),
    material: String(r[4]), color: String(r[5]), sheets_a3: Number(r[6]) || 0, note: String(r[7] || ''),
    recorded_at: r[8] instanceof Date ? r[8].toISOString() : String(r[8] || ''), recorded_by: String(r[9] || '') };
}

function wasteList_(month) {
  const rows = wasteRows_(wasteSheet_()).filter(r => r[8]).map(wasteRec_);
  const names = {}; // staff1 → ชื่อ (ใช้แสดงในแอพเท่านั้น CSV ยังเป็นรหัส)
  const users = usersMap_();
  Object.keys(users).forEach(k => { if (/^staff[123]$/.test(users[k].staff)) names[users[k].staff] = users[k].name; });
  return { ok: true, month: month || '', names: names, items: rows.filter(o => !month || o.month === month) };
}

function wasteFind_(sh, id) {
  const last = sh.getLastRow();
  if (last < 2 || !id) return 0;
  const ids = sh.getRange(2, 9, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    const v = ids[i][0] instanceof Date ? ids[i][0].toISOString() : String(ids[i][0]);
    if (v === String(id)) return i + 2;
  }
  return 0;
}

// body.item = {month, who, cause, material, color, sheets_a3, note}
// body.id = recorded_at ของรายการที่จะแก้ · body.merge_into = recorded_at ของรายการที่จะบวกจำนวนเข้าไป
function wasteSave_(body) {
  const o = body.item || {};
  const month = String(o.month || '');
  const me = body.user ? authPublic_(body.user).staff : '';
  // "me" = งานเสียของคนที่ล็อคอิน · "machine" = กองของเครื่อง
  let who = String(o.who || '');
  if (who === 'me') {
    if (!me) return { ok: false, error: 'บัญชีนี้ยังไม่มีรหัสงานเสีย (staff1/2/3) ให้แอดมินใส่ในชีต "ผู้ใช้"' };
    who = me;
  } else if (who !== 'machine') return { ok: false, error: 'เลือกว่างานเสียของใคร' };
  const type = who === 'machine' ? 'machine' : 'human';
  const sheets = Math.round(Number(o.sheets_a3) * 100) / 100;
  const note = String(o.note || '').trim().slice(0, 300);
  if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, error: 'เดือนไม่ถูกต้อง' };
  if (WASTE_WHO.indexOf(who) < 0) return { ok: false, error: 'เลือกว่างานเสียของใคร' };
  if (WASTE_CAUSES[type].indexOf(o.cause) < 0) return { ok: false, error: 'เลือกสาเหตุ' };
  if (WASTE_MATERIALS.indexOf(o.material) < 0) return { ok: false, error: 'เลือกวัสดุ' };
  if (WASTE_COLORS.indexOf(o.color) < 0) return { ok: false, error: 'เลือกสี' };
  if (!(sheets > 0)) return { ok: false, error: 'จำนวนต้องมากกว่า 0' };
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = wasteSheet_();
    const mine = (rec) => rec.who === 'machine' || (me && rec.who === me);
    if (body.merge_into) {
      const r = wasteFind_(sh, body.merge_into);
      if (!r) return { ok: false, error: 'ไม่พบรายการเดิม (อาจถูกลบไปแล้ว)' };
      const old = wasteRec_(sh.getRange(r, 1, 1, WASTE_WIDTH).getValues()[0]);
      if (old.who !== who) return { ok: false, error: 'รวมได้เฉพาะรายการของคนเดียวกัน' };
      const total = Math.round((old.sheets_a3 + sheets) * 100) / 100;
      const notes = [old.note, note].filter(Boolean).join(' / ');
      const by = [old.recorded_by, body.by].filter((x, i, a) => x && a.indexOf(x) === i).join(', ');
      sh.getRange(r, 7, 1, 2).setValues([[total, notes]]);
      sh.getRange(r, 10).setValue(by);
      return { ok: true, merged: true, item: Object.assign(old, { sheets_a3: total, note: notes, recorded_by: by }) };
    }
    let r = 0, at = new Date().toISOString();
    if (body.id) {
      r = wasteFind_(sh, body.id);
      if (!r) return { ok: false, error: 'ไม่พบรายการนี้ (อาจถูกลบไปแล้ว)' };
      if (!mine(wasteRec_(sh.getRange(r, 1, 1, WASTE_WIDTH).getValues()[0]))) return { ok: false, error: 'แก้ได้เฉพาะงานเสียของตัวเองหรือของเครื่อง' };
      at = String(body.id);
    } else {
      r = Math.max(sh.getLastRow(), 1) + 1;
    }
    const row = [month, type, who, o.cause, o.material, o.color, sheets, note, at, body.by || ''];
    sh.getRange(r, 1, 1, row.length).setValues([row]);
    return { ok: true, item: wasteRec_(row) };
  } finally {
    lock.releaseLock();
  }
}

function wasteDelete_(body) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = wasteSheet_();
    const r = wasteFind_(sh, body.id);
    if (!r) return { ok: true, missing: true };
    const rec = wasteRec_(sh.getRange(r, 1, 1, WASTE_WIDTH).getValues()[0]);
    const me = body.user ? authPublic_(body.user).staff : '';
    if (rec.who !== 'machine' && rec.who !== me) return { ok: false, error: 'ลบได้เฉพาะงานเสียของตัวเองหรือของเครื่อง' };
    const trash = getSheet_(WASTE_NAME + '-ลบแล้ว', WASTE_HEADER.concat(['recorded_by', 'deleted_by', 'deleted_at']));
    trash.getRange('A:A').setNumberFormat('@');
    trash.getRange('I:I').setNumberFormat('@');
    trash.appendRow(sh.getRange(r, 1, 1, WASTE_WIDTH).getValues()[0].concat([body.by || '', new Date()]));
    sh.deleteRow(r);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

// ================= ข้อมูลให้แดชบอร์ดเวอร์ชั่นเต็มบนเว็บ (dashboard.html) =================
// ส่งไฟล์ *full_month*.csv ในโฟลเดอร์ Drive ที่แก้ไขหลังวันที่ since (yyyy-MM-dd) เดือนละไฟล์
// ตัดชื่อผู้ซื้อ (คอลัมน์ที่ 4) ออกก่อนส่ง เพราะหน้าเว็บเป็นสาธารณะ
function dashFiles_(since) {
  const sinceMs = /^\d{4}-\d{2}-\d{2}$/.test(since || '') ? new Date(since + 'T00:00:00+07:00').getTime() + 864e5 : 0;
  const best = {};
  const it = DriveApp.getFolderById(SALES_FOLDER_ID).getFiles();
  while (it.hasNext()) {
    const f = it.next();
    const name = f.getName();
    if (!/full_month/i.test(name) || !/\.csv$/i.test(name)) continue;
    const t = f.getLastUpdated().getTime();
    if (t < sinceMs) continue;
    const text = f.getBlob().getDataAsString('UTF-8').replace(/^\uFEFF/, '');
    const rows = Utilities.parseCsv(text);
    let month = '', orderRows = 0;
    rows.forEach(r => {
      const m = String(r[0] || '').match(/(\d{4}-\d{2})-\d{2}\s+to\s+/);
      if (m && !month) month = m[1];
      if (/^(Shopee|TikTok Shop|Line)$/.test(String(r[0] || '').trim())) { orderRows++; if (r.length > 3) r[3] = ''; }
    });
    if (!month || !orderRows) continue; // ไฟล์สรุปที่ไม่มีรายการออเดอร์ ไม่ส่ง
    const cur = best[month];
    if (!cur || t > cur.t) best[month] = { t: t, name: name, text: dashCsv_(rows), updated: Utilities.formatDate(new Date(t), 'Asia/Bangkok', 'yyyy-MM-dd') };
  }
  const files = Object.keys(best).sort().map(k => ({ name: best[k].name, text: best[k].text, updated: best[k].updated }));
  return { ok: true, files: files };
}

function dashCsv_(rows) {
  return rows.map(r => r.map(v => {
    v = String(v == null ? '' : v);
    return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }).join(',')).join('\n') + '\n';
}
