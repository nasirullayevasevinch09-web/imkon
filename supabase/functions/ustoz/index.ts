// O'quvchi boti: Telegram webhook, mini ilova API'si, eslatmalar. Bitta ustoz, u taklif qilgan o'quvchilar.
import postgres from "npm:postgres@3.4.5";
import { diff, GAP, isDay, KNOWN, lessonOn, local, MAX_REVIEW, nextBox, nice, opened, parseWords, PASS, shift, stages, streak, studyDays, toMin, WD, wday } from "./core.ts";
import content from "../../../ustoz/content.js";

const env = (k: string) => Deno.env.get(k) ?? "";
const TOKEN = env("USTOZ_BOT_TOKEN"), TG = env("USTOZ_TG_BASE") || "https://api.telegram.org";
const APP = env("USTOZ_APP_URL") || "https://nasirullayevasevinch09-web.github.io/imkon/ustoz/";
const VER = "4"; // sahifa o'zgarsa oshiriladi: Telegram eski nusxani keshdan ko'rsatmasin
const sql = postgres(env("SUPABASE_DB_URL"), {
  prepare: false, max: 2, idle_timeout: 20,
  types: {
    date: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x },
    big: { to: 20, from: [20], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
  },
});
type Obj = Record<string, any>;
class Bad extends Error {}
const WORDS = (content as any).words as Obj[], LESSONS = (content as any).lessons as Obj[], PLAN = (content as any).tasks as Obj[], PODS = (content as any).pods as Obj[];
const GENERAL = WORDS.filter((w) => !w.f).map((w) => w.en.toLowerCase());
const KEYS = WORDS.map((w) => w.en.toLowerCase());

/* ---------- Umumiy ---------- */
const enc = new TextEncoder();
const esc = (t: unknown) => String(t ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!));
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
async function hmac(key: BufferSource, msg: string) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return await crypto.subtle.sign("HMAC", k, enc.encode(msg));
}
const hookSecret = async () => hex(await hmac(enc.encode(TOKEN), "ustoz-webhook"));
const same = (a: string, b: string) => {
  if (a.length !== b.length || !a) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};
