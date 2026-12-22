// Sof hisob-kitoblar: sana, namoz vaqti, ball, oddiy matnni tushunish.
export const CITIES: Record<string, [number, number, string]> = {
  "Toshkent": [41.31, 69.28, "Asia/Tashkent"], "Samarqand": [39.65, 66.96, "Asia/Tashkent"],
  "Buxoro": [39.77, 64.42, "Asia/Tashkent"], "Andijon": [40.78, 72.34, "Asia/Tashkent"],
  "Farg'ona": [40.38, 71.78, "Asia/Tashkent"], "Namangan": [41.0, 71.67, "Asia/Tashkent"],
  "Qarshi": [38.86, 65.79, "Asia/Tashkent"], "Termiz": [37.22, 67.28, "Asia/Tashkent"],
  "Urganch": [41.55, 60.63, "Asia/Tashkent"], "Nukus": [42.46, 59.6, "Asia/Tashkent"],
  "Berlin": [52.52, 13.4, "Europe/Berlin"], "Istanbul": [41.01, 28.98, "Europe/Istanbul"],
  "London": [51.51, -0.13, "Europe/London"], "Makka": [21.42, 39.83, "Asia/Riyadh"],
};
export const MON = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"];
export const WD = ["Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba", "Yakshanba"];
export const tzOf = (city: string) => (CITIES[city] ?? CITIES.Toshkent)[2];
const utc = (d: string) => new Date(d + "T00:00:00Z");
export const shift = (d: string, n: number) => new Date(utc(d).getTime() + n * 864e5).toISOString().slice(0, 10);
export const diff = (a: string, b: string) => Math.round((utc(a).getTime() - utc(b).getTime()) / 864e5);
export const wday = (d: string) => utc(d).getUTCDay() || 7; // 1 = dushanba
export const nice = (d: string) => `${+d.slice(8)}-${MON[+d.slice(5, 7) - 1]}`;
export const isDay = (d: unknown): d is string =>
  typeof d === "string" && /^\d{4}-\d\d-\d\d$/.test(d) && !isNaN(utc(d).getTime()) && utc(d).toISOString().slice(0, 10) === d;
