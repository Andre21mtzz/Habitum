// Pruebas: cifrado compatible con otra implementación (http_ece), firma VAPID válida y horarios.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
const ece = createRequire(import.meta.url)("http_ece");
import { encryptPayload, vapidHeaders, generateVapidKeys, b64u, unb64u } from "../src/webpush.js";
import { dueItems, localNow } from "../src/schedule.js";

// 1) Cifrado: un "teléfono" falso descifra lo que manda el servidor.
const ua = crypto.createECDH("prime256v1"); ua.generateKeys();
const auth = crypto.randomBytes(16);
const msg = JSON.stringify({ title: "Habitum", body: "¿Ya tendiste tu cama? ✨" });
const body = await encryptPayload(b64u(ua.getPublicKey()), b64u(auth), new TextEncoder().encode(msg));
const plain = ece.decrypt(Buffer.from(body), { version: "aes128gcm", privateKey: ua, authSecret: auth.toString("base64url") });
assert.equal(plain.toString("utf8"), msg);
console.log("ok cifrado aes128gcm");

// 2) VAPID: el JWT se verifica con la clave pública.
const v = await generateVapidKeys();
assert.equal(unb64u(v.publicKey).length, 65);
const h = await vapidHeaders("https://web.push.apple.com/abc", v, "https://andre21mtzz.github.io/Habitum/");
const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(h.Authorization);
assert.ok(m);
const claims = JSON.parse(Buffer.from(m[2], "base64url"));
assert.equal(claims.aud, "https://web.push.apple.com");
const pub = await globalThis.crypto.subtle.importKey("raw", unb64u(m[4]), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
assert.ok(await globalThis.crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, unb64u(m[3]), new TextEncoder().encode(`${m[1]}.${m[2]}`)));
console.log("ok firma VAPID");

// 3) Horarios (CDMX = UTC-6). Miércoles 16 dic 2026, 20:05 CDMX = 02:05Z del 17.
const now = new Date("2026-12-17T02:05:00Z");
assert.deepEqual(localNow("America/Mexico_City", now), { date: "2026-12-16", min: 20 * 60 + 5, wd: 2 });
const rec = {
  tz: "America/Mexico_City",
  items: [
    { id: "a", at: "20:00", days: [0, 1, 2, 3, 4, 5, 6], body: "A" },   // toca
    { id: "b", at: "20:00", days: [0, 1, 2, 3, 4, 5, 6], body: "B" },   // ya hecho
    { id: "c", at: "20:00", days: [5, 6], body: "C" },                  // no es su día
    { id: "d", at: "20:30", days: [0, 1, 2, 3, 4, 5, 6], body: "D" },   // aún no
    { id: "e", at: "19:00", days: [0, 1, 2, 3, 4, 5, 6], body: "E" },   // ya pasó la ventana
    { id: "f", at: "20:01", days: [0, 1, 2, 3, 4, 5, 6], body: "F" },   // ya enviado
    { id: "refl", at: "20:00", days: [0, 1, 2, 3, 4, 5, 6], body: "R" },// reflexión hecha
  ],
  done: { date: "2026-12-16", ids: ["b"], refl: true },
  sent: { "2026-12-16|f": 1 },
};
assert.deepEqual(dueItems(rec, now).due.map((x) => x.id), ["a"]);
// Lo hecho ayer no cuenta hoy.
rec.done.date = "2026-12-15";
assert.deepEqual(dueItems(rec, now).due.map((x) => x.id).sort(), ["a", "b", "refl"]);
console.log("ok horarios");
console.log("todas las pruebas pasaron");
