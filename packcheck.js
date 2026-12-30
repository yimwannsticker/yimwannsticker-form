// เช็คออเดอร์รอจัดส่ง: อัปไฟล์รายการ "ที่ต้องจัดส่ง" จาก Shopee / TikTok (หรือวางเลข)
// แล้วดูว่าออเดอร์ไหนสแกนแพ็คแล้ว · อัปใบปะแล้วแต่ยังไม่แพ็ค · ยังไม่มีในระบบ
// ส่งขึ้นเซิร์ฟเวอร์แค่เลขคำสั่งซื้อ/เลขพัสดุ (ไม่มีชื่อ/ที่อยู่ลูกค้า)
(function () {
  if (window.PackCheck) return;
  const UI = window.PackUI;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const XLSX_URL = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
  const norm = (v) => String(v ?? "").replace(/^'/, "").replace(/[\s\t]+/g, "").toUpperCase();
  const isId = (v) => /^(?=.*\d)[0-9A-Z]{8,30}$/.test(v); // ต้องมีตัวเลข (กันแถวคำอธิบายของ TikTok)
  const timeTH = (iso) => (iso ? new Date(iso).toLocaleString("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
  let last = null; // { list, results, summary, skipped, unprocessed, source }
  let lastFiles = [], group = ""; // group = ขนส่งที่เลือกดู ("" = ทั้งหมด)
  const RE_CARRIER = /(ตัวเลือกการจัดส่ง|shipping\s*provider|delivery\s*option|shipping\s*option|ขนส่ง|carrier|logistics)/i;
  // ชื่อกลุ่ม = แพลตฟอร์ม · ขนส่ง
  function carrierOf(v) {
    const t = String(v || "");
    if (/spx|shopee\s*express/i.test(t)) return "SPX";
    if (/flash/i.test(t)) return "Flash";
    if (/j\s*&\s*t|jnt/i.test(t)) return "J&T";
    if (/kerry|kex/i.test(t)) return "Kerry";
    if (/ไปรษณีย์|thailand\s*post|thaipost/i.test(t)) return "ไปรษณีย์";
    return t.trim().slice(0, 20);
  }

  function loadScript(src, ready) {
    if (ready()) return Promise.resolve();
    return new Promise((ok, fail) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = ok;
      s.onerror = () => fail(new Error("โหลดตัวอ่านไฟล์ไม่สำเร็จ เช็คอินเทอร์เน็ต"));
      document.head.appendChild(s);
    });
  }

  // ---------------- อ่านไฟล์ ----------------
  const RE_ORDER = /^\*?\s*(order\s*id|หมายเลขคำสั่งซื้อ|เลขที่คำสั่งซื้อ|เลขคำสั่งซื้อ|รหัสคำสั่งซื้อ)\s*\*?$/i;
  const RE_TRACK = /(tracking|หมายเลขติดตาม|เลขติดตาม|เลขพัสดุ|หมายเลขพัสดุ)/i;
  const RE_STATUS = /^\*?\s*(order\s*status|สถานะการสั่งซื้อ|สถานะคำสั่งซื้อ|สถานะ)\s*\*?$/i;
  const RE_CANCEL = /ยกเลิก|cancel/i;

  // includeUnprocessed: รวมออเดอร์ที่ยังไม่ดำเนินการ (ยังไม่มีเลขพัสดุ) ด้วย
  async function readFile(file, includeUnprocessed) {
    await loadScript(XLSX_URL, () => window.XLSX);
    let wb;
    if (/\.(csv|txt)$/i.test(file.name) || /csv|text/.test(file.type)) {
      const buf = await file.arrayBuffer();
      let text = new TextDecoder("utf-8").decode(buf);
      if ((text.match(/\uFFFD/g) || []).length > 3) { try { text = new TextDecoder("windows-874").decode(buf); } catch {} }
      wb = window.XLSX.read(text.replace(/^\uFEFF/, ""), { type: "string", raw: true });
    } else {
      wb = window.XLSX.read(await file.arrayBuffer(), { type: "array" });
    }
    const seen = new Map();
    let skipped = 0, platform = "", hasTrackCol = false;
    const noTrack = new Set();
    wb.SheetNames.forEach((name) => {
      // raw: false = ได้ตัวเลขยาวเป็นข้อความตามที่แสดง (เลข TikTok 18 หลัก)
      const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: "" });
      let h = -1, oc = -1, tc = -1, sc = -1, cc = -1;
      for (let i = 0; i < Math.min(rows.length, 30) && h < 0; i++) {
        const r = rows[i].map((c) => String(c).trim());
        const o = r.findIndex((c) => RE_ORDER.test(c));
        const t = r.findIndex((c) => RE_TRACK.test(c) && !/บริษัท|ผู้ให้บริการ|provider|company|carrier/i.test(c));
        if (o >= 0 || t >= 0) {
          h = i; oc = o; tc = t; sc = r.findIndex((c) => RE_STATUS.test(c));
          cc = r.findIndex((c) => RE_CARRIER.test(c) && !/ค่า|fee|ชำระ/i.test(c));
          if (t >= 0 && o >= 0) hasTrackCol = true;
          if (!platform) platform = /order\s*id/i.test(r[o] || "") ? "TikTok" : "Shopee";
        }
      }
      if (h < 0) return;
      rows.slice(h + 1).forEach((r) => {
        const o = oc >= 0 ? norm(r[oc]) : "", t = tc >= 0 ? norm(r[tc]) : "";
        if (!isId(o) && !isId(t)) return; // แถวคำอธิบาย/แถวว่าง
        const key = isId(o) ? "o:" + o : "t:" + t;
        if (seen.has(key)) { if (isId(t) && !seen.get(key).t) seen.get(key).t = t; return; } // Shopee: 1 แถวต่อสินค้า
        if (sc >= 0 && RE_CANCEL.test(String(r[sc]))) { skipped++; seen.set(key, null); return; }
        const pf = platform || "ไฟล์", cr = cc >= 0 ? carrierOf(r[cc]) : "";
        seen.set(key, { o: isId(o) ? o : "", t: isId(t) ? t : "", g: cr ? `${pf} · ${cr}` : pf });
      });
    });
    let list = [...seen.values()].filter(Boolean);
    if (!list.length) throw new Error("ไม่พบคอลัมน์เลขคำสั่งซื้อ / เลขพัสดุ ในไฟล์นี้");
    // ยังไม่ดำเนินการ = ยังไม่ได้กดจัดส่ง/ยังไม่มีเลขพัสดุ → ไม่ต้องเทียบ (ยังแพ็คไม่ได้)
    let unprocessed = 0;
    if (hasTrackCol) {
      const ready = list.filter((x) => x.t);
      unprocessed = list.length - ready.length;
      if (!includeUnprocessed) list = ready;
    }
    if (!list.length) throw new Error(`ทุกออเดอร์ในไฟล์ยังไม่ดำเนินการ (ยังไม่มีเลขพัสดุ ${unprocessed} ออเดอร์)`);
    return { list, skipped, unprocessed: includeUnprocessed ? 0 : unprocessed, included: includeUnprocessed ? unprocessed : 0, source: `${platform || "ไฟล์"} · ${file.name}` };
  }

  function readPasted(text) {
    const seen = new Set();
    const list = [];
    String(text || "").toUpperCase().split(/[\s,;|]+/).map(norm).forEach((v) => {
      if (!isId(v) || seen.has(v)) return;
      seen.add(v);
      list.push({ o: v, t: "", g: "วางเลขเอง" }); // ไม่รู้ว่าเป็นเลขอะไร เซิร์ฟเวอร์ลองทั้งสองแบบ
    });
    if (!list.length) throw new Error("ไม่พบเลขคำสั่งซื้อหรือเลขพัสดุ");
    return { list, skipped: 0, source: "วางเลขเอง" };
  }

  // ---------------- ตรวจกับระบบ ----------------
  async function run(input) {
    const box = $("#pcResult");
    box.innerHTML = `<p class="hint">กำลังเช็ค ${input.list.length} ออเดอร์…</p>`;
    try {
      const res = await UI.post({ action: "pack_check", items: input.list.map((x) => ({ o: x.o, t: x.t })) });
      last = Object.assign({}, input, { results: res.results });
      group = "";
      render();
    } catch (err) {
      box.innerHTML = `<p class="pack-warn">เช็คไม่สำเร็จ: ${esc(err.message)}</p>`;
    }
  }

  const idLine = (q, r) => {
    const o = (r && r.orderId) || q.o, t = (r && r.tracking) || q.t;
    const tag = !group && q.g && last && new Set(last.list.map((x) => x.g)).size > 1 ? `<i class="pc-tag">${esc(q.g)}</i> ` : "";
    return `${tag}${o ? `<b>${esc(o)}</b>` : ""}${o && t ? " · " : ""}${t ? `<span class="muted">พัสดุ ${esc(t)}</span>` : ""}`;
  };

  function render() {
    const box = $("#pcResult");
    const { list, results, skipped, unprocessed, included, source } = last;
    const allRows = list.map((q, i) => ({ q, r: results[i] || { status: "none" } }));
    const groups = [...new Set(allRows.map((x) => x.q.g))];
    if (group && !groups.includes(group)) group = "";
    const rows = group ? allRows.filter((x) => x.q.g === group) : allRows;
    const count = (list, st) => list.filter((x) => x.r.status === st).length;
    const summary = { packed: count(rows, "packed"), waiting: count(rows, "waiting"), none: count(rows, "none") };
    const gtable = groups.length > 1 ? `
      <table class="pc-gtable"><thead><tr><th></th><th>✅ แพ็คแล้ว</th><th>⏳ ยังไม่แพ็ค</th><th>❌ ไม่มีในระบบ</th></tr></thead><tbody>
        ${groups.map((g) => { const gr = allRows.filter((x) => x.q.g === g); return `<tr><th>${esc(g)} <span class="muted">(${gr.length})</span></th><td>${count(gr, "packed")}</td><td class="${count(gr, "waiting") ? "warn" : ""}">${count(gr, "waiting")}</td><td class="${count(gr, "none") ? "bad" : ""}">${count(gr, "none")}</td></tr>`; }).join("")}
      </tbody></table>
      <div class="pc-chips">${["", ...groups].map((g) => `<button type="button" class="${g === group ? "on" : ""}" data-g="${esc(g)}">${g ? esc(g) : "ทั้งหมด"}</button>`).join("")}</div>` : "";
    const none = rows.filter((x) => x.r.status === "none");
    const wait = rows.filter((x) => x.r.status === "waiting");
    const done = rows.filter((x) => x.r.status === "packed");
    const allDone = !none.length && !wait.length;
    box.innerHTML = `
      <p class="muted pc-src">${esc(source)} · เทียบ ${list.length} ออเดอร์${included ? ` (รวมที่ยังไม่ดำเนินการ ${included})` : ""}${skipped ? ` · ข้ามที่ยกเลิก ${skipped}` : ""}</p>
      ${unprocessed ? `<p class="pc-unproc">ไม่นับ <b>${unprocessed}</b> ออเดอร์ที่ยังไม่ดำเนินการ (ยังไม่มีเลขพัสดุ) <button type="button" class="btn small ghost" id="pcInclude">รวมด้วย</button></p>`
        : included ? `<p class="pc-unproc"><button type="button" class="btn small ghost" id="pcExclude">ไม่นับที่ยังไม่ดำเนินการ</button></p>` : ""}
      ${gtable}
      <div class="pack-stats pc-stats">
        <div class="ok"><b>${summary.packed}</b><span>✅ แพ็คแล้ว</span></div>
        <div class="${wait.length ? "warn" : ""}"><b>${summary.waiting}</b><span>⏳ ยังไม่แพ็ค</span></div>
        <div class="${none.length ? "bad" : ""}"><b>${summary.none}</b><span>❌ ไม่มีในระบบ</span></div>
      </div>
      ${allDone ? `<p class="pc-all">🎉 ทุกออเดอร์สแกนแพ็คแล้ว</p>` : ""}
      ${none.length ? `
        <details class="pack-pending pc-none" open>
          <summary>❌ ไม่มีในระบบ (${none.length}) <span class="muted">ยังไม่ได้อัปใบปะ หรือใบปะไม่มีออเดอร์นี้</span></summary>
          <ul>${none.map((x) => `<li><span>${idLine(x.q)}</span></li>`).join("")}</ul>
        </details>` : ""}
      ${wait.length ? `
        <details class="pack-pending pc-wait" open>
          <summary>⏳ อัปใบปะแล้ว แต่ยังไม่สแกนแพ็ค (${wait.length})</summary>
          <ul>${wait.map((x) => `<li><button type="button" data-t="${esc(x.r.tracking)}">${esc(x.r.tracking)}</button><span>${idLine(x.q, { orderId: x.r.orderId })}${x.r.cleared ? ` <span class="muted">(ล้างออกจากรายการรอแพ็คแล้ว)</span>` : ""}</span></li>`).join("")}</ul>
        </details>` : ""}
      ${done.length ? `
        <details class="pack-pending pack-done-list">
          <summary>✅ แพ็คแล้ว (${done.length})</summary>
          <ul>${done.map((x) => `<li><span>${idLine(x.q, x.r)}</span><span>${esc(x.r.packedBy)} · ${esc(timeTH(x.r.packedAt))}</span></li>`).join("")}</ul>
        </details>` : ""}
      ${none.length || wait.length ? `<button type="button" class="btn ghost full" id="pcCopy">📋 คัดลอกรายการที่ยังไม่แพ็ค</button>` : ""}`;
    box.querySelectorAll("[data-t]").forEach((b) => b.addEventListener("click", () => {
      UI.lookup(b.dataset.t);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }));
    box.querySelectorAll(".pc-chips [data-g]").forEach((b) => b.addEventListener("click", () => { group = b.dataset.g; render(); }));
    const inc = $("#pcInclude"), exc = $("#pcExclude");
    if (inc) inc.addEventListener("click", () => reread(true));
    if (exc) exc.addEventListener("click", () => reread(false));
    const copy = $("#pcCopy");
    if (copy) copy.addEventListener("click", async () => {
      const line = (x) => [group ? "" : x.q.g, x.r.orderId || x.q.o, x.r.tracking || x.q.t].filter(Boolean).join(" · ");
      const text = [
        group ? `[${group}]` : "",
        none.length ? `❌ ไม่มีในระบบ (${none.length})\n` + none.map(line).join("\n") : "",
        wait.length ? `⏳ ยังไม่แพ็ค (${wait.length})\n` + wait.map(line).join("\n") : "",
      ].filter(Boolean).join("\n\n");
      try { await navigator.clipboard.writeText(text); UI.toast("คัดลอกแล้ว"); } catch { UI.toast("คัดลอกไม่ได้"); }
    });
  }

  // อ่านหลายไฟล์ (เช่น Shopee + TikTok) แล้วรวมเป็นชุดเดียว
  async function readFiles(files, include) {
    const parts = [];
    for (const f of files) parts.push(await readFile(f, include).catch((err) => { throw new Error(`${f.name}: ${err.message}`); }));
    const seen = new Set(), list = [];
    parts.forEach((p) => p.list.forEach((x) => { const k = x.o || x.t; if (!seen.has(k)) { seen.add(k); list.push(x); } }));
    const sum = (k) => parts.reduce((a, p) => a + (p[k] || 0), 0);
    return { list, skipped: sum("skipped"), unprocessed: sum("unprocessed"), included: sum("included"), source: parts.map((p) => p.source).join(" + ") };
  }
  async function reread(include) {
    if (!lastFiles.length) return;
    try { await run(await readFiles(lastFiles, include)); } catch (err) { $("#pcResult").innerHTML = `<p class="pack-warn">${esc(err.message)}</p>`; }
  }

  // ---------------- หน้าจอ ----------------
  function build() {
    if ($("#packCheckCard")) return;
    const find = $("#packFind");
    const after = find && find.closest("section");
    if (!after) return;
    const sec = document.createElement("section");
    sec.className = "card";
    sec.id = "packCheckCard";
    sec.innerHTML = `
      <h2>📋 เช็คออเดอร์รอจัดส่ง</h2>
      <p class="hint">ดาวน์โหลดรายการออเดอร์ <b>ที่ต้องจัดส่ง</b> จาก Shopee (Excel) หรือ TikTok (CSV) แล้วเลือกไฟล์ที่นี่ ระบบจะบอกว่าออเดอร์ไหนยังไม่ได้สแกนแพ็ค แยกตามขนส่ง · เลือก 2 ไฟล์พร้อมกันได้ · เทียบเฉพาะออเดอร์ที่ดำเนินการแล้ว (มีเลขพัสดุ)</p>
      <label class="btn ghost full file-btn">📂 เลือกไฟล์ออเดอร์<input type="file" id="pcFile" accept=".xlsx,.xls,.csv,text/csv" multiple hidden /></label>
      <details class="pc-paste">
        <summary>หรือวางเลขคำสั่งซื้อ / เลขพัสดุเอง</summary>
        <textarea id="pcText" rows="4" placeholder="วางได้หลายเลข คั่นด้วยขึ้นบรรทัดใหม่หรือเว้นวรรค"></textarea>
        <button type="button" class="btn ghost full" id="pcPasteBtn">เช็คเลขที่วาง</button>
      </details>
      <div id="pcResult"></div>`;
    after.after(sec);
    $("#pcFile").addEventListener("change", async (e) => {
      const files = [...e.target.files];
      if (!files.length) return;
      $("#pcResult").innerHTML = `<p class="hint">กำลังอ่านไฟล์…</p>`;
      lastFiles = files;
      try { await run(await readFiles(files, false)); } catch (err) { $("#pcResult").innerHTML = `<p class="pack-warn">${esc(err.message)}</p>`; }
      e.target.value = "";
    });
    $("#pcPasteBtn").addEventListener("click", async () => {
      try { await run(readPasted($("#pcText").value)); } catch (err) { $("#pcResult").innerHTML = `<p class="pack-warn">${esc(err.message)}</p>`; }
    });
    const css = document.createElement("style");
    css.textContent = `
      #packCheckCard .file-btn { display: flex; align-items: center; justify-content: center; height: auto; min-height: 54px; font-size: 1.1rem; margin-top: 4px; }
      .pc-src { margin: 12px 0 6px; font-size: .9rem; }
      .pc-gtable { width: 100%; border-collapse: collapse; margin: 4px 0 10px; font-size: .95rem; }
      .pc-gtable th, .pc-gtable td { padding: 8px 4px; border-top: 1px solid var(--border); text-align: center; }
      .pc-gtable thead th { border-top: 0; font-weight: 400; font-size: .8rem; color: var(--muted); }
      .pc-gtable tbody th { text-align: left; font-weight: 700; }
      .pc-gtable td.warn { color: #c77700; font-weight: 700; } .pc-gtable td.bad { color: var(--danger); font-weight: 700; }
      .pc-chips { display: flex; gap: 6px; flex-wrap: wrap; margin: 0 0 10px; }
      .pc-chips button { font: inherit; font-size: .95rem; padding: 8px 12px; border-radius: 999px; border: 2px solid var(--border); background: var(--surface); color: var(--text); cursor: pointer; }
      .pc-chips button.on { border-color: var(--primary); background: var(--primary); color: #fff; }
      .pc-tag { font-style: normal; font-size: .8rem; padding: 1px 7px; border-radius: 999px; background: var(--bg); color: var(--muted); white-space: nowrap; }
      .pc-unproc { margin: 0 0 8px; font-size: .92rem; color: var(--muted); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .pc-unproc .btn { height: auto; min-height: 36px; }
      .pc-stats .ok b { color: var(--ok, #2e7d32); }
      .pc-stats .warn b { color: #c77700; }
      .pc-stats .bad b { color: var(--danger); }
      .pc-all { text-align: center; font-weight: 700; font-size: 1.1rem; color: var(--primary); }
      .pc-none summary, .pc-wait summary { font-weight: 700; }
      .pc-none li span b, .pc-wait li span b { font-variant-numeric: tabular-nums; }
      .pc-paste { margin: 10px 0; }
      .pc-paste summary { color: var(--muted); cursor: pointer; padding: 6px 0; }
      .pc-paste textarea { width: 100%; box-sizing: border-box; font: inherit; border: 2px solid var(--border); border-radius: 12px; padding: 10px; margin: 6px 0; background: var(--surface); color: var(--text); }`;
    document.head.appendChild(css);
  }

  build();
  window.PackCheck = { readFile, readPasted };
})();
