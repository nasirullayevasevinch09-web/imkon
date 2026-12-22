// 2027 reja boti: Telegram webhook, mini ilova API'si va eslatmalar. Bitta egasi bor, boshqalarga javob bermaydi.
import postgres from "npm:postgres@3.4.5";
import {
  CITIES, diff, habitOn, isDay, local, nice, parseRule, prayerTimes, progress, score, shift, toHM, toMin, tzOf, WD, wday,
  type Habit, type Task,
} from "./core.ts";

const env = (k: string) => Deno.env.get(k) ?? "";
const TOKEN = env("REJA_BOT_TOKEN");
const GEMINI = env("REJA_GEMINI_KEY") || env("GEMINI_API_KEY");
const TG = env("REJA_TG_BASE") || "https://api.telegram.org";
const AI = env("REJA_AI_BASE") || "https://generativelanguage.googleapis.com";
const APP = env("REJA_APP_URL") || "https://nasirullayevasevinch09-web.github.io/imkon/reja/";
const sql = postgres(env("SUPABASE_DB_URL"), {
  prepare: false, max: 2, idle_timeout: 20,
  types: {
    date: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x },
    num: { to: 1700, from: [1700], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
  },
});
const enc = new TextEncoder();
type Obj = Record<string, any>;

/* ---------- Umumiy ---------- */
const esc = (t: unknown) => String(t ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!));
const som = (n: number) => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
async function hmac(key: BufferSource, msg: string) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return await crypto.subtle.sign("HMAC", k, enc.encode(msg));
}
const hookSecret = async () => hex(await hmac(enc.encode(TOKEN), "reja-webhook"));
const same = (a: string, b: string) => {
  if (a.length !== b.length || !a) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};
