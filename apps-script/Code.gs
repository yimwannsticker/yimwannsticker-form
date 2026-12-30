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
const USERS_HEADER = ['อีเมล', 'ชื่อ', 'รหัสงานเสีย', 'ใช้งานได้', 'หมายเหตุ', 'สิทธิ์', 'คอม Line'];
const SESS_NAME = 'ล็อคอิน';
const SESS_HEADER = ['token_hash', 'อีเมล', 'ชื่อ', 'ล็อคอินเมื่อ', 'อุปกรณ์', 'ใช้ล่าสุด'];
const LOG_NAME = 'บันทึกการใช้งาน';
const LOG_HEADER = ['เวลา', 'ชื่อ', 'อีเมล', 'การกระทำ', 'รายละเอียด', 'ข้อมูลเดิม', 'ข้อมูลใหม่'];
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
    if (p.action === 'me_stats') return json_(meStats_(user, p.month));
    if (/^admin_/.test(p.action || '')) {
      if (!user.owner) return json_({ ok: false, error: 'เฉพาะเจ้าของร้าน' });
      if (p.action === 'admin_list') return json_(adminList_());
      if (p.action === 'admin_log') return json_(adminLog_(p));
    }
    if (p.action === 'line_comm') return json_(lineComm_(user, p.month));
    if (p.action === 'reprint_list') return json_(reprintList_());
    if (p.action === 'reprint_cards') return json_(reprintCards_());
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
    if (body.action === 'auth_logout') { log_(user, 'ออกจากระบบ', '', '', ''); return json_(authLogout_(body.token)); }
    if (/^admin_/.test(body.action)) {
      if (!user.owner) return json_({ ok: false, error: 'เฉพาะเจ้าของร้าน' });
      AUDIT_ = {};
      const res = adminPost_(body, user);
      return json_(res);
    }
    delete body.token;
    // ชื่อคนทำ มาจากบัญชีที่ล็อคอินเท่านั้น (ไม่เชื่อชื่อที่ส่งมาจากเครื่อง)
    body.by = user.name;
    body.user = user;
    if (body.action === 'add' && body.record) body.record.employee = user.name;
    AUDIT_ = {};
    const out = doPostInner_(body, user);
    try {
      const r = JSON.parse(out.getContent());
      if (r.ok && !r.duplicate && !r.missing && !r.already) audit_(user, body, r);
    } catch (err) {}
    return out;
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
  const sh = getSheet_(USERS_NAME, USERS_HEADER);
  if (sh.getLastColumn() < USERS_HEADER.length) sh.getRange(1, 1, 1, USERS_HEADER.length).setValues([USERS_HEADER]).setFontWeight('bold');
  return sh;
}
const isOwnerRole_ = v => /^(เจ้าของ|owner)$/i.test(String(v || '').trim());

function usersMap_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('users_v1');
  if (hit) return JSON.parse(hit);
  const sh = usersSheet_();
  const last = sh.getLastRow();
  const map = {};
  if (last >= 2) {
    sh.getRange(2, 1, last - 1, USERS_HEADER.length).getValues().forEach((r, i) => {
      const email = normEmail_(r[0]);
      const name = String(r[1] || '').trim();
      if (!email || !name) return;
      const off = r[3] === false || /^(false|no|ไม่|ปิด)$/i.test(String(r[3]).trim());
      map[email] = { email: email, name: name, staff: String(r[2] || '').trim().toLowerCase(), active: !off,
        owner: isOwnerRole_(r[5]), lineComm: r[6] === true || /^(true|ใช่|yes)$/i.test(String(r[6]).trim()), row: i + 2 };
    });
  }
  cache.put('users_v1', JSON.stringify(map), 60); // แก้ชีตแล้วมีผลภายใน 1 นาที
  return map;
}