async function tg(method: string, body: Obj): Promise<Obj> {
  const r = await fetch(`${TG}/bot${TOKEN}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ ok: false }));
  if (!j.ok && !/not modified/.test(j.description ?? "")) console.error("tg", method, j.description);
  return j;
}
const getSet = async (k: string) => (await sql`select value from ustoz.settings where key = ${k}`)[0]?.value;
const putSet = (k: string, v: any) => sql`insert into ustoz.settings values (${k}, ${sql.json(v)}) on conflict (key) do update set value = excluded.value`;
const once = async (k: string) => (await sql`insert into ustoz.once (key) values (${k}) on conflict do nothing returning key`).length > 0;
const appBtn = (text: string, tab = "") => ({ text, web_app: { url: `${APP}?v=${VER}${tab ? "&tab=" + tab : ""}` } });
const send = (chat: number, text: string, kb?: Obj[][], extra: Obj = {}) =>
  tg("sendMessage", { chat_id: chat, text, parse_mode: "HTML", link_preview_options: { is_disabled: true }, ...(kb ? { reply_markup: { inline_keyboard: kb } } : {}), ...extra });
const teacher = async () => (await getSet("teacher")) as number | undefined;
const config = async () => (await getSet("config")) as Obj;
const here = (s: { tz: string }) => local(s.tz).day; // o'quvchi yashaydigan joydagi bugungi kun
const link = (chat: number, msgs: number[], s: number, t: number | null = null) => msgs.length
  ? sql`insert into ustoz.links ${sql(msgs.map((msg) => ({ chat, msg, student_id: s, task_id: t })))} on conflict (chat, msg) do update set student_id = excluded.student_id, task_id = excluded.task_id` : null;
async function copy(from: number, to: number, msgs: number[]) {
  const r = await tg("copyMessages", { chat_id: to, from_chat_id: from, message_ids: [...msgs].sort((a, b) => a - b) });
  return ((r.result ?? []) as Obj[]).map((x) => x.message_id as number);
}
const str = (x: unknown, max: number, req = true) => { const s = String(x ?? "").trim().slice(0, max); if (req && !s) throw new Bad("Matn bo'sh"); return s || null; };
const int = (x: unknown, a: number, b: number) => { const n = Math.round(Number(x)); if (!isFinite(n) || n < a || n > b) throw new Bad("Son noto'g'ri"); return n; };
const hm = (x: unknown) => { if (typeof x !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(x)) throw new Bad("Vaqt noto'g'ri"); return x; };

/* ---------- O'quvchining kuni ---------- */
type St = { id: number; name: string; chat: number | null; start: string | null; months: number; days: number[]; lesson_time: string; morning: string; evening: string; late: string; per_day: number; paused: boolean; tz: string; routine: { t: string; m: number }[]; focus: string | null; code: string | null };
const student = async (id: unknown) => (await sql`select * from ustoz.students where id = ${Number(id) || 0}`)[0] as unknown as St | undefined;
const byChat = async (chat: number) => (await sql`select * from ustoz.students where chat = ${chat}`)[0] as unknown as St | undefined;
const week = (s: St, today: string) => s.start ? Math.floor(diff(today, s.start) / 7) + 1 : 0;

async function ensurePlan(s: St, today: string) { // haftalik tayyor topshiriqlar o'z kunida o'zi qo'shiladi
  if (!s.start || today < s.start) return;
  for (const t of PLAN.filter((t) => t.w === week(s, today) && t.d === wday(today) && (!t.f || t.f === s.focus)))
    await sql`insert into ustoz.tasks ${sql({ student_id: s.id, title: t.t, body: t.b, day: today, due: shift(today, 1), key: `${t.f ? t.f + ":" : ""}${t.w}:${t.d}` })} on conflict do nothing`;
}
async function plan(s: St, today: string) {
  const [c, [dayRow], cards, own, les, tasks, test, pods] = await Promise.all([
    config(), sql`select checks from ustoz.days where student_id = ${s.id} and day = ${today}`,
    sql`select * from ustoz.cards where student_id = ${s.id}`,
    sql`select id, en, uz, ex from ustoz.words where student_id = ${s.id} order by id`,
    sql`select ref::int no, max(ok::float / greatest(total, 1)) best, count(*)::int n from ustoz.results where student_id = ${s.id} and kind = 'lesson' group by 1`,
    sql`select * from ustoz.tasks where student_id = ${s.id} order by due desc, id desc`,
    sql`select 1 from ustoz.results where student_id = ${s.id} and kind = 'test' and day > ${shift(today, -wday(today))} and day <= ${today}`,
    sql`select ref::int no, max(ok::float / greatest(total, 1)) best, bool_or(day = ${today}) today from ustoz.results where student_id = ${s.id} and kind = 'podcast' group by 1`,
  ]);
  const have = new Set(cards.map((c) => c.w)), mine = own.map((w) => w.en.toLowerCase()), order = [...mine, ...KEYS];
  // soha so'zlari har ikkita umumiy so'zdan keyin bittadan aralashadi
  const spec = s.focus ? WORDS.filter((w) => w.f === s.focus).map((w) => w.en.toLowerCase()).filter((w) => !have.has(w)) : [], gen = GENERAL.filter((w) => !have.has(w)), fresh = [...new Set(mine)].filter((w) => !have.has(w));
  while (gen.length || spec.length) fresh.push(...gen.splice(0, 2), ...spec.splice(0, 1));
  const intro = cards.filter((c) => c.first === today).length, seen = cards.filter((c) => c.last === today && c.first < today).length;
  const active = !!s.start && s.start <= today;
  const news = active ? fresh.slice(0, Math.max(0, s.per_day - intro)) : [];
  const due = cards.filter((c) => c.due <= today && order.includes(c.w)).sort((a, b) => a.due < b.due ? -1 : 1).slice(0, Math.max(0, MAX_REVIEW - seen)).map((c) => c.w);
  const open = active ? Math.min(LESSONS.length, opened(s.start!, today, studyDays(today, s.days, s.lesson_time, c.tz, s.tz))) : 0;
  const best = new Map(les.map((r) => [r.no, r.best])), cur = Array.from({ length: open }, (_, i) => i).find((i) => (best.get(i) ?? 0) < PASS);
  const doneToday = await sql`select 1 from ustoz.results where student_id = ${s.id} and kind = 'lesson' and day = ${today} and ok >= total * ${PASS}::float limit 1`;
  const heard = new Set(pods.filter((x) => x.best >= 0.6).map((x) => x.no)), pod = s.focus === "hotel" ? Array.from({ length: Math.min(open, PODS.length) }, (_, i) => i).find((i) => !heard.has(i)) : undefined;
  const todo = tasks.filter((t) => (t.status === "open" || t.status === "redo") && t.day <= today);
  const checks = (dayRow?.checks ?? []) as string[];
  const items = {
    words: { news, due, intro, seen, done: active && !news.length && !due.length },
    // bir kunda bitta dars: ortda qolgan o'quvchiga hammasi birdan tushmasin
    lesson: doneToday.length ? { no: null, done: true } : cur == null ? null : { no: cur, done: false },
    pod: pods.some((x) => x.today && x.best >= 0.6) ? { no: null, done: true } : pod == null ? null : { no: pod, done: false },
    test: wday(today) === 7 && cards.length >= 20 ? { done: test.length > 0 } : null,
    tasks: todo.map((t) => t.id),
    routine: s.routine.map((x) => ({ ...x, done: checks.includes(x.t) })),
  };
  const full = active && items.words.done && (items.lesson?.done ?? true) && (items.pod?.done ?? true) && (items.test?.done ?? true) && !todo.some((t) => t.due <= today) && items.routine.every((x) => x.done);
  return { cards, own, tasks, lessons: les, pods, open, items, full, left: fresh.length, active };
}
type Plan = Awaited<ReturnType<typeof plan>>;
async function mark(s: St, today: string) { // kun holatini yozadi, to'liq bajarilganda bir marta tabriklaydi
  const p = await plan(s, today);
  await sql`insert into ustoz.days (student_id, day, words, full_) values (${s.id}, ${today}, ${p.items.words.done}, ${p.full}) on conflict (student_id, day) do update set words = ustoz.days.words or excluded.words, full_ = ustoz.days.full_ or excluded.full_`;
  if (p.full && s.chat && await once(`full:${s.id}:${today}`)) {
    const n = await run(s.id, today), t = await teacher();
    await send(s.chat, `🎉 <b>Bugungi reja to'liq bajarildi!</b>\n${n > 1 ? `${n} kun ketma-ket. Zo'r ketyapsiz!` : "Ertaga ham shunday davom eting."}`);
    if (t) await send(t, `✅ <b>${esc(s.name)}</b> bugungi rejani to'liq bajardi${n > 1 ? `, ${n} kun ketma-ket` : ""}.`);
  }
  return p;
}
const run = async (id: number, today: string) => streak(new Set((await sql`select day from ustoz.days where student_id = ${id} and words and day > ${shift(today, -400)}`).map((d) => d.day)), today);
const lines = (s: St, p: Plan, today: string) => {
  const w = p.items.words, out: string[] = [];
  if (w.news.length || w.due.length) out.push(`🔤 So'zlar: ${[w.news.length && `${w.news.length} ta yangi`, w.due.length && `${w.due.length} ta takror`].filter(Boolean).join(", ")}`);
  if (p.items.lesson && !p.items.lesson.done) out.push(`📘 Grammatika: ${esc(LESSONS[p.items.lesson.no!].t)}`);
  if (p.items.pod && !p.items.pod.done) out.push(`🎧 Podkast: ${esc(PODS[p.items.pod.no!].t)}`);
  if (p.items.test && !p.items.test.done) out.push("🏁 Haftalik test");
  for (const t of p.tasks.filter((t) => p.items.tasks.includes(t.id)).reverse()) out.push(`${t.status === "redo" ? "🔁" : "📌"} ${esc(t.title)}${t.due < today ? " <b>(muddati o'tgan)</b>" : t.due > today ? ` <i>(${nice(t.due)}gacha)</i>` : ""}`);
  const rest = p.items.routine.filter((x) => !x.done); if (p.active && rest.length) out.push(`📒 Mustaqil ish: ${rest.reduce((a, x) => a + x.m, 0)} daqiqa`);
  return out;
};

