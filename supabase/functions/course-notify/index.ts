// Kurs xabarnomalari Telegram orqali (har bir oqim — 1.0, 2.0 — faqat o'z darslari haqida): baholandi, yangi dars ochildi, muddat yaqin, grant muddati yaqin.
// Faqat bazadagi trigger va pg_cron chaqiradi (x-cron-key bilan).
import { createClient } from "npm:@supabase/supabase-js@2";

const TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const COURSE_URL = "https://nasirullayevasevinch09-web.github.io/imkon/kurs/";
const NIL = "00000000-0000-0000-0000-000000000000";

const esc = (t: unknown) => String(t ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!));
const fmt = (d: string) => new Date(d).toLocaleString("uz-UZ", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tashkent" });
const btn = { inline_keyboard: [[{ text: "📚 Platformani ochish", url: COURSE_URL }]] };

async function send(chatId: number, text: string) {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/sendMessage`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML", disable_web_page_preview: true, reply_markup: btn }),
  });
  return r.ok;
}

// Bir xil xabar ikki marta ketmasin: log'ga yozib bo'lmasa (allaqachon bor) — yubormaymiz.
async function once(kind: string, ref: string, studentId: string | null) {
  const { error } = await db.from("course_notify_log").insert({ kind, ref, student_id: studentId ?? NIL });
  return !error;
}

async function graded(subId: string) {
  const { data: x } = await db.from("course_submissions").select("id,status,points,graded_at,feedback,lesson_id,student_id").eq("id", subId).maybeSingle();
  if (!x || !["tekshirildi", "qayta"].includes(x.status)) return 0;
  const { data: st } = await db.from("course_students").select("tg_id").eq("id", x.student_id).maybeSingle();
  if (!st?.tg_id) return 0;
  if (!(await once("graded", `${x.id}:${x.graded_at}`, x.student_id))) return 0;
  const { data: l } = await db.from("course_lessons").select("num,title,max_points").eq("id", x.lesson_id).single();
  const text = x.status === "tekshirildi"
    ? `✅ <b>${l.num}-dars vazifangiz tekshirildi</b>\n${esc(l.title)}\n\nBaho: <b>${x.points}/${l.max_points}</b>\n\nHar bir vazifa bo'yicha izoh va namunani platformada ko'ring. Izoh asosida tuzatib, qayta yuklashingiz mumkin.`
    : `🔁 <b>${l.num}-dars vazifangizni qayta topshirish so'raldi</b>\n${esc(l.title)}${x.feedback ? `\n\n💬 ${esc(String(x.feedback).slice(0, 600))}` : ""}`;
  return (await send(st.tg_id, text)) ? 1 : 0;
}

async function lessonOpen(lessonId: number) {
  const { data: l } = await db.from("course_lessons").select("id,num,title,deadline,is_open,homework,cohort").eq("id", lessonId).maybeSingle();
  if (!l?.is_open) return 0;
  if (!(await once("lesson_open", String(l.id), null))) return 0;
  const { data: sts } = await db.from("course_students").select("tg_id").eq("cohort", l.cohort ?? "1.0").not("tg_id", "is", null);
  const text = `🆕 <b>${l.num}-dars ochildi: ${esc(l.title)}</b>\n\nPrezentatsiya va uy vazifasi platformada.` +
    (l.deadline ? `\n⏰ Muddat: <b>${fmt(l.deadline)}</b> (o'z vaqtida topshirsangiz +2 ball)` : "");
  let n = 0;
  for (const s of sts ?? []) if (await send(s.tg_id, text)) n++;
  return n;
}

async function deadlines() {
  let n = 0;
  const now = Date.now();
  // Dars muddati: 24 soat ichida tugaydi, vazifa hali topshirilmagan
  const { data: ls } = await db.from("course_lessons").select("id,num,title,deadline,cohort").eq("is_open", true)
    .gt("deadline", new Date(now).toISOString()).lt("deadline", new Date(now + 24 * 36e5).toISOString());
  if (ls?.length) {
    const { data: sts } = await db.from("course_students").select("id,tg_id,cohort").not("tg_id", "is", null);
    for (const l of ls) {
      const { data: subs } = await db.from("course_submissions").select("student_id").eq("lesson_id", l.id);
      const done = new Set((subs ?? []).map((s) => s.student_id));
      for (const s of sts ?? []) {
        if ((s.cohort ?? "1.0") !== (l.cohort ?? "1.0")) continue;
        if (done.has(s.id) || !(await once("deadline", String(l.id), s.id))) continue;
        if (await send(s.tg_id, `⏰ <b>${l.num}-dars vazifasi muddati yaqin</b>\n${esc(l.title)}\n\nMuddat: <b>${fmt(l.deadline)}</b>. Hozir topshirsangiz +2 ball olasiz. Hammasi tayyor bo'lmasa ham, tayyorini yuboring.`)) n++;
      }
    }
  }
  // Talabaning o'z grantlari: 7 kun va 1 kun qolganda
  const today = new Date(now + 5 * 36e5).toISOString().slice(0, 10); // Toshkent sanasi
  const add = (d: number) => new Date(Date.parse(today) + d * 864e5).toISOString().slice(0, 10);
  for (const [days, kind] of [[7, "grant7"], [1, "grant1"]] as const) {
    const { data: gs } = await db.from("course_student_grants").select("id,name,deadline,student_id,docs")
      .eq("deadline", add(days)).in("status", ["reja", "tayyorlanmoqda"]);
    for (const g of gs ?? []) {
      const { data: st } = await db.from("course_students").select("tg_id").eq("id", g.student_id).maybeSingle();
      if (!st?.tg_id || !(await once(kind, String(g.id), g.student_id))) continue;
      const docs = (g.docs ?? []) as { t: string; d: boolean }[];
      const left = docs.filter((d) => !d.d).map((d) => "• " + esc(d.t));
      const text = `📅 <b>${esc(g.name)}</b> muddatiga <b>${days === 1 ? "1 kun" : "7 kun"}</b> qoldi (${g.deadline}).` +
        (left.length ? `\n\nHali tayyor emas:\n${left.slice(0, 10).join("\n")}` : "\n\nBarcha hujjatlar belgilangan — arizani yuborishni unutmang!");
      if (await send(st.tg_id, text)) n++;
    }
  }
  return n;
}

Deno.serve(async (req) => {
  if (!TOKEN) return new Response("TELEGRAM_BOT_TOKEN yo'q", { status: 500 });
  const { data: k } = await db.from("settings").select("value").eq("key", "cron_key").maybeSingle();
  if (!k?.value || req.headers.get("x-cron-key") !== k.value) return new Response("forbidden", { status: 403 });
  let body: any = {};
  try { body = await req.json(); } catch { /* bo'sh */ }
  try {
    let sent = 0;
    if (body.kind === "graded") sent = await graded(String(body.sub_id));
    else if (body.kind === "lesson_open") sent = await lessonOpen(Number(body.lesson_id));
    else if (body.kind === "deadlines") sent = await deadlines();
    return Response.json({ ok: true, sent });
  } catch (e) {
    console.error(e);
    return Response.json({ ok: false, error: String((e as Error).message) }, { status: 500 });
  }
});