function authPublic_(u) {
  return { email: u.email, name: u.name, staff: /^staff[123]$/.test(u.staff) ? u.staff : '', owner: !!u.owner, lineComm: !!u.lineComm };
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
    getSheet_(SESS_NAME, SESS_HEADER).appendRow([sha256_(token), u.email, u.name, new Date(), String(body.device || '').slice(0, 120), new Date()]);
    log_(u, 'ล็อคอิน', String(body.device || ''), '', '');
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
    for (let i = 0; i < rows.length; i++) if (rows[i][0] === hash) {
      email = normEmail_(rows[i][1]);
      try { sh.getRange(i + 2, 6).setValue(new Date()); } catch (err) {} // ใช้ล่าสุด (อัปเดตทุก ~5 นาที)
      break;
    }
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

// ================= สิทธิ์ / บันทึกการใช้งาน / เจ้าของร้าน / ของฉัน =================
let AUDIT_ = {};

// แก้/ลบได้ถ้าเป็นของตัวเอง หรือเป็นเจ้าของร้าน (ไม่รู้ว่าใครทำ = ใครก็ได้)
function canTouch_(user, ownerName) {
  if (!user) return true;
  if (user.owner) return true;
  const n = String(ownerName || '').trim();
  return !n || n === user.name;
}

function meterSummary_(v) {
  const parts = [];
  FIELDS.forEach((f, i) => { const n = Number(v[2 + i]) || 0; if (n) parts.push(f[1].replace(' (แผ่น)', '') + ' ' + n); });
  const ts = v[0] instanceof Date ? Utilities.formatDate(v[0], 'Asia/Bangkok', 'dd/MM/yyyy HH:mm') : String(v[0]);
  return v[1] + ' · ' + ts + ' · ' + parts.join(', ');
}

function log_(user, action, detail, before, after) {
  const str = v => v === '' || v == null ? '' : (typeof v === 'string' ? v : JSON.stringify(v)).slice(0, 3000);
  try {
    const sh = getSheet_(LOG_NAME, LOG_HEADER);
    sh.appendRow([new Date(), user ? user.name : '', user ? user.email : '', action, str(detail), str(before), str(after)]);
  } catch (err) {}
}

const AUDIT_LABELS = {
  add: 'บันทึกมิเตอร์', trash: 'ลบมิเตอร์ (ไปถังขยะ)', restore: 'กู้คืนมิเตอร์',
  pack_upload: 'อัปใบปะ', pack_done: 'แพ็คเสร็จ', pack_undo: 'ยกเลิกการแพ็ค', pack_check: 'เช็คออเดอร์รอจัดส่ง',
  sales_target: 'ตั้งเป้ายอดขาย', sales_daily: 'อัปยอดรายวัน', sales_upsert: 'อัปยอดขาย',
  line_save: 'บันทึกออเดอร์ Line', line_delete: 'ลบออเดอร์ Line', line_refund: 'บันทึกคืนเงิน Line',
  reprint_add: 'บันทึกแผ่นขาด (ปริ้นเพิ่ม)', reprint_update: 'แก้จำนวนแผ่นขาด', reprint_delete: 'ลบรายการปริ้นเพิ่ม',
  reprint_done: 'ปริ้นเพิ่มเสร็จ', reprint_undo: 'ยกเลิก "ปริ้นแล้ว"', reprint_card_add: 'เพิ่มลายการ์ดใหม่',
  waste_save: 'บันทึกงานเสีย', waste_delete: 'ลบงานเสีย',
};

function audit_(user, body, res) {
  const a = body.action;
  let label = AUDIT_LABELS[a] || a, detail = '', after = '';
  if (a === 'add') { detail = 'รวม ' + Object.keys(body.record.totals || {}).reduce((s, k) => s + (Number(body.record.totals[k]) || 0), 0) + ' แผ่น'; after = body.record.totals; }
  else if (a === 'trash' || a === 'restore') detail = body.id;
  else if (a === 'pack_upload') detail = (body.orders || []).length + ' กล่อง';
  else if (a === 'pack_check') detail = res.summary ? (body.items || []).length + ' ออเดอร์ · แพ็คแล้ว ' + res.summary.packed + ' · ยังไม่แพ็ค ' + res.summary.waiting + ' · ไม่มีในระบบ ' + res.summary.none : '';
  else if (a === 'pack_done' || a === 'pack_undo') detail = body.tracking;
  else if (a === 'sales_target') { detail = body.month; after = String(body.target || ''); }
  else if (a === 'sales_daily' || a === 'sales_upsert') { detail = (body.months || []).map(m => m.month).join(', '); after = body.months; }
  else if (a === 'line_save') {
    const its = res.items || [res.order || {}];
    if (body.order && (body.order.group || body.order.id)) label = 'แก้ออเดอร์ Line';
    detail = '[' + (res.group || (its[0] || {}).id || '') + '] ' + ((its[0] || {}).customer || '') + ' · ' +
      its.map(x => x.job + ' ' + (x.type || '') + ' ' + x.qty + ' แผ่น').join(' + ');
    after = its.length === 1 ? its[0] : its;
  }
  else if (a === 'line_delete') {
    const b = Array.isArray(AUDIT_.before) ? AUDIT_.before : AUDIT_.before ? [AUDIT_.before] : [];
    detail = '[' + (b[0] ? b[0].group : body.id) + '] ' + (b[0] ? b[0].customer + ' · ' + b.map(x => x.job + ' ' + x.qty + ' แผ่น').join(' + ') : '');
  }
  else if (a === 'line_refund') { detail = '[' + (AUDIT_.before ? AUDIT_.before.group : body.id) + '] ' + (AUDIT_.before ? AUDIT_.before.customer : '') + ' · คืน ' + (Number(body.amount) || 0) + ' บาท · ' + String(body.note || ''); after = { refund: Number(body.amount) || 0, note: body.note || '' }; }
  else if (a === 'waste_save') {
    if (body.merge_into) label = 'รวมงานเสียเข้ารายการเดิม'; else if (body.id) label = 'แก้งานเสีย';
    const o = res.item || body.item || {};
    detail = [o.month, o.who, o.cause, o.material, o.color, o.sheets_a3 + ' แผ่น'].join(' · '); after = o;
  }
  else if (a === 'waste_delete') detail = AUDIT_.before ? [AUDIT_.before.who, AUDIT_.before.cause, AUDIT_.before.sheets_a3 + ' แผ่น'].join(' · ') : body.id;
  else if (/^reprint_/.test(a)) { detail = res.detail || ''; }
  if (AUDIT_.after) after = AUDIT_.after;
  log_(user, label, detail, AUDIT_.before || '', after);
}

// ---------- เจ้าของร้าน ----------
function adminList_() {
  const sh = usersSheet_();
  const last = sh.getLastRow();
  const users = last < 2 ? [] : sh.getRange(2, 1, last - 1, USERS_HEADER.length).getValues().map((r, i) => ({
    row: i + 2, email: normEmail_(r[0]), name: String(r[1] || '').trim(), staff: String(r[2] || '').trim().toLowerCase(),
    active: !(r[3] === false || /^(false|no|ไม่|ปิด)$/i.test(String(r[3]).trim())), note: String(r[4] || ''), owner: isOwnerRole_(r[5]),
    lineComm: r[6] === true || /^(true|ใช่|yes)$/i.test(String(r[6]).trim()),
  })).filter(u => u.email || u.name);
  const ss = getSheet_(SESS_NAME, SESS_HEADER);
  const sl = ss.getLastRow();
  const iso = v => v instanceof Date ? v.toISOString() : (v ? String(v) : '');
  const sessions = sl < 2 ? [] : ss.getRange(2, 1, sl - 1, SESS_HEADER.length).getValues().filter(r => r[0]).map(r => ({
    sid: String(r[0]).slice(0, 12), email: normEmail_(r[1]), name: String(r[2] || ''), at: iso(r[3]), device: String(r[4] || ''), seen: iso(r[5]),
  })).reverse();
  return { ok: true, users: users, sessions: sessions };
}

function adminLog_(p) {
  const sh = getSheet_(LOG_NAME, LOG_HEADER);
  const last = sh.getLastRow();
  if (last < 2) return { ok: true, items: [] };
  const n = Math.min(last - 1, 2000);
  const who = String(p.who || ''), q = String(p.q || '').toLowerCase();
  const items = [];
  const rows = sh.getRange(last - n + 1, 1, n, LOG_HEADER.length).getValues();
  for (let i = rows.length - 1; i >= 0 && items.length < 300; i--) {
    const r = rows[i];
    if (who && String(r[1]) !== who) continue;
    if (q && r.slice(3, 7).join(' ').toLowerCase().indexOf(q) < 0) continue;
    items.push({ at: r[0] instanceof Date ? r[0].toISOString() : String(r[0]), name: String(r[1]), action: String(r[3]),
      detail: String(r[4]), before: String(r[5]), after: String(r[6]) });
  }
  return { ok: true, items: items };
}

function adminPost_(body, me) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (body.action === 'admin_user_save') {
      const u = body.u || {};
      const email = normEmail_(u.email), name = String(u.name || '').trim();
      const staff = /^staff[123]$/.test(u.staff) ? u.staff : '';
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: 'อีเมลไม่ถูกต้อง' };
      if (!name) return { ok: false, error: 'ใส่ชื่อ' };
      const sh = usersSheet_();
      const last = sh.getLastRow();
      const rows = last < 2 ? [] : sh.getRange(2, 1, last - 1, USERS_HEADER.length).getValues();
      let row = Number(u.row) || 0;
      if (row && (row < 2 || row > last)) return { ok: false, error: 'ไม่พบแถวนี้' };
      for (let i = 0; i < rows.length; i++) {
        if (i + 2 === row) continue;
        if (normEmail_(rows[i][0]) === email) return { ok: false, error: 'อีเมลนี้มีอยู่แล้ว (' + rows[i][1] + ')' };
        if (staff && String(rows[i][2]).trim().toLowerCase() === staff && normEmail_(rows[i][0])) return { ok: false, error: staff + ' เป็นของ ' + rows[i][1] + ' อยู่แล้ว' };
      }
      const before = row ? rows[row - 2] : null;
      if (before) before.length = USERS_HEADER.length;
      const isMe = before && normEmail_(before[0]) === me.email;
      if (isMe && (!u.active || !u.owner)) return { ok: false, error: 'ปิดสิทธิ์หรือถอดสิทธิ์เจ้าของของตัวเองไม่ได้' };
      if (isMe && email !== me.email) return { ok: false, error: 'เปลี่ยนอีเมลของตัวเองไม่ได้ (จะล็อคอินไม่ได้)' };
      const vals = [email, name, staff, !!u.active, String(u.note || ''), u.owner ? 'เจ้าของ' : '', !!u.lineComm];
      if (!row) { row = Math.max(sh.getLastRow(), 1) + 1; }
      sh.getRange(row, 1, 1, vals.length).setValues([vals]);
      CacheService.getScriptCache().remove('users_v1');
      const obj = v => ({ อีเมล: v[0], ชื่อ: v[1], รหัสงานเสีย: v[2], ใช้งานได้: v[3], หมายเหตุ: v[4], สิทธิ์: v[5], คอมLine: v[6] });
      log_(me, before ? 'แก้ผู้ใช้' : 'เพิ่มผู้ใช้', name + ' · ' + email, before ? obj(before) : '', obj(vals));
      return { ok: true };
    }
    if (body.action === 'admin_kick') {
      const sid = String(body.sid || '');
      if (sid.length < 12) return { ok: false, error: 'ไม่พบเครื่องนี้' };
      const sh = getSheet_(SESS_NAME, SESS_HEADER);
      const last = sh.getLastRow();
      const rows = last < 2 ? [] : sh.getRange(2, 1, last - 1, 5).getValues();
      let n = 0;
      for (let i = rows.length - 1; i >= 0; i--) {
        if (String(rows[i][0]).slice(0, 12) !== sid) continue;
        CacheService.getScriptCache().remove('sess_' + rows[i][0]);
        log_(me, 'บังคับออกจากระบบ', rows[i][2] + ' · ' + rows[i][4], '', '');
        sh.deleteRow(i + 2);
        n++;
      }
      return n ? { ok: true } : { ok: false, error: 'ไม่พบเครื่องนี้ (อาจออกไปแล้ว)' };
    }
    if (body.action === 'admin_line_confirm') return lineConfirm_(body, me);
    if (body.action === 'admin_line_close') return lineClose_(body, me, true);
    if (body.action === 'admin_line_reopen') return lineClose_(body, me, false);
    return { ok: false, error: 'unknown action' };
  } finally {
    lock.releaseLock();
  }
}