async function tg(method: string, body: Obj) {
  const r = await fetch(`${TG}/bot${TOKEN}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ ok: false }));
  if (!j.ok && !/not modified/.test(j.description ?? "")) console.error("tg", method, j.description);
  return j;
}
const getSet = async (k: string) => (await sql`select value from reja.settings where key = ${k}`)[0]?.value;
const putSet = (k: string, v: any) => sql`insert into reja.settings values (${k}, ${sql.json(v)}) on conflict (key) do update set value = excluded.value`;
const config = async () => (await getSet("config")) as Obj;
const once = async (k: string) => (await sql`insert into reja.once (key) values (${k}) on conflict do nothing returning key`).length > 0;
const openBtn = (text = "📱 Ilovani ochish", tab = "") => ({ text, web_app: { url: APP + (tab ? "?tab=" + tab : "") } });
const send = (chat: number, text: string, kb?: Obj[][], extra: Obj = {}) =>
  tg("sendMessage", { chat_id: chat, text, parse_mode: "HTML", link_preview_options: { is_disabled: true }, ...(kb ? { reply_markup: { inline_keyboard: kb } } : {}), ...extra });

/* ---------- Yozish: faqat ruxsat etilgan maydonlar ---------- */
type V = (x: any) => any;
class Bad extends Error {}
const str = (max: number, req = false): V => (x) => {
  const s = String(x ?? "").trim().slice(0, max);
  if (req && !s) throw new Bad("Matn bo'sh");
  return s || null;
};
const num = (min: number, max: number): V => (x) => {
  if (x === "" || x == null) return null;
  const n = Number(x); if (!isFinite(n) || n < min || n > max) throw new Bad("Son noto'g'ri"); return n;
};
const int = (a: number, b: number): V => (x) => { const n = num(a, b)(x); return n == null ? null : Math.round(n); };
const one = (...o: string[]): V => (x) => { if (!o.includes(x)) throw new Bad("Qiymat noto'g'ri"); return x; };
const date: V = (x) => { if (!x) return null; if (!isDay(x)) throw new Bad("Sana noto'g'ri"); return x; };
const need = (f: V): V => (x) => { const v = f(x); if (v == null) throw new Bad("Kerakli maydon bo'sh"); return v; };
const isId = (x: unknown): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/.test(x);
const ref: V = (x) => (x ? (isId(x) ? x : (() => { throw new Bad("Bog'lanish noto'g'ri"); })()) : null);
const bool: V = (x) => !!x;
const time: V = (x) => { if (!x) return null; if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(x)) throw new Bad("Vaqt noto'g'ri"); return x; };
const month: V = (x) => { if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(x)) throw new Bad("Oy noto'g'ri"); return x; };
const link: V = (x) => { const s = str(500)(x); if (s && !/^https:\/\//.test(s)) throw new Bad("Havola https:// bilan boshlansin"); return s; };
const wdays: V = (x) => { const a = [...new Set((Array.isArray(x) ? x : []).map(Number))].filter((n) => n >= 1 && n <= 7).sort(); return a.length ? a : [1, 2, 3, 4, 5, 6, 7]; };
const F: Record<string, Record<string, V>> = {
  goals: { title: str(200, true), type: one("maqsad", "orzu", "niyat"), area: str(80), why: str(1000), measure: str(500), start: num(-1e12, 1e12), current: num(-1e12, 1e12), target: num(-1e12, 1e12), unit: str(30), due: date, status: one("faol", "bajarildi", "pauza") },
  projects: { title: str(200, true), goal_id: ref, status: one("rejada", "faol", "to'xtagan", "tugadi"), next: str(500), due: date, link, checked: date },
  outcomes: { month, text: str(300, true), goal_id: ref, done: bool },
  tasks: { day: need(date), text: str(300, true), emoji: str(8), time, mins: int(1, 1440), goal_id: ref, done: bool, hop: int(0, 999), moved: bool },
  habits: { title: str(100, true), emoji: str(8), target: need(int(1, 1000)), unit: str(30), weekdays: wdays, goal_id: ref, active: bool, since: need(date) },
  tx: { day: need(date), kind: one("in", "out"), amount: need(num(0.01, 1e13)), category: str(40), note: str(200) },
};
function clean(t: string, v: Obj) {
  const f = F[t]; if (!f) throw new Bad("Jadval noto'g'ri");
  const o: Obj = {};
  for (const k of Object.keys(f)) if (k in (v ?? {})) o[k] = f[k](v[k]);
  if (("done" in o) && (t === "tasks" || t === "outcomes")) o.done_at = o.done ? new Date() : null;
  return o;
}
type Undo = Obj[];
async function add(t: string, v: Obj, undo?: Undo, id?: string) {
  const o = clean(t, v); if (id && isId(id)) o.id = id;
  const [r] = await sql`insert into ${sql("reja." + t)} ${sql(o)} returning *`;
  undo?.unshift({ op: "del", t, id: r.id }); return r;
}
async function edit(t: string, id: string, v: Obj, undo?: Undo) {
  if (!isId(id)) throw new Bad("Yozuv topilmadi");
  const o = clean(t, v); if (!Object.keys(o).length) return;
  const [old] = await sql`select * from ${sql("reja." + t)} where id = ${id}`;
  if (!old) throw new Bad("Yozuv topilmadi");
  const [r] = await sql`update ${sql("reja." + t)} set ${sql(o)} where id = ${id} returning *`;
  undo?.unshift({ op: "edit", t, id, v: Object.fromEntries(Object.keys(o).filter((k) => k in F[t]).map((k) => [k, old[k]])) });
  return r;
}
const del = (t: string, id: string) => { if (!F[t] || !isId(id)) throw new Bad("Yozuv topilmadi"); return sql`delete from ${sql("reja." + t)} where id = ${id} returning *`; };
async function log(id: string, day: string, n: number, undo?: Undo) {
  if (!isId(id) || !isDay(day)) throw new Bad("Odat topilmadi");
  const [old] = await sql`select n from reja.habit_logs where habit_id = ${id} and day = ${day}`;
  const v = Math.max(0, Math.min(100000, Math.round(+n || 0)));
  await sql`insert into reja.habit_logs values (${id}, ${day}, ${v}) on conflict (habit_id, day) do update set n = excluded.n`;
  undo?.unshift({ op: "log", id, day, n: old?.n ?? 0 });
}
async function setDay(day: string, v: Obj, undo?: Undo) {
  if (!isDay(day)) throw new Bad("Sana noto'g'ri");
  const o: Obj = {}; for (const k of ["good", "block", "next"]) if (k in v) o[k] = str(2000)(v[k]);
  if ("closed" in v) o.closed = !!v.closed;
  if (!Object.keys(o).length) return;
  const [old] = await sql`select * from reja.days where day = ${day}`;
  await sql`insert into reja.days ${sql({ day, ...o })} on conflict (day) do update set ${sql(o)}`;
  undo?.unshift({ op: "day", day, v: Object.fromEntries(Object.keys(o).map((k) => [k, old?.[k] ?? (k === "closed" ? false : null)])) });
}
async function moveTask(id: string, day: string, undo?: Undo) {
  if (!isId(id)) throw new Bad("Vazifa topilmadi");
  const [t] = await sql`select * from reja.tasks where id = ${id} and not moved and not done`;
  if (!t || t.day === day) return t;
  if (t.day > (await now()).day) return edit("tasks", id, { day }, undo); // hali kelmagan kun: shunchaki sana o'zgaradi
  const n = await add("tasks", { ...t, day, done: false, moved: false, hop: t.hop + 1 }, undo);
  await edit("tasks", id, { moved: true }, undo);
  return n;
}
async function revert(ops: Undo) {
  for (const o of ops) {
    if (o.op === "del") await del(o.t, o.id);
    else if (o.op === "edit") await edit(o.t, o.id, o.v);
    else if (o.op === "log") await log(o.id, o.day, o.n);
    else if (o.op === "day") await setDay(o.day, o.v);
  }
}
async function now() { const c = await config(); return { ...local(tzOf(c.city)), c }; }

/* ---------- Holat ---------- */
async function state() {
  const { day: today, time: hm, c } = await now();
  const from = shift(today.slice(0, 8) + "01", -1).slice(0, 8) + "01";
  const [goals, projects, months, outcomes, tasks, days, habits, logs, tx, sums] = await Promise.all([
    sql`select * from reja.goals order by at`, sql`select * from reja.projects order by at`, sql`select * from reja.months`,
    sql`select * from reja.outcomes order by at`, sql`select * from reja.tasks order by day, time nulls last, at`,
    sql`select * from reja.days`, sql`select * from reja.habits order by at`, sql`select * from reja.habit_logs`,
    sql`select * from reja.tx where day >= ${from} order by day desc, at desc`,
    sql`select to_char(day, 'YYYY-MM') m, kind, sum(amount) s from reja.tx group by 1, 2`,
  ]);
  const totals: Obj = {}; for (const r of sums) (totals[r.m] ??= { in: 0, out: 0 })[r.kind] = r.s;
  return { today, time: hm, config: c, cities: Object.keys(CITIES), ai: !!GEMINI, goals, projects, months, outcomes, tasks, days, habits, logs, tx, totals,
    prayers: prayerTimes(today, c.city), ...score(tasks as any, habits as any, logs as any, days as any, today) };
}
type State = Awaited<ReturnType<typeof state>>;

/* ---------- AI ---------- */
async function gemini(parts: Obj[], system: string, json = true): Promise<string> {
  let last = "";
  for (const model of ["gemini-flash-latest", "gemini-2.5-flash"]) {
    const r = await fetch(`${AI}/v1beta/models/${model}:generateContent`, {
      method: "POST", headers: { "x-goog-api-key": GEMINI, "content-type": "application/json" }, signal: AbortSignal.timeout(45000),
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 8192, ...(json ? { responseMimeType: "application/json" } : {}) } }),
    }).catch((e) => ({ ok: false, status: 0, json: async () => ({ error: { message: String(e) } }) }) as any);
    const j = await r.json().catch(() => ({}));
    const text = (j?.candidates?.[0]?.content?.parts ?? []).filter((p: Obj) => !p.thought).map((p: Obj) => p.text ?? "").join("");
    if (r.ok && text) return text;
    last = j?.error?.message ?? `AI ${r.status}`;
  }
  console.error("ai", last); throw new Error("ai");
}
const parseJson = (s: string) => { try { return JSON.parse(s.match(/\{[\s\S]*\}/)?.[0] ?? s); } catch { return null; } };
// Uzun id'lar o'rniga qisqa belgilar: g1, t2, h3...
function brief(s: State) {
  const ids = new Map<string, string>(), tag = (p: string, id: string) => { const k = p + (ids.size + 1); ids.set(k, id); return k; };
  const near = s.tasks.filter((t: any) => !t.moved && t.day >= shift(s.today, -2) && t.day <= shift(s.today, 14)) as any[];
  const m = s.today.slice(0, 7), T = s.totals[m] ?? { in: 0, out: 0 }, cat: Obj = {};
  for (const x of s.tx as any[]) if (x.kind === "out" && x.day.startsWith(m)) cat[x.category || "Boshqa"] = (cat[x.category || "Boshqa"] ?? 0) + x.amount;
  const text = JSON.stringify({
    bugun: `${s.today}, ${WD[wday(s.today) - 1]}, soat ${s.time}`,
    maqsadlar: s.goals.map((g: any) => ({ ref: tag("g", g.id), title: g.title, type: g.type, nega: g.why, boshi: g.start, hozir: g.current, maqsad: g.target, birlik: g.unit, muddat: g.due, holat: g.status })),
    loyihalar: s.projects.map((p: any) => ({ ref: tag("p", p.id), title: p.title, holat: p.status, keyingi: p.next, muddat: p.due })),
    oylik_natijalar: s.outcomes.filter((o: any) => o.month >= m).map((o: any) => ({ ref: tag("o", o.id), oy: o.month, text: o.text, bajarildi: o.done })),
    vazifalar: near.map((t) => ({ ref: tag("t", t.id), kun: t.day, text: t.text, vaqt: t.time, bajarildi: t.done })),
    odatlar: s.habits.filter((h: any) => h.active).map((h: any) => ({ ref: tag("h", h.id), title: h.title, kunlik: h.target, birlik: h.unit, bugun: (s.logs as any[]).find((l) => l.habit_id === h.id && l.day === s.today)?.n ?? 0 })),
    moliya: { oy: m, kirim: T.in, chiqim: T.out, limit: s.config.budget, valyuta: s.config.currency, turkumlar: cat }, streak: s.streak, haftalik_ball: s.points,
  });
  return { text, id: (r: unknown) => ids.get(String(r ?? "")) };
}
const SYS = `Sen foydalanuvchining 2027-yilgi rejalari bo'yicha shaxsiy yordamchisisan. Unga "siz" deb murojaat qil. O'zbekcha, lotin yozuvida, qisqa va iliq yoz. Hech qachon maqsad, raqam yoki natija o'ylab topma.`;
const ACT = `Foydalanuvchi xabarini (matn yoki ovoz) tushunib, amallarga aylantir. FAQAT JSON qaytar:
{"heard":"ovoz bo'lsa eshitilgan matn, aks holda bo'sh","reply":"savolga javob yoki aniqlashtirish; faqat amal bajarilsa bo'sh","actions":[...]}
Amallar (sana YYYY-MM-DD, vaqt HH:MM, goal/ref faqat HOLATdagi belgi, noma'lum maydonni yozma):
{"op":"add_task","text","day","time","mins","emoji","goal"}
{"op":"done_task","ref"} {"op":"move_task","ref","day"}
{"op":"add_habit","title","emoji","target":kunlik son,"unit","weekdays":[1=dushanba..7]} {"op":"log_habit","ref","add":qo'shiladigan son}
{"op":"add_goal","title","type":"maqsad|orzu|niyat","area","why","measure","current","target","unit","due"} {"op":"update_goal","ref","current":yangi son YOKI "add":qo'shiladigan son (maqsad birligida: birlik "mln so'm" bo'lsa 2 mln = 2),"due","status":"faol|bajarildi|pauza"}
{"op":"add_outcome","month":"YYYY-MM","text","goal"} {"op":"done_outcome","ref"}
{"op":"add_project","title","next","due","goal"} {"op":"update_project","ref","next","status":"rejada|faol|to'xtagan|tugadi","due"}
{"op":"add_tx","kind":"in|out","amount":to'liq son,"category":"Ovqat|Transport|Ta'lim|Uy|Kiyim|Sog'liq|Sovg'a|Ish|Oylik|Boshqa","note","day"}
{"op":"note","field":"good|block","text"}
Qoidalar: bir xabarda bir nechta amal bo'lishi mumkin. "ming"=1000, "mln"=1000000. Bajarilgan deb faqat foydalanuvchi aniq aytganini belgila. O'chirish amali yo'q: so'ralsa, ilovadan o'chirishini ayt. Yillik katta istak aytilsa add_goal, bir martalik ish aytilsa add_task, har kuni takrorlanadigan ish aytilsa add_habit. Maqsad nomini foydalanuvchi so'zlari bilan yoz. Maosh kelsa category "Oylik". Maqsadga bog'liq son aytilsa yoki jamg'armaga pul qo'yilsa, update_goal qil: bu xarajat emas. Tushunarsiz bo'lsa amal qilma, reply'da bitta savol ber.`;

const label: Record<string, string> = { goals: "🎯", projects: "📁", outcomes: "🏁", habits: "🔁" };
async function apply(a: Obj, s: State, id: (r: unknown) => string | undefined, undo: Undo): Promise<string | null> {
  const cur = s.config.currency, goal_id = id(a.goal) && String(a.goal).startsWith("g") ? id(a.goal) : null;
  const target = (p: string) => { const x = String(a.ref ?? "").startsWith(p) ? id(a.ref) : undefined; if (!x) throw new Bad("Qaysi yozuv ekanini topa olmadim"); return x; };
  const pick = (...k: string[]) => Object.fromEntries(k.filter((x) => a[x] != null && a[x] !== "").map((x) => [x, a[x]]));
  const day = isDay(a.day) ? a.day : s.today;
  switch (a.op) {
    case "add_task": { const t = await add("tasks", { ...pick("text", "time", "mins", "emoji"), text: a.text, day, goal_id }, undo); return `${t.emoji || "📝"} ${esc(t.text)} <i>${day === s.today ? "bugun" : nice(day)}${t.time ? ", " + t.time : ""}</i>`; }
    case "done_task": { const t = await edit("tasks", target("t"), { done: true }, undo); return `✅ ${esc(t!.text)}`; }
    case "move_task": { const t = await moveTask(target("t"), day, undo); return t ? `➡️ ${esc(t.text)} <i>${nice(day)}ga</i>` : null; }
    case "add_habit": { const h = await add("habits", { target: 1, ...pick("title", "emoji", "target", "unit", "weekdays"), title: a.title, since: s.today, goal_id }, undo); return `🔁 Odat: ${esc(h.title)}${h.target > 1 ? ` <i>kuniga ${h.target} ${esc(h.unit ?? "marta")}</i>` : ""}`; }
    case "log_habit": { const hid = target("h"), h = s.habits.find((x: any) => x.id === hid) as any; const [o] = await sql`select n from reja.habit_logs where habit_id = ${hid} and day = ${s.today}`; const n = (o?.n ?? 0) + (Number(a.add) || 1); await log(hid, s.today, n, undo); return `${h.emoji || "🔁"} ${esc(h.title)}: ${n}/${h.target}`; }
    case "add_goal": { const g = await add("goals", { ...pick("type", "area", "why", "measure", "current", "target", "unit", "due"), title: a.title }, undo); return `🎯 ${g.type[0].toUpperCase() + g.type.slice(1)}: ${esc(g.title)}${g.due ? ` <i>${nice(g.due)}gacha</i>` : ""}`; }
    case "update_goal": { const gid = target("g"), v: Obj = pick("current", "due", "status");
      if (a.add != null && isFinite(+a.add)) { const [o] = await sql`select current, start from reja.goals where id = ${gid}`; v.current = Math.round(((o?.current ?? o?.start ?? 0) + +a.add) * 1000) / 1000; }
      const g = await edit("goals", gid, v, undo); return g ? `🎯 ${esc(g.title)}${g.target ? `: ${g.current ?? 0}/${g.target} ${esc(g.unit ?? "")}` : `: ${g.status}`}` : null; }
    case "add_outcome": { const o = await add("outcomes", { month: a.month || s.today.slice(0, 7), text: a.text, goal_id }, undo); return `🏁 Oylik natija: ${esc(o.text)}`; }
    case "done_outcome": { const o = await edit("outcomes", target("o"), { done: true }, undo); return `🏁 Bajarildi: ${esc(o!.text)}`; }
    case "add_project": { const p = await add("projects", { ...pick("next", "due"), title: a.title, goal_id, status: "faol", checked: s.today }, undo); return `📁 Loyiha: ${esc(p.title)}`; }
    case "update_project": { const p = await edit("projects", target("p"), { ...pick("next", "status", "due"), checked: s.today }, undo); return `📁 ${esc(p!.title)}${p!.next ? `, keyingi: ${esc(p!.next)}` : ""}`; }
    case "add_tx": { const x = await add("tx", { ...pick("note", "category"), kind: a.kind, amount: a.amount, day }, undo); return `${x.kind === "in" ? "💚 Kirim" : "💸 Xarajat"}: ${som(x.amount)} ${esc(cur)}${x.note || x.category ? ` <i>${esc(x.note || x.category)}</i>` : ""}${x.kind === "in" && x.category === "Oylik" && s.config.shares?.length ? "\nUlushlar: " + s.config.shares.map((h: Obj) => `${esc(h.name)} ${som(x.amount * h.pct / 100)}`).join(", ") : ""}`; }
    case "note": { const f = a.field === "block" ? "block" : "good"; await setDay(s.today, { [f]: a.text }, undo); return `🌙 Yozib qo'ydim`; }
  }
  return null;
}
async function understand(text: string, audio?: { mime: string; data: string }) {
  const s = await state(), undo: Undo = [], lines: string[] = [];
  let out: Obj | null = null, b = { id: (_: unknown) => undefined as string | undefined };
  if (GEMINI) {
    const br = brief(s); b = br;
    try {
      out = parseJson(await gemini([...(audio ? [{ inlineData: { mimeType: audio.mime, data: audio.data } }] : []), { text: `HOLAT:\n${br.text}\n\nXABAR: ${audio ? "(ovozli xabar)" : text}` }], SYS + "\n" + ACT + "\n" + ((await getSet("rules")) ?? "")));
    } catch { /* quyida oddiy usulga o'tamiz */ }
  }
  if (!out) {
    if (audio) return { text: GEMINI ? "Ovozni hozir tushunib bo'lmadi. Birozdan keyin qayta yuboring yoki yozib yuboring." : "Ovozli xabar uchun AI kaliti hali ulanmagan. Hozircha yozib yuboring.", undo: null };
    out = { actions: [parseRule(text, s.today)] };
  }
  if (out.heard) lines.push(`🎙 <i>${esc(String(out.heard).slice(0, 500))}</i>\n`);
  for (const a of (Array.isArray(out.actions) ? out.actions : []).slice(0, 15)) {
    try { const l = await apply(a, s, b.id, undo); if (l) lines.push(l); } catch (e) { if (!(e instanceof Bad)) throw e; lines.push(`⚠️ ${esc(e.message)}`); }
  }
  if (out.reply) lines.push((undo.length ? "\n" : "") + esc(String(out.reply).slice(0, 2500)));
  let uid: string | null = null;
  if (undo.length) uid = (await sql`insert into reja.undo (ops) values (${sql.json(undo)}) returning id`)[0].id;
  return { text: lines.join("\n").trim() || "Tushunmadim, boshqacharoq yozib ko'ring.", undo: uid };
}
async function suggest(scope: "day" | "month", key: string) {
  if (!GEMINI) throw new Bad("AI kaliti hali ulanmagan");
  const s = await state(); if (!s.goals.length) throw new Bad("Avval kamida bitta maqsad yozing");
  const b = brief(s);
  const ask = scope === "day"
    ? `${key} kuni uchun ko'pi bilan 3 ta aniq, bir kunda tugaydigan vazifa taklif qil. Ochiq oylik natijalar va maqsadlardan kelib chiq, bor vazifani takrorlama.`
    : `${key} oyi uchun 3-5 ta natija taklif qil. Har biri bitta maqsadga xizmat qilsin va oy oxirida ha/yo'q deb tekshirib bo'lsin.`;
  let out; try { out = parseJson(await gemini([{ text: `HOLAT:\n${b.text}\n\nTOPSHIRIQ: ${ask}\nFAQAT JSON: {"items":[{"text":"...","goal":"g1","why":"bir gapda nega aynan shu"}]}` }], SYS)); } catch { /* */ }
  if (!Array.isArray(out?.items)) throw new Bad("AI hozir javob bermadi, birozdan keyin urinib ko'ring");
  return out.items.slice(0, 5).map((i: Obj) => ({ text: String(i.text ?? "").slice(0, 300), goal_id: String(i.goal ?? "").startsWith("g") ? b.id(i.goal) ?? null : null, why: String(i.why ?? "").slice(0, 200) })).filter((i: Obj) => i.text);
}

/* ---------- Bot xabarlari ---------- */
const barOf = (n: number, t: number) => "▰".repeat(t ? Math.round(n / t * 10) : 0).padEnd(10, "▱");
const logOf = (s: State, h: any, d: string) => (s.logs as any[]).find((l) => l.habit_id === h.id && l.day === d)?.n ?? 0;
function dayView(s: State, kind: "m" | "e" | "d") {
  const d = s.today, tasks = (s.tasks as any[]).filter((t) => t.day === d && !t.moved), habits = (s.habits as any[]).filter((h) => habitOn(h as Habit, d));
  const [n, all] = s.wall[d] ?? [0, 0], left = diff("2027-12-31", d) + 1;
  const L = [`<b>${kind === "m" ? "☀️ Xayrli tong!" : kind === "e" ? "🌙 Kun hisobi" : "📋 Bugun"}</b> ${WD[wday(d) - 1]}, ${nice(d)}`];
  L.push(d < "2027-01-01" ? `2027-yilga ${diff("2027-01-01", d)} kun` : `Yil oxirigacha ${left} kun`);
  if (all) L.push("", `${barOf(n, all)} ${n}/${all}${s.streak ? `  🔥 ${s.streak}` : ""}`);
  if (tasks.length) L.push("", ...tasks.map((t) => `${t.done ? "✅" : "▫️"} ${t.time ? `<b>${t.time}</b> ` : ""}${esc(t.text)}${t.hop > 2 ? ` <i>(${t.hop} marta ko'chgan: kichraytiring yoki olib tashlang)</i>` : ""}`));
  if (habits.length) L.push("", ...habits.map((h) => { const x = logOf(s, h, d); return `${x >= h.target ? "✅" : "🔁"} ${esc(h.title)}${h.target > 1 ? ` ${x}/${h.target}` : ""}`; }));
  if (kind === "m") {
    const y = (s.days as any[]).find((x) => x.day === shift(d, -1))?.next; if (y) L.push("", `⭐ Kecha aytgan eng muhim ishingiz: ${esc(y)}`);
    const o = (s.outcomes as any[]).filter((x) => x.month === d.slice(0, 7) && !x.done); if (o.length) L.push("", "🏁 Shu oy ochiq:", ...o.slice(0, 5).map((x) => `• ${esc(x.text)}`));
    L.push("", `🕌 ${Object.entries(s.prayers).filter(([k]) => k !== "Quyosh").map(([k, v]) => `${k} ${v}`).join(" · ")}`);
  }
  if (!all) L.push("", "Bugunga reja yo'q. Uchta muhim ishni yozib yoki ovoz bilan yuboring.");
  const kb: Obj[][] = [];
  for (const t of tasks.filter((t) => !t.done).slice(0, 12)) kb.push([{ text: `☑️ ${t.text.slice(0, 40)}`, callback_data: `t:${kind}:${t.id}` }, ...(kind === "e" ? [{ text: "➡️ Ertaga", callback_data: `m:${kind}:${t.id}` }] : [])]);
  for (const h of habits.filter((h) => logOf(s, h, d) < h.target).slice(0, 10)) kb.push([{ text: `＋1 ${h.title.slice(0, 40)}`, callback_data: `h:${kind}:${h.id}` }]);
  if (kind === "e") kb.push([{ text: "🌙 Kunni yakunlash", callback_data: "c:go" }]);
  kb.push([openBtn()]);
  return { text: L.join("\n"), kb };
}
function weekView(s: State) {
  const mon = shift(s.today, 1 - wday(s.today)), L = ["<b>📊 Hafta hisobi</b>", ""];
  let n = 0, all = 0;
  for (let i = 0; i < 7; i++) { const w = s.wall[shift(mon, i)]; if (w) { n += w[0]; all += w[1]; } L.push(`${WD[i].slice(0, 3)} ${w ? `${barOf(w[0], w[1])} ${w[0]}/${w[1]}` : "·"}`); }
  L.push("", `Jami ${n}/${all}${all ? ` (${Math.round(n / all * 100)}%)` : ""}, ⭐ ${s.points} ball, 🔥 ${s.streak} kun`);
  const pr = (s.projects as any[]).filter((p) => p.status !== "tugadi");
  if (pr.length) {
    L.push("", "<b>📁 Loyihalar nazorati</b>");
    for (const p of pr) {
      const w = [p.due && p.due < s.today ? "muddati o'tgan" : "", p.next ? "" : "keyingi qadami yo'q", !p.checked ? "hali tekshirilmagan" : diff(s.today, p.checked) >= 14 ? `${diff(s.today, p.checked)} kundan beri tekshirilmagan` : "", p.goal_id ? "" : "maqsadga bog'lanmagan"].filter(Boolean);
      L.push(`${w.length ? "⚠️" : "🟢"} ${esc(p.title)}${p.next ? `: ${esc(p.next)}` : ""}${w.length ? ` <i>(${w.join(", ")})</i>` : ""}`);
    }
  }
  const idle = (s.goals as any[]).filter((g) => g.status === "faol" && !(s.tasks as any[]).some((t) => t.goal_id === g.id && t.done && t.day >= mon));
  if (idle.length) L.push("", "<b>Bu hafta ish qilinmagan maqsadlar</b>", ...idle.slice(0, 8).map((g) => `• ${esc(g.title)}`));
  const nums = (s.goals as any[]).filter((g) => g.status === "faol" && g.target != null && (g.current == null || progress(g)! < 1));
  if (nums.length) L.push("", "<b>Raqamlarni yangilaymizmi?</b> Oddiy yozing: <i>kitob: 5 ta tugatdim</i>", ...nums.map((g) => `• ${esc(g.title)}: ${g.current ?? "?"} / ${g.target} ${esc(g.unit ?? "")}`));
  return L.join("\n");
}
function monthView(s: State) {
  const m = s.today.slice(0, 7), pm = shift(m + "-01", -1).slice(0, 7), o = (s.outcomes as any[]).filter((x) => x.month === pm), cur = (s.outcomes as any[]).filter((x) => x.month === m);
  const w = Object.entries(s.wall).filter(([d]) => d.startsWith(pm)).map(([, x]) => x), n = w.reduce((a, x) => a + x[0], 0), all = w.reduce((a, x) => a + x[1], 0), T = s.totals[pm];
  const L = ["<b>🗓 Yangi oy</b>", "", `O'tgan oy: natijalar ${o.filter((x) => x.done).length}/${o.length}, kunlik ijro ${all ? Math.round(n / all * 100) : 0}%`];
  if (T) L.push(`Kirim ${som(T.in)}, chiqim ${som(T.out)} ${esc(s.config.currency)}`);
  const open = o.filter((x) => !x.done); if (open.length) L.push("", "Ochiq qolgan:", ...open.map((x) => `• ${esc(x.text)}`));
  L.push("", cur.length ? `Bu oy uchun ${cur.length} ta natija belgilangan.` : "Bu oy uchun 3-5 ta natijani belgilaymizmi? Yozib yuboring yoki ilovada tanlang.");
  return L.join("\n");
}
const undoKb = (id: string | null) => (id ? [[{ text: "↩️ Bekor qilish", callback_data: `u:${id}` }]] : undefined);
const STEPS: Record<string, [string, string]> = {
  good: ["🌙 Bugun nima yaxshi bo'ldi?", "block"], block: ["Nima xalaqit berdi?", "next"], next: ["Ertangi eng muhim <b>bitta</b> ish nima?", ""],
};
const askStep = (chat: number, k: string) => send(chat, STEPS[k][0], [[{ text: "O'tkazib yuborish", callback_data: "c:skip" }]]);
async function closeStep(chat: number, answer: string | null) {
  const a = (await getSet("await")) as Obj | null; if (!a) return false;
  if (answer) {
    await setDay(a.day, { [a.step]: answer });
    if (a.step === "next") await add("tasks", { day: shift(a.day, 1), text: answer, emoji: "⭐" });
  }
  const nx = STEPS[a.step][1];
  if (nx) { await putSet("await", { day: a.day, step: nx, until: a.until }); await askStep(chat, nx); return true; }
  await sql`delete from reja.settings where key = 'await'`;
  await setDay(a.day, { closed: true });
  const s = await state(), [n, all] = s.wall[a.day] ?? [0, 0];
  await send(chat, `✨ Kun yakunlandi: ${n}/${all}, 🔥 ${s.streak} kun, ⭐ ${s.points} ball.${answer && a.step === "next" ? " Ertangi ishni rejaga qo'shdim." : ""}`, [[openBtn()]]);
  return true;
}

/* ---------- Telegram yangilanishlari ---------- */
async function onUpdate(u: Obj) {
  const m = u.message, q = u.callback_query, from = (m ?? q)?.from?.id, chat = (m ?? q?.message)?.chat;
  if (!from || chat?.type !== "private") return;
  const owner = await getSet("owner");
  if (from !== owner) {
    const code = m?.text?.match(/^\/start (\w{32})$/)?.[1];
    if (!owner && code && same(code, String(await getSet("pair")))) {
      const took = await sql`insert into reja.settings values ('owner', ${sql.json(from)}) on conflict do nothing returning key`;
      if (took.length) { await sql`delete from reja.settings where key = 'pair'`; await welcome(chat.id); }
    } else if (m) await send(chat.id, "Bu shaxsiy bot.");
    return;
  }
  if (q) {
    const [k, a, id] = String(q.data).split(":");
    const again = async (note = "") => { const v = dayView(await state(), (["m", "e", "d"].includes(a) ? a : "d") as "d"); await tg("answerCallbackQuery", { callback_query_id: q.id, text: note }); await tg("editMessageText", { chat_id: chat.id, message_id: q.message.message_id, text: v.text, parse_mode: "HTML", reply_markup: { inline_keyboard: v.kb } }); };
    const { day, time: hm } = await now();
    try {
      if (k === "t") { await edit("tasks", id, { done: true }); return again("Barakalla!"); }
      if (k === "m") { await moveTask(id, shift(day, 1)); return again("Ertaga ko'chirildi"); }
      if (k === "h") { const [o] = await sql`select n from reja.habit_logs where habit_id = ${id} and day = ${day}`; await log(id, day, (o?.n ?? 0) + 1); return again("＋1"); }
      if (k === "n") {
        const [h] = await sql`select title, target from reja.habits where id = ${isId(a) ? a : null}`, [o] = await sql`select n from reja.habit_logs where habit_id = ${isId(a) ? a : null} and day = ${day}`;
        if (h) await log(a, day, Math.min(h.target, (o?.n ?? 0) + 1));
        await tg("answerCallbackQuery", { callback_query_id: q.id, text: "Qabul bo'lsin" });
        await tg("editMessageText", { chat_id: chat.id, message_id: q.message.message_id, text: `${esc(q.message.text)}\n\n✅ Ado etildi${h ? `, bugun ${Math.min(h.target, (o?.n ?? 0) + 1)}/${h.target}` : ""}`, parse_mode: "HTML" }); return;
      }
      if (k === "r") { // vaqtli eslatma tugmalari
        let note = "✅ Bajarildi";
        if (a === "done") await edit("tasks", id, { done: true });
        else if (a === "hour") { const t = toMin(hm) + 60; if (t >= 1440) { await moveTask(id, shift(day, 1)); note = "➡️ Ertaga ko'chirildi"; } else { await edit("tasks", id, { time: toHM(t) }); note = `⏰ ${toHM(t)} ga surildi`; } }
        else { await moveTask(id, shift(day, 1)); note = "➡️ Ertaga ko'chirildi"; }
        await tg("answerCallbackQuery", { callback_query_id: q.id }); await tg("editMessageText", { chat_id: chat.id, message_id: q.message.message_id, text: `${esc(q.message.text)}\n\n${note}`, parse_mode: "HTML" }); return;
      }
      if (k === "u" && isId(a)) {
        const [x] = await sql`delete from reja.undo where id = ${a} returning ops`; if (x) await revert(x.ops);
        await tg("answerCallbackQuery", { callback_query_id: q.id, text: x ? "Bekor qilindi" : "Allaqachon bekor qilingan" });
        await tg("editMessageText", { chat_id: chat.id, message_id: q.message.message_id, text: `<s>${esc(q.message.text)}</s>\n\n↩️ Bekor qilindi`, parse_mode: "HTML" }); return;
      }
      await tg("answerCallbackQuery", { callback_query_id: q.id });
      if (k === "c" && a === "go") { await putSet("await", { day, step: "good", until: Date.now() + 6 * 36e5 }); await askStep(chat.id, "good"); }
      else if (k === "c") await closeStep(chat.id, null);
    } catch (e) { if (!(e instanceof Bad)) throw e; await tg("answerCallbackQuery", { callback_query_id: q.id, text: e.message }); }
    return;
  }
  const text = (m.text ?? m.caption ?? "").trim(), cmd = text.match(/^\/(\w+)/)?.[1];
  if (cmd) {
    if (cmd === "start" || cmd === "yordam") return welcome(chat.id);
    const s = await state();
    if (cmd === "bugun") { const v = dayView(s, "d"); return send(chat.id, v.text, v.kb); }
    if (cmd === "yakun") { const v = dayView(s, "e"); return send(chat.id, v.text, v.kb); }
    if (cmd === "hafta") return send(chat.id, weekView(s), [[openBtn("📱 Loyihalar", "yil")]]);
    if (cmd === "maqsad") return send(chat.id, s.goals.length ? "<b>🎯 2027 maqsadlari</b>\n\n" + (s.goals as any[]).map((g) => `${g.status === "bajarildi" ? "✅" : "•"} ${esc(g.title)}${g.target ? ` <i>${g.current ?? 0}/${g.target} ${esc(g.unit ?? "")}</i>` : ""}`).join("\n") : "Maqsad hali yozilmagan. Yozib yoki ovoz bilan aytib bering.", [[openBtn("📱 Ochish", "yil")]]);
    return send(chat.id, "Bunday buyruq yo'q. /bugun, /yakun, /hafta, /maqsad bor.");
  }
  const w = (await getSet("await")) as Obj | null;
  if (w && w.until < Date.now()) await sql`delete from reja.settings where key = 'await'`;
  else if (w && text) { await closeStep(chat.id, text); return; }
  const v = m.voice ?? m.audio;
  if (!text && !v) return send(chat.id, "Matn yoki ovozli xabar yuboring.");
  tg("sendChatAction", { chat_id: chat.id, action: "typing" });
  let audio;
  if (v && !text) {
    if ((v.duration ?? 0) > 600 || (v.file_size ?? 0) > 14e6) return send(chat.id, "Ovoz juda uzun. 10 daqiqadan qisqaroq qilib yuboring.");
    if (GEMINI) {
      const f = await tg("getFile", { file_id: v.file_id }); if (!f.ok) throw new Error("getFile");
      const by = new Uint8Array(await (await fetch(`${TG}/file/bot${TOKEN}/${f.result.file_path}`)).arrayBuffer());
      let bin = ""; for (let i = 0; i < by.length; i += 0x8000) bin += String.fromCharCode(...by.subarray(i, i + 0x8000));
      audio = { mime: v.mime_type ?? "audio/ogg", data: btoa(bin) };
    } else audio = { mime: "", data: "" };
  }
  const r = await understand(text.slice(0, 4000), audio);
  await send(chat.id, r.text, undoKb(r.undo));
}
const welcome = (chat: number) => send(chat, `<b>Assalomu alaykum! Bu sizning 2027 rejangiz.</b>\n\nOddiy yozing yoki ovoz bilan ayting:\n• <i>ertaga 10:30 da reels suratga olish</i>\n• <i>taksi 25 ming</i>\n• <i>har kuni 10 bet kitob o'qish</i>\n• <i>2027-yilda ... qilmoqchiman</i>\n\nTongda reja, kechqurun hisob, yakshanba loyihalar nazorati o'zi keladi.\n/bugun, /yakun, /hafta, /maqsad`, [[openBtn()]]);

/* ---------- Jadval ---------- */
async function tick(at = new Date()) {
  const chat = (await getSet("owner")) as number | null; if (!chat) return "egasi yo'q";
  const s = await state(), l = local(tzOf(s.config.city), at), t = toMin(l.time), c = s.config, did: string[] = [];
  if (l.day !== s.today) return "kun almashdi"; // yarim tunda keyingi tekshiruvga qoldiramiz
  const due = (hm: string, span: number) => t >= toMin(hm) && t < toMin(hm) + span;
  const once_ = async (k: string, f: () => Promise<Obj>) => {
    if (!(await once(`${l.day}:${k}`))) return;
    const r = await f(); if (r?.ok) did.push(k); else await sql`delete from reja.once where key = ${`${l.day}:${k}`}`; // ketmasa keyingi safar qayta urinamiz
  };
  if (s.goals.length + s.tasks.length + s.habits.length) {
    if (due(c.morning, 120)) {
      await once_("m", () => { const v = dayView(s, "m"); return send(chat, v.text, v.kb); });
      if (l.day.endsWith("-01")) await once_("mo", () => send(chat, monthView(s), [[openBtn("🗓 Oylik reja", "oy")]]));
    }
    if (due(c.evening, 120)) {
      await once_("e", () => { const v = dayView(s, "e"); return send(chat, v.text, v.kb); });
      if (wday(l.day) === 7) await once_("w", () => send(chat, weekView(s), [[openBtn("📁 Loyihalar", "yil")]]));
    }
    for (const x of s.tasks as unknown as Task[]) if (x.day === l.day && x.time && !x.done && !x.moved && due(toHM(Math.max(0, toMin(x.time) - 10)), 40))
      await once_(`t:${x.id}:${x.time}`, () => send(chat, `⏰ <b>${x.time}</b> ${esc(x.text)}`, [[{ text: "✅ Bajarildi", callback_data: `r:done:${x.id}` }], [{ text: "1 soatga surish", callback_data: `r:hour:${x.id}` }, { text: "Ertaga", callback_data: `r:day:${x.id}` }]]));
  }
  if (c.prayer) for (const [k, hm] of Object.entries(s.prayers)) if (k !== "Quyosh" && due(hm, 15)) await once_(`p:${k}`, () => {
    const h = (s.habits as any[]).find((x) => x.active && /namoz/i.test(x.title));
    return send(chat, `🕌 ${k} vaqti kirdi, ${hm}`, h ? [[{ text: "✅ Ado etdim", callback_data: `n:${h.id}` }]] : undefined);
  });
  await sql`delete from reja.once where at < now() - interval '3 days'`; await sql`delete from reja.undo where at < now() - interval '3 days'`;
  return did.join(",") || "hech narsa";
}
async function setup() {
  const me = await tg("getMe", {}); if (!me.ok) return { ok: false, step: "getMe", me };
  const hook = await tg("setWebhook", { url: `${env("SUPABASE_URL")}/functions/v1/reja`, secret_token: await hookSecret(), allowed_updates: ["message", "callback_query"], max_connections: 5 });
  await tg("setMyCommands", { commands: [["bugun", "Bugungi reja"], ["yakun", "Kunni yakunlash"], ["hafta", "Hafta va loyihalar hisobi"], ["maqsad", "2027 maqsadlari"], ["yordam", "Qanday ishlatish"]].map(([command, description]) => ({ command, description })) });
  await tg("setChatMenuButton", { menu_button: { type: "web_app", text: "2027", web_app: { url: APP } } });
  await tg("setMyShortDescription", { short_description: "2027 maqsadlar, kunlik reja va nazorat. Shaxsiy bot." });
  await putSet("bot", me.result.username);
  return { ok: hook.ok, bot: me.result.username };
}

/* ---------- Mini ilova API ---------- */
async function owned(init: string) {
  const p = new URLSearchParams(init), hash = p.get("hash") ?? ""; p.delete("hash");
  const chk = [...p].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  if (!TOKEN || !same(hex(await hmac(await hmac(enc.encode("WebAppData"), TOKEN), chk)), hash)) return "Ilovani Telegramdagi bot orqali oching";
  const age = Date.now() / 1000 - Number(p.get("auth_date")); if (!(age < 86400)) return "Ilova uzoq ochiq turgan. Yopib, qayta oching";
  const id = (() => { try { return JSON.parse(p.get("user") ?? "{}").id; } catch { return 0; } })();
  const owner = await getSet("owner"); return owner && id === owner ? null : "Bu shaxsiy ilova";
}
async function api(b: Obj): Promise<Obj> {
  switch (b.op) {
    case "state": break;
    case "save": { if (b.id) await edit(b.t, b.id, b.v); else { const r = await add(b.t, b.v); return { ...(await state()), id: r.id }; } break; }
    case "del": { const [r] = await del(b.t, b.id); return { ...(await state()), row: r }; }
    case "restore": await add(b.t, b.row ?? {}, undefined, b.row?.id); break;
    case "log": await log(b.id, b.day, b.n); break;
    case "move": await moveTask(b.id, need(date)(b.day)); break;
    case "day": await setDay(b.day, b.v ?? {}); break;
    case "month": { const mm = month(b.month), o: Obj = {}; for (const k of ["focus", "review"]) if (k in (b.v ?? {})) o[k] = str(3000)(b.v[k]); if (Object.keys(o).length) await sql`insert into reja.months ${sql({ month: mm, ...o })} on conflict (month) do update set ${sql(o)}`; break; }
    case "say": { const r = await understand(str(4000, true)(b.text)); return { ...(await state()), said: r.text.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"), undo: r.undo }; }
    case "undo": { if (!isId(b.id)) throw new Bad("Topilmadi"); const [x] = await sql`delete from reja.undo where id = ${b.id} returning ops`; if (x) await revert(x.ops); break; }
    case "suggest": return { items: await suggest(b.scope === "month" ? "month" : "day", b.scope === "month" ? month(b.key) : need(date)(b.key)) };
    case "config": {
      const c = await config(), v = b.v ?? {}; const o: Obj = {};
      if ("city" in v) o.city = one(...Object.keys(CITIES))(v.city);
      for (const k of ["morning", "evening"]) if (k in v) o[k] = need(time)(v[k]);
      if ("budget" in v) o.budget = num(0, 1e13)(v.budget) ?? 0;
      if ("currency" in v) o.currency = str(8, true)(v.currency);
      if ("shares" in v) o.shares = (Array.isArray(v.shares) ? v.shares : []).slice(0, 6).map((h: Obj) => ({ name: str(30, true)(h.name), pct: need(num(0.1, 100))(h.pct) }));
      if ("prayer" in v) o.prayer = !!v.prayer;
      await putSet("config", { ...c, ...o }); break;
    }
    default: throw new Bad("Noma'lum amal");
  }
  return await state();
}
const CORS = { "Access-Control-Allow-Origin": new URL(APP).origin, "Access-Control-Allow-Headers": "content-type, x-init-data", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "content-type": "application/json" } });

Deno.serve(async (req) => {
  const path = new URL(req.url).pathname.replace(/\/+$/, "").split("/").pop();
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return new Response("ok");
  try {
    if (path === "api") {
      const no = await owned(req.headers.get("x-init-data") ?? ""); if (no) return json({ error: no }, 401);
      try { return json(await api(await req.json())); } catch (e) { if (e instanceof Bad) return json({ error: e.message }, 400); throw e; }
    }
    if (path === "tick" || path === "setup") {
      if (!same(req.headers.get("x-cron-key") ?? "", String(await getSet("cron_key")))) return json({ error: "forbidden" }, 403);
      if (!TOKEN) return json({ error: "REJA_BOT_TOKEN yo'q" }, 503);
      return json(path === "setup" ? await setup() : { did: await tick() });
    }
    if (!TOKEN || !same(req.headers.get("x-telegram-bot-api-secret-token") ?? "", await hookSecret())) return json({ error: "forbidden" }, 403);
    const u = await req.json();
    if (!(await once(`u:${u.update_id}`))) return json({ ok: true });
    try { await onUpdate(u); } catch (e) {
      console.error("update", e); const chat = (u.message ?? u.callback_query?.message)?.chat?.id;
      if (chat && (u.message ?? u.callback_query).from?.id === await getSet("owner")) await send(chat, "Xatolik bo'ldi, bu xabar saqlanmagan bo'lishi mumkin. Qayta yuborib ko'ring.");
    }
    return json({ ok: true });
  } catch (e) { console.error(e); return json({ error: "Serverda xatolik. Birozdan keyin urinib ko'ring" }, 500); }
});