/* ---------- Vazifalar ---------- */
async function giveTask(s: St, v: Obj, from?: { chat: number; msgs: number[] }) {
  const day = here(s);
  const [t] = await sql`insert into ustoz.tasks ${sql({ student_id: s.id, title: v.title, body: v.body ?? null, msgs: sql.json(from?.msgs ?? []) as any, day, due: v.due })} returning *`;
  if (s.chat) {
    const r = await send(s.chat, `📌 <b>Yangi vazifa</b>\n${esc(from ? t.title : t.body ? `${t.title}\n${t.body}` : t.title)}\n\nMuddat: <b>${t.due === day ? "bugun" : nice(t.due)}</b>\nJavobni shu xabarga "Reply" qilib yuboring: matn, rasm, ovoz yoki fayl.`);
    const ids = from ? await copy(from.chat, s.chat, from.msgs) : [];
    await link(s.chat, [...ids, ...(r.ok ? [r.result.message_id] : [])], s.id, t.id);
  }
  return t;
}
const gradeKb = (id: number) => [[1, 2, 3, 4, 5].map((n) => ({ text: String(n), callback_data: `g:${id}:${n}` })), [{ text: "🔁 Qayta ishlasin", callback_data: `g:${id}:r` }]];
async function submit(s: St, taskId: number, d: { chat: number; msgs: number[]; text?: string | null }) {
  const [t] = await sql`update ustoz.tasks set status = 'sent', sent_at = now() where id = ${taskId} and student_id = ${s.id} and status <> 'done' returning *`;
  if (!t) return null;
  await sql`insert into ustoz.subs ${sql({ task_id: t.id, msgs: sql.json(d.msgs) as any, text: d.text ?? null })}`;
  const T = await teacher();
  if (T) {
    const ids = await copy(d.chat, T, d.msgs);
    const r = await send(T, `📥 <b>${esc(s.name)}</b> topshirdi: ${esc(t.title)}\n\nBaho qo'ying. Izoh uchun shu xabarga "Reply" qilib yozing yoki ovoz yuboring.`, gradeKb(t.id));
    await link(T, [...ids, ...(r.ok ? [r.result.message_id] : [])], s.id, t.id);
  }
  await mark(s, here(s));
  return t;
}
async function grade(id: number, g: number | "r") {
  const [t] = g === "r" ? await sql`update ustoz.tasks set status = 'redo', score = null, done_at = null where id = ${id} and status <> 'open' returning *`
    : await sql`update ustoz.tasks set status = 'done', score = ${int(g, 1, 5)}, done_at = now() where id = ${id} returning *`;
  if (!t) throw new Bad("Vazifa topilmadi");
  const s = await student(t.student_id);
  if (s?.chat) {
    const r = await send(s.chat, g === "r" ? `🔁 <b>Qayta ishlash kerak:</b> ${esc(t.title)}\nUstoz izohini o'qing va yangi javobni shu xabarga "Reply" qilib yuboring.` : `${g >= 4 ? "🌟" : "✅"} <b>${esc(t.title)}</b>\nBaho: <b>${g}/5</b>`);
    if (r.ok) await link(s.chat, [r.result.message_id], s.id, t.id);
  }
  return t;
}
async function addWords(s: St, list: { en: string; uz: string; ex: string | null }[]) {
  let n = 0; for (const w of list.slice(0, 200)) {
    const r = await sql`insert into ustoz.words ${sql({ student_id: s.id, ...w })} on conflict (student_id, lower(en)) do update set uz = excluded.uz, ex = coalesce(excluded.ex, ustoz.words.ex) returning id`; n += r.length;
  }
  return n;
}
async function resend(s: St, taskId: number) { // topshirilgan ishni ustoz chatiga qayta chiqaradi
  const [t] = await sql`select * from ustoz.tasks where id = ${taskId} and student_id = ${s.id}`, T = await teacher();
  if (!t || !T || !s.chat) throw new Bad("Topilmadi");
  const subs = await sql`select * from ustoz.subs where task_id = ${t.id} order by id`; if (!subs.length) throw new Bad("Hali topshirilmagan");
  const ids: number[] = []; for (const x of subs) ids.push(...await copy(s.chat, T, x.msgs));
  const r = await send(T, `📥 <b>${esc(s.name)}</b>: ${esc(t.title)}`, gradeKb(t.id));
  await link(T, [...ids, ...(r.ok ? [r.result.message_id] : [])], s.id, t.id);
}

/* ---------- Telegram ---------- */
async function todayMsg(s: St, chat: number, head = "") {
  const day = here(s); await ensurePlan(s, day); const p = await plan(s, day), l = lines(s, p, day);
  return send(chat, `${head || `<b>${WD[wday(day) - 1]}, ${nice(day)}</b>`}\n\n${l.length ? l.join("\n") : "Hammasi bajarilgan 🎉"}`, [[appBtn(l.length ? "▶️ Boshlash" : "📱 Ilovani ochish")]]);
}
async function current(): Promise<St | undefined> {
  const c = await getSet("cur"); return (c && await student(c)) || (await sql`select * from ustoz.students order by id limit 1`)[0] as any;
}
const draftKb = (id: number, s: St, words: number, many: boolean) => [
  [{ text: "📌 Vazifa: bugun", callback_data: `t:${id}:0` }, { text: "Ertaga", callback_data: `t:${id}:1` }, { text: "Darsgacha", callback_data: `t:${id}:n` }],
  ...(words ? [[{ text: `🔤 ${words} ta so'z qilib qo'shish`, callback_data: `t:${id}:w` }]] : []),
  [{ text: "💬 Shunchaki xabar", callback_data: `t:${id}:m` }, { text: "Bekor", callback_data: `t:${id}:x` }],
  ...(many ? [[{ text: `👤 ${s.name} (almashtirish)`, callback_data: `t:${id}:s` }]] : []),
];
const title = (m: Obj) => (m.text ?? m.caption ?? "").trim().split("\n")[0].slice(0, 120) || (m.voice ? "Ovozli topshiriq" : m.photo ? "Rasmdagi topshiriq" : m.document ? `Fayl: ${m.document.file_name ?? "hujjat"}`.slice(0, 120) : m.video || m.video_note ? "Videodagi topshiriq" : "Topshiriq");
async function draft(m: Obj) { // albomdagi rasmlar bitta qoralamaga yig'iladi
  const [d] = await sql`insert into ustoz.drafts ${sql({ chat: m.chat.id, grp: String(m.media_group_id ?? "m" + m.message_id), msgs: sql.json([m.message_id]) as any, text: m.text ?? m.caption ?? null })}
    on conflict (chat, grp) do update set msgs = ustoz.drafts.msgs || excluded.msgs, text = coalesce(ustoz.drafts.text, excluded.text) returning *, (xmax = 0) fresh`;
  return d;
}
const react = (chat: number, id: number) => tg("setMessageReaction", { chat_id: chat, message_id: id, reaction: [{ type: "emoji", emoji: "👍" }] });
const linkOf = async (m: Obj) => m.reply_to_message ? (await sql`select * from ustoz.links where chat = ${m.chat.id} and msg = ${m.reply_to_message.message_id}`)[0] : undefined;

