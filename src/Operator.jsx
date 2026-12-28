import React, { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import { rpc, fn, appUrl, copyText } from "./api.js";
import { Icon, printMap, downloadPdf } from "./ui.jsx";
import { WORLDS } from "./Participant.jsx";

const STEP_LABEL = { story: "כותבים את הסיפור", review: "עורכים את הכיתוב", world: "בוחרים עולם" };
function statusOf(p) {
  if (p.map_status === "failed") return { key: "draw", label: "תקלה בציור", cls: "bad" };
  if (p.map_status === "queued") return { key: "draw", label: "בתור לציור", cls: "blue" };
  if (["generating", "checking", "fixing"].includes(p.map_status)) return { key: "draw", label: "מציירים עכשיו", cls: "blue" };
  if (p.map_status === "ready" || p.map_status === "review") {
    if (p.print_status === "printed") return { key: "printed", label: "הודפסה", cls: "ok" };
    return { key: "print", label: "מוכנה להדפסה", cls: "warn" };
  }
  return { key: "write", label: STEP_LABEL[p.step] ?? "בכתיבה", cls: "" };
}
const FILTERS = [
  { key: "all", label: "כולם" },
  { key: "write", label: "בכתיבה" },
  { key: "draw", label: "בציור" },
  { key: "print", label: "מחכות להדפסה" },
  { key: "printed", label: "הודפסו" },
];

function labelsList(mt) {
  if (!mt) return [];
  const out = [mt.title];
  (mt.stations || []).forEach((s, i) => out.push(`${i + 1}. ${[s.stage, s.heading, s.sub].filter(Boolean).join(" · ")}`));
  (mt.side || []).forEach((s) => out.push(`נתיב · ${s.sub}`));
  if ((mt.gear || []).length) out.push(`צידה לדרך · ${mt.gear.join(" · ")}`);
  return out;
}

// מאושרות קודם, אחריהן שאר המוכנות, ואז מי שצריך עזרה
function rank(p) {
  const k = statusOf(p).key;
  if (k === "print") return p.approved && !p.typo_note ? 0 : 1;
  if (p.map_status === "failed") return 2;
  return k === "draw" ? 3 : k === "write" ? 4 : 5;
}
function reasons(p) {
  return (p.check_result?.gross ?? []).slice(0, 3).map((x) =>
    x.type === "missing" ? `לא נמצא: ${x.expected}` : x.type === "duplicate" ? `מופיע פעמיים: ${x.expected || x.seen}` : x.seen && x.expected ? `כתוב ${x.seen} במקום ${x.expected}` : x.expected || x.seen).filter(Boolean);
}
// רק אם השרת שולח את הזמן. status_at לא מתאים כאן: הוא לא זז בזמן הכתיבה
function writingTime(p) {
  const min = (t) => Math.max(0, Math.round((Date.now() - new Date(t)) / 60000));
  if (p.step_at) return `${min(p.step_at)} דק׳ בשלב הזה`;
  if (p.updated_at) { const m = min(p.updated_at); return m < 2 ? "פעילות עכשיו" : `פעילות אחרונה לפני ${m} דק׳`; }
  return "";
}
const PRINTABLE = (p) => p.has_map && !["queued", "generating"].includes(p.map_status);

export default function Operator({ adminKey }) {
  const [data, setData] = useState(null);
  const [urls, setUrls] = useState({});
  const [filter, setFilter] = useState("all");
  const [open, setOpen] = useState(null);
  const [proj, setProj] = useState(false);
  const [err, setErr] = useState("");
  const [asked, setAsked] = useState({});
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [size, setSizeState] = useState(() => { try { return localStorage.getItem("masa_paper") === "A3" ? "A3" : "A5"; } catch { return "A5"; } });
  const [picked, setPicked] = useState(() => new Set());
  const [batch, setBatch] = useState(null);
  const sig = useRef("");
  const loading = useRef(false);
  const lastAll = useRef(0);

  // מפה שלא התחלפה שומרת על הכתובת שלה, כדי שהתמונה לא תרד שוב
  async function loadUrls(all) {
    const next = await fn("admin_urls", { admin: adminKey });
    setUrls((prev) => Object.fromEntries(Object.entries(next).map(([id, u]) => [id, !all && u.path && prev[id]?.path === u.path ? prev[id] : u])));
  }
  async function load() {
    if (loading.current) return;
    loading.current = true;
    try {
      const d = await rpc("masa_admin_list", { p_admin: adminKey });
      setData(d); setErr("");
      const s = d.people.filter((p) => p.has_map).map((p) => p.id + p.status_at).join("|");
      if (s && s !== sig.current) { await loadUrls(false); sig.current = s; }
    } catch (e) { setErr(String(e.message).includes("not allowed") ? "הקישור לעמדה לא תקין." : "אין חיבור. מנסים שוב…"); }
    loading.current = false;
  }
  useEffect(() => { load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, [adminKey]);
  function imageFailed() {
    if (Date.now() - lastAll.current < 30000) return;
    lastAll.current = Date.now();
    loadUrls(true).catch(() => {});
  }
  useEffect(() => {
    if (!open) return;
    const on = (e) => e.key === "Escape" && setOpen(null);
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  }, [open]);

  const people = data?.people ?? [];
  const counts = useMemo(() => {
    const c = { all: people.length, write: 0, draw: 0, print: 0, printed: 0 };
    people.forEach((p) => { c[statusOf(p).key]++; });
    return c;
  }, [people]);
  const shown = people.filter((p) => filter === "all" || statusOf(p).key === filter).sort((a, b) => rank(a) - rank(b));

  const setSize = (v) => { setSizeState(v); try { localStorage.setItem("masa_paper", v); } catch { /* */ } };
  const ready = people.filter(PRINTABLE);
  const shownReady = shown.filter(PRINTABLE);
  const chosen = ready.filter((p) => picked.has(p.id));
  const marked = people.filter((p) => picked.has(p.id));
  const allShown = shownReady.length > 0 && shownReady.every((p) => picked.has(p.id));
  const pick = (ids, on) => setPicked((prev) => { const n = new Set(prev); ids.forEach((id) => (on ? n.add(id) : n.delete(id))); return n; });
  async function download(list) {
    if (batch?.running || !list.length) return;
    const who = [...list].sort((a, b) => a.name.localeCompare(b.name, "he"));
    setNotice(""); setBatch({ running: true, done: 0, total: who.length });
    try {
      const fresh = await fn("admin_urls", { admin: adminKey });
      const maps = who.map((p) => ({ id: p.id, name: p.name, url: (size === "A5" && fresh[p.id]?.a5) || fresh[p.id]?.print }));
      const failed = await downloadPdf(maps, size, `מפות-המסע-${ws.name}-${size}`, (done) => setBatch((b) => ({ ...b, done })));
      const bad = new Set(failed.map((m) => m.id));
      setBatch({ size, failed: failed.map((m) => m.name), ids: who.filter((p) => !bad.has(p.id)).map((p) => p.id) });
      setPicked(new Set());
    } catch { setBatch(null); setNotice("הקובץ לא ירד. כדאי לבדוק את החיבור ולנסות שוב."); }
  }
  async function markBatch() {
    const left = people.filter((p) => batch.ids.includes(p.id) && p.print_status !== "printed");
    if (await act("batch", () => Promise.all(left.map((p) => rpc("masa_admin_update", { p_admin: adminKey, p_id: p.id, p_patch: { print_status: "printed" } }))))) setBatch(null);
  }

  // פעולה אחת בכל רגע, וכישלון תמיד מוצג
  async function act(key, job) {
    if (busy) return false;
    setBusy(key); setNotice("");
    let ok = true;
    try { await job(); await load(); } catch { ok = false; setNotice("הפעולה לא הצליחה. כדאי לבדוק את החיבור ולנסות שוב."); }
    setBusy("");
    return ok;
  }
  const ask = (id, v) => setAsked((x) => ({ ...x, [id]: v }));
  const setPrint = (p, v) => act(p.id, () => rpc("masa_admin_update", { p_admin: adminKey, p_id: p.id, p_patch: { print_status: v } }));
  function doPrint(p) {
    const u = (size === "A5" && urls[p.id]?.a5) || urls[p.id]?.print || urls[p.id]?.view;
    if (!u) { setNotice("המפה עוד נטענת. כדאי לנסות שוב בעוד רגע."); return; }
    if (!printMap(u, size, `מפת המסע של ${p.name}`)) { setNotice("הדפדפן חסם את חלון ההדפסה. צריך לאשר חלונות קופצים לאתר הזה וללחוץ שוב על הדפסה."); return; }
    setNotice("");
    if (p.print_status !== "printed") ask(p.id, true);
  }
  async function printed(p) { if (await setPrint(p, "printed")) ask(p.id, false); }
  function regen(p, sure) {
    if (!sure && !confirm(`לצייר מחדש את המפה של ${p.name}? המפה הנוכחית תוחלף.`)) return;
    act(p.id, async () => { await fn("admin_regenerate", { admin: adminKey, id: p.id }); ask(p.id, false); setOpen(null); });
  }
  function del(list) {
    const names = list.map((p) => p.name);
    const maps = list.filter((p) => p.has_map).length;
    const what = maps ? (list.length === 1 ? "הסיפור והמפה יימחקו" : "הסיפורים והמפות יימחקו") : (list.length === 1 ? "מה שנכתב יימחק" : "כל מה שנכתב יימחק");
    const q = list.length === 1 ? `למחוק את ${names[0]} מהסדנה?` : `למחוק ${list.length} משתתפים מהסדנה?\n\n${names.join("\n")}`;
    if (!confirm(`${q}\n\n${what}, ואי אפשר לשחזר.`)) return;
    act("del", async () => {
      await fn("admin_delete", { admin: adminKey, ids: list.map((p) => p.id) });
      pick(list.map((p) => p.id), false); setOpen(null);
    });
  }
  const toggleOpen = () => act("ws", () => rpc("masa_admin_workshop", { p_admin: adminKey, p_patch: { is_open: !data.workshop.is_open } }));

  if (err && !data) return <div className="center"><div className="error">{err}</div></div>;
  if (!data) return <div className="center"><span className="spin" /></div>;
  const ws = data.workshop;
  const capHit = people.some((p) => /spending cap|prepayment|RESOURCE_EXHAUSTED|402|429/.test(p.error || ""));
  const cur = open && people.find((p) => p.id === open);

  return (
    <div className="op">
      <header className="op-top">
        <img src="./burst.png" alt="" style={{ width: 28 }} />
        <h1>{ws.name}</h1>
        <span className="code" title="קוד הצטרפות">{ws.code}</span>
        {!ws.is_open && <span className="chip bad">סגורה להצטרפות</span>}
        <span className="grow" />
        {err && <span className="chip warn">{err}</span>}
        <button className="btn small" onClick={() => setProj(true)}><Icon n="qr" />מסך הצטרפות</button>
        <button className="btn small ghost" disabled={!!busy} onClick={toggleOpen}>{ws.is_open ? "לסגור הצטרפות" : "לפתוח הצטרפות"}</button>
      </header>

      <main className="op-main">
        {notice && <div className="error notice-bar" role="alert"><span>{notice}</span><button className="link-btn" onClick={() => setNotice("")}>סגירה</button></div>}
        {capHit && (
          <div className="error" role="alert" style={{ marginTop: 0, marginBottom: 14 }}>
            הציור נעצר: נגמר הקרדיט או תקציב החודש בחשבון Gemini, או שיש עומס זמני אצל גוגל. צריך להטעין קרדיט או להגדיל את התקרה ב-AI Studio, ואז ללחוץ "לצייר מחדש" אצל מי שנתקע.
          </div>
        )}
        <div className="stats" role="tablist">
          {FILTERS.map((f) => (
            <button key={f.key} role="tab" aria-selected={filter === f.key} className={`stat ${filter === f.key ? "on" : ""}`} onClick={() => setFilter(f.key)}>
              <b>{counts[f.key]}</b><span>{f.label}</span>
            </button>
          ))}
        </div>

        {ready.length > 0 && (
          <div className="tools">
            <fieldset className="paper">
              <legend>גודל הדף</legend>
              {["A5", "A3"].map((v) => (
                <label key={v} className={size === v ? "on" : ""}><input type="radio" name="paper" checked={size === v} disabled={!!batch?.running} onChange={() => setSize(v)} />{v}</label>
              ))}
            </fieldset>
            <label className={`pick-all ${shownReady.length ? "" : "off"}`}>
              <input type="checkbox" checked={allShown} disabled={!shownReady.length} onChange={(e) => pick(shownReady.map((p) => p.id), e.target.checked)} />
              {filter === "all" ? "לסמן את כל המפות" : "לסמן את כל המפות ברשימה"}
            </label>
            <span className="grow" />
            <button className="btn small" disabled={!chosen.length || !!batch?.running} onClick={() => download(chosen)}><Icon n="down2" size={18} />{chosen.length ? `להוריד מסומנות (${chosen.length})` : "להוריד מסומנות"}</button>
            <button className="btn small primary" disabled={!!batch?.running} onClick={() => download(ready)}><Icon n="down2" size={18} />להוריד את כל המפות ({ready.length})</button>
          </div>
        )}
        {batch && (
          <div className="batch" role="status">
            {batch.running ? <><span className="spin" /><span>מכינים את הקובץ: {batch.done} מתוך {batch.total}. לא לסגור את החלון.</span></> : (
              <>
                <span>{batch.ids.length === 1 ? "מפה אחת ירדה" : `${batch.ids.length} מפות ירדו`} בקובץ PDF אחד בגודל {batch.size}.{batch.failed.length > 0 && <b> לא ירדו: {batch.failed.join(", ")}.</b>}</span>
                <span className="grow" />
                <button className="btn small" disabled={!!busy} onClick={markBatch}>לסמן שהודפסו</button>
                <button className="link-btn" onClick={() => setBatch(null)}>סגירה</button>
              </>
            )}
          </div>
        )}

        {shown.length === 0 ? (
          <div className="empty">{people.length === 0 ? <>עוד אין משתתפים. אפשר להקרין את <button className="btn small" onClick={() => setProj(true)}>מסך ההצטרפות</button></> : "אין כאן אף אחד כרגע."}</div>
        ) : (
          <>
            {[shown.filter((p) => p.has_map), shown.filter((p) => !p.has_map)].map((group, k) => group.length > 0 && (
              <div className={`grid ${k ? "compact" : ""}`} key={k}>
                {group.map((p) => {
                  const s = statusOf(p);
                  const u = urls[p.id];
                  const why = p.check_result?.flag ? reasons(p) : [];
                  const time = s.key === "write" ? writingTime(p) : "";
                  return (
                    <article className={`pcard ${picked.has(p.id) ? "picked" : ""}`} key={p.id}>
                      <label className="pick"><input type="checkbox" checked={picked.has(p.id)} onChange={(e) => pick([p.id], e.target.checked)} aria-label={`לסמן את ${p.name}`} /></label>
                      {p.has_map && (
                        <button className="thumb" disabled={!u} onClick={() => setOpen(p.id)} aria-label={`לפתוח את המפה של ${p.name}`}>
                          {u ? <img src={u.thumb || u.view} alt="" loading="lazy" onError={imageFailed} /> : <span>טוענים…</span>}
                        </button>
                      )}
                      <div className="body">
                        <div className="row"><span className="name" title={p.name}>{p.name}</span><span className={`chip ${s.cls}`}>{s.label}</span></div>
                        {(p.world || time) && <span className="meta">{[WORLDS.find((w) => w.id === p.world)?.label, time].filter(Boolean).join(" · ")}</span>}
                        {p.has_map && p.approved && <span className="chip ok fit">אושרה להדפסה</span>}
                        {p.typo_note && <span className="chip bad fit">דווחה טעות: {p.typo_note}</span>}
                        {p.check_result?.flag && <span className="chip warn fit"><Icon n="warn" size={14} /> כדאי להציץ{why.length > 0 && `: ${why.join(", ")}`}</span>}
                        {p.map_status === "failed" && (
                          <button className="btn small" style={{ justifySelf: "start" }} disabled={!!busy} onClick={() => regen(p, true)}><Icon n="redo" size={18} />לצייר מחדש</button>
                        )}
                        {p.has_map && (asked[p.id] ? <Asked p={p} busy={busy} yes={printed} no={() => ask(p.id, false)} /> : (
                          <div className="btns">
                            {PRINTABLE(p) && <button className="btn small primary" onClick={() => doPrint(p)}><Icon n="print" size={18} />הדפסה {size}</button>}
                            <button className="btn small" onClick={() => setOpen(p.id)}><Icon n="eye" size={18} />צפייה</button>
                          </div>
                        ))}
                      </div>
                    </article>
                  );
                })}
              </div>
            ))}
          </>
        )}
        {marked.length > 0 && !batch?.running && (
          <div className="batch sel" role="status">
            <span>{marked.length === 1 ? `סימנת את ${marked[0].name}` : `סימנת ${marked.length} משתתפים`}</span>
            <span className="grow" />
            <button className="link-btn" onClick={() => setPicked(new Set())}>לבטל את הסימון</button>
            <button className="btn small danger" disabled={!!busy} onClick={() => del(marked)}>{busy === "del" ? <span className="spin" /> : <Icon n="trash" size={18} />}{marked.length === 1 ? "למחוק מהסדנה" : `למחוק מהסדנה (${marked.length})`}</button>
          </div>
        )}
      </main>

      {cur && (
        <div className="viewer" role="dialog" aria-modal="true" aria-label={`המפה של ${cur.name}`}>
          <div className="stage" onClick={() => setOpen(null)}>{urls[cur.id]?.view && <img src={urls[cur.id].view} alt="" onError={imageFailed} onClick={(e) => e.stopPropagation()} />}</div>
          <aside>
            <div className="row" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2>{cur.name}</h2>
              <button className="icon-btn" onClick={() => setOpen(null)} aria-label="סגירה" autoFocus><Icon n="x" /></button>
            </div>
            <span className={`chip ${statusOf(cur).cls}`} style={{ justifySelf: "start", width: "fit-content" }}>{statusOf(cur).label}</span>
            {cur.map_status === "failed" && cur.error && <div className="error" style={{ marginTop: 0 }}>הציור נכשל: {/spending cap|prepayment/.test(cur.error) ? "נגמר הקרדיט ב-Gemini" : cur.error.slice(0, 140)}</div>}
            {cur.typo_note && <div className="error" style={{ marginTop: 0 }}>דווחה טעות: {cur.typo_note}</div>}
            {cur.approved && <span className="chip ok" style={{ width: "fit-content" }}>אושרה להדפסה</span>}
            {cur.check_result?.flag && (
              <div className="error" style={{ background: "var(--warn-bg)", color: "var(--warn)", marginTop: 0 }}>
                כדאי להציץ{reasons(cur).length > 0 && `. ${reasons(cur).join(", ")}`}. אם המפה נראית בסדר, אפשר להדפיס.
              </div>
            )}
            <div className="btns" style={{ display: "grid", gap: 8 }}>
              {notice && <div className="error" role="alert" style={{ marginTop: 0 }}>{notice}</div>}
              {asked[cur.id] ? <Asked p={cur} busy={busy} yes={printed} no={() => ask(cur.id, false)} />
                : PRINTABLE(cur) && <button className="btn primary" onClick={() => doPrint(cur)}><Icon n="print" />הדפסה {size}</button>}
              {urls[cur.id]?.download && <a className="btn" href={urls[cur.id].download}><Icon n="down2" />הורדת התמונה</a>}
              {!asked[cur.id] && (cur.print_status === "printed"
                ? <button className="btn ghost" disabled={!!busy} onClick={() => setPrint(cur, "none")}>לבטל את הסימון שהודפסה</button>
                : <button className="btn ghost" disabled={!!busy} onClick={() => setPrint(cur, "printed")}>לסמן שהודפסה</button>)}
            </div>
            <SendLink key={cur.id} p={cur} adminKey={adminKey} />
            <div>
              <p className="group-title" style={{ marginTop: 6 }}>מה אמור להיות כתוב</p>
              <div className="labels">{labelsList(cur.map_text).map((l, i) => <span key={i}>{l}</span>)}</div>
            </div>
            <div className="btns" style={{ display: "grid", gap: 8, marginTop: "auto" }}>
              <button className="btn small" disabled={!!busy} onClick={() => regen(cur)}><Icon n="redo" size={18} />לצייר מחדש</button>
              <button className="btn small danger" disabled={!!busy} onClick={() => del([cur])}><Icon n="trash" size={18} />למחוק משתתף</button>
            </div>
          </aside>
        </div>
      )}

      {proj && <Projector code={ws.code} name={ws.name} onClose={() => setProj(false)} />}
    </div>
  );
}

function Asked({ p, busy, yes, no }) {
  return (
    <div className="asked" role="status">
      <b>ההדפסה יצאה?</b>
      <div className="btns">
        <button className="btn small primary" disabled={!!busy} onClick={() => yes(p)}>כן, לסמן שהודפסה</button>
        <button className="btn small" disabled={!!busy} onClick={no}>עוד לא</button>
      </div>
    </div>
  );
}

function Projector({ code, name, onClose }) {
  const [qr, setQr] = useState("");
  useEffect(() => { QRCode.toDataURL(appUrl(`/j/${code}`), { margin: 1, width: 700, color: { dark: "#0a1330" } }).then(setQr); }, [code]);
  return (
    <div className="projector" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <button className="btn small close" style={{ background: "transparent", color: "#fff", borderColor: "rgba(255,255,255,.6)" }} onClick={onClose} autoFocus>סגירה</button>
      <div>
        <h2>מפת המסע שלי</h2>
        <p style={{ fontSize: "clamp(18px,2.4vw,28px)", opacity: .9, marginTop: 8 }}>{name}</p>
        {qr && <img className="qrbig" src={qr} alt="קוד QR להצטרפות" />}
        <p style={{ fontSize: "clamp(18px,2.2vw,26px)" }}>סורקים, או נכנסים לכתובת ומקלידים את הקוד</p>
        <div className="site">masa.hotam.tech</div>
        <div className="big-code">{code}</div>
      </div>
    </div>
  );
}

function SendLink({ p, adminKey }) {
  const [url, setUrl] = useState("");
  const [qr, setQr] = useState("");
  const [phone, setPhone] = useState("");
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    rpc("masa_admin_me_token", { p_admin: adminKey, p_id: p.id })
      .then((t) => { if (!t) throw 0; const u = appUrl(`/me/${t}`); setUrl(u); return QRCode.toDataURL(u, { margin: 1, width: 360, color: { dark: "#0a1330" } }); })
      .then(setQr).catch(() => setErr("לא הצלחנו להביא את הקישור."));
  }, [p.id]);
  const first = String(p.name || "").trim().split(/\s+/)[0];
  const text = `היי ${first}, זו המפה שלך ממפת המסע, יחד עם הסיכום. אפשר להוריד אותה ולהדפיס: ${url}`;
  const digits = phone.replace(/\D/g, "");
  const intl = digits.startsWith("0") ? "972" + digits.slice(1) : digits;
  const wa = `https://wa.me/${intl.length >= 11 ? intl : ""}?text=${encodeURIComponent(text)}`;
  async function copy() { if (await copyText(url)) { setCopied(true); setTimeout(() => setCopied(false), 1800); } }
  if (err) return <div className="error" style={{ marginTop: 0 }}>{err}</div>;
  if (!url) return null;
  return (
    <div className="sendlink">
      <p className="group-title" style={{ margin: 0 }}>הקישור האישי של {first}</p>
      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        {qr && <img src={qr} alt={`קוד QR לעמוד האישי של ${p.name}`} style={{ width: 112, height: 112, borderRadius: 8, background: "#fff" }} />}
        <p className="hint" style={{ margin: 0 }}>אפשר לסרוק מהמסך, או לשלוח בוואטסאפ.</p>
      </div>
      <label className="field" style={{ gap: 4 }}><span style={{ fontSize: 14 }}>מספר טלפון (לא חובה)</span>
        <input className="input" type="tel" inputMode="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="050-0000000" style={{ fontSize: 16, padding: "8px 12px" }} />
      </label>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <a className="btn small primary" href={wa} target="_blank" rel="noopener">לשלוח בוואטסאפ</a>
        <button className="btn small" onClick={copy}>{copied ? "הקישור הועתק" : "להעתיק קישור"}</button>
      </div>
    </div>
  );
}