// ---------- ของฉันเดือนนี้ / อัตรางานเสีย ----------
const monthOf_ = v => v instanceof Date ? Utilities.formatDate(v, 'Asia/Bangkok', 'yyyy-MM') : String(v || '').slice(0, 7);

// ยอดพิมพ์ (แผ่น) ของแต่ละคนในเดือน จากชีตบันทึกมิเตอร์ · _total = ทั้งร้าน
function meterByName_(month) {
  const out = { _total: 0 };
  readRows_(getSheet_(), HEADER.length).forEach(r => {
    if (monthOf_(r[0]) !== month) return;
    const t = Number(r[2 + FIELDS.length]) || 0;
    out[String(r[1])] = (out[String(r[1])] || 0) + t;
    out._total += t;
  });
  return out;
}

function meStats_(user, month) {
  if (!/^\d{4}-\d{2}$/.test(month || '')) month = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM');
  const me = authPublic_(user);
  // พิมพ์
  const fields = {}; let printed = 0; const days = {};
  readRows_(getSheet_(), HEADER.length).forEach(r => {
    if (monthOf_(r[0]) !== month || String(r[1]) !== user.name) return;
    FIELDS.forEach((f, i) => { const n = Number(r[2 + i]) || 0; if (n) fields[f[1].replace(' (แผ่น)', '')] = (fields[f[1].replace(' (แผ่น)', '')] || 0) + n; });
    printed += Number(r[2 + FIELDS.length]) || 0;
    days[Utilities.formatDate(new Date(r[0]), 'Asia/Bangkok', 'yyyy-MM-dd')] = 1;
  });
  // แพ็ค
  let packed = 0, packedSheets = 0;
  [PACK_NAME, PACK_NAME + '-ล้างแล้ว'].forEach(n => {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(n);
    if (!sh || sh.getLastRow() < 2) return;
    sh.getRange(2, 1, sh.getLastRow() - 1, 8).getValues().forEach(r => {
      if (String(r[6]) !== user.name || !r[7] || monthOf_(r[7] instanceof Date ? r[7] : new Date(r[7])) !== month) return;
      packed++; packedSheets += Number(r[3]) || 0;
    });
  });
  // งานเสีย
  let wasteMine = 0, wasteMachineRec = 0;
  wasteRows_(wasteSheet_()).filter(r => r[8]).map(wasteRec_).forEach(o => {
    if (o.month !== month) return;
    if (me.staff && o.who === me.staff) wasteMine += o.sheets_a3;
    if (o.who === 'machine' && o.recorded_by.split(', ').indexOf(user.name) >= 0) wasteMachineRec += o.sheets_a3;
  });
  // ออเดอร์ Line ที่กรอก
  let lineN = 0, lineAmt = 0;
  const lineSeen = {};
  const lsh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(LINE_NAME);
  if (lsh) lineRows_(lsh).forEach(r => {
    if (!r[0]) return;
    const o = lineRec_(r);
    if (o.by !== user.name || o.date.slice(0, 7) !== month) return;
    if (!lineSeen[o.group]) { lineSeen[o.group] = 1; lineN++; }
    lineAmt += o.amount;
  });
  const r2 = n => Math.round(n * 100) / 100;
  return { ok: true, month: month, user: me, printed: printed, printedFields: fields, printDays: Object.keys(days).length,
    packed: packed, packedSheets: packedSheets, wasteMine: r2(wasteMine), wasteMachineRecorded: r2(wasteMachineRec),
    wasteRate: printed ? r2(wasteMine / printed * 100) : null, line: { orders: lineN, amount: r2(lineAmt) } };
}

// ================= ค่าคอม Line (แอดมิน) =================
// ฐาน = ยอดขาย (ไม่รวมค่าส่งและ VAT) ของออเดอร์ที่ยืนยันยอดโอนแล้ว − ยอดคืนเงิน · คิดขั้นบันไดเฉพาะส่วน
// [เพดานของช่วง, %] — แก้ที่นี่เมื่อทบทวนช่วงยอดขาย (ทุก 12 เดือน)
const LINE_COMM_TIERS = [[10000, 1], [25000, 2], [50000, 3], [100000, 4], [null, 5]];
const LINE_CLOSE_NAME = 'ปิดยอดคอม Line';
const LINE_CLOSE_HEADER = ['เดือน', 'สถานะ', 'ฐานคอม (บาท)', 'ค่าคอม (บาท)', 'ออเดอร์ที่นับ', 'ออเดอร์รอตรวจ', 'ยอดรอตรวจ', 'คืนเงิน',
  'รายละเอียด (JSON)', 'ปิดโดย', 'ปิดเมื่อ'];
const r2_ = n => Math.round((Number(n) || 0) * 100) / 100;

function lineCommCalc_(base) {
  const rows = [];
  let prev = 0, total = 0;
  for (let i = 0; i < LINE_COMM_TIERS.length; i++) {
    const cap = LINE_COMM_TIERS[i][0], rate = LINE_COMM_TIERS[i][1];
    const upper = cap == null ? base : Math.min(base, cap);
    if (upper > prev) {
      const part = r2_(upper - prev), c = r2_(part * rate / 100);
      rows.push({ from: prev, to: cap, rate: rate, part: part, comm: c });
      total += c;
    }
    if (cap == null || base <= cap) break;
    prev = cap;
  }
  return { commission: r2_(total), tiers: rows };
}

function lineClosedMonths_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(LINE_CLOSE_NAME);
  const out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, LINE_CLOSE_HEADER.length).getValues().forEach(r => {
    if (String(r[1]) !== 'ปิด') return;
    out[String(r[0])] = { base: Number(r[2]) || 0, commission: Number(r[3]) || 0, orders: Number(r[4]) || 0,
      by: String(r[9] || ''), at: r[10] ? new Date(r[10]).toISOString() : '' };
  });
  return out;
}

// ยอดโอนที่ควรได้รับของออเดอร์ (ถ้าไม่ได้กรอกยอดโอน = ยอดขาย + VAT + ค่าส่ง)
const lineExpected_ = o => o.paid != null ? o.paid : r2_(o.amount + o.vat + o.ship);

function lineCommData_(month) {
  const sh = lineSheet_();
  const orders = lineRows_(sh).filter(r => r[0]).map(lineRec_).filter(o => o.date.slice(0, 7) === month);
  // นับเป็นออเดอร์ (กลุ่ม) · ยอดขาย = ผลรวมทุกรายการ · คืนเงินไม่เกินยอดขายของออเดอร์
  const groups = {};
  orders.forEach(o => {
    const g = groups[o.group] = groups[o.group] || { pay: o.pay, amount: 0, refund: 0 };
    g.amount += o.amount; g.refund += o.refund;
  });
  let sales = 0, refund = 0, pendN = 0, pendAmt = 0, n = 0;
  Object.keys(groups).forEach(k => {
    const g = groups[k];
    if (g.pay) { sales += g.amount; refund += Math.min(g.refund, g.amount); n++; }
    else { pendN++; pendAmt += g.amount; }
  });
  const base = Math.max(0, r2_(sales - refund));
  const calc = lineCommCalc_(base);
  return { month: month, orders: orders, sales: r2_(sales), refund: r2_(refund), base: base, commission: calc.commission,
    tiers: calc.tiers, counted: n, pending: pendN, pendingAmount: r2_(pendAmt) };
}

