// Sof hisob-kitoblar: sana, takrorlash oralig'i, reja bosqichi.
export const MON = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"];
export const WD = ["Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba", "Yakshanba"];
const utc = (d: string) => new Date(d + "T00:00:00Z");
export const shift = (d: string, n: number) => new Date(utc(d).getTime() + n * 864e5).toISOString().slice(0, 10);
export const diff = (a: string, b: string) => Math.round((utc(a).getTime() - utc(b).getTime()) / 864e5);
export const wday = (d: string) => utc(d).getUTCDay() || 7;
export const nice = (d: string) => `${+d.slice(8)}-${MON[+d.slice(5, 7) - 1]}`;
export const isDay = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d\d-\d\d$/.test(d) && !isNaN(utc(d).getTime()) && utc(d).toISOString().slice(0, 10) === d;
export const toMin = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
export function local(tz: string, at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
// Quti -> necha kundan keyin qayta so'raladi. 3-qutidan boshlab so'z "yodlangan".
export const GAP = [0, 1, 3, 7, 14, 30, 60];
export const KNOWN = 3, MAX_REVIEW = 40, PASS = 0.7;
export const nextBox = (box: number, ok: boolean) => ok ? Math.min(6, box + 1) : 1;
// Boshlangandan beri nechta dars kuni o'tdi: shuncha grammatika darsi ochiq
export function opened(start: string, today: string, days: number[]) {
  const n = diff(today, start); if (n < 0) return 0;
  let c = 0; for (let i = 0; i <= n; i++) if (days.includes(wday(shift(start, i)))) c++;
  return Math.max(1, c);
}
// Cambridge o'quv soatlari ulushiga yaqin taqsimot: A1 5, A2 5, B1 8, B2 8 hafta (26 haftada)
export function stages(start: string, months: number) {
  const weeks = Math.round(months * 26 / 6), cut = [0, 5 / 26, 10 / 26, 18 / 26, 1].map((x) => Math.round(x * weeks));
  return ["A1", "A2", "B1", "B2"].map((name, i) => ({ name, from: shift(start, cut[i] * 7), to: shift(start, cut[i + 1] * 7 - 1), weeks: cut[i + 1] - cut[i] }));
}
export function streak(done: Set<string>, today: string) {
  let n = done.has(today) ? 1 : 0; for (let d = shift(today, -1); done.has(d); d = shift(d, -1)) n++; return n;
}
// Dars vaqti ustoz soatida beriladi; o'quvchi soatida qaysi kun va soat ekanini topadi (yozgi vaqt ham hisobga olinadi)
export function instant(tz: string, day: string, hm: string) {
  let t = utc(day).getTime() + toMin(hm) * 6e4;
  for (let i = 0; i < 2; i++) { const l = local(tz, new Date(t)); t += (toMin(hm) - toMin(l.time) + 1440 * diff(day, l.day)) * 6e4; }
  return new Date(t);
}
export function lessonOn(day: string, days: number[], hm: string, from: string, to: string) {
  for (const i of [-1, 0, 1]) { const d = shift(day, i); if (days.includes(wday(d))) { const l = local(to, instant(from, d, hm)); if (l.day === day) return l.time; } }
  return null;
}
// Kechqurungi (17:00 dan keyingi) darsning mashqi ertasi kuni ochiladi
export function studyDays(day: string, days: number[], hm: string, from: string, to: string) {
  const out = new Set<number>();
  for (let i = 0; i < 7; i++) { const d = shift(day, i), t = lessonOn(d, days, hm, from, to); if (t) out.add(wday(t >= "17:00" ? shift(d, 1) : d)); }
  return [...out].sort();
}
// "apple - olma" ko'rinishidagi qatorlar; hech bo'lmasa bitta to'g'ri qator bo'lsa ro'yxat hisoblanadi
export function parseWords(text: string) {
  const out: { en: string; uz: string; ex: string | null }[] = [];
  for (const l of text.split("\n")) {
    const p = l.trim().replace(/^\d+[.)]\s*/, "").split(/\s+[-–—=:]\s+|\s*[=–—]\s*|:\s+/).map((x) => x.trim()).filter(Boolean);
    if (p.length >= 2 && /^[a-z][a-z' ,()/.-]{0,59}$/i.test(p[0]) && p[1].length <= 80) out.push({ en: p[0], uz: p[1], ex: p.slice(2).join(" - ").slice(0, 200) || null });
  }
  return out;
}
