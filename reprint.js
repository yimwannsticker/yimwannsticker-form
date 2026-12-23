// ปริ้นเพิ่ม: คนจัดกด "ขาด" ที่รายการในหน้าเช็คแพ็ค → รวมเป็นรายการที่ต้องปริ้นต่อลาย
// สติกเกอร์ A5 4 แผ่น = 1 A3 · การ์ด 25 ใบ = 1 A3 · ลายใหญ่ตาม PRINT_RULES.big · แต่ละลายปัดขึ้นเป็น A3 เต็มแผ่น
(() => {
  "use strict";
  if (window.Reprint) return;
  const CFG = window.APP_CONFIG || {};
  const API = (CFG.SHEET_API_URL || "").trim();
  const RULES = Object.assign({ a5PerA3: 4, cardsPerA3: 25, big: [] }, CFG.PRINT_RULES || {});
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const UI = () => window.PackUI || {};
  const norm = (s) => String(s || "").normalize("NFC").replace(/\s+/g, " ").trim();
  const dayTH = (iso) => (iso ? new Date(iso).toLocaleDateString("th-TH", { day: "numeric", month: "short" }) : "");
  const timeTH = (iso) => (iso ? new Date(iso).toLocaleString("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

  let items = [];        // จากชีต: ค้างปริ้น + ปริ้นแล้ว 7 วัน
  let loaded = false;
  let showAdd = false;

  function toast(msg) {
    const el = $("#toast"); if (!el) return;
    el.textContent = msg; el.classList.remove("has-action"); el.classList.add("show");
    clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("show"), 2600);
  }
  async function load() {
    if (!API) return;
    try {
      const res = await fetch(`${API}?action=reprint_list`);
      const d = await res.json();
      if (!d.ok || !Array.isArray(d.items)) throw new Error(d.auth ? "ล็อคอินก่อน" : "ต้องอัปเดตโค้ด Apps Script (Code.gs) ก่อน");
      items = d.items;
      loaded = true;
    } catch (err) {
      loaded = "error:" + err.message;
    }
    if (UI().rerender) UI().rerender();
    if (!view.hidden) render();
    window.dispatchEvent(new CustomEvent("reprintchange"));
  }
  async function post(body) {
    let res;
    try { res = await fetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) }); }
    catch { throw new Error(navigator.onLine ? "ติดต่อ Google Sheet ไม่ได้" : "ไม่มีอินเทอร์เน็ต"); }
    const d = await res.json().catch(() => ({ ok: false, error: "ตอบกลับผิดรูปแบบ" }));
    if (!d.ok) throw new Error(d.error === "unknown action" ? "ต้องอัปเดตโค้ด Apps Script (Code.gs) ก่อน" : d.error || "ไม่สำเร็จ");
    return d;
  }

  // ---------------- ชนิดของลาย ----------------
  // การ์ด: ชื่อมี "25 ใบ" / "แพ็ค 100 ใบ" → 1 หน่วยที่สั่ง = n ใบ · ลายใหญ่: ตาม PRINT_RULES.big · นอกนั้น A5
  function kindOf(sku) {
    const s = norm(sku);
    const card = s.match(/(\d+)\s*ใบ/) || s.match(/(?:แพ็?ค|pack)\s*(\d+)/i); // "25 ใบ" / "แพ็ค25" / "Pack 25"
    if (card) return { kind: "card", per: Number(card[1]) || 1, perA3: RULES.cardsPerA3, unit: "ใบ", orderUnit: "แพ็ค" };
    for (const b of RULES.big || []) {
      try { if (new RegExp(b.match, "i").test(s)) return { kind: "big", per: 1, perA3: b.perA3 || 1, unit: "ชิ้น", orderUnit: "ชิ้น", label: b.label }; } catch {}
    }
    return { kind: "a5", per: 1, perA3: RULES.a5PerA3, unit: "แผ่น A5", orderUnit: "แผ่น" };
  }
  const kindName = { a5: "A5", card: "การ์ด", big: "ลายใหญ่" };
  const skuOfIt = (it) => norm((UI().skuOf && UI().skuOf(it)) || it.sku || it.name);
  const pending = () => items.filter((x) => !x.done);
  const entryFor = (tracking, sku) => items.find((x) => x.tracking === tracking && norm(x.sku) === norm(sku) && !x.done)
    || items.find((x) => x.tracking === tracking && norm(x.sku) === norm(sku));

  // ---------------- ปุ่ม "ขาด" ในหน้าเช็คแพ็ค ----------------
  function itemBtn(o, it) {
    if (loaded !== true) return `<button type="button" class="rp-miss" disabled>ขาด</button>`;
    const e = entryFor(o.tracking, skuOfIt(it));
    if (e && e.done) return `<button type="button" class="rp-miss done" data-rp="${esc(skuOfIt(it))}" title="ปริ้นแล้ว โดย ${esc(e.doneBy)}">✅<small>ปริ้นแล้ว</small></button>`;
    if (e) { const k = kindOf(e.sku); return `<button type="button" class="rp-miss on" data-rp="${esc(skuOfIt(it))}">ขาด<b>${k.kind === "card" ? Math.round(e.qty / k.per) : e.qty}</b></button>`; }
    return `<button type="button" class="rp-miss" data-rp="${esc(skuOfIt(it))}">ขาด</button>`;
  }
  function bind(box, o) {
    $$(".pack-items li", box).forEach((li) => li.classList.add("rp-li"));
    $$("[data-rp]", box).forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      const it = o.items.find((x) => skuOfIt(x) === b.dataset.rp);
      if (it) missDialog(o, it);
    }));
    const n = pending().filter((x) => x.tracking === o.tracking).length;
    const card = $(".pack-card", box);
    if (n && card && !$(".rp-banner", card)) {
      const d = document.createElement("div");
      d.className = "pack-banner rp-banner";
      d.innerHTML = `🖨️ กล่องนี้มี <b>${n} ลาย</b> รอปริ้นเพิ่ม · ปริ้นครบแล้วค่อยแพ็ค`;
      card.insertBefore(d, card.firstChild);
    }
  }

  function missDialog(o, it) {
    const sku = skuOfIt(it);
    const k = kindOf(sku);
    const e = entryFor(o.tracking, sku);
    const ordered = Number(it.qty) || 1;
    // หน่วยในปุ่ม +/- = หน่วยที่ลูกค้าสั่ง (แผ่น / แพ็คการ์ด / ชิ้น)
    let n = e && !e.done ? Math.round(e.qty / k.per) : k.kind === "card" ? ordered : 1; // การ์ดไม่มีสต็อก → ขาดทั้งหมด
    const d = document.createElement("dialog");
    d.className = "rp-dlg";
    const draw = () => {
      const pieces = n * k.per;
      const a3 = Math.ceil(pieces / k.perA3);
      d.innerHTML = `<div class="dialog-body">
        <h2>แผ่นขาด</h2>
        <div class="rp-dlg-item">${UI().codeBox ? UI().codeBox(it) : ""}<span><b>${esc(sku)}</b><span class="muted">สั่ง ×${ordered} ${esc(k.orderUnit)} · ${esc(kindName[k.kind])}${k.kind === "card" ? ` (${k.per} ใบ/แพ็ค)` : ""}</span></span></div>
        <p class="rp-q">ขาดกี่${esc(k.orderUnit)}?</p>
        <div class="rp-step">
          <button type="button" data-d="-1" aria-label="ลด">−</button>
          <input id="rpN" inputmode="numeric" value="${n}" aria-label="จำนวนที่ขาด" />
          <button type="button" data-d="1" aria-label="เพิ่ม">+</button>
        </div>
        <button type="button" class="rp-all" data-all="1">ขาดทั้งหมด (${ordered})</button>
        <p class="rp-conv">${k.kind === "card" ? `= การ์ด ${pieces} ใบ → ` : k.kind === "a5" ? `= A5 ${pieces} แผ่น → ` : ""}ลายนี้ต้องปริ้น <b>${a3} A3</b> (รวมกับกล่องอื่นในหน้า ปริ้นเพิ่ม)</p>
        <div class="rp-dlg-btns">
          ${e && !e.done ? `<button type="button" class="btn ghost" data-v="del">ไม่ขาดแล้ว</button>` : `<button type="button" class="btn ghost" data-v="">ยกเลิก</button>`}
          <button type="button" class="btn primary" data-v="save">บันทึก</button>
        </div></div>`;
    };
    draw();
    document.body.appendChild(d);
    d.addEventListener("input", (ev) => { if (ev.target.id === "rpN") n = Math.max(0, Math.round(Number(ev.target.value.replace(/\D/g, "")) || 0)); });
    d.addEventListener("click", async (ev) => {
      const t = ev.target.closest("[data-d],[data-v],[data-all]");
      if (!t) return;
      if (t.dataset.d) { n = Math.max(0, n + Number(t.dataset.d)); draw(); return; }
      if (t.dataset.all) { n = ordered; draw(); return; }
      const v = t.dataset.v;
      if (!v) { d.close(); d.remove(); return; }
      t.disabled = true;
      try {
        if (v === "del" || n <= 0) { if (e && !e.done) await post({ action: "reprint_delete", id: e.id }); }
        else await post({ action: "reprint_add", items: [{ tracking: o.tracking, sku, code: it.code || sku.split("-")[0], qty: n * k.per, kind: k.kind, perA3: k.perA3 }] });
        d.close(); d.remove();
        toast(v === "del" || n <= 0 ? "เอาออกจากรายการปริ้นเพิ่มแล้ว" : `บันทึกขาด ${n} ${k.orderUnit} แล้ว`);
        await load();
      } catch (err) { t.disabled = false; toast(err.message); }
    });
    d.addEventListener("cancel", (ev) => { ev.preventDefault(); d.close(); d.remove(); });
    d.showModal();
  }

  // ---------------- หน้า "ปริ้นเพิ่ม" ----------------
  const tabs = $(".tabs");
  const tab = document.createElement("button");
  tab.className = "tab";
  tab.dataset.view = "reprint";
  tab.setAttribute("role", "tab");
  tab.innerHTML = `<span class="tab-ico" aria-hidden="true">🖨️</span> ปริ้นเพิ่ม`;
  const packTab = $('.tab[data-view="pack"]');
  if (packTab && packTab.nextSibling) tabs.insertBefore(tab, packTab.nextSibling); else tabs.appendChild(tab);
  const view = document.createElement("main");
  view.id = "view-reprint";
  view.className = "view rp-view";
  view.hidden = true;
  const anchor = $("#view-pack") || $("main");
  anchor.parentNode.insertBefore(view, anchor.nextSibling);

  tab.addEventListener("click", () => {
    $$(".tab").forEach((x) => x.classList.toggle("active", x === tab));
    ["#view-record", "#bottombar", "#view-history", "#view-pack", "#view-sales", "#view-waste", "#view-me"].forEach((s) => { if ($(s)) $(s).hidden = true; });
    view.hidden = false;
    window.dispatchEvent(new CustomEvent("viewchange", { detail: "reprint" }));
    window.scrollTo({ top: 0 });
    render();
    load();
  });
  window.addEventListener("viewchange", (e) => {
    if (e.detail === "reprint") return;
    view.hidden = true;
    tab.classList.remove("active");
    if (e.detail === "pack") load();
  });

  // การ์ด: ลายเดียวกันคนละขนาดแพ็ค (25 / 100 ใบ) ปริ้นรวมกัน → ตัดส่วน "แพ็ค 25 ใบ" ออก
  // ตัดขนาดแพ็คออก เหลือชื่อลาย: ",แพ็ค25" "-แพ็ค 50" "(แพค25)" "Pack 25" "100 ใบ"
  const PACK_RE = /[,\s\-–(]*((แพ็?ค|pack)\s*\d+(\s*ใบ)?|\d+\s*ใบ)\)?.*$/i;
  const cardDesign = (sku) => norm(sku).replace(/\s*,\s*/g, ",").replace(PACK_RE, "").replace(/[,\s\-–]+$/, "").trim() || norm(sku);
  const groupKey = (x) => (x.kind === "card" ? cardDesign(x.sku) : norm(x.sku));

  // รวมตามลาย
  function groups(list) {
    const m = new Map();
    list.forEach((x) => {
      const key = groupKey(x);
      if (!m.has(key)) m.set(key, { sku: key, code: x.code, kind: x.kind, perA3: x.perA3 || 4, qty: 0, entries: [] });
      const g = m.get(key);
      g.qty += x.qty;
      g.entries.push(x);
    });
    return [...m.values()].map((g) => {
      const a3 = Math.ceil(g.qty / g.perA3);
      return Object.assign(g, { a3, spare: a3 * g.perA3 - g.qty });
    }).sort((a, b) => String(a.code).localeCompare(String(b.code), "th", { numeric: true }) || a.sku.localeCompare(b.sku, "th", { numeric: true }));
  }
  const amount = (g) => g.kind === "card" ? `การ์ด ${g.qty} ใบ` : g.kind === "big" ? `${g.qty} ชิ้น` : `A5 ${g.qty} แผ่น`;
  const spareTxt = (g) => !g.spare ? "" : g.kind === "card" ? `เหลือ ${g.spare} ใบ` : g.kind === "big" ? `เหลือ ${g.spare} ชิ้น` : `เหลือ ${g.spare} แผ่น A5`;
  const thumb = (sku) => UI().codeBox ? UI().codeBox({ sku, sellerSku: "", name: sku, code: sku.split("-")[0] }) : "";

  function render() {
    if (loaded !== true) {
      view.innerHTML = `<section class="card"><p class="hint">${typeof loaded === "string" ? esc(loaded.slice(6)) : "กำลังโหลด…"}</p></section>`;
      return;
    }
    const pend = pending();
    const gs = groups(pend);
    const total = gs.reduce((s, g) => s + g.a3, 0);
    const orders = new Map();
    items.filter((x) => x.tracking).forEach((x) => { if (!orders.has(x.tracking)) orders.set(x.tracking, []); orders.get(x.tracking).push(x); });
    const waiting = [...orders.entries()].filter(([, xs]) => xs.some((x) => !x.done));
    const ready = [...orders.entries()].filter(([, xs]) => xs.every((x) => x.done));
    const printed = groups(items.filter((x) => x.done));
    view.innerHTML = `
      <section class="card rp-top">
        <div class="rp-big"><span>ต้องปริ้นเพิ่ม</span><b>${total}</b><span>แผ่น A3</span></div>
        <p class="muted rp-sub">${gs.length} ลาย · ${waiting.length} กล่องรอของ</p>
        <button type="button" class="btn primary full rp-cardbtn" data-act="cards">🃏 เพิ่มการ์ด (เลือกจากทุกลาย)</button>
        <div class="rp-top-btns">
          <button type="button" class="btn ghost" data-act="copy"${gs.length ? "" : " disabled"}>📋 คัดลอกสรุป</button>
          <button type="button" class="btn ghost" data-act="add">➕ เพิ่มเอง</button>
        </div>
        ${showAdd ? addForm() : ""}
      </section>
      <section class="card">
        <h2>ลายที่ต้องปริ้น</h2>
        ${gs.length ? `<ul class="rp-list">${gs.map((g) => `
          <li>
            ${thumb(g.sku)}
            <span class="rp-main"><b>${esc(g.sku)}</b>
              <span class="muted">${g.kind === "card" ? "🃏 " : ""}ขาด ${esc(amount(g))}${g.entries.length > 1 ? ` · จาก ${g.entries.length} กล่อง` : ""}${g.entries.some((x) => !x.tracking) ? " · เพิ่มเอง" : ""}</span>
              ${g.spare ? `<span class="rp-spare">${esc(spareTxt(g))} เก็บไว้</span>` : ""}</span>
            <span class="rp-a3"><b>${g.a3}</b><small>A3</small></span>
            <button type="button" class="btn small primary" data-done="${esc(g.sku)}">✓ ปริ้นแล้ว</button>
          </li>`).join("")}</ul>
          <button type="button" class="btn primary full big rp-alldone" data-act="alldone">✓ ปริ้นครบทุกลายแล้ว (${total} A3)</button>`
        : `<p class="hint center">ไม่มีลายค้างปริ้น 🎉</p>`}
        <p class="hint">กด “ขาด” ที่รายการในหน้า เช็คแพ็ค · สติกเกอร์ A5 ${RULES.a5PerA3} แผ่น = 1 A3 · การ์ด ${RULES.cardsPerA3} ใบ = 1 A3 · แต่ละลายปัดขึ้นเป็น A3 เต็มแผ่น</p>
      </section>
      ${waiting.length || ready.length ? `<section class="card">
        <h2>📦 กล่องที่รอของ</h2>
        <ul class="rp-orders">${waiting.concat(ready).map(([t, xs]) => {
          const ok = xs.every((x) => x.done);
          return `<li class="${ok ? "ok" : ""}"><b>${esc(t)}</b>
            <span class="muted">${xs.map((x) => `${x.done ? "✅" : "⏳"} ${esc(x.sku)} ×${x.kind === "card" ? x.qty + " ใบ" : x.qty}`).join("<br>")}</span>
            ${ok ? `<span class="rp-ready">ปริ้นครบแล้ว แพ็คต่อได้</span>` : ""}</li>`;
        }).join("")}</ul>
      </section>` : ""}
      ${printed.length ? `<details class="card rp-hist"><summary>ปริ้นแล้ว (7 วันล่าสุด) · ${printed.length} ลาย</summary>
        <ul class="rp-list small">${printed.map((g) => `<li>
          <span class="rp-main"><b>${esc(g.sku)}</b><span class="muted">${esc(amount(g))} · ${g.a3} A3 · ${esc(g.entries[0].doneBy)} ${esc(timeTH(g.entries[0].doneAt))}</span></span>
          <button type="button" class="btn small ghost" data-undo="${esc(g.sku)}">ยกเลิก</button></li>`).join("")}</ul></details>` : ""}`;
  }

  function addForm() {
    const known = [...new Set([...items.map((x) => norm(x.sku)), ...Object.keys(window.STICKER_IMAGES || {})])].sort((a, b) => a.localeCompare(b, "th", { numeric: true }));
    return `<form class="rp-add" id="rpAdd" autocomplete="off">
      <label><span>ลาย (ชื่อ SKU)</span><input name="sku" list="rpKnown" placeholder="เช่น 21-ชาไทย-16" required /></label>
      <datalist id="rpKnown">${known.slice(0, 600).map((k) => `<option value="${esc(k)}">`).join("")}</datalist>
      <div class="rp-add-row">
        <label><span>จำนวน</span><input name="qty" inputmode="numeric" value="1" required /></label>
        <label><span>หน่วย</span><select name="kind">
          <option value="a5">แผ่น A5</option><option value="card">ใบ (การ์ด)</option><option value="big">ชิ้น (ลายใหญ่)</option>
        </select></label>
      </div>
      <label><span>หมายเหตุ (ไม่บังคับ)</span><input name="note" placeholder="เช่น ออเดอร์ Line / ของเสียตอนแพ็ค" /></label>
      <div class="rp-add-btns"><button type="button" class="btn ghost" data-act="addcancel">ยกเลิก</button><button type="submit" class="btn primary">เพิ่ม</button></div>
    </form>`;
  }

  // ---------------- เพิ่มการ์ด: การ์ดทุกลาย (ไม่แยกขนาดแพ็ค) กดจำนวนเป็นแผ่น A3 ----------------
  let cardCache = null;
  async function cardPanel() {
    const d = document.createElement("dialog");
    d.className = "rp-cards";
    const counts = {};   // ลาย → จำนวนแผ่น A3
    let q = "";
    d.innerHTML = `<div class="rpc-wrap">
      <div class="rpc-head"><h2>🃏 เพิ่มการ์ด</h2><button type="button" class="rpc-x" data-x aria-label="ปิด">✕</button></div>
      <p class="rpc-hint">กดจำนวน <b>แผ่น A3</b> ที่ต้องปริ้น (1 แผ่น = การ์ด ${RULES.cardsPerA3} ใบ)</p>
      <input class="rpc-search" placeholder="ค้นหาลาย เช่น BOW / NY" />
      <div class="rpc-list"><p class="hint">กำลังโหลดรายการการ์ด…</p></div>
      <div class="rpc-foot"><div class="rpc-sum"></div><button type="button" class="btn primary" data-rpc-add disabled>เพิ่มเข้ารายการปริ้น</button></div>
    </div>`;
    document.body.appendChild(d);
    d.showModal();
    const listEl = $(".rpc-list", d);
    try {
      if (!cardCache) {
        const res = await fetch(`${API}?action=reprint_cards`);
        const data = await res.json();
        if (!data.ok || !Array.isArray(data.cards)) throw new Error(data.auth ? "ล็อคอินก่อน" : "ต้องอัปเดตโค้ด Apps Script (Code.gs) ก่อน");
        // รวมเป็นลายเดียว ไม่แยกแพ็ค 25 / 50 / 100 ใบ
        const m = new Map();
        data.cards.forEach((c) => { const k = cardDesign(c.sku); if (!m.has(k)) m.set(k, { design: k, code: c.code }); });
        cardCache = [...m.values()].sort((a, b) => String(a.code).localeCompare(String(b.code), "th", { numeric: true }) || a.design.localeCompare(b.design, "th", { numeric: true }));
      }
    } catch (err) { listEl.innerHTML = `<p class="pack-warn">${esc(err.message)}</p>`; return; }
    let cards = cardCache;
    const draw = () => {
      const shown = cards.filter((c) => !q || c.design.toLowerCase().includes(q));
      const rawQ = $(".rpc-search", d).value.trim();
      // ไม่มีลายที่หา → เพิ่มเป็นการ์ดใหม่ได้เลย (จำไว้ในแท็บ "รายการการ์ด")
      const addNew = `<div class="rpc-new">
          ${rawQ && !cards.some((c) => c.design.toLowerCase() === cardDesign(rawQ).toLowerCase())
            ? `<button type="button" class="btn ghost full" data-newcard="${esc(rawQ)}">➕ เพิ่ม “${esc(cardDesign(rawQ))}” เป็นลายการ์ดใหม่</button>`
            : `<p class="hint">ไม่มีลายที่ต้องการ? พิมพ์ชื่อลายในช่องค้นหา (เช่น 10-CMNY-01) แล้วกดเพิ่มเป็นลายการ์ดใหม่</p>`}</div>`;
      if (!cards.length) { listEl.innerHTML = addNew; return; }
      let lastCode = "";
      listEl.innerHTML = shown.map((c) => {
        const head = c.code !== lastCode ? `<div class="rpc-code">ตะกร้า ${esc(c.code)}</div>` : "";
        lastCode = c.code;
        const n = counts[c.design] || 0;
        return `${head}<div class="rpc-row${n ? " on" : ""}">
          <span class="rpc-name"><b>${esc(c.design)}</b><span class="rpc-pack">${n ? `${n} แผ่น A3 = ${n * RULES.cardsPerA3} ใบ` : "การ์ด"}</span></span>
          <span class="rpc-step"><button type="button" data-m="${esc(c.design)}" aria-label="ลด"${n ? "" : " disabled"}>−</button><b>${n}</b><button type="button" data-p="${esc(c.design)}" aria-label="เพิ่ม">+</button></span>
        </div>`;
      }).join("") + addNew;
      sum();
    };
    const sum = () => {
      const chosen = cards.filter((c) => counts[c.design]);
      const a3 = chosen.reduce((t, c) => t + counts[c.design], 0);
      $(".rpc-sum", d).innerHTML = chosen.length ? `<b>${chosen.length} ลาย</b> · รวม <b>${a3} แผ่น A3</b>` : `<span class="muted">กด + ที่ลายที่ต้องปริ้น</span>`;
      const btn = $("[data-rpc-add]", d);
      btn.disabled = !chosen.length;
      btn.textContent = chosen.length ? `เพิ่ม ${chosen.length} ลาย` : "เพิ่มเข้ารายการปริ้น";
    };
    draw();
    $(".rpc-search", d).addEventListener("input", (e) => { q = e.target.value.trim().toLowerCase(); draw(); });
    const close = () => { d.close(); d.remove(); };
    d.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
    d.addEventListener("click", async (e) => {
      if (e.target.closest("[data-x]")) return close();
      const nb = e.target.closest("[data-newcard]");
      if (nb) {
        const design = cardDesign(nb.dataset.newcard); // ไม่เก็บขนาดแพ็ค เอาแค่ชื่อลาย
        nb.disabled = true; nb.textContent = "กำลังเพิ่ม…";
        try {
          await post({ action: "reprint_card_add", design, code: design.split("-")[0] });
          cards = cardCache = cards.concat([{ design, code: design.split("-")[0] }])
            .sort((a, b) => String(a.code).localeCompare(String(b.code), "th", { numeric: true }) || a.design.localeCompare(b.design, "th", { numeric: true }));
          counts[design] = Math.max(1, counts[design] || 0);
          toast(`เพิ่มลายการ์ด ${design} แล้ว`);
          draw();
        } catch (err) { nb.disabled = false; toast(err.message); }
        return;
      }
      const p = e.target.closest("[data-p]"), m = e.target.closest("[data-m]");
      if (p) { counts[p.dataset.p] = (counts[p.dataset.p] || 0) + 1; draw(); return; }
      if (m) { counts[m.dataset.m] = Math.max(0, (counts[m.dataset.m] || 0) - 1); draw(); return; }
      const add = e.target.closest("[data-rpc-add]");
      if (!add) return;
      const chosen = cards.filter((c) => counts[c.design]);
      add.disabled = true; add.textContent = "กำลังเพิ่ม…";
      try {
        await post({ action: "reprint_add", items: chosen.map((c) => ({ sku: c.design, code: c.code, qty: counts[c.design] * RULES.cardsPerA3, kind: "card", perA3: RULES.cardsPerA3, note: "เพิ่มการ์ด" })) });
        close();
        toast(`เพิ่มการ์ด ${chosen.length} ลายแล้ว`);
        await load();
      } catch (err) { add.disabled = false; sum(); toast(err.message); }
    });
  }

  function summaryText() {
    const gs = groups(pending());
    const d = new Date().toLocaleDateString("th-TH", { day: "numeric", month: "short" });
    const lines = gs.map((g) => `• ${g.sku} — ${g.a3} A3 (ขาด ${amount(g)})`);
    return `🖨️ ปริ้นเพิ่ม ${d}\n${lines.join("\n")}\nรวม ${gs.reduce((s, g) => s + g.a3, 0)} แผ่น A3`;
  }

  view.addEventListener("input", (e) => {
    if (e.target.name === "sku") { const k = kindOf(e.target.value); const sel = $("#rpAdd select[name=kind]"); if (sel) sel.value = k.kind; }
  });
  view.addEventListener("submit", async (e) => {
    if (e.target.id !== "rpAdd") return;
    e.preventDefault();
    const f = e.target;
    const sku = norm(f.sku.value), kind = f.kind.value, qty = Math.round(Number(f.qty.value) || 0);
    if (!sku || !(qty > 0)) return toast("ใส่ลายและจำนวนให้ถูกต้อง");
    const k = kindOf(sku);
    const perA3 = kind === "card" ? RULES.cardsPerA3 : kind === "big" ? (k.kind === "big" ? k.perA3 : 1) : RULES.a5PerA3;
    const btn = $("button[type=submit]", f); btn.disabled = true;
    try {
      await post({ action: "reprint_add", items: [{ sku, qty, kind, perA3, code: sku.split("-")[0], note: f.note.value.trim() }] });
      showAdd = false; toast("เพิ่มแล้ว"); await load();
    } catch (err) { btn.disabled = false; toast(err.message); }
  });
  view.addEventListener("click", async (e) => {
    const zoom = e.target.closest("[data-zoom]");
    if (zoom) { e.preventDefault(); if (UI().openZoom) UI().openZoom(zoom.dataset.zoom, zoom.dataset.name); return; }
    const b = e.target.closest("[data-act],[data-done],[data-undo]");
    if (!b) return;
    const act = b.dataset.act;
    if (act === "add") { showAdd = !showAdd; render(); if (showAdd) $("#rpAdd input[name=sku]").focus(); return; }
    if (act === "cards") { cardPanel(); return; }
    if (act === "addcancel") { showAdd = false; render(); return; }
    if (act === "copy") {
      const txt = summaryText();
      try { await navigator.clipboard.writeText(txt); toast("คัดลอกสรุปแล้ว วางในไลน์กลุ่มได้เลย"); }
      catch { prompt("คัดลอกข้อความนี้", txt); }
      return;
    }
    let ids = [], undo = false;
    if (b.dataset.done) ids = pending().filter((x) => groupKey(x) === b.dataset.done).map((x) => x.id);
    else if (b.dataset.undo) { undo = true; ids = items.filter((x) => x.done && groupKey(x) === b.dataset.undo).map((x) => x.id); }
    else if (act === "alldone") ids = pending().map((x) => x.id);
    if (!ids.length) return;
    b.disabled = true;
    try {
      await post({ action: undo ? "reprint_undo" : "reprint_done", ids });
      toast(undo ? "ย้ายกลับไปค้างปริ้นแล้ว" : "บันทึกว่าปริ้นแล้ว");
      await load();
    } catch (err) { b.disabled = false; toast(err.message); }
  });

  window.Reprint = { itemBtn, bind, load, kindOf, count: () => new Set(pending().map(groupKey)).size };

  const css = document.createElement("style");
  css.textContent = `
  .pack-items li.rp-li { display: grid; grid-template-columns: minmax(0, 1fr) 54px; gap: 6px; align-items: stretch; }
  .rp-miss { font: inherit; font-weight: 700; font-size: .95rem; border-radius: 16px; border: 2px dashed var(--border); background: var(--surface); color: var(--muted); cursor: pointer; display: grid; place-content: center; gap: 0; line-height: 1.15; }
  .rp-miss b { font-size: 1.35rem; }
  .rp-miss small { font-size: .72rem; font-weight: 600; }
  .rp-miss.on { border: 2px solid #e8a400; background: #fff4cc; color: #6b4a00; }
  .rp-miss.done { border-style: solid; color: var(--ok); }
  .rp-miss:disabled { opacity: .4; }
  .rp-banner { background: #fff4cc; color: #5c4400; }
  .rp-dlg { border: 0; border-radius: 20px; padding: 0; width: min(400px, calc(100vw - 32px)); background: var(--surface); color: var(--text); }
  .rp-dlg::backdrop { background: rgba(0,0,0,.45); }
  .rp-dlg h2 { margin: 0 0 10px; }
  .rp-dlg-item { display: flex; gap: 10px; align-items: center; }
  .rp-dlg-item > span { display: grid; min-width: 0; }
  .rp-dlg-item .muted { font-size: .88rem; }
  .rp-q { margin: 14px 0 8px; font-weight: 600; font-size: 1.05rem; }
  .rp-step { display: grid; grid-template-columns: 64px 1fr 64px; gap: 8px; }
  .rp-step button { font: inherit; font-size: 2rem; font-weight: 600; border-radius: 14px; border: 2px solid var(--border); background: var(--surface); color: var(--primary); min-height: 64px; cursor: pointer; }
  .rp-step input { font: inherit; font-size: 2.2rem; font-weight: 700; text-align: center; border-radius: 14px; border: 2px solid var(--border); background: var(--surface); color: var(--text); width: 100%; min-width: 0; }
  .rp-all { font: inherit; margin-top: 8px; width: 100%; padding: 10px; border-radius: 12px; border: 1px solid var(--border); background: var(--bg); color: var(--text); cursor: pointer; }
  .rp-conv { margin: 10px 0 0; font-size: .95rem; }
  .rp-dlg-btns { display: grid; grid-template-columns: 1fr 1.6fr; gap: 10px; margin-top: 14px; }
  .rp-dlg-btns .btn { min-height: 54px; height: auto; font-size: 1.08rem; }
  .rp-view { max-width: 720px; margin: 0 auto; padding: 14px 16px 40px; display: grid; gap: 14px; }
  .rp-view h2 { margin: 0 0 10px; font-size: 1.15rem; }
  .rp-top { text-align: center; }
  .rp-big { display: flex; align-items: baseline; justify-content: center; gap: 10px; }
  .rp-big b { font-size: 3rem; color: var(--primary); line-height: 1.1; }
  .rp-sub { margin: 2px 0 12px; }
  .rp-top-btns { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .rp-cardbtn { height: auto; min-height: 54px; font-size: 1.08rem; margin-bottom: 10px; }
  .rp-cards { border: 0; padding: 0; width: min(560px, 100vw); max-width: 100vw; height: min(92vh, 900px); max-height: 100dvh; border-radius: 20px; background: var(--surface); color: var(--text); }
  .rp-cards::backdrop { background: rgba(0,0,0,.45); }
  @media (max-width: 600px) { .rp-cards { width: 100vw; height: 100dvh; max-height: 100dvh; margin: 0; border-radius: 0; } }
  .rpc-wrap { display: grid; grid-template-rows: auto auto auto minmax(0, 1fr) auto; height: 100%; }
  .rpc-head { display: flex; justify-content: space-between; align-items: center; padding: max(14px, env(safe-area-inset-top)) 16px 6px; }
  .rpc-head h2 { margin: 0; font-size: 1.3rem; }
  .rpc-x { font: inherit; font-size: 1.3rem; width: 44px; height: 44px; border-radius: 50%; border: 0; background: var(--bg); color: var(--text); cursor: pointer; }
  .rpc-hint { margin: 0 16px 6px; font-size: .92rem; color: var(--muted); }
  .rpc-search { font: inherit; font-size: 1.05rem; margin: 4px 16px 8px; padding: 11px 14px; border-radius: 12px; border: 2px solid var(--border); background: var(--surface); color: var(--text); }
  .rpc-list { overflow-y: auto; padding: 0 16px 12px; -webkit-overflow-scrolling: touch; }
  .rpc-code { font-size: .82rem; font-weight: 700; color: var(--muted); margin: 12px 0 4px; }
  .rpc-new { margin-top: 12px; }
  .rpc-new .btn { height: auto; min-height: 50px; white-space: normal; }
  .rpc-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px; align-items: center; padding: 8px 10px; border-radius: 12px; border: 1px solid var(--border); margin-bottom: 6px; }
  .rpc-row.on { border-color: var(--primary); background: color-mix(in srgb, var(--primary) 7%, var(--surface)); }
  .rpc-name { display: grid; min-width: 0; }
  .rpc-name b { overflow-wrap: anywhere; }
  .rpc-pack { font-size: .85rem; color: var(--muted); }
  .rpc-step { display: grid; grid-template-columns: 44px 40px 44px; align-items: center; text-align: center; }
  .rpc-step button { font: inherit; font-size: 1.5rem; font-weight: 600; height: 44px; border-radius: 12px; border: 2px solid var(--border); background: var(--surface); color: var(--primary); cursor: pointer; }
  .rpc-step button:disabled { opacity: .35; }
  .rpc-step b { font-size: 1.3rem; }
  .rpc-foot { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px; align-items: center; padding: 12px 16px calc(12px + env(safe-area-inset-bottom)); border-top: 1px solid var(--border); background: var(--surface); }
  .rpc-sum { font-size: .95rem; }
  .rpc-foot .btn { height: auto; min-height: 50px; }
  .rp-top-btns .btn { height: auto; min-height: 50px; }
  .rp-list { list-style: none; margin: 0 0 12px; padding: 0; display: grid; gap: 8px; }
  .rp-list li { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; gap: 10px; align-items: center; padding: 10px; border: 1px solid var(--border); border-radius: 14px; }
  .rp-list.small li { grid-template-columns: minmax(0, 1fr) auto; }
  .rp-list .pack-thumb, .rp-list .pack-code { width: 56px; height: 56px; }
  .rp-main { display: grid; gap: 2px; min-width: 0; }
  .rp-main b { overflow-wrap: anywhere; }
  .rp-main .muted { font-size: .86rem; }
  .rp-spare { font-size: .8rem; color: var(--muted); }
  .rp-a3 { display: grid; justify-items: center; line-height: 1; }
  .rp-a3 b { font-size: 1.9rem; color: var(--primary); }
  .rp-a3 small { color: var(--muted); }
  .rp-alldone { height: auto; min-height: 56px; }
  @media (max-width: 420px) {
    .rp-list li { grid-template-columns: auto minmax(0, 1fr) auto; }
    .rp-list li > .btn { grid-column: 1 / -1; min-height: 44px; }
  }
  .rp-orders { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  .rp-orders li { display: grid; gap: 4px; padding: 10px 12px; border-radius: 12px; background: var(--bg); }
  .rp-orders li.ok { background: #e6f5ec; }
  .rp-orders .muted { font-size: .86rem; }
  .rp-ready { color: #1d6b3f; font-weight: 700; font-size: .9rem; }
  .rp-hist summary { cursor: pointer; font-weight: 600; }
  .rp-hist .rp-list { margin-top: 10px; }
  .rp-add { display: grid; gap: 10px; text-align: left; margin-top: 14px; padding: 14px; border-radius: 14px; border: 2px solid var(--primary); }
  .rp-add label { display: grid; gap: 4px; font-size: .92rem; }
  .rp-add input, .rp-add select { font: inherit; font-size: 1.05rem; padding: 10px 12px; border-radius: 12px; border: 2px solid var(--border); background: var(--surface); color: var(--text); min-width: 0; width: 100%; }
  .rp-add-row { display: grid; grid-template-columns: 1fr 1.3fr; gap: 10px; }
  .rp-add-btns { display: grid; grid-template-columns: 1fr 2fr; gap: 10px; }
  `;
  document.head.appendChild(css);

  window.addEventListener("authchange", () => { if (window.AUTH && (window.AUTH.token || window.AUTH.legacy)) load(); });
  load();
})();
