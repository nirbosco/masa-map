import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import { rpc, fn, g, appUrl, copyText } from "./api.js";
import { createSaver } from "./saver.js";
import { Summary, Icon, Bar, ZoomView, loadImage } from "./ui.jsx";

export const WORLDS = [
  { id: "mountains", label: "דרך בין הרים", note: "שביל זהב, עמקים ונהרות", img: "./worlds/mountains.jpg" },
  { id: "sea", label: "מסע ימי", note: "איים, סערות ומפרש", img: "./worlds/sea.jpg" },
  { id: "forest", label: "יער קסום", note: "עצים עתיקים ומפלים", img: "./worlds/forest.jpg" },
  { id: "desert", label: "מדבר וכוכבים", note: "דיונות, נאות ושיירות", img: "./worlds/desert.jpg" },
  { id: "city", label: "עיר ורחובות", note: "גשרים, רכבות וגגות", img: "./worlds/city.jpg" },
  { id: "sky", label: "מעל העננים", note: "איים מרחפים וכדור פורח", img: "./worlds/sky.jpg" },
];
export const STYLES = [
  { id: "storybook", label: "איור חם של ספר ילדים" },
  { id: "watercolor", label: "צבעי מים" },
  { id: "antique", label: "מפה עתיקה על קלף" },
  { id: "epic", label: "ציור אפי ודרמטי" },
];
export const MOODS = [
  { id: "dawn", label: "זריחה" },
  { id: "day", label: "אור יום" },
  { id: "sunset", label: "שקיעה" },
  { id: "night", label: "לילה וכוכבים" },
];

const EMPTY = () => ({ title: "", when: "", story: "", took: "" });
const LIMIT = { heading: 18, sub: 26, side: 18, gear: 34, title: 30 };
const STAGES = ["העולם הידוע", "הקריאה", "הסף", "עוזרים", "מנטור", "אתגרים", "תהום", "התגלות", "שינוי", "מתנה", "חזרה"];
const DRAWING = ["queued", "generating", "checking", "fixing"];
const has = (v) => Boolean(String(v ?? "").trim());
const NOT_SAVED = "אין חיבור כרגע, ומה שכתבת שמור בטלפון. כשהחיבור יחזור אפשר לנסות שוב.";

function Steps({ at, part = 1, text }) {
  return (
    <div className="progress">
      <div className="steps" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => <span key={i}><i style={{ transform: `scaleX(${i < at ? 1 : i === at ? part : 0})` }} /></span>)}
      </div>
      <p>{text}</p>
    </div>
  );
}
const Tag = ({ children }) => (children ? <span className="stage-tag">{children}</span> : null);

const SAVE_TEXT = {
  saved: "נשמר",
  offline: "אין חיבור. מה שכתבת שמור בטלפון.",
  "offline-unsafe": "אין חיבור. כדאי להשאיר את העמוד פתוח.",
};

export default function Participant({ token }) {
  const [p, setP] = useState(null);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState("");
  const [composing, setComposing] = useState(false);
  const [composeErr, setComposeErr] = useState("");
  const saver = useMemo(() => createSaver(token, setSaved), [token]);

  // מה שלא הספיק להישלח גובר על מה שבשרת
  async function fetchMe() {
    const me = await rpc("masa_me", { p_token: token });
    if (!me) return null;
    if (DRAWING.includes(me.map_status) || me.step === "making") saver.drop("step");
    return { ...me, ...saver.unsent() };
  }
  async function load() {
    setErr("");
    try {
      const me = await fetchMe();
      if (!me) { setErr("לא מצאנו את המסע הזה. אפשר להיכנס מחדש עם קוד הסדנה."); return; }
      setP(me);
      saver.flush();
    } catch { setErr("אין חיבור כרגע."); }
  }
  useEffect(() => { saver.start(); load(); return () => saver.stop(); }, [saver]);
  useEffect(() => {
    if (saved !== "saved") return;
    const t = setTimeout(() => setSaved(""), 2500);
    return () => clearTimeout(t);
  }, [saved]);
  useEffect(() => {
    if (p || !err) return;
    window.addEventListener("online", load);
    return () => window.removeEventListener("online", load);
  }, [p, err]);

  // local משנה רק את המסך. update גם שומר, ומחזיר אם השמירה הצליחה
  const local = (patch) => setP((x) => ({ ...x, ...(typeof patch === "function" ? patch(x) : patch) }));
  const update = (patch, now) => { local(patch); return saver.save(patch, now); };

  async function compose() {
    if (composing) return;
    setComposing(true); setComposeErr("");
    if (!(await saver.flush())) { setComposeErr(NOT_SAVED); setComposing(false); return; }
    const done = (r) => local({ map_text: r.map_text, summary: r.summary, step: "review" });
    try {
      const r = await fn("compose", { token });
      if (!r.map_text?.stations?.length) throw new Error("empty");
      done(r);
    } catch {
      // הטלפון ננעל באמצע? אולי הסידור הסתיים בשרת בלי שהתשובה הגיעה
      const me = await rpc("masa_me", { p_token: token }).catch(() => null);
      if (me?.step === "review" && me.map_text?.stations?.length) done(me);
      else setComposeErr("לא הצלחנו לסדר את המסע. כל מה שכתבת שמור, ואפשר לנסות שוב בעוד רגע.");
    }
    setComposing(false);
  }
  async function onReady() {
    const me = await fetchMe().catch(() => null);
    local((x) => ({ ...(me ?? { maps: (x.maps ?? 0) + 1, approved: false, typo_note: null }), step: "ready", map_status: "ready", has_map: true }));
  }

  const hasText = Boolean(p?.map_text?.stations?.length);
  const step = !p ? "" : composing ? "composing" : p.step === "review" && !hasText ? "story" : p.step;
  const place = [step, step === "story" && [p.mode, p.extras?.bstep, p.extras?.bi].join()].join("|");
  useLayoutEffect(() => { window.scrollTo(0, 0); }, [place]);

  if (err) return (
    <Shell><div className="center"><div className="error" role="alert">{err}{" "}
      {err.startsWith("אין") ? <button className="link-btn" onClick={load}>לנסות שוב</button> : <a href="#/">לכניסה</a>}
    </div></div></Shell>
  );
  if (!p) return <Shell><div className="center"><span className="spin" /></div></Shell>;

  let body;
  if (step === "composing") body = <Composing chat={p.mode === "chat"} />;
  else if (step === "ready") body = <Done p={p} token={token} update={update} local={local} refresh={fetchMe} />;
  else if (step === "making") body = <Making p={p} token={token} onReady={onReady} />;
  else if (step === "world") body = <World p={p} token={token} update={update} local={local} />;
  else if (step === "review") body = <Review p={p} update={update} />;
  else if (!p.mode) body = <Mode p={p} update={update} />;
  else {
    const toReview = hasText ? () => { setComposeErr(""); update({ step: "review" }, true); } : null;
    const props = { p, token, update, local, compose, composeErr, toReview };
    body = <>
      {(p.workshop?.allow_chat || hasText) && (
        <div className="back-row no-print">
          {p.workshop?.allow_chat && <button className="back-link" onClick={() => { setComposeErr(""); update({ mode: null }, true); }}><Icon n="back" size={18} />חזרה לבחירת הדרך</button>}
          {hasText && <button className="back-link" onClick={toReview}>חזרה לכיתוב</button>}
        </div>
      )}
      {p.mode === "chat" ? <Chat {...props} /> : <Builder {...props} />}
    </>;
  }

  return <Shell who={p.name} ws={p.workshop?.name} status={SAVE_TEXT[saved]} bad={saved.startsWith("offline")}>{body}</Shell>;
}