function lineComm_(user, month) {
  if (!user.owner && !user.lineComm) return { ok: false, error: 'ไม่มีสิทธิ์ดูค่าคอม Line' };
  if (!/^\d{4}-\d{2}$/.test(month || '')) month = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM');
  const d = lineCommData_(month);
  const closed = lineClosedMonths_()[month] || null;
  const out = { ok: true, month: month, sales: d.sales, refund: d.refund, base: d.base, commission: d.commission, tiers: d.tiers,
    counted: d.counted, pending: d.pending, pendingAmount: d.pendingAmount, closed: closed,
    tiersRule: LINE_COMM_TIERS, expected: {} };
  // สิ่งที่ควรดู (ไม่ต้องไล่ทีละออเดอร์)
  const edits = {};
  const lsh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(LOG_NAME);
  if (lsh && lsh.getLastRow() > 1) {
    const n = Math.min(lsh.getLastRow() - 1, 8000);
    lsh.getRange(lsh.getLastRow() - n + 1, 4, n, 2).getValues().forEach(r => {
      if (String(r[0]) !== 'แก้ออเดอร์ Line') return;
      const m = String(r[1]).match(/^\[([^\]]+)\]/);
      if (m) edits[m[1]] = (edits[m[1]] || 0) + 1;
    });
  }
  const deleted = [];
  const tsh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(LINE_NAME + '-ลบแล้ว');
  if (tsh && tsh.getLastRow() > 1) {
    const w = Math.max(tsh.getLastColumn(), LINE_HEADER.length + 2);
    const all = tsh.getRange(1, 1, tsh.getLastRow(), w).getValues();
    // แถวที่ลบไว้มีหลายรุ่น (คอลัมน์ไม่เท่ากัน) → หา "ลบโดย" จากค่าวันที่ต่อท้าย: ช่องก่อนช่องสุดท้ายที่มีค่า
    all.slice(1).forEach(r => {
      if (!r[0]) return;
      const o = lineRec_(r.slice(0, LINE_HEADER.length));
      if (o.date.slice(0, 7) !== month) return;
      let lastIdx = r.length - 1;
      while (lastIdx > 0 && (r[lastIdx] === '' || r[lastIdx] == null)) lastIdx--;
      const by = r[lastIdx] instanceof Date ? String(r[lastIdx - 1] || '') : '';
      const same = deleted.find(x => x.group === o.group); // ออเดอร์หลายรายการ = 1 ออเดอร์ที่ถูกลบ
      if (same) same.amount = r2_(same.amount + o.amount);
      else deleted.push({ id: o.id, group: o.group, customer: o.customer, amount: o.amount, by: by });
    });
  }
  out.edits = edits;
  out.deleted = deleted;
  out.orders = d.orders.map(o => Object.assign({}, o, { expected: lineExpected_(o), edits: edits[o.group] || edits[o.id] || 0 }));
  if (!user.owner) out.orders.forEach(o => { delete o.slip; });
  return out;
}

// เจ้าของร้านยืนยันยอดโอน: items = [{id, method: 'bank'|'manual'|'', ref}]
function lineConfirm_(body, me) {
  const items = Array.isArray(body.items) ? body.items : [];
  if (!items.length) return { ok: false, error: 'ไม่มีรายการ' };
  const sh = lineSheet_();
  const stamp = me.name + ' ' + Utilities.formatDate(new Date(), 'Asia/Bangkok', 'dd/MM/yyyy HH:mm');
  let n = 0;
  const done = {};
  items.forEach(it => {
    // ยืนยันทั้งออเดอร์ (ทุกรายการในกลุ่ม)
    const rows = lineGroupRows_(sh, it.group || it.id);
    if (!rows.length) return;
    const g = String(rows[0].vals[23] || rows[0].vals[0]);
    if (done[g]) return;
    done[g] = 1;
    const method = it.method === 'bank' || it.method === 'manual' ? it.method : '';
    const before = rows[0].vals.slice(17, 20);
    rows.forEach(x => sh.getRange(x.row, 18, 1, 3).setValues([[method, method ? stamp : '', method ? String(it.ref || '').slice(0, 120) : '']]));
    log_(me, method ? (method === 'bank' ? 'ยืนยันยอดโอน (ตรงกับธนาคาร)' : 'ยืนยันยอดโอน (เจ้าของยืนยันเอง)') : 'ยกเลิกยืนยันยอดโอน',
      '[' + g + '] ' + rows[0].vals[2] + ' · ' + String(it.ref || ''), before[0] ? { สถานะ: before[0], โดย: before[1], อ้างอิง: before[2] } : '', '');
    n++;
  });
  return { ok: true, count: n };
}

// ปิดยอด (open=true) / เปิดใหม่ (open=false)
function lineClose_(body, me, close) {
  const month = String(body.month || '');
  if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, error: 'เดือนไม่ถูกต้อง' };
  const sh = getSheet_(LINE_CLOSE_NAME, LINE_CLOSE_HEADER);
  const last = sh.getLastRow();
  let row = 0;
  if (last >= 2) sh.getRange(2, 1, last - 1, 1).getValues().forEach((r, i) => { if (String(r[0]) === month) row = i + 2; });
  if (!close) {
    if (!row) return { ok: false, error: 'เดือนนี้ยังไม่ได้ปิดยอด' };
    sh.getRange(row, 2).setValue('เปิด');
    log_(me, 'เปิดยอดคอม Line ใหม่', month, '', '');
    return { ok: true };
  }
  const d = lineCommData_(month);
  const vals = [month, 'ปิด', d.base, d.commission, d.counted, d.pending, d.pendingAmount, d.refund,
    JSON.stringify({ sales: d.sales, tiers: d.tiers }), me.name, new Date()];
  if (!row) row = Math.max(last, 1) + 1;
  sh.getRange(row, 1).setNumberFormat('@');
  sh.getRange(row, 1, 1, vals.length).setValues([vals]);
  log_(me, 'ปิดยอดคอม Line', month + ' · ฐาน ' + d.base + ' · คอม ' + d.commission, '', { base: d.base, commission: d.commission, counted: d.counted, pending: d.pending });
  return { ok: true, base: d.base, commission: d.commission };
}

