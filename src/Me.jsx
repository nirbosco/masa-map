import React, { useEffect, useState } from "react";
import { rpc, fn } from "./api.js";
import { Summary, Icon, downloadPdf } from "./ui.jsx";

// העמוד נפתח במזהה שיתוף. קישורים ישנים עם טוקן אישי עדיין עובדים, והכתובת מוחלפת במזהה השיתוף
async function loadPerson(id) {
  let shareErr = null;
  try { const s = await rpc("masa_share", { p_share: id }); if (s) return s; } catch (e) { shareErr = e; }
  const me = await rpc("masa_me", { p_token: id });
  if (!me) { if (shareErr) throw shareErr; return null; }
  rpc("masa_my_share", { p_token: id })
    .then((sid) => { if (sid) window.history.replaceState(null, "", `#/me/${sid}`); }).catch(() => {});
  return { name: me.name, form: me.form, summary: me.summary, has_map: me.has_map, workshop: me.workshop };
}

export default function Me({ token }) {
  const [p, setP] = useState(null);
  const [map, setMap] = useState(null);
  const [err, setErr] = useState("");
  const [mapErr, setMapErr] = useState(false);
  const [pdfBusy, setPdfBusy] = useState("");
  const [pdfErr, setPdfErr] = useState("");

  function loadMap() {
    setMapErr(false);
    fn("map_url", { token }).then(setMap).catch(() => setMapErr(true));
  }
  function load() {
    setErr("");
    loadPerson(token).then((me) => {
      if (!me) { setErr("העמוד הזה לא קיים או שנמחק."); return; }
      setP(me);
      if (me.has_map) loadMap();
    }).catch(() => setErr("אין חיבור כרגע."));
  }
  useEffect(load, [token]);

  async function pdf(size) {
    setPdfBusy(size); setPdfErr("");
    try { if ((await downloadPdf([{ url: map.print || map.url }], size, `מפת-המסע-${p.name}-${size}`)).length) throw 0; }
    catch { setPdfErr("הקובץ לא ירד. אפשר לנסות שוב, או להוריד את התמונה."); }
    setPdfBusy("");
  }

  if (err) return <div className="center"><div className="error" role="alert">{err} <button className="link-btn" onClick={load}>לנסות שוב</button></div></div>;
  if (!p) return <div className="center"><span className="spin" /></div>;
  const first = p.name.trim().split(/\s+/)[0];

  return (
    <div className="shell">
      <header className="me-head">
        <img src="./burst.png" alt="" style={{ width: 44, margin: "0 auto 14px" }} />
        <h1 className="title">המסע של {first}</h1>
        <p className="lead" style={{ margin: "8px auto 0" }}>{p.workshop?.name}</p>
      </header>
      <main className="me-wrap">
        {map?.url ? (
          <>
            <div className="map-frame"><img src={map.url} alt={`מפת המסע של ${p.name}`} onError={() => { setMap(null); setMapErr(true); }} /></div>
            <div className="actions" style={{ justifyContent: "center" }}>
              <a className="btn primary" href={map.download}><Icon n="down2" />תמונה בגודל מלא</a>
              {["A5", "A3"].map((size) => (
                <button className="btn" key={size} disabled={!!pdfBusy} onClick={() => pdf(size)}>
                  {pdfBusy === size ? <span className="spin" /> : <Icon n="print" />}{pdfBusy === size ? "מכינים את הקובץ" : `קובץ להדפסה ${size}`}
                </button>
              ))}
            </div>
            {pdfErr && <div className="error" role="alert">{pdfErr}</div>}
          </>
        ) : mapErr ? (
          <div className="panel" style={{ textAlign: "center" }}>
            <p className="lead" style={{ margin: "0 auto 14px" }}>המפה לא נטענה.</p>
            <button className="btn" onClick={loadMap}>לנסות שוב</button>
          </div>
        ) : p.has_map && !map ? (
          <div className="map-frame map-wait"><p>המפה נפתחת…</p></div>
        ) : (
          <div className="panel" style={{ textAlign: "center" }}><p className="lead" style={{ margin: "0 auto" }}>המפה עוד בדרך. כדאי לחזור לכאן בעוד כמה דקות.</p></div>
        )}
        <div className="me-text section"><Summary s={p.summary} /></div>
      </main>
      <footer className="foot"><img src="./hotam-logo.png" alt="חותם" /></footer>
    </div>
  );
}
