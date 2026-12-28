import React, { useEffect, useLayoutEffect, useRef, useState } from "react";

const P = {
  up: "M6 15l6-6 6 6",
  down: "M6 9l6 6 6-6",
  x: "M6 6l12 12M18 6L6 18",
  send: "M20 12L4 4l3 8-3 8 16-8zM7 12h13",
  check: "M5 12.5l4.5 4.5L19 7",
  print: "M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z",
  down2: "M12 3v12m0 0l-5-5m5 5l5-5M4 21h16",
  redo: "M20 11a8 8 0 10-2.3 5.7M20 4v7h-7",
  back: "M9 6l6 6-6 6",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  qr: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM18 18h3v3h-3z",
  warn: "M12 3l10 18H2L12 3zm0 7v5m0 3v.5",
  share: "M12 3v12M7.5 7.5L12 3l4.5 4.5M5 12v8h14v-8",
  zoom: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zm10 3a3 3 0 100-6 3 3 0 000 6z",
};
export function Icon({ n, size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[n]} />
    </svg>
  );
}

// סיכום מילולי. שדות ריקים פשוט לא מופיעים
export function Summary({ s, story }) {
  if (!s) return null;
  const threads = (Array.isArray(s.threads) ? s.threads : []).filter((t) => String(t ?? "").trim());
  return (
    <section className="summary">
      <h2 style={{ fontSize: 26, marginBottom: 12 }}>הסיפור של הדרך</h2>
      {s.essence && <p className="q" style={{ marginBottom: 14 }}>{s.essence}</p>}
      {story ?? (s.narrative && <p className="narr">{s.narrative}</p>)}
      {threads.length > 0 && <>
        <h3>מה חוזר לאורך הדרך</h3>
        <ul>{threads.map((t, i) => <li key={i}>{t}</li>)}</ul>
      </>}
      {(s.anchor || s.compass) && (
        <div className="kv">
          {s.anchor && <div><h3>העוגן</h3><p>{s.anchor}</p></div>}
          {s.compass && <div><h3>המצפן</h3><p>{s.compass}</p></div>}
        </div>
      )}
      {s.question && <>
        <h3>שאלה שתלך איתך הלאה</h3>
        <p className="q">{s.question}</p>
      </>}
    </section>
  );
}

// טוען תמונה עד הסוף לפני שמציגים אותה
export function loadImage(src, cors) {
  return new Promise((res, rej) => {
    const i = new Image();
    if (cors) i.crossOrigin = "anonymous";
    i.onload = () => res(i);
    i.onerror = () => rej(new Error("image"));
    i.src = src;
  });
}

// סרגל הפעולות הקבוע. הגובה שלו נמדד, כדי ששום תוכן לא ייעצר מתחתיו
export function Bar({ children, column, keyboard }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current, root = document.documentElement, vv = window.visualViewport;
    const measure = () => {
      const kb = keyboard && vv && vv.scale < 1.05 ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
      el.style.bottom = `${kb}px`;
      root.style.setProperty("--bar", `${el.offsetHeight + kb}px`);
      window.dispatchEvent(new Event("masa-bar"));
    };
    measure();
    const ro = window.ResizeObserver ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    vv?.addEventListener("resize", measure);
    vv?.addEventListener("scroll", measure);
    return () => {
      ro?.disconnect();
      vv?.removeEventListener("resize", measure);
      vv?.removeEventListener("scroll", measure);
      root.style.removeProperty("--bar");
    };
  }, [keyboard]);
  return <div ref={ref} className="sticky-actions no-print"><div className={`inner ${column ? "column" : ""}`}>{children}</div></div>;
}

// המפה על כל המסך: גלילה וצביטה רגילות של הטלפון. כפתור החזרה של הטלפון סוגר
export function ZoomView({ map, alt, onClose }) {
  const box = useRef(null);
  const [src, setSrc] = useState(map.url);
  const [large, setLarge] = useState(false);
  const closing = useRef(onClose);
  closing.current = onClose;
  const close = () => window.history.back();
  useEffect(() => {
    let alive = true;
    if (map.big) loadImage(map.big).then(() => alive && setSrc(map.big)).catch(() => {});
    const before = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.history.pushState({ zoom: 1 }, "");
    box.current.querySelector("button").focus();
    const pop = () => closing.current();
    const key = (e) => {
      if (e.key === "Escape") { e.preventDefault(); close(); return; }
      if (e.key !== "Tab") return;
      const all = [...box.current.querySelectorAll("button")];
      const i = all.indexOf(document.activeElement);
      e.preventDefault();
      all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
    };
    window.addEventListener("popstate", pop);
    document.addEventListener("keydown", key);
    return () => {
      alive = false;
      window.removeEventListener("popstate", pop);
      document.removeEventListener("keydown", key);
      document.body.style.overflow = overflow;
      before?.focus?.({ preventScroll: true });
    };
  }, []);
  return (
    <div className="zoom" role="dialog" aria-modal="true" aria-label={alt} ref={box}>
      <button className="btn small zoom-close" onClick={close}><Icon n="x" size={18} />סגירה</button>
      <div className="zoom-scroll">
        <button className={`zoom-img ${large ? "large" : ""}`} onClick={() => setLarge((x) => !x)} aria-label={large ? "להקטין" : "להגדיל עוד"}>
          <img src={src} alt={alt} />
        </button>
      </div>
    </div>
  );
}

