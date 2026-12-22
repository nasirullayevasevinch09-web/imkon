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
export type Habit = { id: string; title: string; emoji?: string; target: number; unit?: string; weekdays: number[]; active: boolean; since: string };
export type Log = { habit_id: string; day: string; n: number };
export const habitOn = (h: Habit, d: string) => h.active && h.since <= d && h.weekdays.includes(wday(d));

// Boshlanishdan maqsadgacha bosib o'tilgan ulush; kamayadigan sonlar uchun ham to'g'ri.
export const progress = (g: { start?: number; current?: number; target?: number }) => {
  if (g.target == null || g.current == null) return null;
  const s = g.start ?? 0, d = g.target - s;
  return d === 0 ? (g.current >= g.target ? 1 : 0) : Math.max(0, Math.min(1, (g.current - s) / d));
};
export const KEEP = 0.8; // kun "ushlangan" hisoblanishi uchun ulush
export function score(tasks: Task[], habits: Habit[], logs: Log[], days: { day: string; closed: boolean }[], today: string) {
  const lg = new Map(logs.map((l) => [l.habit_id + l.day, l.n]));
  const wall: Record<string, [number, number]> = {};
  const hit = (d: string, ok: boolean) => { const w = wall[d] ??= [0, 0]; w[1]++; if (ok) w[0]++; };
  for (const t of tasks) if (!t.moved) hit(t.day, t.done);
  for (const h of habits) for (let d = h.since; d <= today; d = shift(d, 1)) if (habitOn(h, d)) hit(d, (lg.get(h.id + d) ?? 0) >= h.target);
  const kept = (d: string) => !!wall[d] && wall[d][0] / wall[d][1] >= KEEP;
  let streak = kept(today) ? 1 : 0;
  for (let d = shift(today, -1); kept(d); d = shift(d, -1)) streak++;
  const mon = shift(today, 1 - wday(today));
  const inWeek = (d: string) => d >= mon && d <= today;
  const points = 10 * tasks.filter((t) => t.done && inWeek(t.day)).length +
    5 * habits.reduce((s, h) => s + logs.filter((l) => l.habit_id === h.id && inWeek(l.day) && l.n >= h.target).length, 0) +
    10 * days.filter((d) => d.closed && inWeek(d.day)).length;
  return { wall, streak, points };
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
