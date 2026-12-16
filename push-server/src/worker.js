// Habitum push server (Cloudflare Worker + Durable Object).
// Guarda la suscripción de cada teléfono, sus recordatorios y qué hábitos ya están hechos hoy.
// Cada minuto revisa la hora local de cada teléfono y manda la notificación solo si el hábito sigue pendiente.

import { DurableObject } from "cloudflare:workers";
import { encryptPayload, vapidHeaders, generateVapidKeys } from "./webpush.js";
import { dueItems } from "./schedule.js";

const APP_URL = "https://andre21mtzz.github.io/Habitum/";
const MAX_SUBS = 20;
const MAX_ITEMS = 60;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", ...CORS } });

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return json({ ok: true, name: "habitum-push" });
    return hub(env).fetch(request);
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(hub(env).fetch("https://hub/api/tick", { method: "POST" }));
  },
};

const hub = (env) => env.HUB.get(env.HUB.idFromName("main"));

async function sha256hex(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

const validToken = (t) => typeof t === "string" && /^[a-f0-9]{32,64}$/.test(t);
const clean = (s, n) => String(s == null ? "" : s).slice(0, n);

export class Hub extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url);
    const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};
    switch (url.pathname) {
      case "/api/key": return json({ key: (await this.vapid()).publicKey });
      case "/api/sync": return this.sync(body);
      case "/api/test": return this.test(body);
      case "/api/unsub": return this.unsub(body);
      case "/api/tick": return json(await this.tick());
      case "/api/widget": return request.method === "POST" ? this.widgetPut(body) : this.widgetGet(url.searchParams.get("t"));
      case "/api/widget/off": return this.widgetDel(body && body.token);
      default: return json({ error: "not found" }, 404);
    }
  }

  async vapid() {
    let v = await this.ctx.storage.get("vapid");
    if (!v) {
      v = await generateVapidKeys();
      await this.ctx.storage.put("vapid", v);
    }
    return v;
  }

  async sync(b) {
    const sub = b.sub;
    if (!sub || typeof sub.endpoint !== "string" || !/^https:\/\//.test(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth)
      return json({ error: "bad subscription" }, 400);
    const id = "sub:" + (await sha256hex(sub.endpoint));
    const prev = (await this.ctx.storage.get(id)) || null;
    if (!prev) {
      const all = await this.ctx.storage.list({ prefix: "sub:" });
      if (all.size >= MAX_SUBS) return json({ error: "too many devices" }, 429);
    }
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, MAX_ITEMS).map((it) => ({
      id: clean(it.id, 40),
      at: clean(it.at, 5),
      days: Array.isArray(it.days) ? it.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : null,
      title: clean(it.title || "Habitum", 60),
      body: clean(it.body, 200),
    }));
    const done = b.done && typeof b.done.date === "string"
      ? { date: clean(b.done.date, 10), ids: (b.done.ids || []).slice(0, 200).map((x) => clean(x, 40)), refl: !!b.done.refl }
      : null;
    const rec = {
      sub: { endpoint: sub.endpoint, keys: { p256dh: clean(sub.keys.p256dh, 200), auth: clean(sub.keys.auth, 100) } },
      tz: clean(b.tz || "America/Mexico_City", 60),
      items, done,
      sent: (prev && prev.sent) || {},
      seen: Date.now(),
    };
    await this.ctx.storage.put(id, rec);
    return json({ ok: true, items: items.length });
  }

  // Widget (Scriptable): la app guarda su progreso de hoy con una clave privada aleatoria y el widget lo lee.
  async widgetPut(b) {
    if (!b || !validToken(b.token) || !b.data || typeof b.data !== "object") return json({ error: "bad request" }, 400);
    const raw = JSON.stringify(b.data);
    if (raw.length > 30000) return json({ error: "too large" }, 413);
    const id = "w:" + (await sha256hex(b.token));
    if (!(await this.ctx.storage.get(id))) {
      const all = await this.ctx.storage.list({ prefix: "w:" });
      if (all.size >= MAX_SUBS) return json({ error: "too many widgets" }, 429);
    }
    await this.ctx.storage.put(id, { data: b.data, at: Date.now() });
    return json({ ok: true });
  }

  async widgetGet(token) {
    if (!validToken(token)) return json({ error: "bad token" }, 400);
    const rec = await this.ctx.storage.get("w:" + (await sha256hex(token)));
    if (!rec) return json({ error: "not found" }, 404);
    return json({ ok: true, at: rec.at, ...rec.data });
  }

  async widgetDel(token) {
    if (validToken(token)) await this.ctx.storage.delete("w:" + (await sha256hex(token)));
    return json({ ok: true });
  }

  async unsub(b) {
    if (b && typeof b.endpoint === "string") await this.ctx.storage.delete("sub:" + (await sha256hex(b.endpoint)));
    return json({ ok: true });
  }

  async test(b) {
    if (!b || typeof b.endpoint !== "string") return json({ error: "bad request" }, 400);
    const rec = await this.ctx.storage.get("sub:" + (await sha256hex(b.endpoint)));
    if (!rec) return json({ error: "not subscribed" }, 404);
    const r = await this.send(rec.sub, { title: "Habitum", body: "¡Listo! Así te van a llegar tus recordatorios.", tag: "test", url: APP_URL });
    return json({ ok: r.ok, status: r.status }, r.ok ? 200 : 502);
  }

  async send(sub, msg) {
    const v = await this.vapid();
    const payload = new TextEncoder().encode(JSON.stringify(msg));
    const bodyBytes = await encryptPayload(sub.keys.p256dh, sub.keys.auth, payload);
    const headers = await vapidHeaders(sub.endpoint, v, APP_URL);
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        ...headers,
        TTL: "3600",
        Urgency: "high",
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        Topic: (msg.tag || "habitum").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) || "habitum",
      },
      body: bodyBytes,
    });
    return { ok: res.ok, status: res.status };
  }

  async tick() {
    const all = await this.ctx.storage.list({ prefix: "sub:" });
    let sent = 0, removed = 0;
    const now = new Date();
    for (const [key, rec] of all) {
      const { due, date } = dueItems(rec, now);
      if (!due.length) continue;
      let gone = false;
      for (const it of due) {
        const r = await this.send(rec.sub, { title: it.title || "Habitum", body: it.body, tag: it.id, url: APP_URL + (it.id === "refl" ? "#reflexion" : "") }).catch(() => ({ ok: false, status: 0 }));
        if (r.status === 404 || r.status === 410) { gone = true; break; }
        if (r.ok) { rec.sent[`${date}|${it.id}`] = 1; sent++; }
      }
      if (gone) { await this.ctx.storage.delete(key); removed++; continue; }
      for (const k of Object.keys(rec.sent)) if (k.slice(0, 10) < date) delete rec.sent[k];
      await this.ctx.storage.put(key, rec);
    }
    return { ok: true, sent, removed };
  }
}