function lineRefund_(body) {
  const amt = r2_(body.amount);
  if (!(amt >= 0)) return { ok: false, error: 'ยอดคืนเงินไม่ถูกต้อง' };
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = lineSheet_();
    const rows = lineGroupRows_(sh, body.group || body.id);
    if (!rows.length) return { ok: false, error: 'ไม่พบออเดอร์นี้' };
    const recs = rows.map(x => lineRec_(x.vals));
    const o = recs[0];
    const owner = !!(body.user && body.user.owner);
    if (body.user && !canTouch_(body.user, o.by)) return { ok: false, error: 'บันทึกคืนเงินได้เฉพาะออเดอร์ที่ตัวเองกรอก' };
    if (lineClosedMonths_()[o.date.slice(0, 7)] && !owner) return { ok: false, error: 'เดือนนี้ปิดยอดแล้ว แก้ได้เฉพาะเจ้าของร้าน' };
    const total = r2_(recs.reduce((t, r) => t + r.amount + r.vat + r.ship, 0));
    if (amt > total) return { ok: false, error: 'คืนเงินเกินยอดที่ลูกค้าจ่าย' };
    AUDIT_.before = o;
    const note = amt ? [String(body.note || '').trim().slice(0, 200), body.by || '', Utilities.formatDate(new Date(), 'Asia/Bangkok', 'dd/MM/yyyy HH:mm')].filter(Boolean).join(' · ') : '';
    // คืนเงินของทั้งออเดอร์ เก็บที่แถวแรกของกลุ่ม
    rows.forEach((x, i) => sh.getRange(x.row, 21, 1, 2).setValues([i === 0 ? [amt || '', note] : ['', '']]));
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

// สลิปเก็บในโฟลเดอร์ "สลิป Line" ของ Drive เจ้าของสคริปต์ (ไม่แชร์) · คืนลิงก์ไฟล์
function lineSaveSlip_(dataUrl, id, date, customer) {
  const m = String(dataUrl).match(/^data:(image\/(jpeg|png|webp));base64,(.+)$/);
  if (!m) throw 'ไฟล์ไม่ใช่รูป';
  const bytes = Utilities.base64Decode(m[3]);
  if (bytes.length > 3 * 1024 * 1024) throw 'รูปใหญ่เกิน 3MB';
  const it = DriveApp.getFoldersByName('สลิป Line');
  const folder = it.hasNext() ? it.next() : DriveApp.createFolder('สลิป Line');
  const name = date + '_' + String(customer || '').replace(/[\\/:*?"<>|]/g, '').slice(0, 40) + '_' + id + '.' + (m[2] === 'jpeg' ? 'jpg' : m[2]);
  const file = folder.createFile(Utilities.newBlob(bytes, m[1], name));
  return file.getUrl();
}

// ================= ปริ้นเพิ่ม (แผ่นที่ขาดตอนจัดออเดอร์) =================
// 1 แถว = ลาย 1 ลายที่ขาดในออเดอร์ 1 กล่อง (หรือเพิ่มเองไม่ผูกออเดอร์)
// ชนิด: a5 = แผ่น A5 (4 แผ่น = 1 A3) · card = การ์ด (จำนวนใบ, 25 ใบ = 1 A3) · big = ลายใหญ่ (จำนวนชิ้น, ต่อ A3 ตามช่อง "ต่อ A3")
const REPRINT_NAME = 'ปริ้นเพิ่ม';
const REPRINT_HEADER = ['รหัส', 'บันทึกเมื่อ', 'บันทึกโดย', 'เลขพัสดุ', 'ลาย (SKU)', 'ตะกร้า', 'จำนวน', 'ชนิด', 'ต่อ A3',
  'สถานะ', 'ปริ้นโดย', 'ปริ้นเมื่อ', 'หมายเหตุ'];

function reprintSheet_() {
  const sh = getSheet_(REPRINT_NAME, REPRINT_HEADER);
  sh.getRange('A:A').setNumberFormat('@');
  sh.getRange('D:D').setNumberFormat('@');
  sh.getRange('F:F').setNumberFormat('@');
  return sh;
}

function reprintRec_(r) {
  const iso = v => v instanceof Date ? v.toISOString() : (v ? String(v) : '');
  return { id: String(r[0]), at: iso(r[1]), by: String(r[2] || ''), tracking: String(r[3] || ''), sku: String(r[4] || ''),
    code: String(r[5] || ''), qty: Number(r[6]) || 0, kind: String(r[7] || 'a5'), perA3: Number(r[8]) || 4,
    done: String(r[9]) === 'ปริ้นแล้ว', doneBy: String(r[10] || ''), doneAt: iso(r[11]), note: String(r[12] || '') };
}

function reprintRows_(sh) {
  const last = sh.getLastRow();
  return last < 2 ? [] : sh.getRange(2, 1, last - 1, REPRINT_HEADER.length).getValues();
}

// ค้างปริ้นทั้งหมด + ที่ปริ้นแล้วใน 7 วันล่าสุด
function reprintList_() {
  const since = Date.now() - 7 * 86400000;
  const all = reprintRows_(reprintSheet_()).filter(r => r[0]).map(reprintRec_);
  return { ok: true, items: all.filter(o => !o.done || (o.doneAt && new Date(o.doneAt).getTime() >= since)) };
}

// การ์ดทุก SKU ที่เคยมีในออเดอร์ (ใบปะที่อัปโหลด) + ที่เคยเพิ่มในรายการปริ้นเพิ่ม · ชื่อมี "25 ใบ" / "100 ใบ" = การ์ด
function reprintCards_() {
  // การ์ด = ชื่อมี "25 ใบ" หรือ "แพ็ค25" / "แพ็ค 100"
  const isCard = s => /\d+\s*ใบ|(แพ็?ค|pack)\s*\d+/i.test(s);
  const perOf = k => Number((k.match(/(\d+)\s*ใบ/) || k.match(/(?:แพ็?ค|pack)\s*(\d+)/i) || [])[1]) || 25;
  const norm = s => String(s || '').normalize('NFC').replace(/\u0E4D\u0E32/g, '\u0E33').replace(/\s+/g, ' ').replace(/\s*,\s*/g, ',').trim();
  const seen = {};
  const add = (sku, code) => {
    const k = norm(sku);
    if (!k || !isCard(k) || /ตำหนิ|ตําหนิ/.test(k)) return;
    if (!seen[k]) seen[k] = { sku: k, code: String(code || k.split('-')[0]), per: perOf(k), n: 0 };
    seen[k].n++;
  };
  [PACK_NAME, PACK_NAME + '-ล้างแล้ว'].forEach(name => {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
    if (!sh || sh.getLastRow() < 2) return;
    sh.getRange(2, 9, sh.getLastRow() - 1, 1).getValues().forEach(r => {
      if (!r[0] || !/ใบ|แพ็?ค|pack/i.test(String(r[0]))) return;
      try {
        JSON.parse(r[0]).forEach(it => {
          const seller = /^(Order ID|Package ID)\s*:/i.test(it.sellerSku || '') ? '' : it.sellerSku;
          add(seller || it.sku, it.code);
        });
      } catch (err) {}
    });
  });
  // การ์ดที่เคยเพิ่มในรายการปริ้นเพิ่ม (ชนิด card) + รายการการ์ดที่เพิ่มเอง (แท็บ "รายการการ์ด")
  const addDesign = (sku, code) => {
    const k = norm(sku);
    if (!k) return;
    if (!seen[k]) seen[k] = { sku: k, code: String(code || k.split('-')[0]), per: Number((k.match(/(\d+)\s*ใบ/) || [])[1]) || 25, n: 0 };
  };
  reprintRows_(reprintSheet_()).forEach(r => { if (String(r[7]) === 'card') addDesign(r[4], r[5]); });
  const csh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CARD_LIST_NAME);
  if (csh && csh.getLastRow() > 1) csh.getRange(2, 1, csh.getLastRow() - 1, 2).getValues().forEach(r => { if (r[0]) addDesign(r[0], r[1]); });
  const cards = Object.keys(seen).map(k => seen[k])
    .sort((a, b) => a.code.localeCompare(b.code, 'th', { numeric: true }) || a.sku.localeCompare(b.sku, 'th', { numeric: true }));
  return { ok: true, cards: cards };
}

const CARD_LIST_NAME = 'รายการการ์ด';
const CARD_LIST_HEADER = ['ลายการ์ด', 'ตะกร้า', 'เพิ่มโดย', 'เพิ่มเมื่อ'];

function reprintPost_(body) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = reprintSheet_();
    const rows = reprintRows_(sh);
    const findRow = id => { for (let i = 0; i < rows.length; i++) if (String(rows[i][0]) === String(id)) return i + 2; return 0; };
    const kindOk = k => ['a5', 'card', 'big'].indexOf(k) >= 0;
    if (body.action === 'reprint_add') {
      const items = Array.isArray(body.items) ? body.items : [];
      if (!items.length) return { ok: false, error: 'ไม่มีรายการ' };
      const names = [];
      items.forEach(it => {
        const sku = String(it.sku || '').trim().slice(0, 200);
        const qty = Math.round(Number(it.qty) || 0);
        if (!sku || !(qty > 0)) return;
        const kind = kindOk(it.kind) ? it.kind : 'a5';
        const perA3 = Math.max(1, Math.round(Number(it.perA3) || (kind === 'card' ? 25 : kind === 'big' ? 1 : 4)));
        const tracking = String(it.tracking || '').trim();
        // ลายเดิมในกล่องเดิมที่ยังไม่ปริ้น → แก้จำนวนแทนการเพิ่มแถวซ้ำ
        let r = 0;
        if (tracking) for (let i = 0; i < rows.length; i++) {
          if (String(rows[i][3]) === tracking && String(rows[i][4]) === sku && String(rows[i][9]) !== 'ปริ้นแล้ว') { r = i + 2; break; }
        }
        if (r) {
          sh.getRange(r, 7, 1, 3).setValues([[qty, kind, perA3]]);
          rows[r - 2][6] = qty;
        } else {
          const row = ['P' + Date.now() + Math.random().toString(36).slice(2, 6), new Date(), body.by || '', tracking, sku,
            String(it.code || ''), qty, kind, perA3, '', '', '', String(it.note || '').slice(0, 200)];
          sh.getRange(Math.max(sh.getLastRow(), 1) + 1, 1, 1, row.length).setValues([row]);
          rows.push(row);
        }
        names.push(sku + ' ×' + qty);
      });
      if (!names.length) return { ok: false, error: 'ใส่ลายและจำนวนให้ถูกต้อง' };
      return { ok: true, detail: names.join(', ') };
    }
    if (body.action === 'reprint_card_add') {
      const design = String(body.design || '').normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!design) return { ok: false, error: 'ใส่ชื่อลายการ์ด' };
      const csh = getSheet_(CARD_LIST_NAME, CARD_LIST_HEADER);
      csh.getRange('A:B').setNumberFormat('@');
      const last = csh.getLastRow();
      const have = last < 2 ? [] : csh.getRange(2, 1, last - 1, 1).getValues().map(r => String(r[0]).toLowerCase());
      if (have.indexOf(design.toLowerCase()) < 0) {
        csh.getRange(Math.max(last, 1) + 1, 1, 1, 4).setValues([[design, String(body.code || design.split('-')[0]), body.by || '', new Date()]]);
      }
      return { ok: true, detail: design };
    }
    if (body.action === 'reprint_update' || body.action === 'reprint_delete') {
      const r = findRow(body.id);
      if (!r) return { ok: true, missing: true };
      const o = reprintRec_(rows[r - 2]);
      AUDIT_.before = o;
      const qty = Math.round(Number(body.qty) || 0);
      if (body.action === 'reprint_delete' || qty <= 0) { sh.deleteRow(r); return { ok: true, detail: o.sku + ' ×' + o.qty }; }
      sh.getRange(r, 7).setValue(qty);
      if (body.note != null) sh.getRange(r, 13).setValue(String(body.note).slice(0, 200));
      return { ok: true, detail: o.sku + ' ' + o.qty + ' → ' + qty };
    }
    if (body.action === 'reprint_done' || body.action === 'reprint_undo') {
      const ids = Array.isArray(body.ids) ? body.ids : [];
      const done = body.action === 'reprint_done';
      const names = [];
      ids.forEach(id => {
        const r = findRow(id);
        if (!r) return;
        sh.getRange(r, 10, 1, 3).setValues([done ? ['ปริ้นแล้ว', body.by || '', new Date()] : ['', '', '']]);
        names.push(String(rows[r - 2][4]) + ' ×' + rows[r - 2][6]);
      });
      return names.length ? { ok: true, detail: names.join(', ') } : { ok: true, missing: true };
    }
    return { ok: false, error: 'unknown action' };
  } finally {
    lock.releaseLock();
  }
}