/* ---------- Ulanish: har bir akkountni ustoz tasdiqlaydi ---------- */
const whoIs = async (chat: number) => { // ism takrorlanishi mumkin, shuning uchun profilga havola va raqam ham ko'rsatiladi
  const c = (await tg("getChat", { chat_id: chat })).result ?? {}, n = [c.first_name, c.last_name].filter(Boolean).join(" ") || "Ismsiz";
  return `<a href="tg://user?id=${chat}">${esc(n)}</a>${c.username ? `, @${esc(c.username)}` : ", username yo'q"}\nTelegram raqami: <code>${chat}</code>`;
};
async function askJoin(j: { student_id: number; chat: number }): Promise<Obj> {
  const T = await teacher(), s = await student(j.student_id); if (!T || !s) return { ok: false };
  const id = `j:${s.id}:${j.chat}`;
  const r = await send(T, `🔐 <b>${esc(s.name)} bo'lib shu akkount ulanmoqchi:</b>\n${await whoIs(j.chat)}\n\nIsmni bosing: ${esc(s.name)} bilan yozishmangiz ochilsa, bu o'sha akkount. Boshqa yoki bo'sh suhbat ochilsa, rad eting.`,
    [[{ text: "✅ Ha, shu", callback_data: `${id}:y` }, { text: "🚫 Rad etish", callback_data: `${id}:n` }]]);
  if (r.ok) await sql`update ustoz.joins set asked = true where student_id = ${s.id} and chat = ${j.chat}`;
  return r;
}
async function onJoin(sid: number, chat: number, act: string, say: (t?: string) => Promise<Obj>, put: (t: string, kb?: Obj[][]) => Promise<Obj>) {
  const [j] = await sql`select * from ustoz.joins where student_id = ${sid} and chat = ${chat}`, s = await student(sid);
  if (!j || !s) return say("Topilmadi");
  const undo = [[{ text: "↩️ Bu akkountni uzish", callback_data: `j:${sid}:${chat}:n` }]];
  if (act === "y") {
    if (Number(s.chat) === chat) return say("Allaqachon ulangan");
    if (s.chat) return say("Boshqa akkount ulangan. Avval uni uzing");
    if (await byChat(chat)) return say("Bu akkount boshqa o'quvchiga ulangan");
    const [n] = await sql`update ustoz.students set chat = ${chat}, code = null, start = coalesce(start, (now() at time zone tz)::date) where id = ${sid} and chat is null returning *` as any;
    if (!n) return say("Boshqa akkount ulangan");
    await sql`update ustoz.joins set refused = false where student_id = ${sid} and chat = ${chat}`;
    if (!s.start && !j.keep) for (const t of ["cards", "results", "days"]) await sql`delete from ustoz.${sql(t)} where student_id = ${sid}`; // sinab ko'rilgan natijalar aralashmasin
    await say("Ulandi");
    await put(`🎓 <b>${esc(s.name)}</b> ulandi:\n${await whoIs(chat)}\n\nEndi boshqa hech kim o'quvchi bo'lib kira olmaydi.`, undo);
    return todayMsg(n, chat, `<b>Assalomu alaykum, ${esc(n.name)}!</b>\n\nBu sizning ingliz tili yo'lingiz: 0 dan B2 gacha. Har kuni shu yerda yangi so'zlar, qisqa grammatika va ustozingiz vazifalari bo'ladi.\n\nBugungi reja:`);
  }
  await sql`update ustoz.joins set refused = true where student_id = ${sid} and chat = ${chat}`;
  await sql`update ustoz.students set chat = null, code = coalesce(code, replace(gen_random_uuid()::text, '-', '')) where id = ${sid} and chat = ${chat}`;
  await say("Rad etildi");
  const f = await student(sid);
  return put(`🚫 Rad etildi:\n${await whoIs(chat)}${f?.code ? `\n\n${esc(s.name)} uchun havola:\nhttps://t.me/${await getSet("bot")}?start=${f.code}` : ""}`, f?.chat ? [] : [[{ text: "✅ Adashdim, ulansin", callback_data: `j:${sid}:${chat}:y` }]]);
}
async function onTeacher(m: Obj, chat: number) {
  const text: string = m.text ?? "";
  if (/^\/(start|yordam|help)/.test(text)) {
    const any = await current();
    return send(chat, any ? `<b>Ustoz paneli</b>\n\n• Vazifa berish: matn, rasm, ovoz yoki faylni shu yerga yuboring, muddatini tanlang.\n• So'z qo'shish: har qatorda <code>apple - olma</code>.\n• O'quvchi topshirsa, ish shu yerga keladi: baho qo'ying, izohni "Reply" qilib yozing.\n\n/holat bugungi holat\n/hafta haftalik tahlil` : "<b>Assalomu alaykum, ustoz!</b>\n\nIlovani ochib, o'quvchingizni qo'shing. Sizga uning taklif havolasi beriladi.", [[appBtn("📱 Panelni ochish")]]);
  }
  if (/^\/holat/.test(text)) return send(chat, await report("d") || "Hali o'quvchi yo'q.", [[appBtn("📊 Tahlil", "tahlil")]]);
  if (/^\/hafta/.test(text)) return send(chat, await report("w") || "Hali o'quvchi yo'q.", [[appBtn("📊 Tahlil", "tahlil")]]);
  const l = await linkOf(m);
  if (l) { // ishga izoh yoki o'quvchi xabariga javob
    const s = await student(l.student_id); if (!s?.chat) return send(chat, "O'quvchi botga ulanmagan.");
    const [t] = l.task_id ? await sql`select title from ustoz.tasks where id = ${l.task_id}` : [];
    const h = await send(s.chat, `💬 <b>Ustozdan${t ? " izoh" : ""}</b>${t ? `: ${esc(t.title)}` : ""}`), ids = await copy(chat, s.chat, [m.message_id]);
    if (!ids.length) return send(chat, "Yuborilmadi. O'quvchi botni to'xtatgan bo'lishi mumkin.");
    await link(s.chat, [...ids, ...(h.ok ? [h.result.message_id] : [])], s.id, null);
    return react(chat, m.message_id);
  }
  const s = await current(); if (!s) return send(chat, "Avval ilovada o'quvchi qo'shing.", [[appBtn("📱 Panelni ochish")]]);
  const d = await draft(m); if (!d.fresh) return;
  const n = (await sql`select count(*)::int n from ustoz.students`)[0].n;
  return send(chat, `<b>${esc(s.name)}</b>ga nima qilib yuboray?`, draftKb(d.id, s, parseWords(d.text ?? "").length, n > 1), { reply_parameters: { message_id: m.message_id } });
}
async function onStudent(m: Obj, s: St) {
  const chat = s.chat!, text: string = m.text ?? "";
  if (/^\/(start|bugun)/.test(text)) return todayMsg(s, chat);
  if (/^\/(yordam|help)/.test(text)) return send(chat, "• Har kuni ilovada so'z va grammatikani bajaring.\n• Vazifani topshirish: rasm, ovoz, matn yoki faylni shu yerga yuboring.\n• Savolingiz bo'lsa, shu yerga yozing va \"Ustozga xabar\"ni tanlang.", [[appBtn("📱 Ilovani ochish")]]);
  const l = await linkOf(m), d = await draft(m);
  if (l?.task_id && await submit(s, l.task_id, { chat, msgs: [m.message_id], text: d.text })) return react(chat, m.message_id);
  if (l && !l.task_id) return toTeacher(s, [m.message_id], m.message_id);
  if (!d.fresh) return;
  const ts = await sql`select id, title from ustoz.tasks where student_id = ${s.id} and status <> 'done' and day <= ${here(s)} order by (status = 'sent'), due, id limit 8`;
  return send(chat, ts.length ? "Bu nima?" : "Buni ustozga yuboraymi?", [...ts.map((t) => [{ text: `📌 ${t.title}`.slice(0, 60), callback_data: `s:${d.id}:${t.id}` }]), [{ text: "💬 Ustozga xabar", callback_data: `s:${d.id}:0` }]], { reply_parameters: { message_id: m.message_id } });
}
async function toTeacher(s: St, msgs: number[], reactTo?: number) {
  const T = await teacher(); if (!T) return;
  const h = await send(T, `💬 <b>${esc(s.name)}</b> yozdi. Javobni "Reply" qilib yuboring.`), ids = await copy(s.chat!, T, msgs);
  await link(T, [...ids, ...(h.ok ? [h.result.message_id] : [])], s.id, null);
  if (reactTo) await react(s.chat!, reactTo);
}
async function onUpdate(u: Obj) {
  const m = u.message, q = u.callback_query, chat = (m ?? q?.message)?.chat;
  if (!chat || chat.type !== "private") return;
  const T = await teacher();
  if (q) {
    const [k, a, b, c] = String(q.data).split(":"), say = (text = "") => tg("answerCallbackQuery", { callback_query_id: q.id, text });
    const put = (text: string, kb: Obj[][] = []) => tg("editMessageText", { chat_id: chat.id, message_id: q.message.message_id, text, parse_mode: "HTML", reply_markup: { inline_keyboard: kb } });
    if (k === "g" && chat.id === T) {
      const t = await grade(int(a, 1, 1e9), b === "r" ? "r" : int(b, 1, 5));
      await say(b === "r" ? "Qayta ishlashga qaytarildi" : `Baho: ${b}/5`);
      return put(b === "r" ? `🔁 Qayta ishlashga qaytarildi: ${esc(t.title)}\n\nNimani tuzatish kerakligini shu xabarga "Reply" qilib yozing.` : `✅ ${esc(t.title)}\nBaho: <b>${b}/5</b>. O'zgartirish uchun boshqa bahoni bosing.`, b === "r" ? [] : gradeKb(t.id));
    }
    if (k === "j" && chat.id === T) return onJoin(int(a, 1, 1e9), Number(b), c, say, put);
    if (k === "t" && chat.id === T) {
      const [d] = await sql`select * from ustoz.drafts where id = ${int(a, 1, 1e9)} and chat = ${chat.id}`; let s = await current();
      if (!d || !s) { await say("Bu xabar eskirgan"); return; }
      if (b === "s") {
        const all = await sql`select * from ustoz.students order by id`; s = all[(all.findIndex((x) => x.id === s!.id) + 1) % all.length] as any;
        await putSet("cur", s!.id); await say(); return put(`<b>${esc(s!.name)}</b>ga nima qilib yuboray?`, draftKb(d.id, s!, parseWords(d.text ?? "").length, true));
      }
      const [gone] = await sql`delete from ustoz.drafts where id = ${d.id} returning id`; if (!gone) return say();
      await say(); const warn = s.chat ? "" : "\n⚠️ O'quvchi hali botga ulanmagan, ulanganda ilovada ko'radi.";
      if (b === "x") return put("Bekor qilindi.");
      if (b === "w") { const n = await addWords(s, parseWords(d.text ?? "")); return put(`🔤 ${n} ta so'z qo'shildi. Ular navbatda birinchi chiqadi.${warn}`); }
      if (b === "m") { if (!s.chat) return put("O'quvchi hali botga ulanmagan."); const h = await send(s.chat, "💬 <b>Ustozdan</b>"), ids = await copy(chat.id, s.chat, d.msgs); await link(s.chat, [...ids, ...(h.ok ? [h.result.message_id] : [])], s.id); return put(ids.length ? `💬 ${esc(s.name)}ga yuborildi.` : "Yuborilmadi. O'quvchi botni to'xtatgan bo'lishi mumkin."); }
      const day = here(s), c = await config(); let due = b === "0" ? day : shift(day, 1);
      if (b === "n") for (let i = 1; i <= 7; i++) if (lessonOn(shift(day, i), s.days, s.lesson_time, c.tz, s.tz)) { due = shift(day, i); break; }
      const src = q.message.reply_to_message ?? {}, t = await giveTask(s, { title: title({ ...src, text: d.text ?? undefined, caption: undefined }), body: d.text, due }, { chat: chat.id, msgs: d.msgs });
      return put(`📌 Vazifa berildi: ${esc(t.title)}\nMuddat: <b>${due === day ? "bugun" : nice(due)}</b>${warn}`);
    }
    if (k === "s") {
      const s = await byChat(chat.id); if (!s) return say();
      const [d] = await sql`delete from ustoz.drafts where id = ${int(a, 1, 1e9)} and chat = ${chat.id} returning *`; await say(d ? "" : "Allaqachon yuborilgan");
      if (!d) return;
      if (b === "0") { await toTeacher(s, d.msgs); return put("💬 Ustozga yuborildi."); }
      const t = await submit(s, int(b, 1, 1e9), { chat: chat.id, msgs: d.msgs, text: d.text });
      return put(t ? `📥 Topshirildi: <b>${esc(t.title)}</b>\nUstoz tekshirgach, baho shu yerga keladi.` : "Bu vazifa allaqachon baholangan.");
    }
    return say();
  }
  const code = String(m.text ?? "").match(/^\/start (\w{20,64})$/)?.[1];
  if (code && !T && same(code, String(await getSet("pair")))) { await putSet("teacher", chat.id); return onTeacher({ ...m, text: "/start" }, chat.id); }
  if (chat.id === T) return onTeacher(m, chat.id);
  let s = await byChat(chat.id);
  if (!s && code) { // havolaning o'zi yetmaydi: akkountni ustoz tasdiqlaydi, havola tasdiqqacha ochiq turadi
    const [x] = await sql`select id from ustoz.students where code = ${code} and chat is null`;
    if (x) {
      await sql`insert into ustoz.joins (student_id, chat) values (${x.id}, ${chat.id}) on conflict do nothing`;
      const [j] = await sql`select * from ustoz.joins where student_id = ${x.id} and chat = ${chat.id}`;
      if (!j.refused) { if (!j.asked) await askJoin(j as any); return send(chat.id, "So'rovingiz ustozga yuborildi. Ustoz tasdiqlashi bilan shu yerga xabar keladi."); }
    }
  }
  if (!s) return send(chat.id, "Bu shaxsiy o'quv boti. Kirish uchun ustozingiz bergan havolani oching.");
  return onStudent(m, s);
}

/* ---------- Hisobot va eslatmalar ---------- */
const all = async () => await sql`select * from ustoz.students where chat is not null and not paused and start is not null order by id` as unknown as St[];
async function daily(s: St, day: string) {
  const over = day < here(s), p = await plan(s, day), l = lines(s, p, day), wait = p.tasks.filter((t) => t.status === "sent").length;
  const [r] = await sql`select coalesce(sum(secs), 0)::int secs, coalesce(sum(ok), 0)::int ok, coalesce(sum(total), 0)::int total from ustoz.results where student_id = ${s.id} and day = ${day}`;
  const [last] = await sql`select max(day) d from ustoz.results where student_id = ${s.id} and day <= ${day}`, [d] = await sql`select full_ from ustoz.days where student_id = ${s.id} and day = ${day}`;
  const idle = last.d ? diff(day, last.d) : diff(day, s.start!) + 1, full = d?.full_ ?? p.full;
  return [`${full ? "✅" : r.total ? "🟡" : "🔴"} <b>${esc(s.name)}, ${nice(day)}</b>${full ? ": hammasi bajarildi" : ""}`,
    r.total ? `Ilovada ${Math.max(1, Math.round(r.secs / 60))} daqiqa, ${Math.round(r.ok / r.total * 100)}% to'g'ri` : idle > 1 ? `<b>${idle} kundan beri dars qilmayapti</b>` : over ? "Bu kuni dars qilmadi" : "Bugun hali kirmadi",
    ...(!full && l.length ? [over ? "Bajarilmagani:" : "Qolgani:", ...l] : []), ...(wait ? [`📥 Tekshirishingizni kutyapti: ${wait} ta`] : []),
    ...(p.left < s.per_day * 4 ? [`⚠️ Yangi so'zlar tugayapti: ${p.left} ta qoldi`] : [])].join("\n");
}
async function weekly(s: St, day: string) {
  const from = shift(day, -6);
  const [r] = await sql`select coalesce(sum(secs), 0)::int secs, coalesce(sum(ok), 0)::int ok, coalesce(sum(total), 0)::int total from ustoz.results where student_id = ${s.id} and day between ${from} and ${day}`;
  const [d] = await sql`select count(*) filter (where words)::int w, count(*) filter (where full_)::int f from ustoz.days where student_id = ${s.id} and day between ${from} and ${day}`;
  const [c] = await sql`select count(*) filter (where first >= ${from})::int n, count(*) filter (where box >= ${KNOWN})::int k from ustoz.cards where student_id = ${s.id}`;
  const hard = await sql`select w from ustoz.cards where student_id = ${s.id} and bad > 1 and bad >= ok order by bad desc limit 5`;
  const [t] = await sql`select count(*) filter (where status = 'done')::int done, count(*)::int n, round(avg(score), 1)::text avg from ustoz.tasks where student_id = ${s.id} and day between ${from} and ${day}`;
  const [x] = await sql`select ok, total from ustoz.results where student_id = ${s.id} and kind = 'test' and day between ${from} and ${day} order by id desc limit 1`;
  return [`📊 <b>${esc(s.name)}, ${week(s, day)}-hafta</b>`, `To'liq kunlar: ${d.f}/7, so'z qilgan kunlar: ${d.w}/7`, `Vaqt: ${Math.floor(r.secs / 3600)} soat ${Math.round(r.secs % 3600 / 60)} daqiqa`,
      `Yangi so'z: ${c.n}, jami yodlangan: ${c.k}`, r.total ? `To'g'ri javob: ${Math.round(r.ok / r.total * 100)}%` : "", `Vazifalar: ${t.done}/${t.n}${t.avg ? `, o'rtacha baho ${t.avg}` : ""}`,
      x ? `Haftalik test: ${x.ok}/${x.total}` : "Haftalik test topshirilmagan", hard.length ? `Qiyin so'zlar: ${hard.map((h) => esc(h.w)).join(", ")}` : ""].filter(Boolean).join("\n");
}
const report = async (k: "d" | "w") => (await Promise.all((await all()).map((s) => k === "d" ? daily(s, here(s)) : weekly(s, here(s))))).join("\n\n");
async function tick(at = new Date()) {
  const c = await config(), T = await teacher(), tt = local(c.tz, at).time, did: string[] = [];
  const one = async (k: string, f: () => Promise<Obj>) => {
    if (!(await once(k))) return;
    const r = await f().catch((e) => { console.error("tick", k, e); return { ok: false } as Obj; }); if (r?.ok) did.push(k); else await sql`delete from ustoz.once where key = ${k}`;
  };
  for (const j of await sql`select * from ustoz.joins where not asked and not refused`) await one(`j:${j.student_id}:${j.chat}`, () => askJoin(j as any));
  for (const s of await all()) {
    const { day, time } = local(s.tz, at), t = toMin(time), chat = s.chat!, key = (k: string) => `${k}:${s.id}:${day}`;
    const due = (h: string, span = 120) => t >= toMin(h) && t < toMin(h) + span;
    if (day < s.start!) continue;
    await ensurePlan(s, day);
    const lesson = lessonOn(day, s.days, s.lesson_time, c.tz, s.tz);
    if (due(s.morning)) await one(key("m"), () => todayMsg(s, chat, `☀️ <b>Good morning, ${esc(s.name)}!</b>${lesson ? `\nBugun soat <b>${lesson}</b> da darsimiz bor.` : ""}\n\nBugungi reja:`));
    if (lesson && toMin(lesson) - toMin(s.morning) > 60 && t >= toMin(lesson) - 30 && t < toMin(lesson)) await one(key("l"), () => send(chat, `⏰ Dars soat <b>${lesson}</b> da boshlanadi. Daftar va kitobni tayyorlang.`));
    if (due(s.evening) || due(s.late, 90)) {
      const p = await plan(s, day), rest = lines(s, p, day), n = await run(s.id, day);
      if (due(s.evening) && !p.full && rest.length) await one(key("e"), () => send(chat, `📚 <b>Bugun shular qoldi:</b>\n\n${rest.join("\n")}`, [[appBtn("▶️ Davom etish")]]));
      if (due(s.late, 90) && !p.items.words.done) await one(key("x"), () => send(chat, `${n ? `🔥 <b>${n} kunlik ketma-ketlik uzilib qolmasin!</b>` : "🌙 <b>Kun tugashidan oldin 10 daqiqa ajrating.</b>"}\nHech bo'lmasa bugungi so'zlarni bajaring.`, [[appBtn("🔤 So'zlarni boshlash")]]));
    }
    // O'quvchining kuni tugagach, ustoz soati bilan 8:00–22:00 orasida hisobot
    const y = shift(day, -1);
    if (T && c.on && y >= s.start! && tt >= "08:00" && tt < "22:00") {
      await one(`d:${s.id}:${y}`, async () => send(T, await daily(s, y), [[appBtn("📊 Tahlil", "tahlil")]]));
      if (wday(y) === 7) await one(`w:${s.id}:${y}`, async () => send(T, await weekly(s, y), [[appBtn("📊 Tahlil", "tahlil")]]));
    }
  }
  await sql`delete from ustoz.once where at < now() - interval '4 days'`; await sql`delete from ustoz.drafts where at < now() - interval '3 days'`; await sql`delete from ustoz.links where at < now() - interval '120 days'`;
  return did.join(",") || "hech narsa";
}
async function setup() {
  const me = await tg("getMe", {}); if (!me.ok) return { ok: false, step: "getMe", error: me.description };
  const url = `${env("SUPABASE_URL")}/functions/v1/ustoz`, info = await tg("getWebhookInfo", {});
  if (info.result?.url && info.result.url !== url) return { ok: false, step: "webhook", error: "Bu token boshqa botga ulangan", bot: me.result.username }; // boshqa ishlayotgan botni tortib olmaymiz
  const hook = await tg("setWebhook", { url, secret_token: await hookSecret(), allowed_updates: ["message", "callback_query"], max_connections: 5 });
  await tg("setMyCommands", { commands: [["bugun", "Bugungi reja"], ["yordam", "Qanday ishlatish"]].map(([command, description]) => ({ command, description })) });
  await tg("setChatMenuButton", { menu_button: { type: "web_app", text: "Dars", web_app: { url: `${APP}?v=${VER}` } } });
  await putSet("bot", me.result.username);
  return { ok: hook.ok, bot: me.result.username };
}

/* ---------- Mini ilova API ---------- */
async function who(init: string): Promise<{ id: number } | string> {
  const p = new URLSearchParams(init), hash = p.get("hash") ?? ""; p.delete("hash");
  const chk = [...p].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  if (!TOKEN || !same(hex(await hmac(await hmac(enc.encode("WebAppData"), TOKEN), chk)), hash)) return "Ilovani Telegramdagi bot orqali oching";
  if (!(Date.now() / 1000 - Number(p.get("auth_date")) < 86400)) return "Ilova uzoq ochiq turgan. Yopib, qayta oching";
  try { return { id: Number(JSON.parse(p.get("user") ?? "{}").id) }; } catch { return "Ilovani Telegramdagi bot orqali oching"; }
}
async function view(s: St | undefined, isT: boolean) {
  const c = await config();
  const base = isT ? { config: c, bot: await getSet("bot"), students: await sql`select id, name, code, chat is not null joined from ustoz.students order by id` } : {};
  if (!s) return { role: isT ? "t" : "s", ...base, s: null };
  const day = here(s);
  await ensurePlan(s, day);
  const p = await plan(s, day), from = shift(day, -120);
  const [days, res, sub] = await Promise.all([
    sql`select day, words, full_ from ustoz.days where student_id = ${s.id} and day >= ${from}`,
    sql`select day, kind, ref, ok, total, secs, wrong from ustoz.results where student_id = ${s.id} and day >= ${from} order by id`,
    sql`select task_id, text, at from ustoz.subs where task_id in (select id from ustoz.tasks where student_id = ${s.id}) order by id`,
  ]);
  const [pts] = await sql`select (select coalesce(sum(ok), 0) from ustoz.results where student_id = ${s.id})::int + (select coalesce(sum(20 + 10 * coalesce(score, 0)), 0) from ustoz.tasks where student_id = ${s.id} and status = 'done')::int n`;
  const { chat, code, ...pub } = s, week7 = Array.from({ length: 7 }, (_, i) => shift(day, i)).map((d) => ({ d, t: lessonOn(d, s.days, s.lesson_time, c.tz, s.tz) })).filter((x) => x.t);
  return { role: isT ? "t" : "s", today: day, ...base, next: week7[0] ?? null, s: { ...pub, joined: !!chat, ...(isT ? { code } : {}) }, week: week(s, day), stages: s.start ? stages(s.start, s.months) : [], streak: await run(s.id, day), points: pts.n,
    ...p, tasks: p.tasks.map(({ msgs, key, ...t }) => t), days, res, subs: sub, planned: PLAN.filter((t) => t.w >= week(s, day)).length };
}
async function record(s: St, b: Obj) {
  const day = here(s), secs = int(b.secs ?? 0, 0, 7200);
  if (typeof b.sid !== "string" || b.sid.length > 60) throw new Bad("Natija noto'g'ri");
  if (!(await once(`r:${s.id}:${b.sid}`))) return; // tarmoq uzilib qayta yuborilsa, ikki marta hisoblanmaydi
  if (b.op === "words") {
    const own = await sql`select lower(en) w from ustoz.words where student_id = ${s.id}`, ok = new Set([...KEYS, ...own.map((x) => x.w)]);
    const list = new Map<string, boolean>(); for (const r of (Array.isArray(b.res) ? b.res : []).slice(0, 100)) if (ok.has(r?.w)) list.set(r.w, !!r.ok);
    if (!list.size) throw new Bad("Natija bo'sh");
    for (const [w, good] of list) {
      const [c] = await sql`select * from ustoz.cards where student_id = ${s.id} and w = ${w}`;
      if (!c) await sql`insert into ustoz.cards ${sql({ student_id: s.id, w, box: 1, due: shift(day, 1), ok: +good, bad: +!good, first: day, last: day })} on conflict do nothing`;
      else { // muddati kelmagan so'zni mashq qilish qutini oshirmaydi, faqat xato bo'lsa tushiradi
        const move = c.due <= day || !good, box = move ? nextBox(c.box, good) : c.box;
        await sql`update ustoz.cards set box = ${box}, due = ${move ? shift(day, GAP[box]) : c.due}, ok = ok + ${+good}, bad = bad + ${+!good}, last = ${c.due <= day ? day : c.last} where student_id = ${s.id} and w = ${w}`;
      }
    }
    const good = [...list.values()].filter(Boolean).length;
    await sql`insert into ustoz.results ${sql({ student_id: s.id, day, kind: "words", ref: null, ok: good, total: list.size, secs, wrong: sql.json([...list].filter(([, g]) => !g).map(([w]) => w)) as any })}`;
  } else {
    const total = int(b.total, 1, 100), ok = int(b.ok, 0, total);
    let ref: string | null = null;
    if (b.op === "lesson") { const no = int(b.no, 0, LESSONS.length - 1); if (no >= opened(s.start ?? day, day, studyDays(day, s.days, s.lesson_time, (await config()).tz, s.tz))) throw new Bad("Bu dars hali ochilmagan"); ref = String(no); }
    if (b.op === "podcast") { const no = int(b.no, 0, PODS.length - 1); if (no >= opened(s.start ?? day, day, studyDays(day, s.days, s.lesson_time, (await config()).tz, s.tz))) throw new Bad("Bu podkast hali ochilmagan"); ref = String(no); }
    await sql`insert into ustoz.results ${sql({ student_id: s.id, day, kind: b.op, ref, ok, total, secs, wrong: sql.json((Array.isArray(b.wrong) ? b.wrong : []).slice(0, 50).map((x: unknown) => String(x).slice(0, 120))) as any })}`;
  }
  await mark(s, day);
}
const zone = (z: string) => { try { new Intl.DateTimeFormat("en", { timeZone: z }); return true; } catch { return false; } };
async function api(uid: number, b: Obj): Promise<Obj> {
  const isT = uid === await teacher();
  if (!isT) { // o'quvchi faqat o'z yozuvlarini ko'radi va natija yuboradi
    const s = await byChat(uid); if (!s) throw new Bad("Avval ustozingiz bergan havola orqali botni oching");
    if (typeof b.tz === "string" && b.tz !== s.tz && b.tz.length < 50 && zone(b.tz)) { await sql`update ustoz.students set tz = ${b.tz} where id = ${s.id}`; s.tz = b.tz; } // telefon qaysi mintaqada bo'lsa, eslatmalar shunga moslashadi
    if (["words", "lesson", "test", "match", "podcast"].includes(b.op)) await record(s, b);
    else if (b.op === "check") {
      const day = here(s), t = str(b.t, 120)!; if (!s.routine.some((x) => x.t === t)) throw new Bad("Topilmadi");
      await sql`insert into ustoz.days (student_id, day, checks) values (${s.id}, ${day}, ${sql.json(b.on ? [t] : [])}) on conflict (student_id, day) do update set checks = (ustoz.days.checks - ${t}::text) || excluded.checks`;
      await mark(s, day);
    } else if (b.op === "ask") {
      const [t] = await sql`select * from ustoz.tasks where id = ${int(b.id, 1, 1e9)} and student_id = ${s.id} and status <> 'done'`; if (!t) throw new Bad("Vazifa topilmadi");
      const r = await send(s.chat!, `📤 <b>${esc(t.title)}</b>\n\nJavobni shu xabarga yuboring: ovoz, rasm, matn yoki fayl.`, undefined, { reply_markup: { force_reply: true, input_field_placeholder: "Javobingiz" } });
      if (!r.ok) throw new Bad("Bot xabar yubora olmadi. Botni oching va qayta urinib ko'ring"); await link(s.chat!, [r.result.message_id], s.id, t.id);
      if (t.msgs.length) { const T = await teacher(); if (T) await link(s.chat!, await copy(T, s.chat!, t.msgs), s.id, t.id); }
      return { ok: true };
    } else if (b.op !== "state") throw new Bad("Ruxsat yo'q");
    return view(s, false);
  }
  let s = b.sid_ ? await student(b.sid_) : await current();
  if (b.op === "addStudent") { const [n] = await sql`insert into ustoz.students ${sql({ name: str(b.name, 60) })} returning *`; s = n as any; }
  else if (b.op === "config") { const c = await config(); if (!zone(String(b.tz))) throw new Bad("Vaqt mintaqasi noto'g'ri"); await putSet("config", { ...c, tz: b.tz, on: !!b.on }); }
  else if (b.op !== "state") {
    if (!s) throw new Bad("O'quvchi topilmadi");
    switch (b.op) {
      case "editStudent": {
        const v = b.v ?? {}, o: Obj = {};
        if ("name" in v) o.name = str(v.name, 60);
        for (const k of ["lesson_time", "morning", "evening", "late"]) if (k in v) o[k] = hm(v[k]);
        if ("per_day" in v) o.per_day = int(v.per_day, 3, 40);
        if ("months" in v) o.months = int(v.months, 3, 12);
        if ("days" in v) { o.days = [...new Set((v.days as unknown[]).map(Number))].filter((n) => n >= 1 && n <= 7).sort(); if (!o.days.length) throw new Bad("Kamida bitta dars kunini tanlang"); }
        if (v.start) { if (!isDay(v.start)) throw new Bad("Sana noto'g'ri"); o.start = v.start; }
        if ("focus" in v) o.focus = v.focus === "hotel" ? "hotel" : null;
        if ("tz" in v) { if (!zone(String(v.tz))) throw new Bad("Vaqt mintaqasi noto'g'ri"); o.tz = v.tz; }
        if ("routine" in v) o.routine = sql.json(String(v.routine).split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 10).map((l) => { const m = l.match(/^(\d{1,3})\s+(.+)$/); if (!m) throw new Bad("Har qatorda daqiqa va ish: 30 Tinglash"); return { t: m[2].slice(0, 120), m: int(m[1], 1, 300) }; }));
        if ("paused" in v) o.paused = !!v.paused;
        if (Object.keys(o).length) await sql`update ustoz.students set ${sql(o)} where id = ${s.id}`; s = await student(s.id); break;
      }
      case "task": { const due = isDay(b.due) ? b.due : null; if (!due || due < here(s)) throw new Bad("Muddat noto'g'ri"); await giveTask(s, { title: str(b.title, 120), body: str(b.body, 3000, false), due }); break; }
      case "delTask": await sql`delete from ustoz.tasks where id = ${int(b.id, 1, 1e9)} and student_id = ${s.id} and status in ('open', 'redo')`; break;
      case "grade": { const [t] = await sql`select id from ustoz.tasks where id = ${int(b.id, 1, 1e9)} and student_id = ${s.id} and status <> 'open'`; if (!t) throw new Bad("Hali topshirilmagan"); await grade(t.id, b.score === "r" ? "r" : int(b.score, 1, 5)); break; }
      case "show": await resend(s, int(b.id, 1, 1e9)); return { ok: true };
      case "addWords": { const l = parseWords(String(b.text ?? "").slice(0, 20000)); if (!l.length) throw new Bad("Har qatorda \"apple - olma\" ko'rinishida yozing"); await addWords(s, l); break; }
      case "delWord": await sql`delete from ustoz.words where id = ${int(b.id, 1, 1e9)} and student_id = ${s.id}`; break;
      default: throw new Bad("Noma'lum amal");
    }
  }
  if (s && s.id !== await getSet("cur")) await putSet("cur", s.id);
  return view(s, true);
}
const CORS = { "Access-Control-Allow-Origin": new URL(APP).origin, "Access-Control-Allow-Headers": "content-type, x-init-data", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "content-type": "application/json" } });