function Shell({ children, who, ws, status, bad }) {
  return (
    <div className="shell">
      <header className="topbar no-print">
        <span className="brand"><img src="./burst.png" alt="" />מפת המסע שלי</span>
        {who && (
          <span className="who">
            <b title={who}>{who}</b>
            <span role="status" className={bad ? "bad" : ""}>{status || ws}</span>
          </span>
        )}
      </header>
      <main className="wrap">{children}</main>
    </div>
  );
}

// ההמתנה לסידור: בערך חצי דקה, עם שורה שמתחלפת
function Composing({ chat }) {
  const lines = [
    `קוראים את ${chat ? "השיחה" : "מה שכתבת"} מההתחלה ועד הסוף.`,
    "מחפשים את החוט שעובר בין התחנות.",
    "נותנים לכל תחנה שם של פרק.",
  ];
  const [n, setN] = useState(0);
  useEffect(() => { const t = setInterval(() => setN((x) => (x + 1) % lines.length), 7000); return () => clearInterval(t); }, []);
  return (
    <>
      <Steps at={0} part={1} text="מסדרים את המסע" />
      <div className="making">
        <div className="compass" aria-hidden="true" />
        <h1 className="title">מסדרים את המסע</h1>
        <p className="lead" role="status" style={{ margin: "10px auto 0" }}>זה לוקח בערך חצי דקה. {chat ? "כל מה שסיפרת" : "כל מה שכתבת"} שמור.</p>
        <p className="hint line" key={n} aria-hidden="true">{lines[n]}</p>
      </div>
    </>
  );
}

// ---------- בחירת דרך ----------
function Mode({ p, update }) {
  const f = p.form;
  return (
    <>
      <Steps at={0} part={0.06} text="מתחילים" />
      <h1 className="title">איך נספר את המסע?</h1>
      <p className="lead">{g(f, "בחרי", "בחר")} את הדרך שנוחה לך. בשתיהן המפה יוצאת אותו דבר.</p>
      {(p.stations?.length > 0 || p.chat?.length > 1) && (
        <p className="hint" style={{ marginTop: 8 }}>מה שכתבת עד עכשיו נשמר. אפשר לחזור אליו בכל רגע.</p>
      )}
      <div className="mode-cards">
        <button className="choice mode-card" onClick={() => update({ mode: "build" }, true)}>
          <b>לכתוב תחנה אחרי תחנה</b><span className="hint">כ-15 דקות</span>
          <p>{g(f, "את כותבת", "אתה כותב")} כל תחנה בכרטיס משלה: מה קרה שם ומה לקחת משם. מתאים למי {g(f, "שכבר יודעת", "שכבר יודע")} מה התחנות.</p>
        </button>
        <button className="choice mode-card" onClick={() => update({ mode: "chat" }, true)}>
          <b>לספר בשיחה עם מלווה</b><span className="hint">כ-20 דקות</span>
          <p>מלווה שואל שאלה אחת בכל פעם ועוזר למצוא את התחנות. מתאים למי שרוצה לחשוב בקול.</p>
        </button>
      </div>
      {p.map_text?.stations?.length > 0 && (
        <div className="actions"><button className="btn" onClick={() => update({ step: "review" }, true)}>חזרה לכיתוב שכבר מוכן</button></div>
      )}
    </>
  );
}

// ---------- בונה תחנות: ארבעה צעדים קצרים ----------
const KINDS = ["יכולת", "אמונה", "אדם", "תובנה"];
function extraFor(f, s, i, n, ex) {
  const Q = {
    hard: { tag: "התהום", q: "מה עזר לך לעבור את זה?" },
    threshold: { tag: "הסף", q: "מה השארת מאחור כשעברת לשם?" },
    gift: { tag: "המתנה", q: g(f, "מה את מביאה איתך מכל הדרך עד כאן?", "מה אתה מביא איתך מכל הדרך עד כאן?") },
    helpers: { tag: "עוזרים ומנטורים", q: "מי היה שם בשבילך? (אפשר רק תפקיד, בלי שם)" },
  };
  // תשובה שכבר נכתבה נשארת עם השאלה שעליה ענו
  const asked = has(s.extra) && Object.values(Q).find((x) => x.q === s.extra_q);
  if (asked) return asked;
  return ex.hardest === i ? Q.hard : ex.threshold === i ? Q.threshold : i === n - 1 ? Q.gift : Q.helpers;
}
const written = (s) => has(s.story) || has(s.took) || has(s.extra);

// הסף והתחנה הקשה נשמרים כמספר תחנה, ולכן כל שינוי ברשימה מעדכן גם אותם
function arrange(st, ex, order) {
  const at = (v) => { if (v == null || v < 0) return v ?? null; const n = order.indexOf(v); return n < 0 ? null : n; };
  return [order.map((i) => st[i]), { ...ex, threshold: at(ex.threshold), hardest: at(ex.hardest) }];
}
const indexes = (st) => st.map((_, i) => i);

function Pick({ k, tag, q, note, st, ex, setExtras }) {
  return (
    <section className="section">
      <Tag>{tag}</Tag>
      <h2 style={{ fontSize: 21 }}>{q}</h2>
      {note && <p className="hint" style={{ marginTop: 4 }}>{note}</p>}
      <div className="pills">
        {st.map((s, i) => <button key={i} className={`pill ${ex[k] === i ? "on" : ""}`} aria-pressed={ex[k] === i} onClick={() => setExtras({ ...ex, [k]: ex[k] === i ? null : i })}>{s.title}</button>)}
        <button className={`pill ${ex[k] === -1 ? "on" : ""}`} aria-pressed={ex[k] === -1} onClick={() => setExtras({ ...ex, [k]: ex[k] === -1 ? null : -1 })}>קשה לי לבחור</button>
      </div>
    </section>
  );
}

