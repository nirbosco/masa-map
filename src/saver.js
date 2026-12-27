import { rpc } from "./api.js";

// שמירה שלא מאבדת טקסט: מה שלא נשלח חוזר לתור, נשמר בטלפון ונשלח שוב כשיש רשת
export function createSaver(token, onStatus) {
  const key = `masa-unsent-${token}`;
  let pending = {};
  let inflight = {};
  let chain = Promise.resolve(true);
  let timer = null;
  let tries = 0;
  try { pending = JSON.parse(localStorage.getItem(key)) || {}; } catch { /* */ }

  const has = (o) => Object.keys(o).length > 0;
  function persist() {
    const all = { ...inflight, ...pending };
    try {
      if (has(all)) localStorage.setItem(key, JSON.stringify(all)); else localStorage.removeItem(key);
      return true;
    } catch { return false; }
  }
  function later(ms) { clearTimeout(timer); timer = setTimeout(flush, ms); }

  async function run() {
    if (!has(pending)) return true;
    const patch = pending;
    pending = {}; inflight = patch;
    try {
      await rpc("masa_save", { p_token: token, p_patch: patch });
      inflight = {}; tries = 0; persist();
      if (has(pending)) later(700); else onStatus("saved");
      return true;
    } catch {
      pending = { ...patch, ...pending }; inflight = {};
      onStatus(persist() ? "offline" : "offline-unsafe");
      later(Math.min(30000, 2000 * 2 ** tries++));
      return false;
    }
  }
  function flush() {
    clearTimeout(timer);
    chain = chain.then(run);
    return chain;
  }
  // העמוד נסגר או עובר לרקע: שולחים בלי להמתין, ולא מוחקים מהטלפון עד לשמירה רגילה
  function leave() {
    const all = { ...inflight, ...pending };
    if (!has(all)) return;
    const args = { p_token: token, p_patch: all };
    const small = new Blob([JSON.stringify(args)]).size < 60000;
    rpc("masa_save", args, { keepalive: small }).catch(() => {});
  }
  const onVis = () => { if (document.visibilityState === "hidden") leave(); else if (has(pending)) flush(); };

  return {
    save(patch, now = false) {
      Object.assign(pending, patch);
      persist();
      if (now) return flush();
      // בזמן ניתוק לא מקצרים את ההמתנה בכל הקשה
      if (!tries) later(700);
      return Promise.resolve(true);
    },
    flush,
    unsent: () => ({ ...inflight, ...pending }),
    drop(k) { delete pending[k]; persist(); },
    start() {
      window.addEventListener("online", flush);
      window.addEventListener("pagehide", leave);
      document.addEventListener("visibilitychange", onVis);
    },
    stop() {
      window.removeEventListener("online", flush);
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", onVis);
      if (has(pending)) flush();
    },
  };
}
