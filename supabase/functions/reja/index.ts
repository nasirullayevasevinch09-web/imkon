// 2027 reja boti: Telegram webhook, mini ilova API'si va eslatmalar. Bitta egasi bor, boshqalarga javob bermaydi.
import postgres from "npm:postgres@3.4.5";
import {
  bandOf, CITIES, diff, eveningAt, habitOn, isDay, isFast, isFastTask, layout, mealFit, local, nice, overall, parseIelts, parseMeal, parseRule, parseWeight, prayerTimes, progress, PT, score, shift, SKILLS, SLOTS, slotsOf, toHM, toMin, tzOf, WD, waterPlan, wday, weightPlan,
  type Habit, type Item, type Task,
} from "./core.ts";

const env = (k: string) => Deno.env.get(k) ?? "";
const TOKEN = env("REJA_BOT_TOKEN");
const GEMINI = env("REJA_GEMINI_KEY") || env("GEMINI_API_KEY");
const TG = env("REJA_TG_BASE") || "https://api.telegram.org";
const AI = env("REJA_AI_BASE") || "https://generativelanguage.googleapis.com";
const APP = env("REJA_APP_URL") || "https://nasirullayevasevinch09-web.github.io/imkon/reja/";
// Ilova versiyasi: Telegram eski sahifani keshdan ko'rsatmasligi uchun manzilga qo'shiladi
const VER = "5";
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
const openBtn = (text = "📱 Ilovani ochish", tab = "") => ({ text, web_app: { url: `${APP}?v=${VER}${tab ? "&tab=" + tab : ""}` } });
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
  habits: { title: str(100, true), emoji: str(8), target: need(int(1, 1000)), unit: str(30), weekdays: wdays, goal_id: ref, active: bool, since: need(date), until: date, time, mins: int(1, 1440), fixed: bool },
  meals: { day: need(date), slot: one(...Object.keys(SLOTS), "qoshimcha"), name: str(120, true), kcal: need(int(0, 5000)), protein: int(0, 500) },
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
  for (const k of ["closed", "rest", "fasted", "light"]) if (k in v) o[k] = !!v[k];
  if ("fast" in v) o.fast = v.fast == null ? null : !!v.fast;
  if (!Object.keys(o).length) return;
  const [old] = await sql`select * from reja.days where day = ${day}`;
  await sql`insert into reja.days ${sql({ day, ...o })} on conflict (day) do update set ${sql(o)}`;
  undo?.unshift({ op: "day", day, v: Object.fromEntries(Object.keys(o).map((k) => [k, old?.[k] ?? (["closed", "rest", "fasted", "light"].includes(k) ? false : null)])) });
}
// Vazn: kg birlikli maqsad ham birga yangilanadi
const kgGoal = async () => (await sql`select id, start, current, target from reja.goals where lower(unit) = 'kg' and status = 'faol' order by at limit 1`)[0];
async function weigh(day: string, kg: number | null, undo?: Undo) {
  if (!isDay(day) || day > (await now()).day) throw new Bad("Sana noto'g'ri");
  const v = num(30, 250)(kg), [old] = await sql`select kg from reja.weights where day = ${day}`;
  if (v == null) await sql`delete from reja.weights where day = ${day}`;
  else await sql`insert into reja.weights (day, kg) values (${day}, ${v}) on conflict (day) do update set kg = excluded.kg`;
  undo?.unshift({ op: "weigh", day, kg: old?.kg ?? null });
  const g = await kgGoal(), [l] = await sql`select kg from reja.weights order by day desc limit 1`;
  if (g && l) await edit("goals", g.id, { current: l.kg });
}
async function eat(day: string, slot: string, m: Obj, undo?: Undo) {
  if (slot !== "qoshimcha") for (const o of await sql`select * from reja.meals where day = ${need(date)(day)} and slot = ${slot}`) { await del("meals", o.id); undo?.unshift({ op: "add", t: "meals", v: o, id: o.id }); }
  return add("meals", { ...m, day, slot }, undo);
}
// IELTS ballari: bir kun va tur uchun bitta yozuv, keyin aytilgan ko'nikma ustiga qo'shiladi
const half: V = (x) => { const n = num(0, 9)(x); if (n != null && n * 2 % 1) throw new Bad("Ball 0,5 qadamda bo'ladi"); return n; };
const ieltsGoal = async () => (await sql`select id, start, current, target from reja.goals where title ilike '%ielts%' and status = 'faol' order by at limit 1`)[0];
async function exam(day: string, v: Obj, undo?: Undo) {
  if (!isDay(day) || day > (await now()).day) throw new Bad("Sana noto'g'ri");
  const kind = one("mock", "mashq", "imtihon")(v.kind ?? "mock"), o: Obj = {};
  for (const k of SKILLS) if (k in v) o[k] = half(v[k]);
  for (const [k, s] of [["l_raw", "listening"], ["r_raw", "reading"]] as const) if (k in v) { o[k] = int(0, 40)(v[k]); if (o[k] != null && o[s] == null) o[s] = bandOf(s, o[k]); }
  if (!SKILLS.some((k) => o[k] != null)) throw new Bad("Kamida bitta ball yozing");
  const [old] = await sql`select * from reja.ielts where day = ${day} and kind = ${kind}`;
  const [r] = await sql`insert into reja.ielts ${sql({ day, kind, ...o })} on conflict (day, kind) do update set ${sql(o)} returning *`;
  undo?.unshift({ op: "exam", day, kind, v: old ? Object.fromEntries([...SKILLS, "l_raw", "r_raw"].map((k) => [k, old[k]])) : null });
  await examGoal(); return r;
}
async function examGoal() {
  const g = await ieltsGoal(); if (!g) return;
  const l = (await sql`select * from reja.ielts where kind <> 'mashq' order by day desc, at desc limit 30`).map((x) => overall(x as any)).find((x) => x != null);
  if (l != null) await edit("goals", g.id, { current: l });
}
// Oxirgi mock balli. Speaking ertasiga kelgani uchun mock kunidan 3 kungacha qo'shiladi
async function examDay(v: Obj, today: string) {
  if (v.kind === "mashq") return today;
  const [m] = await sql`select * from reja.ielts where kind = 'mock' and day >= ${shift(today, -3)} order by day desc limit 1`;
  return m && SKILLS.every((k) => v[k] == null || m[k] == null) ? m.day : today;
}
// Ro'za tutildi: Ramazondan tashqari kun bo'lsa, qazo hisobiga qo'shiladi
async function fasted(day: string, on: boolean, undo?: Undo) {
  const [d] = await sql`select fasted from reja.days where day = ${day}`; if (!!d?.fasted === on) return;
  await setDay(day, { fasted: on, ...(on ? { fast: true } : {}) }, undo);
  for (const t of (await sql`select * from reja.tasks where day = ${day} and not moved`).filter((t) => isFastTask(t as any) && t.done !== on)) await edit("tasks", t.id, { done: on }, undo);
  const r = (await config()).ramadan; if (r?.[0] && day >= r[0] && day <= r[1]) return;
  const [g] = await sql`select id, current, start, target from reja.goals where title ~* 'qazo' and status = 'faol' limit 1`;
  if (g) await edit("goals", g.id, { current: Math.max(0, (g.current ?? g.start ?? 0) + (on ? 1 : -1)) }, undo);
}
const softCycle = (l: { start_day: string }[]) => {
  const g = l.slice(1).map((x, i) => diff(x.start_day, l[i].start_day)).filter((n) => n >= 18 && n <= 45).slice(-6);
  return { len: g.length ? Math.round(g.reduce((a, b) => a + b, 0) / g.length) : 28, sure: g.length >= 2 };
};
// Yengil kunlarga tushgan vazifalar keyingi bo'sh kunlarga o'tadi
async function softShift(): Promise<string[]> {
  const l = await sql`select * from reja.softs order by start_day desc limit 1`; if (!l[0]) return [];
  const a = l[0].start_day, b = shift(a, l[0].days - 1), ts = (await sql`select * from reja.tasks where day >= ${a} and not moved and not done order by day`).filter((t) => isFastTask(t as any));
  const used = new Set(ts.filter((t) => t.day > b).map((t) => t.day)), out: string[] = [];
  for (const t of ts.filter((t) => t.day <= b)) { let d = shift(b, 1); while (used.has(d)) d = shift(d, 1); used.add(d); await edit("tasks", t.id, { day: d }); out.push(d); }
  return out;
}
async function softSet(act: string, day: string) {
  const c = await config(); if (!c.soft) throw new Bad("Topilmadi"); if (!isDay(day) || day > (await now()).day) throw new Bad("Sana noto'g'ri");
  const [l] = await sql`select * from reja.softs order by start_day desc limit 1`;
  if (act === "start") { if (l && diff(day, l.start_day) < 14) throw new Bad("Bu davr allaqachon belgilangan"); await sql`insert into reja.softs (start_day, days) values (${day}, ${c.soft.days ?? 7})`; }
  else if (!l) throw new Bad("Topilmadi");
  else if (act === "end") await sql`update reja.softs set closed = true, days = ${Math.max(1, Math.min(l.days, diff(day, l.start_day)))} where id = ${l.id}`;
  else if (act === "more") await sql`update reja.softs set days = ${Math.min(20, diff(day, l.start_day) + 1)} where id = ${l.id}`;
  else if (act === "undo") await sql`delete from reja.softs where id = ${l.id}`;
  return { moved: act === "start" || act === "more" ? await softShift() : [], long: act === "more" && diff(day, l.start_day) + 1 > 8 ? c.soft.long ?? "" : "" };
}
async function tick1(id: string, done: boolean, undo?: Undo) {
  const t = await edit("tasks", id, { done }, undo); if (t && isFastTask(t as any)) await fasted(t.day, done, undo); return t;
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
    else if (o.op === "add") await add(o.t, o.v, undefined, o.id);
    else if (o.op === "exam") { if (o.v) await sql`update reja.ielts set ${sql(o.v)} where day = ${o.day} and kind = ${o.kind}`; else await sql`delete from reja.ielts where day = ${o.day} and kind = ${o.kind}`; await examGoal(); }
    else if (o.op === "weigh") await weigh(o.day, o.kg);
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
  const [goals, projects, months, outcomes, tasks, days, habits, logs, tx, sums, foods, meals, weights, goal_log, softRows, ielts] = await Promise.all([
    sql`select * from reja.goals order by at`, sql`select * from reja.projects order by at`, sql`select * from reja.months`,
    sql`select * from reja.outcomes order by at`, sql`select * from reja.tasks order by day, time nulls last, at`,
    sql`select * from reja.days`, sql`select * from reja.habits order by at`, sql`select * from reja.habit_logs`,
    sql`select * from reja.tx where day >= ${from} order by day desc, at desc`,
    sql`select to_char(day, 'YYYY-MM') m, kind, sum(amount) s from reja.tx group by 1, 2`,
    sql`select * from reja.foods where active order by slot, ord`, sql`select * from reja.meals order by day, at`,
    sql`select day, kg from reja.weights order by day`, sql`select * from reja.goal_log order by day`, sql`select * from reja.softs order by start_day`, sql`select * from reja.ielts order by day, at`,
  ]);
  const totals: Obj = {}; for (const r of sums) (totals[r.m] ??= { in: 0, out: 0 })[r.kind] = r.s;
  // Yengil davr: matni, kaloriyasi va qaysi odatlar to'xtashi bazadagi config.soft da
  const softs = softRows.map((x) => [x.start_day, shift(x.start_day, x.days - 1)] as [string, string]), lastSoft = softRows.at(-1), C = softCycle(softRows as any);
  for (const h of habits) if (c.soft?.off?.includes(h.id)) h.off = softs;
  for (const h of habits) if (c.soft?.only?.includes(h.id)) h.only = softs;
  const inSoft = (d: string) => softs.some(([a, b]) => d >= a && d <= b);
  const soft = c.soft ? { name: c.soft.name, on: inSoft(today), day: lastSoft && inSoft(today) ? diff(today, lastSoft.start_day) + 1 : 0, ask: !!lastSoft && !lastSoft.closed && today > softs.at(-1)![1], next: lastSoft ? shift(lastSoft.start_day, C.len) : null, sure: C.sure, ranges: softs, tips: c.soft.tips ?? [] } : null;
  const plans: Record<string, Item[]> = {}, fasts: Record<string, boolean> = {}, kcals: Record<string, number> = {};
  for (let i = -7; i <= 45; i++) { const d = shift(today, i); fasts[d] = isFast(d, days as any, tasks as any, c.ramadan, softs); kcals[d] = c.kcal + (inSoft(d) ? c.soft?.kcal ?? 0 : 0); plans[d] = layout(d, tasks as any, habits as any, fasts[d], prayerTimes(d, c.city), { work: c.work, meals: c.meal_times }); }
  const seen = new Set<string>(), eaten = meals.filter((m) => m.slot !== "qoshimcha" && !seen.has(m.day + m.slot) && seen.add(m.day + m.slot));
  const kg = goals.find((g) => /^kg$/i.test(g.unit ?? "") && g.target != null && g.status === "faol");
  const weight = kg ? { goal: kg.id, target: kg.target, ...weightPlan(weights as any, kg.start ?? kg.current ?? kg.target, kg.target, c.pace ?? 0.5, today) } : null;
  const workouts: Record<string, Obj | null> = {}; for (let i = -7; i <= 45; i++) workouts[shift(today, i)] = workoutOf({ config: c, habits } as any, shift(today, i));
  return { ver: VER, workouts, ielts: ielts.map((x) => ({ ...x, overall: overall(x as any) })), plans, fasts, kcals, soft, foods, meals, weights, weight, goal_log, slots: SLOTS, pt: PT, evening: eveningAt(today, c.evening, habits as any),
    today, time: hm, config: c, cities: Object.keys(CITIES), ai: !!GEMINI, goals, projects, months, outcomes, tasks, days, habits, logs, tx, totals,
    prayers: prayerTimes(today, c.city), ...score(tasks as any, habits as any, logs as any, days as any, today, { meals: eaten as any, weights: weights as any, ielts: ielts as any, since: c.since }) };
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
    moliya: { oy: m, kirim: T.in, chiqim: T.out, limit: s.config.budget, valyuta: s.config.currency, turkumlar: cat }, streak: s.streak, haftalik_ball: s.points, jami_ball: s.balance,
    bugungi_tartib: s.plans[s.today].map((i) => `${i.time ?? "?"} ${itemName(s, i)}`),
    ovqat: { reja_kkal: s.config.kcal, bugun: (s.meals as any[]).filter((x) => x.day === s.today).map((x) => ({ slot: x.slot, name: x.name, kcal: x.kcal, protein: x.protein })) },
    vazn: s.weight ? { oxirgi: s.weight.last, maqsad: s.weight.target, bugunga_reja: s.weight.now } : null,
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
{"op":"log_meal","slot":"nonushta|tushlik|gazak|kechki|saharlik|iftor|yengil|qoshimcha","name","kcal":taxminiy butun son,"protein":gramm} {"op":"log_weight","kg"} {"op":"log_ielts","kind":"mock|mashq","listening","reading","writing","speaking":0-9 ball,"l_raw","r_raw":40 tadan nechta,"day"} {"op":"set_fast","day","on":true|false}
{"op":"note","field":"good|block","text"}
Qoidalar: bir xabarda bir nechta amal bo'lishi mumkin. "ming"=1000, "mln"=1000000. Bajarilgan deb faqat foydalanuvchi aniq aytganini belgila. O'chirish amali yo'q: so'ralsa, ilovadan o'chirishini ayt. Yillik katta istak aytilsa add_goal, bir martalik ish aytilsa add_task, har kuni takrorlanadigan ish aytilsa add_habit. Maqsad nomini foydalanuvchi so'zlari bilan yoz. Maosh kelsa category "Oylik". Maqsadga bog'liq son aytilsa yoki jamg'armaga pul qo'yilsa, update_goal qil: bu xarajat emas. Yegan ovqati aytilsa log_meal qil, kaloriyani porsiyaga qarab ehtiyotkor taxmin qil; vazni aytilsa log_weight. Kuniga 1200 kkal dan kam yeyishni, och qolishni yoki tez ozishni hech qachon taklif qilma. Tushunarsiz bo'lsa amal qilma, reply'da bitta savol ber.`;

const label: Record<string, string> = { goals: "🎯", projects: "📁", outcomes: "🏁", habits: "🔁" };
async function apply(a: Obj, s: State, id: (r: unknown) => string | undefined, undo: Undo): Promise<string | null> {
  const cur = s.config.currency, goal_id = id(a.goal) && String(a.goal).startsWith("g") ? id(a.goal) : null;
  const target = (p: string) => { const x = String(a.ref ?? "").startsWith(p) ? id(a.ref) : undefined; if (!x) throw new Bad("Qaysi yozuv ekanini topa olmadim"); return x; };
  const pick = (...k: string[]) => Object.fromEntries(k.filter((x) => a[x] != null && a[x] !== "").map((x) => [x, a[x]]));
  const day = isDay(a.day) ? a.day : s.today;
  switch (a.op) {
    case "add_task": { const t = await add("tasks", { ...pick("text", "time", "mins", "emoji"), text: a.text, day, goal_id }, undo); return `${t.emoji || "📝"} ${esc(t.text)} <i>${day === s.today ? "bugun" : nice(day)}${t.time ? ", " + t.time : ""}</i>`; }
    case "done_task": { const t = await tick1(target("t"), true, undo); return `✅ ${esc(t!.text)}`; }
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
    case "log_meal": { const slot = a.slot in SLOTS ? a.slot : "qoshimcha", m = await eat(day, slot, { name: a.name, kcal: a.kcal, protein: a.protein }, undo); return `${SLOTS[slot]?.emoji ?? "🍽"} ${esc(m.name)}: ~${m.kcal} kkal${m.protein ? `, ${m.protein} g oqsil` : ""}`; }
    case "log_weight": { await weigh(day, a.kg, undo); return `⚖️ Vazn: ${String(a.kg).replace(".", ",")} kg`; }
    case "log_ielts": { const v = pick("kind", ...SKILLS, "l_raw", "r_raw"), r = await exam(isDay(a.day) ? a.day : await examDay(v, s.today), v, undo); return `📝 IELTS, ${nice(r.day)}: ${examLine(r)}`; }
    case "set_fast": { await setDay(day, { fast: !!a.on }, undo); return a.on ? `🌙 ${nice(day)}: ro'za kuni, saharlik ${prayerTimes(day, s.config.city).Bomdod} gacha` : `${nice(day)}: ro'za rejadan olindi`; }
    case "note": { const f = a.field === "block" ? "block" : "good"; await setDay(s.today, { [f]: a.text }, undo); return `🌙 Yozib qo'ydim`; }
  }
  return null;
}
const keep = async (undo: Undo) => undo.length ? (await sql`insert into reja.undo (ops) values (${sql.json(undo)}) returning id`)[0].id as string : null;
const n1 = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");
function weightText(s: State) {
  const w = s.weight; if (!w?.last) return "";
  const gap = Math.round((w.last.kg - w.now) * 10) / 10, L = [`Hozir <b>${n1(w.last.kg)} kg</b>, bugungi reja ${n1(w.now)} kg, maqsad ${n1(w.target)} kg.`];
  if (w.rate != null) L.push(`Sur'at: haftasiga ${w.rate > 0 ? "+" : ""}${n1(w.rate)} kg.`);
  if (w.rate != null && w.rate < -1) L.push("⚠️ Haftasiga 1 kg dan tez tushyapti. Bu juda tez: kaloriyani biroz oshiring va shifokor bilan maslahatlashing.");
  else if (gap > 0.7 && s.soft?.on) L.push(esc(s.config.soft.weight));
  else if (gap > 0.7) L.push("Rejadan biroz orqada. Bir hafta vazn suv va tuzdan ham o'ynaydi, ovqatni kamaytirmang, reja bo'yicha davom eting.");
  else L.push("Reja bo'yicha ketyapsiz.");
  if (w.last.kg > w.target) L.push(`Keyingi haftaga: <b>${n1(w.next)} kg</b>. Shu sur'atda maqsadga ${nice(w.finish)} atrofida yetasiz.`);
  return L.join("\n");
}
const examLine = (x: Obj) => SKILLS.filter((k) => x[k] != null).map((k) => `${k[0].toUpperCase() + k.slice(1)} <b>${n1(x[k])}</b>${x[k[0] + "_raw"] != null ? ` (${x[k[0] + "_raw"]}/40)` : ""}`).join(", ") + (overall(x as any) != null ? `\nUmumiy: <b>${n1(overall(x as any)!)}</b>` : "");
function mealSum(s: State, d: string) { const m = (s.meals as any[]).filter((x) => x.day === d); return { k: m.reduce((a, x) => a + x.kcal, 0), p: m.reduce((a, x) => a + (x.protein ?? 0), 0), n: m.length }; }
const mealText = (s: State, d: string) => { const m = mealSum(s, d); return `Bugun ${m.k} / ${s.kcals[d] ?? s.config.kcal} kkal, oqsil ${m.p} / ${s.config.protein} g`; };
async function understand(text: string, audio?: { mime: string; data: string }) {
  const s = await state(), undo: Undo = [], lines: string[] = [];
  const ie = audio ? null : parseIelts(text);
  if (ie) { const r = await exam(await examDay(ie, s.today), ie, undo); return { text: `📝 IELTS ${r.kind === "mashq" ? "mashq" : "mock"}, ${nice(r.day)}\n${examLine(r)}`, undo: await keep(undo) }; }
  const kg = audio ? null : parseWeight(text), ml = audio ? null : parseMeal(text);
  if (kg) { await weigh(s.today, kg, undo); return { text: `⚖️ Yozib qo'ydim. +${PT.weight} ball (haftada bir marta).\n\n${weightText(await state())}`, undo: await keep(undo) }; }
  if (ml) { await eat(s.today, ml.slot, ml, undo); return { text: `${SLOTS[ml.slot].emoji} ${esc(ml.name)}: ${ml.kcal} kkal\n${mealText(await state(), s.today)}`, undo: await keep(undo) }; }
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
  return { text: lines.join("\n").trim() || "Tushunmadim, boshqacharoq yozib ko'ring.", undo: await keep(undo) };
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
const foodsOf = (s: State, slot: string, d: string) => { const l = (s.foods as any[]).filter((f) => f.slot === slot), k = l.length ? diff(d, "2026-01-01") % l.length : 0; return [...l.slice(k), ...l.slice(0, k)]; };
function itemName(s: State, i: Item) {
  if (i.k === "f") return SLOTS[i.id].name;
  const x = (i.k === "t" ? s.tasks : s.habits as any[]).find((x: any) => x.id === i.id) as any; return x?.text ?? x?.title ?? "";
}
function timeline(s: State, d: string) {
  return s.plans[d].map((i) => {
    const T = i.time ? `<b>${i.time}</b> ` : "";
    if (i.k === "f") { const m = (s.meals as any[]).find((x) => x.day === d && x.slot === i.id), f = m ?? foodsOf(s, i.id, d)[0]; return `${m ? "✅" : SLOTS[i.id].emoji} ${T}${SLOTS[i.id].name}${f ? `: ${esc(f.name)} <i>${f.kcal} kkal</i>` : ""}`; }
    if (i.k === "h") { const h = (s.habits as any[]).find((x) => x.id === i.id), n = logOf(s, h, d); return `${n >= h.target ? "✅" : h.emoji || "🔁"} ${T}${esc(h.title)}${h.target > 1 ? ` ${n}/${h.target}` : ""}`; }
    const t = (s.tasks as any[]).find((x) => x.id === i.id); return `${t.done ? "✅" : t.emoji || "▫️"} ${T}${esc(t.text)}${t.hop > 2 ? ` <i>(${t.hop} marta ko'chgan: kichraytiring yoki olib tashlang)</i>` : ""}`;
  });
}
const softNote = (x: { moved: string[]; long: string }) => [x.moved.length ? `Ro'za kunlarini ko'chirdim: ${x.moved.map(nice).join(", ")}.` : "", x.long].filter(Boolean).join("\n");
// IELTS speaking va writing Claude loyihasida mashq qilinadi (havola: config.ielts.link)
const slotNow = (s: State) => { const t = toMin(s.time), l = s.plans[s.today].filter((i) => i.k === "f" && i.time && !(s.meals as any[]).some((m) => m.day === s.today && m.slot === i.id)).map((i) => ({ id: i.id, d: Math.abs(toMin(i.time!) - t) })).sort((a, b) => a.d - b.d)[0]; return l && l.d <= 100 ? l.id : "qoshimcha"; };
const EYE = `Rasmdagi ovqatni aniqla va kaloriyasini porsiya hajmiga (likopcha, qoshiq, qo'l bilan solishtirib) qarab hisobla. Ko'rinmaydigan yog', sous va shakarni ham hisobga ol. FAQAT JSON qaytar: {"food":true|false,"name":"qisqa o'zbekcha nomi","grams":taxminiy umumiy gramm,"kcal":butun son,"low":eng kam,"high":eng ko'p,"protein":gramm,"items":"tarkibi va miqdori, qisqa","tip":"shu ovqatni sog'lomroq qilish uchun bitta amaliy maslahat, uyaltirmasdan"}. Ovqat bo'lmasa food=false.`;
function photoCard(s: State, f: Obj, id: string) {
  const at = s.plans[s.today].filter((i) => i.k === "f"), done = new Set((s.meals as any[]).filter((m) => m.day === s.today).map((m) => m.slot)), cur = at.find((i) => i.id === f.slot);
  const later = at.filter((i) => i.id !== f.slot && !done.has(i.id) && (i.time ?? "") > (cur?.time ?? s.time)).map((i) => i.id), plan = s.kcals[s.today], v = mealFit(f.kcal, f.slot, plan, mealSum(s, s.today).k, later);
  const fastDay = s.fasts[s.today] && s.time > s.prayers.Bomdod && s.time < s.prayers.Shom;
  const say = fastDay ? `🌙 Bugun ro'za kuni, iftor ${s.prayers.Shom} da. Ungacha asrab qo'ying.` : v.level === "ok" ? "✅ Bemalol yesangiz bo'ladi, rejaga mos." : v.level === "warn" ? `🟡 Mumkin, lekin bu ovqat uchun rejadan ko'proq. ${v.over ? `Qolgan ovqatlarni jami ~${v.over} kkal ga yengillashtiring.` : ""}` : `🟠 Bugungi rejadan ~${v.total - plan} kkal oshadi. Yarmini yeb, qolganini keyinga qoldirish yaxshiroq. Yeb qo'ysangiz ham xavotir olmang: ertaga odatdagi rejaga qaytasiz, och qolish shart emas.`;
  return { text: `📷 <b>${esc(f.name)}</b>${f.grams ? `, ~${f.grams} g` : ""}\n~<b>${f.kcal} kkal</b>${f.low && f.high ? ` (${f.low}–${f.high})` : ""}, oqsil ~${f.protein ?? 0} g\n<i>${esc(f.items)}</i>\n\n${say}${f.tip ? `\n💡 ${esc(f.tip)}` : ""}\n\nYesangiz, bugun ${v.total} / ${plan} kkal bo'ladi. Bu rasmdan taxmin, porsiya boshqacha bo'lsa, tuzating.`,
    kb: [[{ text: `✅ Yedim (${SLOTS[f.slot]?.name ?? "Qo'shimcha"})`, callback_data: `p:yes:${id}` }], [{ text: "➖ Kamroq", callback_data: `p:less:${id}` }, { text: "➕ Ko'proq", callback_data: `p:more:${id}` }], [{ text: "Yemadim", callback_data: `p:no:${id}` }]] };
}
async function photo(chat: number, m: Obj) {
  if (!GEMINI) return send(chat, "📷 Rasmdan kaloriya hisoblash uchun AI kaliti hali ulanmagan. Hozircha shunday yozing: <i>tushlik: osh 650 kkal</i>");
  const p = (m.photo as Obj[] | undefined)?.filter((x) => (x.file_size ?? 0) < 4e6).at(-1) ?? m.document; if ((p.file_size ?? 0) > 9e6) return send(chat, "Rasm juda katta. Oddiy rasm qilib yuboring.");
  tg("sendChatAction", { chat_id: chat, action: "typing" });
  const data = await fileOf(p.file_id), s = await state(); let o: Obj | null = null;
  try { o = parseJson(await gemini([{ inlineData: { mimeType: m.document?.mime_type ?? "image/jpeg", data } }, { text: `Izoh: ${String(m.caption ?? "yo'q").slice(0, 500)}` }], EYE)); } catch { /* */ }
  if (!o) return send(chat, "Rasmni hozir tahlil qilib bo'lmadi. Birozdan keyin qayta yuboring yoki yozing: <i>tushlik: osh 650 kkal</i>");
  const k = Math.round(+o.kcal); if (!o.food || !(k > 0 && k <= 5000)) return send(chat, "Rasmda ovqatni ko'rmadim. Yuqoridan, yorug'roq joyda qayta olib yuboring.");
  const f = { op: "photo", day: s.today, slot: slotNow(s), name: String(o.name ?? "Ovqat").slice(0, 100), kcal: Math.round(k / 10) * 10, low: Math.round(+o.low) || null, high: Math.round(+o.high) || null, protein: Math.min(500, Math.max(0, Math.round(+o.protein) || 0)), grams: Math.round(+o.grams) || null, items: String(o.items ?? "").slice(0, 300), tip: String(o.tip ?? "").slice(0, 300) };
  const [d] = await sql`insert into reja.undo (ops) values (${sql.json([f])}) returning id`, c = photoCard(s, f, d.id); return send(chat, c.text, c.kb);
}
async function fileOf(id: string) {
  const f = await tg("getFile", { file_id: id }); if (!f.ok) throw new Error("getFile");
  const by = new Uint8Array(await (await fetch(`${TG}/file/bot${TOKEN}/${f.result.file_path}`)).arrayBuffer());
  let bin = ""; for (let i = 0; i < by.length; i += 0x8000) bin += String.fromCharCode(...by.subarray(i, i + 0x8000)); return btoa(bin);
}
const claudeBtn = (s: State, text: string): Obj[][] => /^ielts (speaking|writing)/i.test(text) && s.config.ielts?.link ? [[{ text: "🎙 Claude bilan mashq", url: s.config.ielts.link }]] : [];
const scoreAsk = async (chat: number, id: string) => { const [t] = await sql`select text from reja.tasks where id = ${id}`; if (/^ielts mock/i.test(t?.text ?? "")) await send(chat, "📝 Mock uchun barakalla! Ballaringizni yozing: <i>mock listening 7 reading 6,5</i>\n40 tadan natija bo'lsa ham bo'ladi: <i>mock listening 32/40 reading 30/40</i>. Writing va speakingni tekshirtirgach qo'shasiz.", [[openBtn("📝 Ballarni kiritish", "ielts")]]); };
// Mashq dasturi bazadagi config.workouts da: navbat bilan almashadi, yengil kunlarda alohida
const workoutOf = (s: State, d: string): Obj | null => { const W = s.config.workouts; if (!W) return null; const h = (s.habits as any[]).find((h) => (h.id === W.light_id || h.id === W.id) && habitOn(h, d)); if (!h) return null; if (h.id === W.light_id) return { ...W.light, habit: h.id };
  let n = 0; for (let x = h.since; x < d; x = shift(x, 1)) if (habitOn(h, x)) n++; return { ...W.list[n % W.list.length], habit: h.id }; };
const riskOf = (s: State) => s.pts[s.today]?.r ?? 0;
function dayView(s: State, kind: "m" | "e" | "d") {
  const d = s.today, tasks = (s.tasks as any[]).filter((t) => t.day === d && !t.moved), habits = (s.habits as any[]).filter((h) => habitOn(h as Habit, d));
  const [n, all] = s.wall[d] ?? [0, 0], left = diff("2027-12-31", d) + 1;
  const L = [`<b>${kind === "m" ? "☀️ Xayrli tong!" : kind === "e" ? "🌙 Kun hisobi" : "📋 Bugun"}</b> ${WD[wday(d) - 1]}, ${nice(d)}`];
  L.push(d < "2027-01-01" ? `2027-yilga ${diff("2027-01-01", d)} kun` : `Yil oxirigacha ${left} kun`);
  if (all) L.push("", `${barOf(n, all)} ${n}/${all}${s.streak ? `  🔥 ${s.streak}` : ""}`);
  L.push(`⭐ ${s.balance} ball, ${esc(s.level.name)}${riskOf(s) ? `. ${kind === "m" ? "Bugun bajarilmasa kuyadi" : "Hali kuyish xavfida"}: <b>${riskOf(s)}</b> 🔥` : ""}`);
  if (s.fasts[d]) L.push("🌙 Bugun ro'za kuni");
  if (s.soft?.on) L.push(`🌸 ${esc(s.soft.name)}, ${s.soft.day}-kun. ${kind === "m" && s.soft.tips.length ? esc(s.soft.tips[(s.soft.day - 1) % s.soft.tips.length]) : ""}`);
  L.push("", ...timeline(s, d));
  const loose = habits.filter((h) => !h.time), ro = tasks.filter(isFastTask as any);
  if (loose.length + ro.length) L.push("", "Kun davomida:", ...ro.map((t) => `${t.done ? "✅" : "🌙"} ${esc(t.text)}`), ...loose.map((h) => { const x = logOf(s, h, d); return `${x >= h.target ? "✅" : h.emoji || "🔁"} ${esc(h.title)}${h.target > 1 ? ` ${x}/${h.target}` : ""}`; }));
  if (kind !== "m") L.push("", `🍽 ${mealText(s, d)}`);
  if (kind === "m") {
    const y = (s.days as any[]).find((x) => x.day === shift(d, -1))?.next; if (y) L.push("", `⭐ Kecha aytgan eng muhim ishingiz: ${esc(y)}`);
    const o = (s.outcomes as any[]).filter((x) => x.month === d.slice(0, 7) && !x.done); if (o.length) L.push("", "🏁 Shu oy ochiq:", ...o.slice(0, 5).map((x) => `• ${esc(x.text)}`));
    L.push("", `🕌 ${Object.entries(s.prayers).filter(([k]) => k !== "Quyosh").map(([k, v]) => `${k} ${v}`).join(" · ")}`);
  }
  if (!all) L.push("", "Bugunga reja yo'q. Uchta muhim ishni yozib yoki ovoz bilan yuboring.");
  const kb: Obj[][] = [];
  for (const t of tasks.filter((t) => !t.done).slice(0, 12)) kb.push([{ text: `☑️ ${t.text.slice(0, 40)}`, callback_data: `t:${kind}:${t.id}` }, ...(kind === "e" ? [{ text: "➡️ Ertaga", callback_data: `m:${kind}:${t.id}` }] : [])]);
  for (const h of habits.filter((h) => logOf(s, h, d) < h.target).slice(0, 10)) kb.push([{ text: `＋1 ${h.title.slice(0, 40)}`, callback_data: `h:${kind}:${h.id}` }]);
  if (kind === "e") {
    const tm = shift(d, 1);
    if (!s.fasts[tm] && !s.soft?.ranges.some(([a, b]) => tm >= a && tm <= b)) kb.push([{ text: "🌙 Ertaga ro'za tutaman", callback_data: "q:next" }]);
    if (s.fasts[d] && !(s.days as any[]).find((x) => x.day === d)?.fasted) kb.push([{ text: "🤲 Bugun ro'zani tutdim", callback_data: `q:done:${d}` }]);
    kb.push([{ text: "🌙 Kunni yakunlash", callback_data: "c:go" }]);
  }
  kb.push([openBtn()]);
  return { text: L.join("\n"), kb };
}
function weekView(s: State) {
  const mon = shift(s.today, 1 - wday(s.today)), L = ["<b>📊 Hafta hisobi</b>", ""];
  let n = 0, all = 0;
  for (let i = 0; i < 7; i++) { const w = s.wall[shift(mon, i)]; if (w) { n += w[0]; all += w[1]; } L.push(`${WD[i].slice(0, 3)} ${w ? `${barOf(w[0], w[1])} ${w[0]}/${w[1]}` : "·"}`); }
  L.push("", `Jami ${n}/${all}${all ? ` (${Math.round(n / all * 100)}%)` : ""}, 🔥 ${s.streak} kun ketma-ket`, `⭐ Shu hafta +${s.points} ball yig'ildi, ${s.burnt} ball kuydi. Jami ${s.balance}, daraja: ${esc(s.level.name)}`);
  const md = [...Array(7)].map((_, i) => mealSum(s, shift(mon, i))).filter((m) => m.n);
  if (md.length) L.push(`🍽 Ovqat yozilgan ${md.length} kunda o'rtacha ${Math.round(md.reduce((a, m) => a + m.k, 0) / md.length)} kkal (reja ${s.config.kcal})`);
  const it = (s.tasks as any[]).filter((t) => /^ielts /i.test(t.text) && !t.moved && t.day >= mon && t.day <= shift(mon, 6)), im = (s.ielts as any[]).filter((x) => x.kind !== "mashq").at(-1);
  if (it.length || im) L.push("", "<b>📝 IELTS</b>", ...(it.length ? [`Shu hafta vazifalar ${it.filter((t) => t.done).length}/${it.length}`] : []), ...(im ? [`Oxirgi mock, ${nice(im.day)}: ${examLine(im)}`] : []));
  const wt = weightText(s); if (wt) L.push("", "<b>⚖️ Vazn</b>", wt);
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
  await send(chat, `✨ Kun yakunlandi: ${n}/${all}, 🔥 ${s.streak} kun, ⭐ ${s.balance} ball.${answer && a.step === "next" ? " Ertangi ishni rejaga qo'shdim." : ""}`, [[openBtn()]]);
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
      if (k === "t") { await tick1(id, true); await scoreAsk(chat.id, id); return again("Barakalla!"); }
      if (k === "m") { await moveTask(id, shift(day, 1)); return again("Ertaga ko'chirildi"); }
      if (k === "h") { const [o] = await sql`select n from reja.habit_logs where habit_id = ${id} and day = ${day}`; await log(id, day, (o?.n ?? 0) + 1); return again("＋1"); }
      if (k === "f" && isId(id)) { // ovqat varianti
        const [f] = await sql`select * from reja.foods where id = ${id}`; if (!f) throw new Bad("Topilmadi");
        await eat(day, f.slot, f); await tg("answerCallbackQuery", { callback_query_id: q.id, text: `+${PT.meal} ball` });
        await tg("editMessageText", { chat_id: chat.id, message_id: q.message.message_id, text: `✅ ${SLOTS[f.slot].name}: <b>${esc(f.name)}</b>, ${f.kcal} kkal\n${mealText(await state(), day)}`, parse_mode: "HTML" }); return;
      }
      if (k === "p" && isId(id)) { // rasmdagi ovqat
        const [d] = await sql`select ops from reja.undo where id = ${id}`, f = d?.ops?.[0]; if (f?.op !== "photo") throw new Bad("Bu yozuv yopilgan");
        const put = (text: string, kb?: Obj[][]) => tg("editMessageText", { chat_id: chat.id, message_id: q.message.message_id, text, parse_mode: "HTML", ...(kb ? { reply_markup: { inline_keyboard: kb } } : {}) });
        if (a === "less" || a === "more") { const m = a === "less" ? 0.8 : 1.25; for (const x of ["kcal", "low", "high", "grams"]) if (f[x]) f[x] = Math.round(f[x] * m / 10) * 10; f.protein = Math.round(f.protein * m); await sql`update reja.undo set ops = ${sql.json([f])} where id = ${id}`; const c = photoCard(await state(), f, id); await tg("answerCallbackQuery", { callback_query_id: q.id, text: `~${f.kcal} kkal` }); await put(c.text, c.kb); return; }
        await sql`delete from reja.undo where id = ${id}`; await tg("answerCallbackQuery", { callback_query_id: q.id });
        if (a === "yes") { await eat(f.day, f.slot, f); await put(`✅ ${SLOTS[f.slot]?.name ?? "Qo'shimcha"}: <b>${esc(f.name)}</b>, ${f.kcal} kkal\n${mealText(await state(), f.day)}`); } else await put(`<s>${esc(f.name)}, ${f.kcal} kkal</s>\nYozilmadi.`); return;
      }
      if (k === "w") { // suv
        const c = await config(); if (!isId(c.water)) throw new Bad("Topilmadi"); const [o] = await sql`select n from reja.habit_logs where habit_id = ${c.water} and day = ${day}`, n = (o?.n ?? 0) + (a === "2" ? 2 : 1);
        await log(c.water, day, n); await tg("answerCallbackQuery", { callback_query_id: q.id, text: `💧 ${n} stakan` }); await tg("editMessageText", { chat_id: chat.id, message_id: q.message.message_id, text: `💧 Bugun ${n} stakan suv ichdingiz.` }); return;
      }
      if (k === "g" && isId(a)) { // jadvaldagi odat yoki dars
        const [h] = await sql`select title, target from reja.habits where id = ${a}`; if (h) await log(a, day, h.target);
        await tg("answerCallbackQuery", { callback_query_id: q.id, text: `+${PT.habit} ball` });
        await tg("editMessageText", { chat_id: chat.id, message_id: q.message.message_id, text: `${esc(q.message.text)}\n\n✅ Bajarildi`, parse_mode: "HTML" }); return;
      }
      if (k === "s") {
        const x = await softSet(a === "more" ? "more" : "end", day), n = softNote(x); await tg("answerCallbackQuery", { callback_query_id: q.id });
        await tg("editMessageText", { chat_id: chat.id, message_id: q.message.message_id, text: `${a === "more" ? "🌸 Tushunarli, bugun ham yengil kun." : "✅ Belgiladim, kundalik tartib tiklandi."}${n ? "\n" + esc(n) : ""}`, parse_mode: "HTML" }); return;
      }
      if (k === "q") {
        if (a === "next") { const d = shift(day, 1), c = await config(), p = prayerTimes(d, c.city); await setDay(d, { fast: true }); await tg("answerCallbackQuery", { callback_query_id: q.id, text: "Belgilandi" }); await send(chat.id, `🌙 Ertaga ro'za kuni. Saharlik <b>${toHM(toMin(p.Bomdod) - 45)}</b> da, og'iz yopish ${p.Bomdod}, iftor <b>${p.Shom}</b>. Ovqat vaqtlarini shunga mosladim.`); return; }
        if (a === "done" && isDay(id)) { await fasted(id, true); await tg("answerCallbackQuery", { callback_query_id: q.id, text: `Qabul bo'lsin. +${PT.fast} ball` }); await send(chat.id, "🤲 Ro'zangiz qabul bo'lsin. Hisobga qo'shdim."); return; }
      }
      if (k === "n") {
        const [h] = await sql`select title, target from reja.habits where id = ${isId(a) ? a : null}`, [o] = await sql`select n from reja.habit_logs where habit_id = ${isId(a) ? a : null} and day = ${day}`;
        if (h) await log(a, day, Math.min(h.target, (o?.n ?? 0) + 1));
        await tg("answerCallbackQuery", { callback_query_id: q.id, text: "Qabul bo'lsin" });
        await tg("editMessageText", { chat_id: chat.id, message_id: q.message.message_id, text: `${esc(q.message.text)}\n\n✅ Ado etildi${h ? `, bugun ${Math.min(h.target, (o?.n ?? 0) + 1)}/${h.target}` : ""}`, parse_mode: "HTML" }); return;
      }
      if (k === "r") { // vaqtli eslatma tugmalari
        let note = "✅ Bajarildi";
        if (a === "done") { await tick1(id, true); await scoreAsk(chat.id, id); }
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
  const text = (m.text ?? (m.photo || m.document ? "" : m.caption) ?? "").trim(), cmd = text.match(/^\/(\w+)/)?.[1];
  if (cmd) {
    if (cmd === "start" || cmd === "yordam") return welcome(chat.id);
    const s = await state();
    if (cmd === "bugun") { const v = dayView(s, "d"); return send(chat.id, v.text, v.kb); }
    if (cmd === "yakun") { const v = dayView(s, "e"); return send(chat.id, v.text, v.kb); }
    if (cmd === "ielts") { const l = (s.tasks as any[]).filter((t) => /^ielts /i.test(t.text) && !t.moved && !t.done && t.day >= s.today).slice(0, 6), m = (s.ielts as any[]).filter((x) => x.kind !== "mashq").at(-1);
      return send(chat.id, `<b>📝 IELTS</b>\n${m ? `Oxirgi mock, ${nice(m.day)}: ${examLine(m)}` : "Mock ballari hali yozilmagan."}\n\n${l.map((t) => `<b>${nice(t.day)}${s.plans[t.day]?.find((i) => i.id === t.id)?.time ? ", " + s.plans[t.day].find((i) => i.id === t.id)!.time : ""}</b> ${esc(t.text.slice(6))}`).join("\n")}\n\nBall yozish: <i>mock listening 7 reading 6,5 writing 6</i>\nMashq: <i>reading 31/40</i>`, [[openBtn("📈 Ball va grafik", "ielts")], ...claudeBtn(s, "IELTS Speaking")]); }
    if (cmd === "mashq") { const w = workoutOf(s, s.today); return send(chat.id, w ? `💪 <b>${esc(w.name)}</b>\n\n${w.items.map((x: Obj) => `• ${esc(x.n)}: <b>${esc(x.s)}</b>`).join("\n")}\n\n<i>${esc(w.note ?? "")}</i>` : "Bugun mashq kuni emas. Xohlasangiz, 20 daqiqa sayr qiling.", [[openBtn("📱 Sog'liq bo'limi", "soglik")]]); }
    if (cmd === "vazn") return send(chat.id, (weightText(s) || "Hali tortilmagansiz.") + "\n\nYangi raqamni shunday yozing: <i>vazn 71,4</i>", [[openBtn("📈 Grafik", "vazn")]]);
    if (cmd === "ball") return send(chat.id, `⭐ <b>${s.balance} ball</b>, daraja: ${esc(s.level.name)}${s.level.to ? ` (keyingisiga ${s.level.to - s.balance})` : ""}\nShu hafta +${s.points}, kuydi ${s.burnt}\n🔥 ${s.streak} kun ketma-ket\n\nVazifa ${PT.task}, odat ${PT.habit}, ovqatni yozish ${PT.meal}, haftalik vazn ${PT.weight}, ro'za ${PT.fast}, kunni yakunlash ${PT.closed}, har 7 kun seriya ${PT.week}. Bajarilmagan ish qiymatining yarmi yarim tunda kuyadi. Uzrli kunda hech narsa kuymaydi.`, [[openBtn("📊 Tahlil", "tahlil")]]);
    if (cmd === "ovqat") return send(chat.id, `<b>🍽 Bugungi ovqat</b>\n${mealText(s, s.today)}\n\n` + slotsOf(s.fasts[s.today]).map((x) => { const i = s.plans[s.today].find((p) => p.id === x), l = foodsOf(s, x, s.today).slice(0, 3); return `<b>${i?.time ?? ""} ${SLOTS[x].name}</b>\n` + l.map((f) => `• ${esc(f.name)}, ${f.kcal} kkal`).join("\n"); }).join("\n\n"), [[openBtn("📱 Tanlash", "kun")]]);
    if (cmd === "hafta") return send(chat.id, weekView(s), [[openBtn("📱 Loyihalar", "yil")]]);
    if (cmd === "maqsad") return send(chat.id, s.goals.length ? "<b>🎯 2027 maqsadlari</b>\n\n" + (s.goals as any[]).map((g) => `${g.status === "bajarildi" ? "✅" : "•"} ${esc(g.title)}${g.target ? ` <i>${g.current ?? 0}/${g.target} ${esc(g.unit ?? "")}</i>` : ""}`).join("\n") : "Maqsad hali yozilmagan. Yozib yoki ovoz bilan aytib bering.", [[openBtn("📱 Ochish", "yil")]]);
    return send(chat.id, "Bunday buyruq yo'q. /bugun, /ovqat, /ielts, /mashq, /vazn, /ball, /yakun, /hafta, /maqsad bor.");
  }
  const w = (await getSet("await")) as Obj | null;
  if (w && w.until < Date.now()) await sql`delete from reja.settings where key = 'await'`;
  else if (w && text) { await closeStep(chat.id, text); return; }
  if (m.photo || /^image\//.test(m.document?.mime_type ?? "")) return photo(chat.id, m);
  const v = m.voice ?? m.audio;
  if (!text && !v) return send(chat.id, "Matn, ovozli xabar yoki ovqat rasmini yuboring.");
  tg("sendChatAction", { chat_id: chat.id, action: "typing" });
  let audio;
  if (v && !text) {
    if ((v.duration ?? 0) > 600 || (v.file_size ?? 0) > 14e6) return send(chat.id, "Ovoz juda uzun. 10 daqiqadan qisqaroq qilib yuboring.");
    if (GEMINI) {
      audio = { mime: v.mime_type ?? "audio/ogg", data: await fileOf(v.file_id) };
    } else audio = { mime: "", data: "" };
  }
  const r = await understand(text.slice(0, 4000), audio);
  await send(chat.id, r.text, undoKb(r.undo));
}
const welcome = (chat: number) => send(chat, `<b>Assalomu alaykum! Bu sizning 2027 rejangiz.</b>\n\nOddiy yozing yoki ovoz bilan ayting:\n• <i>ertaga 10:30 da reels suratga olish</i>\n• <i>taksi 25 ming</i>\n• <i>vazn 71,4</i>\n• <i>tushlik: osh 650 kkal</i>\n• <i>har kuni 10 bet kitob o'qish</i>\n• <i>2027-yilda ... qilmoqchiman</i>\n\n📷 Ovqat rasmini yuborsangiz, kaloriyasini hisoblab, rejaga mosligini aytaman.\n\nTongda reja, kechqurun hisob, yakshanba loyihalar nazorati o'zi keladi.\n/bugun, /ovqat, /ielts, /mashq, /vazn, /ball, /yakun, /hafta, /maqsad`, [[openBtn()]]);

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
    if (due(s.evening, 120)) {
      await once_("e", () => { const v = dayView(s, "e"); return send(chat, v.text, v.kb); });
      if (wday(l.day) === 7) await once_("w", () => send(chat, weekView(s), [[openBtn("📁 Loyihalar", "yil")]]));
    }
    for (const x of s.tasks as unknown as Task[]) if (x.day === l.day && x.time && !x.done && !x.moved && due(toHM(Math.max(0, toMin(x.time) - 10)), 40))
      await once_(`t:${x.id}:${x.time}`, () => send(chat, `⏰ <b>${x.time}</b> ${esc(x.text)}`, [[{ text: "✅ Bajarildi", callback_data: `r:done:${x.id}` }], [{ text: "1 soatga surish", callback_data: `r:hour:${x.id}` }, { text: "Ertaga", callback_data: `r:day:${x.id}` }]]));
  }
  if (c.remind !== false) for (const i of s.plans[l.day]) {
    if (!i.time) continue;
    if (i.k === "f") {
      if (c.meals === false || (s.meals as any[]).some((x) => x.day === l.day && x.slot === i.id) || !due(i.time, 40)) continue;
      const o = foodsOf(s, i.id, l.day).slice(0, 3), kc = Math.round(s.kcals[l.day] * SLOTS[i.id].part / 10) * 10; if (!o.length) continue;
      const dn = i.id === "iftor" && !(s.days as any[]).find((x) => x.day === l.day)?.fasted;
      await once_(`f:${i.id}`, () => send(chat, `${SLOTS[i.id].emoji} <b>${SLOTS[i.id].name}</b> vaqti, ~${kc} kkal${i.id === "saharlik" ? `. Og'iz yopish ${s.prayers.Bomdod}` : ""}\n\n` + o.map((f, n) => `<b>${n + 1}.</b> ${esc(f.name)}, ${f.kcal} kkal, ${f.protein} g oqsil\n<i>${esc(f.detail)}</i>`).join("\n\n") + "\n\nBoshqa narsa yesangiz, shunday yozing: <i>" + SLOTS[i.id].name.split(" ")[0].toLowerCase() + ": osh 650 kkal</i>",
        [o.map((f, n) => ({ text: `${n + 1} ni yedim`, callback_data: `f:x:${f.id}` })), ...(dn ? [[{ text: "🤲 Ro'zani tutdim", callback_data: `q:done:${l.day}` }]] : []), [openBtn("📱 Boshqa variant", "kun")]]));
    } else if (i.k === "h") {
      const h = (s.habits as any[]).find((x) => x.id === i.id);
      if (logOf(s, h, l.day) < h.target && due(toHM(Math.max(0, toMin(i.time) - 10)), 30)) await once_(`h:${h.id}`, () => { const w = workoutOf(s, l.day); return send(chat, `${h.emoji || "⏰"} <b>${i.time}</b> ${esc(h.title)}, ${i.mins} daqiqa${w?.habit === h.id ? "\n\n" + w!.items.map((x: Obj) => `• ${esc(x.n)}: <b>${esc(x.s)}</b>`).join("\n") : ""}`, [[{ text: "✅ Bajarildi", callback_data: `g:${h.id}` }]]); });
    } else if (i.auto) {
      const x = (s.tasks as any[]).find((x) => x.id === i.id);
      if (!x.done && due(toHM(Math.max(0, toMin(i.time) - 10)), 30)) await once_(`t:${x.id}`, () => send(chat, `${x.emoji || "⏰"} <b>${i.time}</b> ${esc(x.text)}, ${i.mins} daqiqa`, [[{ text: "✅ Bajarildi", callback_data: `r:done:${x.id}` }], [{ text: "1 soatga surish", callback_data: `r:hour:${x.id}` }, { text: "Ertaga", callback_data: `r:day:${x.id}` }], ...claudeBtn(s, x.text)]));
    }
  }
  // Ikkinchi eslatma faqat belgilanmagan ish uchun keladi, 23:20 dan keyin bezovta qilmaydi
  if (c.remind !== false && t < 1400) for (const i of s.plans[l.day]) {
    if (!i.time || i.id === "saharlik") continue; const end = toMin(i.time) + i.mins;
    if (i.k === "f") { if (c.meals !== false && !(s.meals as any[]).some((x) => x.day === l.day && x.slot === i.id) && due(toHM(toMin(i.time) + 60), 30)) await once_(`f2:${i.id}`, () => send(chat, `${SLOTS[i.id].emoji} ${SLOTS[i.id].name} hali yozilmadi. Ovqatlandingizmi? Ovqatni o'tkazib yubormang.`, [[{ text: "✅ Rejadagini yedim", callback_data: `f:x:${foodsOf(s, i.id, l.day)[0]?.id}` }], [openBtn("📱 Boshqasini yozish", "kun")]])); continue; }
    if (end + 40 > 1440 || !due(toHM(end + 10), 30)) continue;
    if (i.k === "h") { const h = (s.habits as any[]).find((x) => x.id === i.id); if (logOf(s, h, l.day) < h.target) await once_(`h2:${h.id}`, () => send(chat, `${h.emoji || "⏰"} ${esc(h.title)}: hali belgilanmadi. Bajardingizmi?`, [[{ text: "✅ Ha, bajardim", callback_data: `g:${h.id}` }]])); }
    else { const x = (s.tasks as any[]).find((x) => x.id === i.id); if (!x.done) await once_(`t2:${x.id}`, () => send(chat, `${x.emoji || "⏰"} ${esc(x.text)}: hali belgilanmadi. Bajardingizmi?`, [[{ text: "✅ Ha, bajardim", callback_data: `r:done:${x.id}` }], [{ text: "1 soatga surish", callback_data: `r:hour:${x.id}` }, { text: "Ertaga", callback_data: `r:day:${x.id}` }]])); }
  }
  const wh = (s.habits as any[]).find((h) => h.id === c.water && h.active);
  if (wh && c.remind !== false) for (const [hm, n] of waterPlan(s.fasts[l.day], s.prayers.Shom)) { const x = logOf(s, wh, l.day); if (x < n && due(hm, 25)) await once_(`w:${hm}`, () => send(chat, `💧 Suv iching. Hozircha ${x} stakan, shu vaqtga ${n} ta bo'lsa yaxshi.`, [[{ text: "＋1 stakan", callback_data: "w:1" }, { text: "＋2 stakan", callback_data: "w:2" }]])); }
  if (s.soft?.ask && due(c.morning, 120)) await once_("s", () => send(chat, `🌸 ${esc(c.soft.ask)}`, [[{ text: "Ha, tugadi", callback_data: "s:end" }, { text: "Hali davom etyapti", callback_data: "s:more" }]]));
  // Haftalik tortilish: dushanba ertalab
  if (s.weight && wday(l.day) === 1 && due(c.morning, 120) && !(s.weights as any[]).some((w) => w.day === l.day))
    await once_("kg", () => send(chat, `⚖️ <b>Haftalik tortilish.</b> Nonushtadan oldin, hojatdan keyin torting.${s.weight!.last ? ` Bugungi reja: ${n1(s.weight!.now)} kg.` : ""}\n\nRaqamni shunday yozing: <i>vazn 71,4</i>`, [[openBtn("📈 Grafik", "vazn")]]));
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
  await tg("setMyCommands", { commands: [["bugun", "Bugungi soatlik reja"], ["ovqat", "Ovqat variantlari va kaloriya"], ["ielts", "IELTS vazifa va ballari"], ["mashq", "Bugungi mashqlar"], ["vazn", "Vazn nazorati"], ["ball", "Ball va daraja"], ["yakun", "Kunni yakunlash"], ["hafta", "Hafta va loyihalar hisobi"], ["maqsad", "2027 maqsadlari"], ["yordam", "Qanday ishlatish"]].map(([command, description]) => ({ command, description })) });
  await tg("setChatMenuButton", { menu_button: { type: "web_app", text: "2027", web_app: { url: `${APP}?v=${VER}` } } });
  await tg("setMyShortDescription", { short_description: "2027 maqsadlar, kunlik reja va nazorat. Shaxsiy bot." });
  await putSet("bot", me.result.username);
  return { ok: hook.ok, bot: me.result.username, ai: !!GEMINI };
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
    case "save": { if (b.id && b.t === "tasks" && "done" in (b.v ?? {})) await tick1(b.id, !!b.v.done); if (b.id) { const g = await edit(b.t, b.id, b.v); if (b.t === "goals" && "current" in b.v && g?.current != null && /^kg$/i.test(g.unit ?? "")) await weigh((await now()).day, g.current); } else { const r = await add(b.t, b.v); return { ...(await state()), id: r.id }; } break; }
    case "del": { const [r] = await del(b.t, b.id); return { ...(await state()), row: r }; }
    case "restore": await add(b.t, b.row ?? {}, undefined, b.row?.id); break;
    case "log": await log(b.id, b.day, b.n); break;
    case "soft": { const x = await softSet(b.act, need(date)(b.day)); return { ...(await state()), note: softNote(x) }; }
    case "weigh": await weigh(b.day, b.kg); break;
    case "exam": if (b.del) { if (!isId(b.id)) throw new Bad("Topilmadi"); await sql`delete from reja.ielts where id = ${b.id}`; await examGoal(); } else await exam(b.day, b.v ?? {}); break;
    case "eat": { if (b.food) { const [f] = isId(b.food) ? await sql`select * from reja.foods where id = ${b.food}` : []; if (!f) throw new Bad("Topilmadi"); await eat(b.day, f.slot, f); } else await eat(b.day, one(...Object.keys(SLOTS), "qoshimcha")(b.slot), b.v ?? {}); break; }
    case "fasted": await fasted(need(date)(b.day), !!b.on); break;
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
      for (const k of ["prayer", "remind", "meals"]) if (k in v) o[k] = !!v[k];
      if ("kcal" in v) o.kcal = need(int(1200, 5000))(v.kcal); if ("protein" in v) o.protein = need(int(20, 400))(v.protein); if ("pace" in v) o.pace = need(num(0.1, 1))(v.pace);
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