function Builder({ p, update, compose, composeErr, toReview }) {
  const f = p.form;
  const [st, setSt] = useState(p.stations?.length ? p.stations : [EMPTY(), EMPTY(), EMPTY(), EMPTY()]);
  const [ex, setEx] = useState({ side: ["", ""], gear: ["", "", ""], anchor: "", compass: "", threshold: null, hardest: null, bstep: "route", bi: 0, ...(p.extras || {}) });

  const setStations = (next) => { setSt(next); update({ stations: next }); };
  const setExtras = (next) => { setEx(next); update({ extras: next }); };
  const setBoth = ([s2, e2]) => { setSt(s2); setEx(e2); update({ stations: s2, extras: e2 }); };
  const go = (bstep, bi = 0) => setExtras({ ...ex, bstep, bi });
  const edit = (i, k, v) => setStations(st.map((s, j) => (j === i ? { ...s, [k]: v } : s)));
  const move = (i, d) => { const o = indexes(st); [o[i], o[i + d]] = [o[i + d], o[i]]; setBoth(arrange(st, ex, o)); };
  const remove = (i) => {
    if (written(st[i]) && !window.confirm(`למחוק את ${(st[i].title || "").trim() || `תחנה ${i + 1}`}? גם מה שכתבת בה יימחק.`)) return;
    setBoth(arrange(st, ex, indexes(st).filter((j) => j !== i)));
  };
  const namedOnly = () => arrange(st, ex, indexes(st).filter((i) => has(st[i].title)));
  const named = st.filter((s) => has(s.title));

  function finish() {
    setBoth(namedOnly());
    compose();
  }

  // צעד א: הציר
  if (ex.bstep === "route") {
    const nameless = st.findIndex((s) => !has(s.title) && (written(s) || has(s.when)));
    return (
      <>
        <Steps at={0} part={0.15} text="כותבים · הדרך כולה" />
        <h1 className="title">קודם הדרך כולה</h1>
        <p className="lead">כמו במעגל שראינו: מהעולם המוכר, דרך הקריאה לצאת, ועד המקום שבו {g(f, "את עומדת", "אתה עומד")} היום. עכשיו רק שם ותקופה לכל תחנה, מהמוקדם למאוחר.</p>
        <div className="trail section">
          {st.map((s, i) => (
            <div className="panel station" key={i} style={{ padding: 14 }}>
              <div className="station-head">
                <span className="num">{i + 1}</span>
                <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 8 }}>
                  <input className="input" value={s.title || ""} maxLength={40} onChange={(e) => edit(i, "title", e.target.value)}
                    placeholder={i === 0 ? g(f, "למשל: מדריכה בתנועה", "למשל: מדריך בתנועה") : "שם התחנה"} aria-label={`שם תחנה ${i + 1}`} />
                  <input className="input" value={s.when || ""} maxLength={30} onChange={(e) => edit(i, "when", e.target.value)}
                    placeholder="למשל: 2009 עד 2012" aria-label={`מתי, תחנה ${i + 1}`} style={{ fontSize: 16, padding: "10px 12px" }} />
                </div>
                <div className="station-tools" style={{ flexDirection: "column" }}>
                  <button className="icon-btn" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`להזיז את תחנה ${i + 1} למעלה`}><Icon n="up" /></button>
                  <button className="icon-btn" onClick={() => remove(i)} disabled={st.length <= 3} aria-label={`למחוק את תחנה ${i + 1}`}><Icon n="x" /></button>
                  <button className="icon-btn" onClick={() => move(i, 1)} disabled={i === st.length - 1} aria-label={`להזיז את תחנה ${i + 1} למטה`}><Icon n="down" /></button>
                </div>
              </div>
            </div>
          ))}
        </div>
        {st.length < 8 && <button className="add-station" onClick={() => setStations([...st, EMPTY()])}>+ עוד תחנה</button>}
        <p className="hint" style={{ marginTop: 10 }}>רוב האנשים בוחרים חמש. אפשר עד שמונה.</p>
        <Bar>
          <span className="hint" role="status">{nameless >= 0 ? `לתחנה ${nameless + 1} חסר שם` : named.length === 2 ? "עוד תחנה אחת לפחות" : named.length < 3 ? `עוד ${3 - named.length} תחנות לפחות` : `${named.length} תחנות`}</span>
          <button className="btn primary" disabled={named.length < 3 || nameless >= 0} onClick={() => { const [s2, e2] = namedOnly(); setBoth([s2, { ...e2, bstep: "keys", bi: 0 }]); }}>הלאה</button>
        </Bar>
      </>
    );
  }

  // צעד ב: רגעי המפתח
  if (ex.bstep === "keys") return (
    <>
      <Steps at={0} part={0.28} text="כותבים · שני רגעים" />
      <h1 className="title">שני רגעים במסע</h1>
      <p className="lead">שתי בחירות קצרות. לפיהן נדע איפה לצייר גשר ואיפה סערה.</p>
      <Pick k="threshold" tag="הסף" st={st} ex={ex} setExtras={setExtras} q="באיזו תחנה חצית סף? הרגע שאחריו משהו בך השתנה." />
      <Pick k="hardest" tag="התהום" st={st} ex={ex} setExtras={setExtras} q="איזו תחנה הייתה הכי קשה? (רשות)"
        note={`המנחה לא רואה את מה שכתבת. על המפה יופיעו רק הכותרות ${g(f, "שתאשרי", "שתאשר")}.`} />
      <Bar>
        <button className="btn ghost small" onClick={() => go("route")}>חזרה לדרך</button>
        <button className="btn primary" onClick={() => go("station", 0)}>לתחנה הראשונה</button>
      </Bar>
    </>
  );

  // צעד ג: תחנה אחרי תחנה
  if (ex.bstep === "station") {
    const i = Math.max(0, Math.min(ex.bi ?? 0, st.length - 1));
    const s = st[i];
    const { tag, q } = extraFor(f, s, i, st.length, ex);
    const empty = !written(s);
    return (
      <>
        <Steps at={0} part={0.35 + 0.5 * ((i + 1) / st.length)} text={`כותבים · תחנה ${i + 1} מתוך ${st.length}`} />
        <h1 className="title">{s.title}</h1>
        {s.when && <p className="lead" style={{ marginTop: 4 }}>{s.when}</p>}
        <section className="panel section">
          <label className="field" style={{ marginTop: 0 }}><span>מה קרה שם?</span>
            <textarea className="textarea" value={s.story || ""} maxLength={600} onChange={(e) => edit(i, "story", e.target.value)}
              placeholder={g(f, "מה עשית, מי היה איתך, רגע אחד שאת זוכרת", "מה עשית, מי היה איתך, רגע אחד שאתה זוכר")} />
          </label>
          <label className="field"><span>מה לקחת משם?</span>
            <input className="input" value={s.took || ""} maxLength={140} onChange={(e) => edit(i, "took", e.target.value)}
              placeholder={g(f, "משהו שאת עושה או מאמינה בו עד היום", "משהו שאתה עושה או מאמין בו עד היום")} />
          </label>
          <div className="pills kinds" style={{ marginTop: 8 }} role="group" aria-label="סוג הדבר שלקחת">
            {KINDS.map((k) => <button key={k} className={`pill ${s.kind === k ? "on" : ""}`} aria-pressed={s.kind === k} onClick={() => edit(i, "kind", s.kind === k ? "" : k)}>{k}</button>)}
          </div>
          <label className="field" style={{ marginTop: 22 }}><span><Tag>{tag}</Tag>{q}</span>
            <input className="input" value={s.extra || ""} maxLength={160} onChange={(e) => setStations(st.map((x, j) => (j === i ? { ...x, extra: e.target.value, extra_q: q } : x)))} />
          </label>
          <p className="hint" style={{ marginTop: 14 }}>{g(f, "עדיף לדבר? לחצי על המיקרופון במקלדת ודברי.", "עדיף לדבר? לחץ על המיקרופון במקלדת ודבר.")}</p>
        </section>
        <Bar>
          <button className="btn ghost small" onClick={() => (i === 0 ? go("keys") : go("station", i - 1))}>{i === 0 ? "חזרה" : "הקודמת"}</button>
          <button className={`btn ${empty ? "" : "primary"}`} onClick={() => (i < st.length - 1 ? go("station", i + 1) : go("side"))}>
            {empty ? "לדלג על התחנה" : i < st.length - 1 ? "לתחנה הבאה" : "הלאה"}
          </button>
        </Bar>
      </>
    );
  }

  // צעד ד: לצד הדרך
  const list = (k, n) => Array.from({ length: n }, (_, i) => ex[k]?.[i] ?? "");
  const setList = (k, n, i, v) => { const a = list(k, n); a[i] = v; setExtras({ ...ex, [k]: a }); };
  return (
    <>
      <Steps at={0} part={0.93} text="כותבים · לצד הדרך" />
      <h1 className="title">ועוד קצת לצד הדרך</h1>
      <p className="lead">הכול רשות. התשובות כאן ייכנסו למפה ולסיכום.</p>
      <section className="panel section">
        <div className="field" style={{ marginTop: 0 }}><span>שבילים צדדיים</span><small>תחביב, עיסוק או אהבה שהלכו לצד הדרך הראשית</small>
          <div className="two">
            {list("side", 2).map((v, k) => <input key={k} className="input" maxLength={LIMIT.side} value={v} aria-label={`שביל צדדי ${k + 1}`}
              onChange={(e) => setList("side", 2, k, e.target.value)} placeholder={k === 0 ? "למשל: צילום" : "למשל: נגרות"} />)}
          </div>
        </div>
        <div className="field"><span>צידה לדרך</span><small>תארים, הסמכות והכשרות. בעברית, בלי ראשי תיבות באנגלית.</small>
          {list("gear", 3).map((v, k) => <input key={k} className="input" maxLength={40} value={v} aria-label={`צידה לדרך ${k + 1}`}
            onChange={(e) => setList("gear", 3, k, e.target.value)} placeholder={k === 0 ? "למשל: תואר ראשון בחינוך" : ""} />)}
        </div>
        <label className="field"><span>מה החזיק אותך לאורך כל הדרך?</span>
          <input className="input" maxLength={80} value={ex.anchor || ""} onChange={(e) => setExtras({ ...ex, anchor: e.target.value })} placeholder="אדם, ערך, מקום, משפט שחוזר אצלך" />
        </label>
        <label className="field"><span>{g(f, "לאן את הולכת מכאן?", "לאן אתה הולך מכאן?")}</span>
          <input className="input" maxLength={80} value={ex.compass || ""} onChange={(e) => setExtras({ ...ex, compass: e.target.value })}
            placeholder={g(f, "הדבר הבא שאת רוצה לבנות או ללמוד", "הדבר הבא שאתה רוצה לבנות או ללמוד")} />
        </label>
      </section>
      {!st.some(written) && (
        <div className="notice">
          <p>עוד לא סיפרת על אף תחנה. אפשר להמשיך גם ככה, אבל משפט או שניים לתחנה יעשו את המפה הרבה יותר שלך.</p>
          <button className="link-btn" onClick={() => go("station", 0)}>לספר על התחנה הראשונה</button>
        </div>
      )}
      <Bar column>
        {composeErr && <div className="error" role="alert">{composeErr}</div>}
        {toReview && <p className="hint">אם מסדרים מחדש, הכיתוב על המפה ייכתב מחדש.</p>}
        <div className="bar-row">
          <button className="btn ghost small" onClick={() => go("station", st.length - 1)}>חזרה</button>
          <button className="btn primary" onClick={finish}>{toReview ? "לסדר מחדש" : "לסדר את המסע"}</button>
        </div>
      </Bar>
    </>
  );
}