function doGetInner_(e, user) {
  try {
    if (e && e.parameter && e.parameter.action === 'pack_list') return json_(packList_());
    if (e && e.parameter && e.parameter.action === 'pack_search') return json_(packSearch_(e.parameter.q));
    if (e && e.parameter && e.parameter.action === 'line_list') return json_(lineList_(e.parameter.month));
    if (e && e.parameter && e.parameter.action === 'waste_list') return json_(wasteList_(e.parameter.month, user));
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
      if (!canTouch_(user, values[1])) return json_({ ok: false, error: 'ลบได้เฉพาะรายการของตัวเอง (ของ ' + values[1] + ')' });
      AUDIT_.before = meterSummary_(values);
      getSheet_(TRASH_NAME, TRASH_HEADER).appendRow(values.concat([new Date(), body.by || '']));
      sh.deleteRow(row);
      return json_({ ok: true });
    }

    if (body.action === 'restore') {
      const trash = getSheet_(TRASH_NAME, TRASH_HEADER);
      const row = findRow_(trash, body.id);
      if (!row) return json_({ ok: true, missing: true });
      const values = trash.getRange(row, 1, 1, HEADER.length).getValues()[0];
      if (!canTouch_(user, values[1])) return json_({ ok: false, error: 'กู้คืนได้เฉพาะรายการของตัวเอง (ของ ' + values[1] + ')' });
      AUDIT_.after = meterSummary_(values);
      if (!findRow_(sh, body.id)) {
        sh.appendRow(values);
        if (sh.getLastRow() > 2) sh.getRange(2, 1, sh.getLastRow() - 1, HEADER.length).sort(1);
      }
      trash.deleteRow(row);
      return json_({ ok: true });
    }

    if (body.action === 'pack_upload') return json_(packUpload_(body));
    if (body.action === 'pack_check') return json_(packCheck_(body));
    if (body.action === 'pack_done') return json_(packDone_(body));
    if (body.action === 'pack_undo') return json_(packUndo_(body));
    if (body.action === 'sales_upsert') return json_(salesUpsert_(body));
    if (body.action === 'sales_target') return json_(salesTarget_(body));
    if (body.action === 'sales_daily') return json_(salesDaily_(body));
    if (body.action === 'line_save') return json_(lineSave_(body));
    if (body.action === 'line_delete') return json_(lineDelete_(body));
    if (body.action === 'line_refund') return json_(lineRefund_(body));
    if (/^reprint_/.test(body.action)) return json_(reprintPost_(body));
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

// เช็คออเดอร์รอจัดส่ง: body.items = [{ o: เลขคำสั่งซื้อ, t: เลขพัสดุ }] (ไม่มีข้อมูลลูกค้า)
// หาในเช็คแพ็คทุกแถว + แท็บที่ล้างแล้ว · จับคู่ด้วยเลขคำสั่งซื้อก่อน แล้วเลขพัสดุ
function packCheck_(body) {
  const norm = v => String(v || '').replace(/^'/, '').replace(/\s+/g, '').toUpperCase();
  const items = (body.items || []).slice(0, 3000);
  const byO = {}, byT = {};
  const add = (rows, cleared) => rows.forEach(r => {
    const t = norm(r[0]), o = norm(r[1]);
    if (!t) return;
    const rec = { tracking: String(r[0]), orderId: String(r[1]).replace(/^'/, ''), packedBy: String(r[6] || ''),
      packedAt: r[7] ? new Date(r[7]).toISOString() : '', cleared: cleared };
    // แถวที่แพ็คแล้วชนะแถวที่ยังไม่แพ็ค (กรณีอัปใบปะซ้ำ)
    const put = (map, k) => { if (k && (!map[k] || (!map[k].packedBy && (rec.packedBy || map[k].cleared)))) map[k] = rec; };
    put(byO, o); put(byT, t);
  });
  const cs = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PACK_CLEARED_NAME);
  if (cs && cs.getLastRow() > 1) add(cs.getRange(2, 1, cs.getLastRow() - 1, PACK_HEADER.length).getValues(), true);
  add(packRows_(packSheet_()), false);
  const summary = { packed: 0, waiting: 0, none: 0 };
  const results = items.map(it => {
    const o = norm(it.o), t = norm(it.t);
    // วางเลขเอง: ไม่รู้ว่าเป็นเลขอะไร ลองทั้งสองแบบ
    const hit = (o && (byO[o] || byT[o])) || (t && (byT[t] || byO[t])) || null;
    const status = !hit ? 'none' : hit.packedBy ? 'packed' : 'waiting';
    summary[status]++;
    return hit ? Object.assign({ status: status }, hit) : { status: status };
  });
  return { ok: true, results: results, summary: summary };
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
  const cur = sh.getRange(row, 7, 1, 2).getValues()[0];
  if (cur[0] && body.user && !canTouch_(body.user, cur[0])) return { ok: false, error: 'ยกเลิกได้เฉพาะกล่องที่ตัวเองแพ็ค (แพ็คโดย ' + cur[0] + ')' };
  AUDIT_.before = cur[0] ? 'แพ็คโดย ' + cur[0] : '';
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
  AUDIT_.before = String(sh.getRange(row, 5).getValues()[0][0] || '');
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
  'ยอดขาย (ไม่รวมค่าส่ง)', 'รวมค่าส่ง', 'บันทึกโดย', 'บันทึกเมื่อ', 'แผ่นแถม',
  'VAT', 'ยอดโอน', 'เวลาโอน', 'สลิป', 'สถานะเงิน', 'ยืนยันโดย', 'อ้างอิงธนาคาร', 'คืนเงิน', 'รายละเอียดคืนเงิน', 'สร้างเมื่อ',
  'กลุ่มออเดอร์'];
// 1 ออเดอร์ (กลุ่มออเดอร์) มีได้หลายรายการ (A5/A3/ประเภทต่างกัน) · 1 แถว = 1 รายการ
// ค่าส่ง/คืนเงิน เก็บที่แถวแรกของกลุ่ม · ยอดโอน/เวลาโอน/สลิป/สถานะเงิน เหมือนกันทุกแถวในกลุ่ม
// สถานะเงิน: '' = รอตรวจยอดโอน · bank = ตรงกับ statement ธนาคาร · manual = เจ้าของร้านยืนยันเอง

function lineSheet_() {
  const sh = getSheet_(LINE_NAME, LINE_HEADER);
  sh.getRange('A:B').setNumberFormat('@'); // วันที่เก็บเป็นข้อความ 2026-11-24
  sh.getRange('P:P').setNumberFormat('@'); // เวลาโอน 2026-11-24 14:05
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
    by: String(r[10] || ''), at: r[11] ? new Date(r[11]).toISOString() : '', free: Number(r[12]) || 0,
    vat: Number(r[13]) || 0, paid: r[14] === '' || r[14] == null ? null : Number(r[14]), paidAt: r[15] instanceof Date ? Utilities.formatDate(r[15], 'Asia/Bangkok', 'yyyy-MM-dd HH:mm') : String(r[15] || ''),
    slip: String(r[16] || ''), pay: String(r[17] || ''), payBy: String(r[18] || ''), payRef: String(r[19] || ''),
    refund: Number(r[20]) || 0, refundNote: String(r[21] || ''), created: r[22] ? new Date(r[22]).toISOString() : (r[11] ? new Date(r[11]).toISOString() : ''),
    group: String(r[23] || r[0] || '') };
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
    t.gs = t.gs || {};
    if (!t.gs[o.group]) { t.gs[o.group] = 1; t.o += 1; }
    if (o.at > t.at) t.at = o.at;
  });
  Object.keys(out).forEach(k => {
    delete out[k].gs;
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
  return { ok: true, multi: true, month: month || '', closed: lineClosedMonths_(),
    orders: rows.filter(o => !month || o.date.slice(0, 7) === month),
    customers: byDate(customers).slice(0, 300), types: byDate(types).slice(0, 200), prices: prices };
}

// แถวทั้งหมดของกลุ่ม (เลขแถวในชีต เรียงจากบนลงล่าง) · แถวเก่าที่ไม่มีกลุ่ม = กลุ่มของตัวเอง
function lineGroupRows_(sh, idOrGroup) {
  const last = sh.getLastRow();
  if (last < 2 || !idOrGroup) return [];
  const vals = sh.getRange(2, 1, last - 1, LINE_HEADER.length).getValues();
  let group = '';
  for (let i = 0; i < vals.length; i++) {
    const g = String(vals[i][23] || vals[i][0]);
    if (String(vals[i][0]) === String(idOrGroup) || g === String(idOrGroup)) { group = g; break; }
  }
  if (!group) return [];
  const out = [];
  vals.forEach((r, i) => { if (r[0] && String(r[23] || r[0]) === group) out.push({ row: i + 2, vals: r }); });
  return out;
}

// body.order = { group?, date, customer, ship, paid, paidAt, slipData?, items: [{ id?, job, type, qty, unit, free, vat? }] }
// (รองรับแบบเก่า: ไม่มี items = ออเดอร์ 1 รายการ)
function lineSave_(body) {
  const o = body.order || {};
  const date = String(o.date || '');
  const ship = Number(o.ship) || 0;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'วันที่ไม่ถูกต้อง' };
  if (!String(o.customer || '').trim()) return { ok: false, error: 'ใส่ชื่อลูกค้า' };
  if (!(ship >= 0)) return { ok: false, error: 'ค่าส่งไม่ถูกต้อง' };
  const items = Array.isArray(o.items) && o.items.length ? o.items
    : [{ id: o.id, job: o.job, type: o.type, qty: o.qty, unit: o.unit, free: o.free, vat: o.vat }];
  for (let i = 0; i < items.length; i++) {
    const it = items[i], n = items.length > 1 ? ' (รายการที่ ' + (i + 1) + ')' : '';
    if (it.job !== 'A5' && it.job !== 'A3') return { ok: false, error: 'เลือกงาน A5 หรือ A3' + n };
    if (!(Number(it.qty) > 0)) return { ok: false, error: 'จำนวนแผ่นต้องมากกว่า 0' + n };
    if (!(Number(it.unit) >= 0)) return { ok: false, error: 'ราคาต่อหน่วยไม่ถูกต้อง' + n };
    if (!((Number(it.free) || 0) >= 0)) return { ok: false, error: 'จำนวนแผ่นแถมไม่ถูกต้อง' + n };
  }
  const paid = o.paid === '' || o.paid == null ? '' : Math.round(Number(o.paid) * 100) / 100;
  if (paid !== '' && !(paid >= 0)) return { ok: false, error: 'ยอดโอนไม่ถูกต้อง' };
  const paidAt = String(o.paidAt || '').replace('T', ' ').slice(0, 16);
  if (paidAt && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(paidAt)) return { ok: false, error: 'เวลาโอนไม่ถูกต้อง' };
  const owner = !!(body.user && body.user.owner);
  const closed = lineClosedMonths_();
  if (closed[date.slice(0, 7)] && !owner) return { ok: false, error: 'เดือนนี้ปิดยอดแล้ว แก้ได้เฉพาะเจ้าของร้าน' };
  const newId = () => 'L' + Date.now() + Math.random().toString(36).slice(2, 6); // กันรหัสซ้ำเมื่อบันทึกพร้อมกัน
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = lineSheet_();
    const key = o.group || o.id || '';
    const old = key ? lineGroupRows_(sh, key) : [];
    if (key && !old.length) return { ok: false, error: 'ไม่พบออเดอร์นี้ (อาจถูกลบไปแล้ว)' };
    const group = old.length ? String(old[0].vals[23] || old[0].vals[0]) : newId();
    let keep = null; // ข้อมูลที่ต้องคงไว้จากออเดอร์เดิม
    if (old.length) {
      const first = old[0].vals, recs = old.map(x => lineRec_(x.vals));
      if (body.user && !canTouch_(body.user, first[10])) return { ok: false, error: 'แก้ได้เฉพาะออเดอร์ที่ตัวเองกรอก (กรอกโดย ' + first[10] + ')' };
      if (closed[recs[0].date.slice(0, 7)] && !owner) return { ok: false, error: 'เดือนนี้ปิดยอดแล้ว แก้ได้เฉพาะเจ้าของร้าน' };
      AUDIT_.before = recs.length === 1 ? recs[0] : recs;
      const oldSum = recs.reduce((t, r) => t + r.amount + r.vat + r.ship, 0);
      const newSum = items.reduce((t, it) => t + Math.round(Number(it.qty) * Number(it.unit) * 100) / 100 + (Number(it.vat) || 0), 0) + ship;
      // ยืนยันยอดโอนแล้ว: ตัวเลขเงิน/วันที่เปลี่ยน → ต้องตรวจใหม่ (เจ้าของร้านแก้ = คงสถานะไว้)
      const moneyChanged = Math.abs(oldSum - newSum) > 0.009 || recs[0].date !== date ||
        String(recs[0].paid == null ? '' : recs[0].paid) !== String(paid) || recs[0].paidAt !== paidAt;
      keep = { by: first[10], slip: first[16], refund: first[20], refundNote: first[21], created: first[22] || first[11],
        pay: first[17] && (owner || !moneyChanged) ? [first[17], first[18], first[19]] : ['', '', ''],
        ids: recs.map(r => r.id) };
    }
    let slip = keep ? keep.slip : '';
    if (o.slipData) {
      try { slip = lineSaveSlip_(o.slipData, group, date, o.customer); }
      catch (err) { return { ok: false, error: 'อัปโหลดสลิปไม่สำเร็จ: ' + err }; }
    }
    const now = new Date();
    const rows = items.map((it, i) => {
      const qty = Number(it.qty), unit = Number(it.unit), free = Number(it.free) || 0;
      const amount = Math.round(qty * unit * 100) / 100;
      const sh_i = i === 0 ? ship : 0;
      const vat = Math.max(0, Math.round((Number(it.vat) || 0) * 100) / 100);
      // ออเดอร์ใหม่: รหัสกลุ่ม = รหัสรายการแรก
      const id = it.id && keep && keep.ids.indexOf(String(it.id)) >= 0 ? String(it.id) : (i === 0 && !keep ? group : newId());
      const pay = keep ? keep.pay : ['', '', ''];
      return [id, date, String(o.customer).trim(), it.job, String(it.type || '').trim(), qty, unit, sh_i, amount,
        Math.round((amount + sh_i) * 100) / 100, (keep && keep.by) || body.by || '', now, free,
        vat, paid, paidAt, slip, pay[0], pay[1], pay[2],
        i === 0 && keep ? keep.refund : '', i === 0 && keep ? keep.refundNote : '', (keep && keep.created) || now, group];
    });
    // แก้ออเดอร์: ลบแถวเดิมของกลุ่มทั้งหมด แล้วเขียนใหม่ (ประวัติอยู่ในบันทึกการใช้งาน)
    if (old.length) old.slice().reverse().forEach(x => sh.deleteRow(x.row));
    const start = Math.max(sh.getLastRow(), 1) + 1;
    sh.getRange(start, 1, rows.length, LINE_HEADER.length).setValues(rows);
    const recs = rows.map(lineRec_);
    return { ok: true, order: recs[0], group: group, items: recs };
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
    const rows = lineGroupRows_(sh, body.group || body.id);
    if (!rows.length) return { ok: true, missing: true };
    const first = rows[0].vals;
    if (body.user && !canTouch_(body.user, first[10])) return { ok: false, error: 'ลบได้เฉพาะออเดอร์ที่ตัวเองกรอก (กรอกโดย ' + first[10] + ')' };
    const recs = rows.map(x => lineRec_(x.vals));
    AUDIT_.before = recs.length === 1 ? recs[0] : recs;
    if (lineClosedMonths_()[recs[0].date.slice(0, 7)] && !(body.user && body.user.owner)) return { ok: false, error: 'เดือนนี้ปิดยอดแล้ว ลบได้เฉพาะเจ้าของร้าน' };
    // เก็บสำเนาไว้ในถังขยะของออเดอร์ไลน์ก่อนลบ (ทุกรายการของออเดอร์)
    const trash = getSheet_(LINE_NAME + '-ลบแล้ว', LINE_HEADER.concat(['ลบโดย', 'ลบเมื่อ']));
    rows.forEach(x => trash.appendRow(x.vals.concat([body.by || '', new Date()])));
    rows.slice().reverse().forEach(x => sh.deleteRow(x.row));
    return { ok: true, count: rows.length };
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

function wasteList_(month, user) {
  const rows = wasteRows_(wasteSheet_()).filter(r => r[8]).map(wasteRec_);
  const names = {}; // staff1 → ชื่อ (ใช้แสดงในแอพเท่านั้น CSV ยังเป็นรหัส)
  const users = usersMap_();
  Object.keys(users).forEach(k => { if (/^staff[123]$/.test(users[k].staff)) names[users[k].staff] = users[k].name; });
  const out = { ok: true, month: month || '', names: names, printed: month ? meterByName_(month) : {}, items: rows.filter(o => !month || o.month === month) };
  // ต้นทุนงานเสียเป็นเงิน: ส่งให้เจ้าของร้านเท่านั้น
  if (user && user.owner) out.costs = wasteCosts_();
  return out;
}

// แท็บ "ต้นทุนงานเสีย": รหัสวัสดุ | วัสดุ | สี (บาท/แผ่น A3) | ขาวดำ (บาท/แผ่น A3) | หมายเหตุ
// ตัวเลขต้นทุนเก็บในชีตเท่านั้น (โค้ดนี้อยู่ใน GitHub สาธารณะ)
const WASTE_COST_NAME = 'ต้นทุนงานเสีย';
function wasteCosts_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(WASTE_COST_NAME);
  const out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().forEach(r => {
    const id = String(r[0] || '').trim();
    if (!id) return;
    const num = v => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v));
    out[id] = { color: num(r[2]), bw: num(r[3]) };
  });
  return out;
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
  const isOwner = !!(body.user && body.user.owner);
  // "me" = งานเสียของคนที่ล็อคอิน · "machine" = กองของเครื่อง · staffN = เจ้าของร้านแก้รายการของคนนั้น
  let who = String(o.who || '');
  if (isOwner && /^staff[123]$/.test(who) && body.id) {
    // ok
  } else if (who === 'me') {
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
    const owner = !!(body.user && body.user.owner);
    const mine = (rec) => owner || rec.who === 'machine' || (me && rec.who === me);
    if (body.merge_into) {
      const r = wasteFind_(sh, body.merge_into);
      if (!r) return { ok: false, error: 'ไม่พบรายการเดิม (อาจถูกลบไปแล้ว)' };
      const old = wasteRec_(sh.getRange(r, 1, 1, WASTE_WIDTH).getValues()[0]);
      if (old.who !== who) return { ok: false, error: 'รวมได้เฉพาะรายการของคนเดียวกัน' };
      AUDIT_.before = old;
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
      const old = wasteRec_(sh.getRange(r, 1, 1, WASTE_WIDTH).getValues()[0]);
      if (!mine(old)) return { ok: false, error: 'แก้ได้เฉพาะงานเสียของตัวเองหรือของเครื่อง' };
      AUDIT_.before = old;
      // แก้รายการของคนอื่น (เจ้าของร้าน) → คงคนเดิมไว้
      if (owner && old.who !== 'machine' && old.who !== me) who = old.who;
      at = String(body.id);
    } else {
      r = Math.max(sh.getLastRow(), 1) + 1;
    }
    const row = [month, who === 'machine' ? 'machine' : 'human', who, o.cause, o.material, o.color, sheets, note, at, body.by || ''];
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
    if (rec.who !== 'machine' && rec.who !== me && !(body.user && body.user.owner)) return { ok: false, error: 'ลบได้เฉพาะงานเสียของตัวเองหรือของเครื่อง' };
    AUDIT_.before = rec;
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
