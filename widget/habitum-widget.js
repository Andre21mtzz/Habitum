// Habitum · widget para la app Scriptable (iPhone).
// La app Habitum agrega arriba tu clave privada: const HABITUM_TOKEN = "...";
// Muestra tu anillo de hoy y los hábitos que te faltan. Para marcarlos, toca el widget y abre Habitum.

const API = "https://habitum-push.andrefabianmm.workers.dev";
const APP = "https://andre21mtzz.github.io/Habitum/";
const BG = new Color("#000000");
const INK = new Color("#ffffff");
const INK2 = new Color("#8e8e93");
const TRACK = new Color("#2c2c2e");
const GOLD = new Color("#ffd60a");
const GREEN = new Color("#30d158");

const pad = (n) => String(n).padStart(2, "0");
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

async function load() {
  const fm = FileManager.local();
  const cache = fm.joinPath(fm.documentsDirectory(), "habitum-widget.json");
  try {
    const r = new Request(`${API}/api/widget?t=${encodeURIComponent(typeof HABITUM_TOKEN === "string" ? HABITUM_TOKEN : "")}`);
    r.timeoutInterval = 12;
    const d = await r.loadJSON();
    if (d && d.ok) { fm.writeString(cache, JSON.stringify(d)); return d; }
    if (r.response && r.response.statusCode === 404) return { missing: true };
  } catch (e) {}
  if (fm.fileExists(cache)) return JSON.parse(fm.readString(cache));
  return null;
}

// Hábitos de hoy. Si el último guardado es de otro día, empiezan en cero.
function today(d) {
  const now = new Date();
  const k = keyOf(now);
  const wd = (now.getDay() + 6) % 7;
  const fresh = d.date === k;
  const hs = (d.habits || [])
    .filter((h) => (!h.days || h.days.includes(wd)) && (!h.created || h.created <= k))
    .map((h) => ({
      n: h.n, c: h.c || "#8e8e93",
      done: fresh ? !!h.d : false,
      p: fresh ? (h.d ? 1 : h.p || 0) : 0,
      t: fresh ? h.t || "" : h.t0 || "",
    }));
  const done = hs.filter((h) => h.done).length;
  return { hs, done, total: hs.length, gold: hs.length > 0 && done === hs.length, fresh };
}

function ringImage(t, size) {
  const s = size * 3, lw = s * 0.11, r = (s - lw) / 2 - 2, c = s / 2;
  const ctx = new DrawContext();
  ctx.size = new Size(s, s);
  ctx.opaque = false;
  ctx.respectScreenScale = false;
  const arc = (from, to, color) => {
    const p = new Path();
    const steps = Math.max(2, Math.ceil((to - from) * 90));
    for (let i = 0; i <= steps; i++) {
      const a = -Math.PI / 2 + 2 * Math.PI * (from + (to - from) * (i / steps));
      const pt = new Point(c + r * Math.cos(a), c + r * Math.sin(a));
      i ? p.addLine(pt) : p.move(pt);
    }
    ctx.addPath(p);
    ctx.setStrokeColor(color);
    ctx.setLineWidth(lw);
    ctx.strokePath();
    // puntas redondas
    for (const f of [from, to]) {
      const a = -Math.PI / 2 + 2 * Math.PI * f;
      ctx.setFillColor(color);
      ctx.fillEllipse(new Rect(c + r * Math.cos(a) - lw / 2, c + r * Math.sin(a) - lw / 2, lw, lw));
    }
  };
  arc(0, 1, TRACK);
  const frac = t.total ? t.done / t.total : 0;
  if (frac > 0) arc(0, Math.min(frac, 0.9999), t.gold ? GOLD : GREEN);
  ctx.setTextAlignedCenter();
  ctx.setFont(Font.boldRoundedSystemFont(s * 0.24));
  ctx.setTextColor(t.gold ? GOLD : INK);
  const txt = t.total ? `${t.done}/${t.total}` : "–";
  ctx.drawTextInRect(txt, new Rect(0, c - s * 0.16, s, s * 0.32));
  return ctx.getImage();
}

function message(w, title, sub) {
  const a = w.addText(title);
  a.font = Font.boldSystemFont(15); a.textColor = INK;
  w.addSpacer(4);
  const b = w.addText(sub);
  b.font = Font.systemFont(12); b.textColor = INK2;
}

function pendingRow(stack, h) {
  const row = stack.addStack();
  row.centerAlignContent();
  const dot = row.addText("●");
  dot.font = Font.systemFont(9); dot.textColor = new Color(h.c);
  row.addSpacer(6);
  const n = row.addText(h.n);
  n.font = Font.mediumSystemFont(13); n.textColor = h.done ? INK2 : INK; n.lineLimit = 1;
  if (h.t && !h.done) {
    row.addSpacer(4);
    const tt = row.addText(h.t);
    tt.font = Font.systemFont(11); tt.textColor = INK2; tt.lineLimit = 1;
  }
}

async function build() {
  const fam = config.widgetFamily || "medium";
  const w = new ListWidget();
  w.backgroundColor = BG;
  w.url = APP;
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  w.setPadding(14, 14, 14, 14);

  const d = await load();
  if (!d) { message(w, "Habitum", "Sin conexión. Se actualiza solo en un rato."); return w; }
  if (d.missing) { message(w, "Habitum", "Abre Habitum → Perfil → Widget y toca Activar widget."); return w; }

  const t = today(d);
  const pend = t.hs.filter((h) => !h.done);
  const head = t.gold ? "Día dorado ✨" : t.total ? `Faltan ${pend.length}` : "Sin hábitos hoy";

  if (fam === "small" || fam === "accessoryCircular") {
    w.addSpacer();
    const top = w.addStack(); top.addSpacer();
    const img = top.addImage(ringImage(t, 84)); img.imageSize = new Size(84, 84);
    top.addSpacer();
    w.addSpacer(8);
    const h = w.addText(head); h.font = Font.semiboldSystemFont(13); h.textColor = t.gold ? GOLD : INK; h.centerAlignText();
    if (typeof d.cons === "number") {
      const c = w.addText(`Constancia ${Math.round(d.cons * 100)}%`); c.font = Font.systemFont(11); c.textColor = INK2; c.centerAlignText();
    }
    w.addSpacer();
    return w;
  }

  const body = w.addStack();
  body.centerAlignContent();
  const left = body.addStack(); left.layoutVertically(); left.centerAlignContent();
  const img = left.addImage(ringImage(t, fam === "large" ? 110 : 92)); img.imageSize = fam === "large" ? new Size(110, 110) : new Size(92, 92);
  if (typeof d.cons === "number") {
    left.addSpacer(6);
    const c = left.addText(`Constancia ${Math.round(d.cons * 100)}%`); c.font = Font.systemFont(10); c.textColor = INK2;
  }
  body.addSpacer(14);
  const right = body.addStack(); right.layoutVertically();
  const h = right.addText(head); h.font = Font.boldSystemFont(15); h.textColor = t.gold ? GOLD : INK;
  right.addSpacer(6);
  const max = fam === "large" ? 12 : 4;
  const list = t.gold || !pend.length ? t.hs : pend;
  list.slice(0, max).forEach((x, i) => { if (i) right.addSpacer(4); pendingRow(right, x); });
  if (list.length > max) { right.addSpacer(4); const m = right.addText(`y ${list.length - max} más`); m.font = Font.systemFont(11); m.textColor = INK2; }
  body.addSpacer();
  return w;
}

const widget = await build();
if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentMedium();
Script.complete();