// ---------- שיחה עם מלווה ----------
const MIN_TURNS = 3, ENOUGH_TURNS = 10;
function Chat({ p, token, update, local, compose, composeErr, toReview }) {
  const f = p.form;
  const chat = p.chat || [];
  const draftKey = `masa-draft-${token}`;
  const [msg, setMsg] = useState(() => { try { return localStorage.getItem(draftKey) || ""; } catch { return ""; } });
  const [ghost, setGhost] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const lock = useRef(false);
  const first = useRef(true);

  useEffect(() => {
    try { const v = msg || ghost; if (v) localStorage.setItem(draftKey, v); else localStorage.removeItem(draftKey); } catch { /* */ }
  }, [msg, ghost]);

  async function send(text) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true); setErr(""); setGhost(text); setMsg("");
    try {
      const r = await fn("chat", { token, message: text });
      const next = Array.isArray(r.chat) ? [...r.chat] : [];
      // ready נשמר על ההודעה עצמה, כדי שיישאר גם אחרי יציאה וחזרה
      if (r.ready && next.length && !next.some((m) => m.ready)) next[next.length - 1] = { ...next[next.length - 1], ready: true };
      local({ chat: next });
    } catch {
      // אולי ההודעה כן הגיעה ורק התשובה אבדה בדרך
      const me = await rpc("masa_me", { p_token: token }).catch(() => null);
      if (me?.chat?.length > chat.length) local({ chat: me.chat });
      else {
        if (text) setMsg((cur) => (cur ? `${text}\n${cur}` : text));
        setErr(text ? "ההודעה לא נשלחה. היא מחכה בתיבה, ואפשר לשלוח שוב." : "המלווה לא ענה.");
      }
    }
    setGhost(""); setBusy(false);
    lock.current = false;
  }
  useEffect(() => { if (!chat.length) send(""); }, []);

  // ההודעה האחרונה תמיד מעל הסרגל, גם כשהוא גדל או כשהמקלדת פתוחה
  const count = chat.length + (ghost ? 1 : 0);
  useEffect(() => {
    if (count < 2 && first.current) return;
    const calm = first.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const down = (behavior) => window.scrollTo({ top: document.documentElement.scrollHeight, behavior });
    const id = requestAnimationFrame(() => { down(calm ? "auto" : "smooth"); first.current = false; });
    const onBar = () => down("auto");
    window.addEventListener("masa-bar", onBar);
    return () => { cancelAnimationFrame(id); window.removeEventListener("masa-bar", onBar); };
  }, [count, busy, err]);

  const turns = chat.filter((m) => m.role === "user").length;
  const ready = chat.some((m) => m.ready);
  const canFinish = turns >= MIN_TURNS && (ready || turns >= ENOUGH_TURNS);
  const submit = () => { if (has(msg) && !busy) send(msg.trim()); };

  return (
    <>
      <Steps at={0} part={ready ? 0.93 : Math.min(0.85, 0.1 + turns * 0.07)} text="מספרים בשיחה" />
      <h1 className="title">שיחה על הדרך</h1>
      <p className="lead">{g(f, "עני", "ענה")} במילים שלך. אפשר בקצרה. כשיש מספיק, נעבור למפה.</p>
      <div className="chat" aria-live="polite">
        {chat.map((m, i) => <div key={i} className={`bubble ${m.role === "user" ? "me" : "ai"}`}>{String(m.content ?? "").replace(/\*\*/g, "")}</div>)}
        {ghost && <div className="bubble me">{ghost}</div>}
        {busy && <div className="typing">המלווה כותב…</div>}
      </div>
      {err && (
        <div className="error" role="alert">{err}{" "}
          {!chat.length && <button className="link-btn" onClick={() => send("")}>לנסות שוב</button>}
        </div>
      )}
      <Bar column keyboard>
        {composeErr && <div className="error" role="alert">{composeErr}</div>}
        {canFinish && toReview && <p className="hint">אם מסדרים מחדש, הכיתוב על המפה ייכתב מחדש.</p>}
        {canFinish && (
          <button className={`btn ${ready ? "primary" : ""}`} onClick={compose} disabled={busy}>{toReview ? "לסדר מחדש" : ready ? "לסדר את המסע" : "יש מספיק, לסדר את המסע"}</button>
        )}
        <form className="composer" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <textarea className="textarea" value={msg} onChange={(e) => setMsg(e.target.value)} rows={1} maxLength={2000}
            placeholder={g(f, "כתבי כאן", "כתוב כאן")} aria-label="תשובה"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
          <button className={`btn ${ready ? "" : "primary"}`} disabled={!has(msg) || busy} aria-label="שליחה"><Icon n="send" /></button>
        </form>
        <button className="btn ghost small" onClick={() => update({ mode: "build" }, true)}>לעבור לכתיבה לבד</button>
      </Bar>
    </>
  );
}