Deno.serve(async (req) => {
  const path = new URL(req.url).pathname.replace(/\/+$/, "").split("/").pop();
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return new Response("ok");
  try {
    if (path === "api") {
      const w = await who(req.headers.get("x-init-data") ?? ""); if (typeof w === "string") return json({ error: w }, 401);
      try { return json(await api(w.id, await req.json())); } catch (e) { if (e instanceof Bad) return json({ error: e.message }, 400); throw e; }
    }
    if (path === "tick" || path === "setup") {
      if (!same(req.headers.get("x-cron-key") ?? "", String(await getSet("cron_key")))) return json({ error: "forbidden" }, 403);
      if (!TOKEN) return json({ error: "USTOZ_BOT_TOKEN yo'q" }, 503);
      return json(path === "setup" ? await setup() : { did: await tick(env("USTOZ_TEST") && req.headers.get("x-at") ? new Date(req.headers.get("x-at")!) : undefined) });
    }
    if (!TOKEN || !same(req.headers.get("x-telegram-bot-api-secret-token") ?? "", await hookSecret())) return json({ error: "forbidden" }, 403);
    const u = await req.json();
    if (!(await once(`u:${u.update_id}`))) return json({ ok: true });
    try { await onUpdate(u); } catch (e) {
      console.error("update", e); const chat = (u.message ?? u.callback_query?.message)?.chat?.id;
      if (chat) await send(chat, e instanceof Bad ? esc(e.message) : "Xatolik bo'ldi. Qayta yuborib ko'ring.");
    }
    return json({ ok: true });
  } catch (e) { console.error(e); return json({ error: "Serverda xatolik. Birozdan keyin urinib ko'ring" }, 500); }
});