export function local(tz: string, at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(at).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
export const toMin = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
export const toHM = (m: number) => {
  const x = ((Math.round(m) % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
};

// Bomdod va xufton 15°, asr hanafiy. Yozda shafaq botmaydigan kengliklarda tun 1/7 ga bo'linadi.
export function prayers(day: string, city: string) {
  const [lat, lon, tz] = CITIES[city] ?? CITIES.Toshkent;
  const r = Math.PI / 180, sin = (x: number) => Math.sin(x * r), cos = (x: number) => Math.cos(x * r);
  const D = utc(day).getTime() / 864e5 + 2440587.5 - 2451545 + 0.5 - lon / 360;
  const g = 357.529 + 0.98560028 * D, q = 280.459 + 0.98564736 * D;
  const L = q + 1.915 * sin(g) + 0.02 * sin(2 * g), e = 23.439 - 0.00000036 * D;
  const dec = Math.asin(sin(e) * sin(L)) / r;
  const ra = Math.atan2(cos(e) * sin(L), cos(L)) / r / 15;
  let eqt = q / 15 - ra; eqt = ((eqt + 12) % 24 + 24) % 24 - 12;
  const noonU = new Date(utc(day).getTime() + 12 * 36e5);
  const lo = local(tz, noonU);
  const off = (toMin(lo.time) - 720 + 1440 * diff(lo.day, day)) / 60;
  const noon = 12 + off - lon / 15 - eqt;
  const arc = (alt: number) => {
    const c = (sin(alt) - sin(lat) * sin(dec)) / (cos(lat) * cos(dec));
    return Math.abs(c) > 1 ? NaN : Math.acos(c) / r / 15;
  };
  const sun = arc(-0.833), night = 24 - 2 * sun, tw = arc(-15);
  const part = isNaN(tw) || tw - sun > night / 3 ? sun + night / 7 : tw;
  const asr = arc(Math.atan(1 / (2 + Math.tan(Math.abs(lat - dec) * r))) / r);
  return { Bomdod: noon - part, Quyosh: noon - sun, Peshin: noon + 2 / 60, Asr: noon + asr + 1 / 60, Shom: noon + sun + 2 / 60, Xufton: noon + part };
}
export const prayerTimes = (day: string, city: string) =>
  Object.fromEntries(Object.entries(prayers(day, city)).map(([k, h]) => [k, toHM(h * 60)])) as Record<string, string>;

export type Task = { id: string; day: string; text: string; emoji?: string; time?: string; mins?: number; goal_id?: string; done: boolean; done_at?: string; hop: number; moved: boolean };
export type Habit = { id: string; title: string; emoji?: string; target: number; unit?: string; weekdays: number[]; active: boolean; since: string; until?: string | null; time?: string | null; mins?: number | null; fixed?: boolean; off?: [string, string][]; only?: [string, string][] };
export type Log = { habit_id: string; day: string; n: number };
export type Day = { day: string; closed: boolean; rest?: boolean; fast?: boolean | null; fasted?: boolean; light?: boolean };
export const habitOn = (h: Habit, d: string) => h.active && h.since <= d && (!h.until || d <= h.until) && h.weekdays.includes(wday(d)) && !h.off?.some(([a, b]) => d >= a && d <= b) && (!h.only || h.only.some(([a, b]) => d >= a && d <= b));
// Ro'za vazifasi: kun ovqatini o'zgartiradi, ko'chirilsa ball kuymaydi
export const isFastTask = (t: { text: string }) => /^qazo ro'za/i.test(t.text);

/* ---------- Soatma-soat kun tartibi ---------- */
// ulush: kunlik kaloriyadan qancha qismi
export const SLOTS: Record<string, { name: string; time: string; mins: number; part: number; emoji: string }> = {
  nonushta: { name: "Nonushta", time: "08:00", mins: 25, part: 0.26, emoji: "🍳" }, tushlik: { name: "Tushlik", time: "13:00", mins: 40, part: 0.32, emoji: "🍲" },
  gazak: { name: "Gazak", time: "16:30", mins: 10, part: 0.1, emoji: "🍏" }, kechki: { name: "Kechki ovqat", time: "19:00", mins: 40, part: 0.32, emoji: "🥗" },
  saharlik: { name: "Saharlik", time: "", mins: 30, part: 0.35, emoji: "🌌" }, iftor: { name: "Iftorlik", time: "", mins: 40, part: 0.42, emoji: "🌇" },
  yengil: { name: "Yengil kechki", time: "", mins: 20, part: 0.23, emoji: "🥣" },
};
export const slotsOf = (fast: boolean) => fast ? ["saharlik", "iftor", "yengil"] : ["nonushta", "tushlik", "gazak", "kechki"];
export const isFast = (d: string, days: Day[], tasks: Task[] = [], ramadan?: string[] | null, soft: [string, string][] = []) => !soft.some(([a, b]) => d >= a && d <= b) && (days.find((x) => x.day === d)?.fast ?? (tasks.some((t) => t.day === d && !t.moved && isFastTask(t)) || (!!ramadan?.[0] && d >= ramadan[0] && d <= ramadan[1])));
export type Item = { k: "t" | "h" | "f"; id: string; time: string | null; mins: number; auto?: boolean };
const round5 = (m: number) => Math.ceil(m / 5) * 5;
// Qat'iy vaqtlar joyida turadi, ovqat va odat to'qnashsa keyinroqqa suriladi, vaqtsiz vazifa birinchi bo'sh joyga tushadi.
export function layout(day: string, tasks: Task[], habits: Habit[], fast: boolean, pr: Record<string, string>, o: { work?: string; meals?: Record<string, string> } = {}): Item[] {
  const busy: [number, number][] = [], out: Item[] = [], END = 22 * 60 + 30, WORK = toMin(o.work ?? "09:30");
  const free = (from: number, mins: number, end = END) => {
    let t = round5(from);
    for (let moved = true; moved;) { moved = false; for (const [a, b] of busy) if (t < b && t + mins > a) { t = round5(b); moved = true; } }
    return t + mins <= end ? t : null;
  };
  const put = (i: Item, at: number | null) => { if (at != null) busy.push([at, at + i.mins]); out.push({ ...i, time: at == null ? null : toHM(at) }); };
  const ts = tasks.filter((t) => t.day === day && !t.moved && !isFastTask(t)), hs = habits.filter((h) => habitOn(h, day) && h.time);
  for (const h of hs) if (h.fixed) put({ k: "h", id: h.id, time: null, mins: h.mins ?? 60 }, toMin(h.time!));
  for (const t of ts) if (t.time) put({ k: "t", id: t.id, time: null, mins: t.mins ?? 60 }, toMin(t.time));
  const base: Record<string, number> = { saharlik: toMin(pr.Bomdod) - 45, iftor: toMin(pr.Shom), yengil: toMin(pr.Shom) + 150 };
  for (const s of slotsOf(fast)) put({ k: "f", id: s, time: null, mins: SLOTS[s].mins }, s === "saharlik" || s === "iftor" ? base[s] : free(base[s] ?? toMin(o.meals?.[s] ?? SLOTS[s].time), SLOTS[s].mins, 1440));
  for (const h of hs) if (!h.fixed) put({ k: "h", id: h.id, time: null, mins: h.mins ?? 30 }, free(toMin(h.time!), h.mins ?? 30, 1430));
  const mock = (t: Task) => +/^ielts mock/i.test(t.text); // to'liq mock ertalab, imtihon vaqtida
  // speaking mashg'uloti har doim bir soatda: 15:00
  for (const t of [...ts].sort((a, b) => mock(b) - mock(a))) if (!t.time) { const m = t.mins ?? 60, at = (/^ielts speaking/i.test(t.text) ? free(15 * 60, m, 18 * 60) : null) ?? free(WORK, m); put({ k: "t", id: t.id, time: null, mins: m, auto: true }, at); }
  return out.sort((a, b) => (a.time ?? "99") < (b.time ?? "99") ? -1 : 1);
}
// Suv: shu vaqtgacha nechta stakan ichilgan bo'lishi kerak. Ro'za kuni faqat iftordan keyin
export const waterPlan = (fast: boolean, shom: string): [string, number][] => fast
  ? [[toHM(toMin(shom) + 60), 3], [toHM(toMin(shom) + 150), 5], [toHM(toMin(shom) + 215), 6]]
  : [["09:30", 2], ["11:30", 3], ["14:00", 4], ["16:00", 5], ["18:00", 6], ["20:15", 7]];
// Rasmdagi ovqat kunlik rejaga sig'adimi
export function mealFit(kcal: number, slot: string, plan: number, eaten: number, later: string[]) {
  const own = plan * (SLOTS[slot]?.part ?? 0.1), rest = later.reduce((a, x) => a + plan * SLOTS[x].part, 0), over = Math.round((eaten + kcal + rest - plan) / 10) * 10;
  return { level: kcal <= own * 1.2 && over <= plan * 0.1 ? "ok" : eaten + kcal <= plan ? "warn" : "over", over: Math.max(0, over), total: eaten + kcal } as const;
}
// Kechki hisob dars ustiga tushsa, dars tugagach 15 daqiqadan keyin keladi.
export function eveningAt(day: string, evening: string, habits: Habit[]) {
  let e = toMin(evening);
  for (const h of habits) if (h.fixed && h.time && habitOn(h, day)) { const a = toMin(h.time), b = a + (h.mins ?? 60); if (e >= a && e < b + 15) e = b + 15; }
  return toHM(Math.min(e, 23 * 60 + 50));
}

/* ---------- Vazn ---------- */
export type Weight = { day: string; kg: number };
export function weightPlan(ws: Weight[], start: number, target: number, pace: number, today: string) {
  const s = [...ws].sort((a, b) => a.day < b.day ? -1 : 1), first = s[0] ?? { day: today, kg: start }, last = s.at(-1) ?? null;
  const step = first.kg > target ? -pace : pace, lim = (x: number) => step < 0 ? Math.max(target, x) : Math.min(target, x);
  const at = (d: string) => Math.round(lim(first.kg + step * diff(d, first.day) / 7) * 10) / 10;
  const prev = last ? [...s].reverse().find((w) => diff(last.day, w.day) >= 5) ?? null : null;
  return { first, last, prev, now: at(today), next: at(shift(today, 7)), finish: shift(first.day, Math.ceil(Math.abs(first.kg - target) / pace) * 7),
    rate: last && prev ? Math.round((last.kg - prev.kg) / diff(last.day, prev.day) * 70) / 10 : null };
}

// Boshlanishdan maqsadgacha bosib o'tilgan ulush; kamayadigan sonlar uchun ham to'g'ri.
export const progress = (g: { start?: number; current?: number; target?: number }) => {
  if (g.target == null || g.current == null) return null;
  const s = g.start ?? 0, d = g.target - s;
  return d === 0 ? (g.current >= g.target ? 1 : 0) : Math.max(0, Math.min(1, (g.current - s) / d));
};
export const KEEP = 0.8; // kun "ushlangan" hisoblanishi uchun ulush
export const LIGHT = 3; // og'ir kunda shuncha ish bajarilsa, qolgani kuymaydi
export const PT = { ielts: 15, task: 10, habit: 5, closed: 10, meal: 3, weight: 15, fast: 20, week: 50 };
export const LEVELS = ["Urug'", "Nihol", "Yaproq", "G'uncha", "Gul", "Atirgul", "Gulshan", "Bahor", "Quyosh", "Yulduz", "Oy", "Orzu"];
export const levelAt = (i: number) => 150 * i * (i + 1); // 0, 300, 900, 1800, 3000...
export function score(tasks: Task[], habits: Habit[], logs: Log[], days: Day[], today: string, x: { meals?: { day: string }[]; weights?: Weight[]; ielts?: { day: string; kind: string }[]; since?: string } = {}) {
  const lg = new Map(logs.map((l) => [l.habit_id + l.day, l.n])), dm = new Map(days.map((d) => [d.day, d]));
  const wall: Record<string, [number, number]> = {}, pts: Record<string, { e: number; b: number; r: number }> = {};
  const since = x.since ?? "0000";
  const hit = (d: string, ok: boolean) => { const w = wall[d] ??= [0, 0]; w[1]++; if (ok) w[0]++; };
  // e = yig'ilgan, b = kuygan, r = bugun hali kuyishi mumkin bo'lgan
  const pt = (d: string, e: number, miss = 0) => {
    if (d > today || d < since) return; const p = pts[d] ??= { e: 0, b: 0, r: 0 }; p.e += e;
    if (miss && !dm.get(d)?.rest) { if (d < today) p.b += miss; else p.r += miss; }
  };
  for (const t of tasks) {
    if (!t.moved) { hit(t.day, t.done); pt(t.day, t.done ? PT.task : 0, t.done || isFastTask(t) ? 0 : PT.task / 2); }
    else if (t.hop > 0 && !isFastTask(t)) pt(t.day, 0, t.day < today ? PT.task / 2 : 0); // birinchi ko'chirish bepul
  }
  for (const h of habits) for (let d = h.since; d <= today; d = shift(d, 1)) if (habitOn(h, d)) {
    const r = Math.min(1, (lg.get(h.id + d) ?? 0) / h.target); if (!h.only || r >= 1) hit(d, r >= 1); // faqat yengil kunlarda chiqadigan odat majburiy emas
    pt(d, Math.round(PT.habit * r), h.only ? 0 : Math.round(PT.habit * (1 - r) / 2));
  }
  for (const d of days) { if (d.closed) pt(d.day, PT.closed); if (d.fasted) pt(d.day, PT.fast); }
  for (const m of x.meals ?? []) pt(m.day, PT.meal);
  for (const i of x.ielts ?? []) if (i.kind !== "mashq") pt(i.day, PT.ielts);
  const wk = new Set<string>(); for (const w of x.weights ?? []) { const m = shift(w.day, 1 - wday(w.day)); if (!wk.has(m)) { wk.add(m); pt(w.day, PT.weight); } }
  const eased = (d: string) => !!dm.get(d)?.light && (wall[d]?.[0] ?? 0) >= Math.min(LIGHT, wall[d]?.[1] ?? LIGHT);
  for (const d of days) if (eased(d.day) && pts[d.day]) { pts[d.day].b = 0; pts[d.day].r = 0; }
  const kept = (d: string) => !!wall[d] && (eased(d) || wall[d][0] / wall[d][1] >= KEEP), rest = (d: string) => !!dm.get(d)?.rest;
  let streak = kept(today) ? 1 : 0;
  for (let d = shift(today, -1); kept(d) || rest(d); d = shift(d, -1)) if (kept(d)) streak++;
  // Har 7 kunlik uzluksiz seriya uchun qo'shimcha ball
  const all = Object.keys(wall).filter((d) => d <= today).sort(); let run = 0;
  for (let d = all[0]; d && d <= today; d = shift(d, 1)) { if (kept(d)) { if (++run % 7 === 0) pt(d, PT.week); } else if (!rest(d) && d < today) run = 0; }
  let balance = 0, earned = 0, burned = 0;
  for (const d of Object.keys(pts).sort()) { const p = pts[d]; balance = Math.max(0, balance + p.e - p.b); earned += p.e; burned += p.b; }
  let level = 0; while (level < LEVELS.length - 1 && balance >= levelAt(level + 1)) level++;
  const mon = shift(today, 1 - wday(today));
  const week = Object.entries(pts).filter(([d]) => d >= mon), points = week.reduce((s, [, p]) => s + p.e, 0), burnt = week.reduce((s, [, p]) => s + p.b, 0);
  return { wall, streak, points, burnt, pts, balance, earned, burned, level: { n: level + 1, name: LEVELS[level], from: levelAt(level), to: level < LEVELS.length - 1 ? levelAt(level + 1) : null, nextName: LEVELS[level + 1] ?? null } };
}

/* ---------- IELTS ---------- */
export const SKILLS = ["listening", "reading", "writing", "speaking"] as const;
export type Ielts = { id: string; day: string; kind: string; listening?: number; reading?: number; writing?: number; speaking?: number; l_raw?: number; r_raw?: number };
// 40 talik natijadan taxminiy ball (Academic)
const RAW: Record<string, [number, number][]> = {
  listening: [[39, 9], [37, 8.5], [35, 8], [32, 7.5], [30, 7], [26, 6.5], [23, 6], [18, 5.5], [16, 5], [13, 4.5], [10, 4]],
  reading: [[39, 9], [37, 8.5], [35, 8], [33, 7.5], [30, 7], [27, 6.5], [23, 6], [19, 5.5], [15, 5], [13, 4.5], [10, 4]],
};
export const bandOf = (skill: "listening" | "reading", raw: number) => RAW[skill].find(([n]) => raw >= n)?.[1] ?? 3.5;
export const overall = (x: Partial<Ielts>) => SKILLS.every((k) => x[k] != null) ? Math.floor(SKILLS.reduce((a, k) => a + x[k]!, 0) / 4 * 2 + 0.5) / 2 : null;
// "mock listening 7 reading 6,5" yoki "reading 31/40"
export function parseIelts(raw: string): Partial<Ielts> | null {
  const t = raw.trim().toLowerCase().replace(/,(?=\d)/g, "."), o: Record<string, unknown> = {}; let rest = t, raws = false;
  for (const m of t.matchAll(/(listening|reading|writing|speaking)\s*[:=-]?\s*(\d{1,2}(?:\.5|\.0)?)(\s*\/\s*40)?(?=$|[\s,;.])/g)) {
    const n = +m[2]; rest = rest.replace(m[0], " ");
    if (m[3]) { if (!(m[1] in RAW) || n > 40) return null; o[m[1][0] + "_raw"] = n; o[m[1]] = bandOf(m[1] as "reading", n); raws = true; } else { if (n > 9) return null; o[m[1]] = n; }
  }
  if (!Object.keys(o).length || rest.replace(/ielts|mock|mashq|ball(im)?|[\s,;.:]/g, "")) return null;
  return { ...o, kind: /mashq/.test(t) || (raws && !/mock/.test(t)) ? "mashq" : "mock" } as Partial<Ielts>;
}

// "vazn 71,4" yoki "71.4 kg": AI'siz ham aniq tushuniladi.
export function parseWeight(raw: string): number | null {
  const m = raw.trim().match(/^(vazn(?:im)?\s*[:=-]?\s*)?(\d{2,3}(?:[.,]\d{1,2})?)\s*(kg|kilo)?\.?$/i);
  if (!m || !(m[1] || m[3])) return null;
  const n = +m[2].replace(",", "."); return n >= 30 && n <= 250 ? n : null;
}
// "tushlik: osh 650" ko'rinishidagi yozuv
export function parseMeal(raw: string): { slot: string; name: string; kcal: number } | null {
  const m = raw.trim().match(/^(nonushta|tushlik|gazak|kechki(?: ovqat)?|saharlik|iftor(?:lik)?)(?:ga|da)?\s*[:,-]?\s+(.+?)\s+(\d{2,4})\s*(?:kkal|kaloriya|kal)$/i);
  if (!m || +m[3] < 10 || +m[3] > 3000) return null;
  const s = m[1].toLowerCase(); return { slot: s.startsWith("kechki") ? "kechki" : s.startsWith("iftor") ? "iftor" : s, name: m[2], kcal: +m[3] };
}

const UNIT: Record<string, number> = { ming: 1e3, k: 1e3, mln: 1e6, million: 1e6, "so'm": 1, som: 1, sum: 1 };
// AI kaliti bo'lmaganda ham ishlaydigan oddiy tushunish.
export function parseRule(raw: string, today: string): { op: "add_tx" | "add_task"; [k: string]: unknown } {
  let s = raw.trim().replace(/[ʻʼ‘’`]/g, "'").replace(/\s+/g, " ");
  const amt = /(^|\s)([+-])?(\d{1,3}(?:[ .]\d{3})+|\d+(?:[.,]\d+)?)\s*(ming|mln|million|k|so'm|som|sum)?(?=\s|$)(?:\s*(so'm|som|sum)(?=\s|$))?/i;
  const m = s.match(amt);
  if (m) {
    const grouped = /[ .]\d{3}/.test(m[3]);
    const num = +(grouped ? m[3].replace(/[ .]/g, "") : m[3].replace(",", "."));
    const u = m[4]?.toLowerCase(), year = !u && !m[2] && num >= 1900 && num < 2100;
    const edge = m.index === 0 || m.index! + m[0].length === s.length;
    const rest = s.replace(m[0], " ").replace(/\s+/g, " ").trim();
    if (edge && !year && (u || m[2] || num >= 1000) && rest.split(" ").length <= 5) {
      const income = m[2] === "+" || /\b(oylik|maosh|kirim|daromad|tushdi|oldim)\b/i.test(rest) && m[2] !== "-";
      return { op: "add_tx", kind: income ? "in" : "out", amount: num * (u ? UNIT[u] : 1), category: "", note: rest, day: today };
    }
  }
  let day = today, time: string | undefined;
  const cut = (re: RegExp) => { const x = s.match(re); if (x) s = s.replace(re, " ").replace(/\s+/g, " ").trim(); return x; };
  if (cut(/(^|\s)(ertaga|erta)(?=\s|$)/i)) day = shift(today, 1);
  else if (cut(/(^|\s)indinga(?=\s|$)/i)) day = shift(today, 2);
  else if (cut(/(^|\s)bugun(?=\s|$)/i)) day = today;
  else {
    const w = cut(/(^|\s)(dushanba|seshanba|chorshanba|payshanba|juma|shanba|yakshanba)(?:\s+kuni)?(?=\s|$)/i);
    if (w) { const n = WD.findIndex((x) => x.toLowerCase() === w[2].toLowerCase()) + 1; day = shift(today, (n - wday(today) + 7) % 7 || 7); }
  }
  const t = cut(/(^|\s)(?:soat\s+)?([01]?\d|2[0-3])[:.]([0-5]\d)(?:\s?(?:da|ga))?(?=\s|$)/i) ?? cut(/(^|\s)soat\s+([01]?\d|2[0-3])()(?:\s?(?:da|ga))?(?=\s|$)/i);
  if (t) time = t[2].padStart(2, "0") + ":" + (t[3] || "00");
  return { op: "add_task", text: s || raw.trim(), day, ...(time ? { time } : {}) };
}