// ---------- עריכת הכיתוב במפה ----------
function Field({ id, value, onChange, max, className = "", label }) {
  const len = (value || "").length;
  return (
    <div style={{ display: "grid", gap: 2, minWidth: 0 }}>
      <input id={id} className={`input ${className}`} value={value || ""} onChange={(e) => onChange(e.target.value)} aria-label={label} aria-invalid={len > max} />
      {len > max - 3 && <span className={`count ${len > max ? "over" : ""}`}>{len > max ? `ארוך מדי למפה, ${len}/${max}` : `${len}/${max}`}</span>}
    </div>
  );
}

function Review({ p, update }) {
  const mt = p.map_text;
  // תמונות העולמות נטענות כבר כאן, כדי שמסך הבחירה לא ייפתח אפור
  useEffect(() => { WORLDS.forEach((w) => { new Image().src = w.img; }); }, []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (next) => update({ map_text: next });
  const st = (i, patch) => set({ ...mt, stations: mt.stations.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const orig = p.mode === "build" && p.stations?.length === mt.stations.length ? p.stations : [];
  const side = mt.side || [], gear = mt.gear || [];
  const staged = mt.stations.some((s) => s.stage);

  // הדבר הראשון שצריך לתקן, בשמו
  const checks = [["map-title", mt.title, LIMIT.title, "כותרת המפה"]];
  mt.stations.forEach((s, i) => checks.push([`h${i}`, s.heading, LIMIT.heading, `שם הפרק בתחנה ${i + 1}`], [`s${i}`, s.sub, LIMIT.sub, `השורה השנייה בתחנה ${i + 1}`]));
  side.forEach((s, i) => checks.push([`side${i}`, s.sub, LIMIT.side, `שביל צדדי ${i + 1}`, true]));
  gear.forEach((x, i) => checks.push([`gear${i}`, x, LIMIT.gear, `צידה לדרך ${i + 1}`, true]));
  const long = checks.find(([, v, max]) => String(v ?? "").length > max);
  const missing = checks.find(([, v, , , optional]) => !optional && !has(v));
  const issue = long ? { id: long[0], text: `ארוך מדי: ${long[3]}` } : missing ? { id: missing[0], text: `חסר: ${missing[3]}` } : null;

  async function next() {
    if (busy) return;
    setBusy(true); setErr("");
    if (await update({ map_text: { ...mt, side: side.filter((s) => has(s.sub)), gear: gear.filter(has) } }, true)) update({ step: "world" }, true);
    else { setErr(NOT_SAVED); setBusy(false); }
  }

  return (
    <>
      <Steps at={1} text="הכיתוב על המפה" />
      <h1 className="title">ככה זה ייכתב על המפה</h1>
      <p className="lead">{staged ? "לכל תחנה יש שלב במסע הגיבור ושם של פרק" : "לכל תחנה יש שם של פרק"}, ומתחתיו מה היה שם בפועל. הכול פתוח לשינוי.</p>

      <section className="panel section">
        <label className="field" style={{ marginTop: 0 }}><span>כותרת המפה</span>
          <Field id="map-title" value={mt.title} max={LIMIT.title} onChange={(v) => set({ ...mt, title: v })} label="כותרת המפה" className="heading-in" />
        </label>
        <p className="group-title">התחנות</p>
        {mt.stations.map((s, i) => {
          const opts = [...new Set(s.heading_options || [])].filter((o) => o && o !== s.heading);
          return (
            <div className="label-row" key={i}>
              <span className="num">{i + 1}</span>
              <div style={{ minWidth: 0 }}>
                {s.stage && (
                  <span className="stage-select">
                    <select value={s.stage} onChange={(e) => st(i, { stage: e.target.value })} aria-label={`השלב במסע הגיבור, תחנה ${i + 1}`}>
                      {STAGES.map((x) => <option key={x} value={x}>{x}</option>)}
                    </select>
                    <Icon n="down" size={16} />
                  </span>
                )}
                {orig[i]?.title && orig[i].title.trim() !== (s.sub || "").trim() && <p className="hint" style={{ fontSize: 14, marginBottom: 6 }}>כתבת: {orig[i].title}</p>}
                <div className="label-fields">
                  <Field id={`h${i}`} value={s.heading} max={LIMIT.heading} onChange={(v) => st(i, { heading: v })} className="heading-in" label={`שם הפרק בתחנה ${i + 1}`} />
                  <Field id={`s${i}`} value={s.sub} max={LIMIT.sub} onChange={(v) => st(i, { sub: v })} label={`מה היה בתחנה ${i + 1}`} />
                </div>
                {opts.length > 0 && (
                  <div className="pills opts" role="group" aria-label={`שמות אחרים לתחנה ${i + 1}`}>
                    <span className="hint">או:</span>
                    {opts.map((o) => <button key={o} className="pill" onClick={() => st(i, { heading: o, heading_options: (s.heading_options || []).map((x) => (x === o ? s.heading : x)).filter(has) })}>{o}</button>)}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {side.length > 0 && <>
          <p className="group-title">שבילים צדדיים</p>
          <div className="two">
            {side.map((s, i) => <Field key={i} id={`side${i}`} value={s.sub} max={LIMIT.side} label={`שביל צדדי ${i + 1}`}
              onChange={(v) => set({ ...mt, side: side.map((x, j) => (j === i ? { ...x, sub: v } : x)) })} />)}
          </div>
        </>}
        {gear.length > 0 && <>
          <p className="group-title">צידה לדרך</p>
          <div style={{ display: "grid", gap: 8 }}>
            {gear.map((x, i) => <Field key={i} id={`gear${i}`} value={x} max={LIMIT.gear} label={`צידה לדרך ${i + 1}`}
              onChange={(v) => set({ ...mt, gear: gear.map((y, j) => (j === i ? v : y)) })} />)}
          </div>
        </>}
      </section>

      <Bar column>
        {err && <div className="error" role="alert">{err}</div>}
        {issue && <button className="link-btn issue" onClick={() => document.getElementById(issue.id)?.focus()}>{issue.text}</button>}
        <div className="bar-row">
          <button className="btn ghost small" disabled={busy} onClick={() => update({ step: "story", extras: { ...(p.extras || {}), bstep: "route" } }, true)}>{p.mode === "chat" ? "חזרה לשיחה" : "חזרה לסיפור"}</button>
          <button className="btn primary" disabled={!!issue || busy} onClick={next}>{busy ? <><span className="spin" />שומרים</> : "לבחירת עולם"}</button>
        </div>
      </Bar>
    </>
  );
}

// ---------- בחירת עולם ----------
function World({ p, token, update, local }) {
  const world = p.world || "", style = p.style || "storybook", mood = p.mood || "day", notes = p.notes || "";
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function go() {
    if (busy) return;
    setBusy(true); setErr("");
    if (!(await update({ world, style, mood, notes }, true))) { setErr(NOT_SAVED); setBusy(false); return; }
    const start = (map_status) => local({ step: "making", map_status, approved: false, typo_note: null });
    try { await fn("generate", { token }); start("queued"); }
    catch {
      // אולי הבקשה כן נקלטה ורק התשובה אבדה
      const s = await fn("status", { token }).catch(() => null);
      if (DRAWING.includes(s?.map_status)) { start(s.map_status); return; }
      setErr("לא הצלחנו להתחיל לצייר. הבחירות שלך שמורות, אפשר לנסות שוב."); setBusy(false);
    }
  }

  return (
    <>
      <Steps at={2} text="בוחרים עולם" />
      <h1 className="title">באיזה עולם עובר המסע שלך?</h1>
      <p className="lead">כל מפה שונה. אותו סיפור יכול לעבור בין הרים, באוקיינוס או מעל העננים.</p>
      <div className="worlds" role="group" aria-label="עולם">
        {WORLDS.map((w) => (
          <button key={w.id} className={`world ${world === w.id ? "on" : ""}`} onClick={() => update({ world: w.id })} aria-pressed={world === w.id}>
            <span className="bg" style={{ backgroundImage: `url(${w.img})` }} />
            <span className="shade" />
            <span className="check"><Icon n="check" /></span>
            <span className="txt"><b>{w.label}</b><small>{w.note}</small></span>
          </button>
        ))}
      </div>
      <section className="section">
        <h2 style={{ fontSize: 20 }}>סגנון הציור</h2>
        <div className="pills">{STYLES.map((s) => <button key={s.id} className={`pill ${style === s.id ? "on" : ""}`} aria-pressed={style === s.id} onClick={() => update({ style: s.id })}>{s.label}</button>)}</div>
      </section>
      <section className="section">
        <h2 style={{ fontSize: 20 }}>האור</h2>
        <div className="pills">{MOODS.map((s) => <button key={s.id} className={`pill ${mood === s.id ? "on" : ""}`} aria-pressed={mood === s.id} onClick={() => update({ mood: s.id })}>{s.label}</button>)}</div>
      </section>
      <label className="field section"><span>פרט אישי שחשוב לך שיופיע</span>
        <input className="input" maxLength={120} value={notes} onChange={(e) => update({ notes: e.target.value })} placeholder="למשל: הכלב שלי, עץ זית, אופניים" />
        <small>רשות. בלי שמות של אנשים.</small>
      </label>
      {p.has_map && <div className="actions"><button className="btn ghost small" disabled={busy} onClick={() => update({ step: "review" }, true)}>לתקן את הכיתוב לפני הציור</button></div>}
      <Bar column>
        {err && <div className="error" role="alert">{err}</div>}
        <div className="bar-row">
          {p.has_map
            ? <button className="btn ghost small" disabled={busy} onClick={() => update({ step: "ready" }, true)}>להישאר עם המפה שיש</button>
            : <button className="btn ghost small" disabled={busy} onClick={() => update({ step: "review" }, true)}>חזרה לכיתוב</button>}
          <button className="btn primary" disabled={!world || busy} onClick={go}>{busy ? <><span className="spin" />רגע</> : "לצייר את המפה"}</button>
        </div>
      </Bar>
    </>
  );
}

// בדיקת מצב שלא נעצרת: שגיאה לא שוברת אותה, וחזרה לעמוד בודקת מיד
function usePoll(token, ms, onStatus, onError) {
  const cb = useRef();
  cb.current = { onStatus, onError };
  const kick = useRef(() => {});
  useEffect(() => {
    let run = 0, timer = null, alive = true;
    const tick = async () => {
      const mine = ++run;
      clearTimeout(timer);
      let r = null;
      try { r = await fn("status", { token }); } catch { /* נמשיך לנסות */ }
      if (!alive || mine !== run) return;
      if (r) cb.current.onStatus(r); else cb.current.onError?.();
      if (document.visibilityState === "visible") timer = setTimeout(tick, ms);
    };
    const now = () => { if (document.visibilityState === "visible") tick(); };
    kick.current = now;
    tick();
    document.addEventListener("visibilitychange", now);
    window.addEventListener("online", now);
    return () => {
      alive = false; clearTimeout(timer);
      document.removeEventListener("visibilitychange", now);
      window.removeEventListener("online", now);
    };
  }, [token]);
  return () => kick.current();
}

// ---------- בזמן היצירה: השביל נכתב, והסיפור חוזר אליה ----------
function Making({ p, token, onReady }) {
  const f = p.form;
  const [s, setS] = useState({ map_status: p.map_status || "queued", ahead: 0 });
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [shown, setShown] = useState(0);
  const heads = (p.map_text?.stations || []).map((x) => x.heading);
  const poll = usePoll(token, 3000, (r) => {
    setOffline(false); setS(r);
    if (r.map_status === "ready") onReady();
  }, () => setOffline(true));
  useEffect(() => {
    const t = setInterval(() => setShown((x) => Math.min(x + 1, heads.length)), 1400);
    return () => clearInterval(t);
  }, []);
  async function retry() {
    if (busy) return;
    setBusy(true); setErr("");
    try { await fn("generate", { token }); setS({ map_status: "queued", ahead: 0 }); poll(); }
    catch { setErr("לא הצלחנו להתחיל שוב. כדאי לנסות עוד רגע."); }
    setBusy(false);
  }
  const failed = s.map_status === "failed";
  const sm = p.summary || {};
  const before = g(f, "לפנייך", "לפניך");
  return (
    <>
      <Steps at={3} part={failed ? 0.3 : 0.6} text={failed ? "הציור נעצר" : "מציירים"} />
      <div className="making">
        <div className={`compass ${failed ? "still" : ""}`} aria-hidden="true" />
        <h1 className="title">{failed ? "משהו נתקע בדרך" : "מציירים את המסע שלך"}</h1>
        <p className="lead" role="status" style={{ margin: "10px auto 0" }}>
          {offline ? "אין חיבור כרגע, ממשיכים לנסות." :
            failed ? "אפשר לנסות שוב. גם המנחה רואה את זה." :
              s.map_status === "queued" && s.ahead > 0 ? `עוד ${s.ahead === 1 ? "מפה אחת" : `${s.ahead} מפות`} ${before} בתור. המנחה כבר רואה ${g(f, "שאת", "שאתה")} בדרך.` :
                "בערך דקה. בינתיים, זה הסיפור כמו שהוא נשמע מבחוץ."}
        </p>
        {failed && <div className="actions" style={{ justifyContent: "center" }}><button className="btn primary" disabled={busy} onClick={retry}>{busy ? <><span className="spin" />רגע</> : "לנסות שוב"}</button></div>}
        {err && <div className="error" role="alert">{err}</div>}
      </div>
      <ol className="road" aria-label="התחנות">
        {heads.map((h, i) => <li key={i} className={i < shown ? "in" : ""}><span className="num">{i + 1}</span><span>{h}</span></li>)}
      </ol>
      {(sm.essence || sm.narrative) && (
        <section className="summary panel" style={{ marginTop: 22 }}>
          {sm.essence && <p className="q" style={{ marginBottom: 12 }}>{sm.essence}</p>}
          {sm.narrative && <p className="narr" style={{ fontSize: 18 }}>{sm.narrative}</p>}
        </section>
      )}
    </>
  );
}

// ---------- מוכנה ----------
function Done({ p, token, update, local, refresh }) {
  const [map, setMap] = useState(null);
  const [mapErr, setMapErr] = useState(false);
  const [zoom, setZoom] = useState(false);
  const mapId = useRef(null);
  const loadId = useRef(0);

  async function loadMap() {
    const mine = ++loadId.current;
    setMapErr(false); setMap(null); setZoom(false);
    try {
      const r = await fn("map_url", { token });
      if (!r.url) throw new Error("no map");
      await loadImage(r.url);
      if (mine === loadId.current) setMap(r);
    } catch { if (mine === loadId.current) setMapErr(true); }
  }
  useEffect(() => { loadMap(); return () => { loadId.current = -1; }; }, []);

  // המנחה יכול לצייר מחדש מהעמדה, והמסך כאן מתעדכן לבד
  function onStatus(r) {
    if (r.step === "making" || DRAWING.includes(r.map_status)) {
      local({ step: "making", map_status: r.map_status, approved: false, typo_note: null });
      return false;
    }
    const changed = mapId.current && r.map_id && r.map_id !== mapId.current;
    mapId.current = r.map_id || mapId.current;
    if (changed) {
      loadMap();
      refresh().then((me) => me && local({ ...me, step: "ready" })).catch(() => {});
    }
    return !changed;
  }
  usePoll(token, 6000, onStatus);

  const first = p.name.trim().split(/\s+/)[0];
  const alt = `מפת המסע של ${p.name}`;
  return (
    <>
      <h1 className="title">המסע של {first}</h1>
      {map ? (
        <button className="map-frame section reveal map-open" key={map.url} onClick={() => setZoom(true)} aria-label="לפתוח את המפה בגדול">
          <img src={map.url} alt={alt} />
        </button>
      ) : (
        <div className="map-frame map-wait section">
          {mapErr ? <p role="alert">המפה לא נטענה. <button className="link-btn" onClick={loadMap}>לנסות שוב</button></p> : <p role="status">המפה נפתחת…</p>}
        </div>
      )}
      {map && <p className="hint" style={{ marginTop: 10, textAlign: "center" }}>נגיעה במפה פותחת אותה בגדול.{has(p.notes) && <><br />ביקשת שיופיע במפה: {p.notes}</>}</p>}
      {zoom && map && <ZoomView map={map} alt={alt} onClose={() => setZoom(false)} />}

      {map && <Approve p={p} token={token} local={local} onStatus={onStatus} />}
      <Share token={token} first={first} />
      {p.summary && <Summary s={{ ...p.summary, question: null }} story={<Story p={p} token={token} local={local} />} />}

      {(p.maps ?? 1) < 2 && !p.approved && (
        <div className="actions section">
          <button className="btn ghost small" onClick={() => update({ step: "world" }, true)}>לנסות עולם אחר (פעם אחת)</button>
        </div>
      )}

      {p.summary?.question && (
        <section className="last-q">
          <p className="hint">שאלה שתלך איתך הלאה</p>
          <p>{p.summary.question}</p>
        </section>
      )}
    </>
  );
}

function Approve({ p, token, local, onStatus }) {
  const f = p.form;
  const [typo, setTypo] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  async function flag(kind, args, patch) {
    if (busy) return;
    setBusy(kind); setErr("");
    try {
      // אם העמדה התחילה לצייר מחדש, או שהמפה התחלפה, אין עדיין מה לאשר
      if (kind === "yes" && !onStatus(await fn("status", { token }))) { setBusy(""); return; }
      const r = await rpc("masa_flag", { p_token: token, p_approved: null, p_typo: null, ...args });
      if (r?.ok === false) throw new Error("flag");
      local(patch);
    } catch { setErr("זה לא נשלח. כדאי לבדוק את החיבור ולנסות שוב."); }
    setBusy("");
  }

  return (
    <section className="panel section">
      {p.approved ? (
        <>
          <p style={{ fontWeight: 600, color: "var(--ok)" }} role="status">אישרת. המפה בדרך למדפסת.</p>
          <button className="btn ghost small" style={{ marginTop: 6, marginInlineStart: -16 }} disabled={!!busy} onClick={() => flag("no", { p_approved: false }, { approved: false })}>רגע, לבטל את האישור</button>
        </>
      ) : (
        <>
          <h2 style={{ fontSize: 21 }}>זו המפה שלך?</h2>
          <p className="hint" style={{ marginTop: 4 }}>אות פה ושם יכולה לזוז, זה ציור. אם משהו ממש לא בסדר, {g(f, "ספרי", "ספר")} למנחה.</p>
          <div className="actions" style={{ marginTop: 14 }}>
            <button className="btn primary" disabled={!!busy} onClick={() => flag("yes", { p_approved: true }, { approved: true })}>{busy === "yes" && <span className="spin" />}זו המפה שלי, אפשר להדפיס</button>
            {!has(p.typo_note) && <button className="btn" aria-expanded={open} onClick={() => setOpen((x) => !x)}>יש טעות בכיתוב</button>}
          </div>
          {open && !has(p.typo_note) && (
            <form className="field" onSubmit={(e) => { e.preventDefault(); if (has(typo)) flag("typo", { p_typo: typo.trim() }, { typo_note: typo.trim() }); }}>
              <label htmlFor="typo" style={{ fontWeight: 600 }}>מה צריך לתקן?</label>
              <input id="typo" className="input" value={typo} maxLength={200} onChange={(e) => setTypo(e.target.value)} placeholder="למשל: בתחנה 3 כתוב בטעות..." autoFocus />
              <button className="btn small" disabled={!has(typo) || !!busy} style={{ justifySelf: "start", marginTop: 6 }}>{busy === "typo" && <span className="spin" />}לשלוח למנחה</button>
            </form>
          )}
        </>
      )}
      {has(p.typo_note) && <p className="hint" style={{ marginTop: 10 }}>ההערה שלך הגיעה למנחה: {p.typo_note}</p>}
      {err && <div className="error" role="alert">{err}</div>}
    </section>
  );
}

// השיתוף תמיד דרך מזהה השיתוף. הטוקן האישי מאפשר עריכה ולא יוצא מהמסך הזה
function Share({ token, first }) {
  const [id, setId] = useState("");
  const [failed, setFailed] = useState(false);
  const [qr, setQr] = useState("");
  const [note, setNote] = useState("");
  const url = id && appUrl(`/me/${id}`);
  function load() {
    setFailed(false);
    rpc("masa_my_share", { p_token: token }).then((x) => { if (!x) throw new Error("share"); setId(x); }).catch(() => setFailed(true));
  }
  useEffect(load, []);
  useEffect(() => { if (url) QRCode.toDataURL(url, { margin: 1, width: 360, color: { dark: "#0a1330" } }).then(setQr).catch(() => {}); }, [url]);
  async function copy() {
    setNote((await copyText(url)) ? "הקישור הועתק" : "ההעתקה לא הצליחה. אפשר לפתוח את העמוד האישי ולהעתיק משם.");
    setTimeout(() => setNote(""), 3000);
  }
  return (
    <div className="done-grid">
      {qr && <img className="qr" src={qr} alt="קוד QR לעמוד האישי" />}
      <div style={{ minWidth: 0 }}>
        <h2 style={{ fontSize: 22 }}>לשמור את המפה אצלך</h2>
        <p className="hint" style={{ marginTop: 6, fontSize: 17 }}>בעמוד האישי מחכות המפה להורדה בגודל מלא והסיפור הכתוב. אפשר לשלוח את הקישור לכל מי שבא לך.</p>
        {failed ? (
          <div className="error" role="alert">לא הצלחנו להביא את הקישור. <button className="link-btn" onClick={load}>לנסות שוב</button></div>
        ) : (
          <div className="actions" style={{ marginTop: 14 }}>
            <a className={`btn primary ${id ? "" : "off"}`} href={id ? `#/me/${id}` : undefined} aria-disabled={!id}>לעמוד האישי</a>
            <button className="btn" disabled={!id} onClick={copy}>העתקת הקישור</button>
            {navigator.share && <button className="btn" disabled={!id} onClick={() => navigator.share({ title: `מפת המסע של ${first}`, url }).catch(() => {})}><Icon n="share" />לשתף</button>}
          </div>
        )}
        <p className="hint" role="status" style={{ minHeight: 24, marginTop: 6 }}>{note}</p>
      </div>
    </div>
  );
}

function Story({ p, token, local }) {
  const [text, setText] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const now = p.summary?.narrative || "";
  async function save(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr("");
    try {
      const r = await rpc("masa_edit_story", { p_token: token, p_narrative: text.trim() });
      if (r?.ok === false) throw new Error("story");
      local((x) => ({ summary: { ...x.summary, narrative: text.trim() } }));
      setText(null);
    } catch { setErr("השמירה לא הצליחה. הטקסט עדיין כאן, אפשר לנסות שוב."); }
    setBusy(false);
  }
  if (text === null) return (
    <>
      {now && <p className="narr">{now}</p>}
      <button className="btn small" style={{ marginTop: 14 }} onClick={() => setText(now)}>לתקן את הסיפור</button>
    </>
  );
  return (
    <form onSubmit={save}>
      <textarea className="textarea story-edit" value={text} maxLength={2500} onChange={(e) => setText(e.target.value)} aria-label="הסיפור של הדרך" autoFocus />
      {err && <div className="error" role="alert">{err}</div>}
      <div className="actions" style={{ marginTop: 10 }}>
        <button className="btn primary small" disabled={!has(text) || busy}>{busy && <span className="spin" />}לשמור</button>
        <button type="button" className="btn ghost small" disabled={busy} onClick={() => setText(null)}>ביטול</button>
      </div>
    </form>
  );
}
