// Lógica de horarios: qué recordatorio toca enviar y cuándo.

const WINDOW_MIN = 20; // si el cron se atrasa, todavía se manda dentro de esta ventana

// Hora local de un teléfono: fecha YYYY-MM-DD, minutos del día y día de la semana (0 = lunes).
export function localNow(tz, now = new Date()) {
  let parts;
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short",
    }).formatToParts(now);
  } catch {
    return localNow("America/Mexico_City", now);
  }
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  const wd = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday);
  return { date: `${p.year}-${p.month}-${p.day}`, min: (+p.hour % 24) * 60 + +p.minute, wd };
}

const toMin = (hm) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm || "");
  return m ? +m[1] * 60 + +m[2] : null;
};

// Qué recordatorios tocan ahora para un registro guardado.
export function dueItems(rec, now = new Date()) {
  const t = localNow(rec.tz, now);
  const done = rec.done && rec.done.date === t.date ? rec.done : { ids: [], refl: false };
  const sent = rec.sent || {};
  const out = [];
  for (const it of rec.items || []) {
    const at = toMin(it.at);
    if (at == null) continue;
    if (Array.isArray(it.days) && !it.days.includes(t.wd)) continue;
    const diff = t.min - at;
    if (diff < 0 || diff >= WINDOW_MIN) continue;
    if (sent[`${t.date}|${it.id}`]) continue;
    if (it.id === "refl" ? done.refl : (done.ids || []).includes(it.id)) continue;
    out.push(it);
  }
  return { due: out, date: t.date };
}

