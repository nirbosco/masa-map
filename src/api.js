export const SB = "https://ndrhiikczkbosentclnh.supabase.co";
const KEY = "sb_publishable_EckoZz1eIoRjjjQ9XhXhzA_EpuKVWQG";
const H = { apikey: KEY, "Content-Type": "application/json" };

// רשת של טלפון בחדר מלא: בקשה תקועה נקטעת ולא משאירה את המסך מחכה לנצח
async function post(url, body, ms, keepalive = false) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { method: "POST", headers: H, body: JSON.stringify(body), signal: c.signal, keepalive });
    return { ok: r.ok, status: r.status, text: await r.text() };
  } finally { clearTimeout(t); }
}
const parse = (t) => { try { return JSON.parse(t); } catch { return null; } };

export async function rpc(name, args, { keepalive = false } = {}) {
  const r = await post(`${SB}/rest/v1/rpc/${name}`, args, 15000, keepalive);
  if (!r.ok) throw new Error(parse(r.text)?.message ?? r.text);
  return r.text ? JSON.parse(r.text) : null;
}

const FN_MS = { status: 15000, map_url: 20000, compose: 120000 };
export async function fn(action, payload = {}) {
  const r = await post(`${SB}/functions/v1/masa-ai`, { action, ...payload }, FN_MS[action] ?? 60000);
  const d = parse(r.text) ?? {};
  if (!r.ok) throw new Error(d.error ?? `שגיאה ${r.status}`);
  return d;
}

// לשון פנייה
export const g = (form, f, m) => (form === "m" ? m : f);

export const appUrl = (hash) => `${location.origin}${location.pathname}#${hash}`;

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* דפדפן ישן או בלי הרשאה */ }
  const el = document.createElement("textarea");
  el.value = text; el.style.cssText = "position:fixed;top:0;opacity:0;font-size:16px";
  document.body.appendChild(el); el.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { /* */ }
  el.remove();
  return ok;
}
