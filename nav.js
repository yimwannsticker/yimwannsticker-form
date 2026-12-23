// แถบเมนูไอคอนด้านล่าง (มือถือ): มิเตอร์ · แพ็ค · ปริ้นเพิ่ม · ยอดขาย · งานเสีย
// ใช้ปุ่มแท็บเดิม (ซ่อนไว้) เป็นตัวเปลี่ยนหน้า จึงไม่ต้องแก้แต่ละหน้า · มิเตอร์มีปุ่มสลับ บันทึก | ประวัติ ด้านบน
// จอกว้าง (> 760px) ใช้แถบแท็บด้านบนแบบเดิม
(() => {
  "use strict";
  if (window.__navLoaded) return;
  window.__navLoaded = true;
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const tabs = $(".tabs");
  if (!tabs) return;

  const svg = (d) => `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICONS = {
    meter: svg('<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="9" rx="2"/><path d="M7 14h10v7H7z"/><circle cx="17.5" cy="12" r=".8" fill="currentColor"/>'),
    pack: svg('<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>'),
    reprint: svg('<rect x="4" y="3" width="13" height="16" rx="2"/><path d="M8 21h11a1 1 0 0 0 1-1V8"/><path d="M10.5 8v6M7.5 11h6"/>'),
    sales: svg('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
    waste: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  };
  const ITEMS = [
    { key: "meter", label: "มิเตอร์", views: ["record", "history"] },
    { key: "pack", label: "แพ็ค", views: ["pack"] },
    { key: "reprint", label: "ปริ้นเพิ่ม", views: ["reprint"] },
    { key: "sales", label: "ยอดขาย", views: ["sales"] },
    { key: "waste", label: "งานเสีย", views: ["waste"] },
  ];
  let lastMeter = "record";
  const tabBtn = (view) => $(`.tabs .tab[data-view="${view}"]`);

  const nav = document.createElement("nav");
  nav.className = "bnav";
  nav.setAttribute("aria-label", "เมนูหลัก");
  nav.innerHTML = ITEMS.map((it) => `<button type="button" class="bnav-item" data-key="${it.key}">
      <span class="bnav-ico">${ICONS[it.key]}<i class="bnav-badge" hidden></i></span><span class="bnav-label">${it.label}</span></button>`).join("");
  document.body.appendChild(nav);
  // ความสูงจริงของแถบเมนู (รวมขอบล่างของ iPhone) → ดันแถบรวมแผ่น/ข้อความแจ้งเตือนขึ้นพอดี
  const setH = () => document.documentElement.style.setProperty("--bnav-h", (nav.offsetHeight || 72) + "px");
  if (window.ResizeObserver) new ResizeObserver(setH).observe(nav);
  window.addEventListener("resize", setH);
  setTimeout(setH, 0);

  // ปุ่มสลับ บันทึก | ประวัติ ของมิเตอร์
  const seg = document.createElement("div");
  seg.className = "meter-seg";
  seg.innerHTML = `<button type="button" data-go="record">✏️ บันทึกมิเตอร์</button><button type="button" data-go="history">📋 ประวัติมิเตอร์</button>`;
  const rec = $("#view-record");
  if (rec) rec.parentNode.insertBefore(seg, rec);

  nav.addEventListener("click", (e) => {
    const b = e.target.closest(".bnav-item");
    if (!b) return;
    const it = ITEMS.find((x) => x.key === b.dataset.key);
    const view = it.key === "meter" ? lastMeter : it.views[0];
    const t = tabBtn(view);
    if (t) t.click();
    window.scrollTo({ top: 0 });
  });
  seg.addEventListener("click", (e) => {
    const b = e.target.closest("[data-go]");
    if (b && tabBtn(b.dataset.go)) tabBtn(b.dataset.go).click();
  });

  function sync() {
    const active = $(".tabs .tab.active");
    const view = active ? active.dataset.view : "";
    if (view === "record" || view === "history") lastMeter = view;
    $$(".bnav-item", nav).forEach((b) => {
      const it = ITEMS.find((x) => x.key === b.dataset.key);
      const on = it.views.includes(view);
      b.classList.toggle("on", on);
      b.setAttribute("aria-current", on ? "page" : "false");
      b.hidden = !it.views.some((v) => tabBtn(v)); // ยังไม่มีแท็บนั้น (เช่น ยังโหลดไม่เสร็จ) → ซ่อน
    });
    seg.hidden = !(view === "record" || view === "history");
    $$("button", seg).forEach((b) => b.classList.toggle("on", b.dataset.go === view));
    // จำนวนลายค้างปริ้น
    const badge = $('.bnav-item[data-key="reprint"] .bnav-badge', nav);
    const n = window.Reprint && window.Reprint.count ? window.Reprint.count() : 0;
    badge.hidden = !n;
    badge.textContent = n > 99 ? "99+" : String(n);
  }
  new MutationObserver(sync).observe(tabs, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  window.addEventListener("viewchange", () => setTimeout(sync, 0));
  window.addEventListener("reprintchange", sync);
  sync();

  const css = document.createElement("style");
  css.textContent = `
  .bnav, .meter-seg { display: none; }
  @media (max-width: 760px) {
    .tabs { display: none !important; }
    .bnav {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
      position: fixed; left: 0; right: 0; bottom: 0; z-index: 40;
      background: var(--surface); border-top: 1px solid var(--border);
      box-shadow: 0 -4px 18px rgba(0,0,0,.07);
      padding: 6px 4px calc(6px + env(safe-area-inset-bottom));
    }
    .bnav-item {
      font: inherit; border: 0; background: none; color: var(--muted); cursor: pointer;
      display: grid; justify-items: center; gap: 2px; padding: 4px 0 2px; min-height: 56px; min-width: 0;
      -webkit-tap-highlight-color: transparent;
    }
    .bnav-item[hidden] { display: none; }
    .bnav-ico { position: relative; display: grid; place-items: center; width: 56px; height: 32px; border-radius: 999px; transition: background .15s; }
    .bnav-label { font-size: .78rem; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
    .bnav-item.on { color: var(--primary); }
    .bnav-item.on .bnav-ico { background: color-mix(in srgb, var(--primary) 14%, transparent); }
    .bnav-item.on .bnav-label { font-weight: 700; }
    .bnav-item:active .bnav-ico { transform: scale(.94); }
    .bnav-badge { position: absolute; top: -3px; right: 6px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; background: var(--danger); color: #fff; font-style: normal; font-size: .7rem; font-weight: 700; line-height: 18px; text-align: center; }
    .bnav-badge[hidden] { display: none; }
    body { padding-bottom: calc(var(--bnav-h, 72px) + 8px); }
    .bottombar { bottom: var(--bnav-h, 72px) !important; padding-bottom: 10px !important; z-index: 35; }
    .toast { bottom: calc(var(--bnav-h, 72px) + 96px) !important; }
    .meter-seg { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; max-width: 960px; margin: 12px 16px 0; padding: 4px; border-radius: 14px; background: var(--surface-2, #eef3f0); border: 1px solid var(--border); }
    .meter-seg[hidden] { display: none; }
    .meter-seg button { font: inherit; font-weight: 600; font-size: .95rem; border: 0; border-radius: 10px; padding: 10px 4px; background: none; color: var(--muted); cursor: pointer; }
    .meter-seg button.on { background: var(--surface); color: var(--primary); box-shadow: 0 1px 4px rgba(0,0,0,.08); }
  }
  `;
  document.head.appendChild(css);
})();