// ב-A5 משאירים שוליים קטנים, כדי שהמדפסת לא תחתוך את המסגרת המצוירת. maxW: פיקסלים לרוחב העמוד
const PAPER = {
  A5: { w: 210, h: 148, pad: 4, maxW: 2480 },
  A3: { w: 420, h: 297, pad: 0, maxW: 3900 },
};
// הדפסה לרוחב, ב-A5 או ב-A3: חלון נפרד עם התמונה בלבד. נבנה ב-DOM, כי השם מגיע מהמשתתפים
export function printMap(url, size, title = "מפת המסע") {
  const w = window.open("", "_blank");
  if (!w) return false;
  const d = w.document;
  d.title = title;
  d.documentElement.dir = "rtl";
  const css = d.createElement("style");
  css.textContent = `@page { size: ${size} landscape; margin: 0 }
    html, body { margin: 0; height: 100%; background: #fff }
    body { display: flex; align-items: center; justify-content: center; font: 20px Rubik, sans-serif }
    img { width: 100vw; height: 100vh; object-fit: contain; box-sizing: border-box; padding: ${PAPER[size].pad}mm }
    p { position: absolute; margin: 0 }`;
  d.head.appendChild(css);
  const note = d.createElement("p");
  note.textContent = "טוענים את המפה להדפסה…";
  d.body.appendChild(note);
  const img = d.createElement("img");
  img.alt = "";
  img.onload = () => { note.remove(); setTimeout(() => { w.focus(); w.print(); }, 300); };
  img.onerror = () => { note.textContent = "המפה לא נטענה. אפשר לסגור את החלון ולנסות שוב."; };
  img.src = url;
  d.body.appendChild(img);
  return true;
}

// מביא מפה אחת כ-JPEG. קובץ שכבר בגודל הנכון נכנס כמו שהוא, וגדול ממנו מוקטן בקנבס
async function jpegFor(url, maxW) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`map ${r.status}`);
  const blob = await r.blob();
  const src = URL.createObjectURL(blob);
  try {
    const img = await loadImage(src);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (img.naturalWidth <= maxW && bytes[0] === 0xff && bytes[1] === 0xd8) return { bytes, r: img.naturalWidth / img.naturalHeight };
    const k = Math.min(1, maxW / img.naturalWidth);
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const out = await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("canvas"))), "image/jpeg", 0.9));
    const ratio = c.width / c.height;
    c.width = c.height = 0;
    return { bytes: new Uint8Array(await out.arrayBuffer()), r: ratio };
  } finally { URL.revokeObjectURL(src); }
}

// קובץ PDF אחד, מפה בכל עמוד. מחזיר את מי שהמפה שלו לא ירדה, והשאר נכנסים לקובץ
export async function downloadPdf(maps, size, name, onStep = () => {}) {
  const { jsPDF } = await import("jspdf");
  const { w: W, h: H, pad, maxW } = PAPER[size];
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: [W, H] });
  const failed = [];
  let pages = 0;
  for (let i = 0; i < maps.length; i += 3) {
    const got = await Promise.all(maps.slice(i, i + 3).map((m) => jpegFor(m.url, maxW).catch(() => jpegFor(m.url, maxW)).catch(() => null)));
    got.forEach((g, n) => {
      if (!g) { failed.push(maps[i + n]); return; }
      if (pages++) pdf.addPage([W, H], "landscape");
      let w = W - pad * 2, h = w / g.r;
      if (h > H - pad * 2) { h = H - pad * 2; w = h * g.r; }
      pdf.addImage(g.bytes, "JPEG", (W - w) / 2, (H - h) / 2, w, h, undefined, "NONE");
    });
    onStep(Math.min(i + 3, maps.length));
  }
  if (!pages) throw new Error("no maps");
  await pdf.save(`${name}.pdf`, { returnPromise: true });
  return failed;
}
