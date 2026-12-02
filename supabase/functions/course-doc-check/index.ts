// O'quvchi CV, motivatsion xat yoki esse yuklaydi — AI kurs mezonlari bo'yicha baholab, aniq tuzatishlar beradi.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const MODEL = "claude-sonnet-5-5";
const STORAGE_PREFIX = "https://wccuqbmbhkctgngcwwer.supabase.co/storage/v1/object/public/course-hw/";
const DAILY_LIMIT = 5;

const RUBRIC: Record<string, { title: string; rules: string }> = {
  cv: {
    title: "CV (Europass yoki akademik CV)",
    rules: `- Tuzilish: 1–2 sahifa, teskari xronologiya, aniq bo'limlar (ta'lim, tajriba, ilmiy ishlar, ko'nikmalar, tillar).
- Sanalar oy/yil bilan (09/2024 – hozir), bo'shliqlar izohlangan.
- Natijalar raqam bilan ("12 talaba bilan 2 ta tadqiqot", "GPA 4.8/5"), "faol qatnashdim" kabi umumiy gaplar yo'q.
- Tillar CEFR darajasi va sertifikat bilan (English — C1, IELTS 7.0).
- Ilmiy maqolalar, konferensiyalar va loyihalar alohida bo'limda, to'liq bibliografik ma'lumot bilan.
- Tanlangan grant/dasturga moslik: eng muhim tajribalar yuqorida.`,
  },
  ml: {
    title: "Motivatsion xat",
    rules: `- Hook: birinchi 2–3 gap aniq voqea, raqam yoki savol bilan; klishe yo'q ("Since childhood...", "I have always dreamed...").
- Nega aynan shu dastur/universitet/mamlakat: aniq modul, fan yoki professor nomi. "Almashtirish testi": dastur nomini boshqasiga almashtirsa ma'nosi o'zgarmasligi — yomon belgi.
- Tajriba va yutuqlar: dalil va raqam bilan, CV'ni takrorlamasdan, maqsadga bog'langan.
- Kelajak rejasi: qaytgandan keyin aniq tashkilot, lavozim yoki loyiha va mamlakatga foydasi.
- Hajm 1 sahifa atrofida, mantiqiy tuzilish, grammatika va uslub.`,
  },
  essay: {
    title: "Grant essesi (masalan Chevening: yetakchilik, networking, UK, karyera)",
    rules: `- Savolga to'g'ridan-to'g'ri javob beradi, so'z chegarasiga mos.
- STAR tuzilishi: vaziyat, vazifa, harakat, natija — natija raqam bilan.
- Shaxsiy hissa aniq ("men ... qildim"), jamoa yutug'i bilan aralashtirilmagan.
- Grant tashkilotining qadriyatlari va mezonlariga bog'langan.
- Aniq, qisqa, klishesiz til.`,
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "METHOD" }, 405);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let b: any = {};
  try { b = await req.json(); } catch { return json({ error: "BODY" }, 400); }

  const { data: st } = await sb.from("course_students").select("id").eq("session_token", b.student_token ?? "").maybeSingle();
  if (!st || !b.student_token) return json({ error: "SESSION" }, 401);
  const kind = String(b.kind || "");
  const rub = RUBRIC[kind];
  if (!rub) return json({ error: "KIND" }, 400);
  const target = String(b.target || "").trim().slice(0, 200);
  const text = String(b.text || "").trim();
  const fileUrl = String(b.file_url || "");
  const fileName = String(b.file_name || "").slice(0, 120);
  if (text.length > 30000) return json({ error: "TOO_LONG" }, 400);
  if (!text && !fileUrl) return json({ error: "EMPTY" }, 400);
  if (fileUrl && !fileUrl.startsWith(STORAGE_PREFIX)) return json({ error: "FILE" }, 400);
  const ext = (fileName || fileUrl).split(".").pop()!.toLowerCase();
  if (fileUrl && !["pdf", "txt"].includes(ext)) return json({ error: "FILE_TYPE" }, 400);

  const since = new Date(Date.now() - 24 * 36e5).toISOString();
  const { count } = await sb.from("course_doc_checks").select("id", { count: "exact", head: true }).eq("student_id", st.id).gte("created_at", since);
  if ((count ?? 0) >= DAILY_LIMIT) return json({ error: "LIMIT" }, 429);

  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return json({ error: "NO_KEY" }, 503);

  const { data: row } = await sb.from("course_doc_checks").insert({
    student_id: st.id, kind, target: target || null, file_url: fileUrl || null, file_name: fileName || null,
    excerpt: text ? text.slice(0, 300) : null,
  }).select("id").single();

  const content: any[] = [{ type: "text", text:
    `Siz "1 OY – 10 TA GRANT" kursining tajribali grant maslahatchisisiz. O'quvchi o'z hujjatini yubordi.\n` +
    `Hujjat turi: ${rub.title}\n${target ? `Qaysi grant/dastur uchun: ${target}\n` : ""}` +
    `\nMEZONLAR:\n${rub.rules}\n\nO'QUVCHINING HUJJATI:` }];
  if (text) content.push({ type: "text", text });
  if (fileUrl) {
    if (ext === "pdf") content.push({ type: "document", source: { type: "url", url: fileUrl } });
    else {
      try { content.push({ type: "text", text: (await (await fetch(fileUrl)).text()).slice(0, 30000) }); }
      catch { content.push({ type: "text", text: "(fayl o'qilmadi)" }); }
    }
  }
  content.push({ type: "text", text:
    `\nJAVOB: faqat JSON, boshqa hech narsa yozmang:\n` +
    `{"score": 1-10 butun son, "summary": "2–3 gap umumiy baho", "strengths": ["...", "..."], ` +
    `"fixes": [{"issue": "nima muammo", "fix": "qanday tuzatish", "before": "hujjatdan aynan iqtibos (bo'lsa)", "after": "tuzatilgan varianti"}], ` +
    `"criteria": [{"name": "mezon nomi", "ok": true/false, "note": "qisqa izoh"}]}\n` +
    `Qoidalar: o'zbek tilida (lotin), "siz" deb murojaat; "before"/"after" hujjat qaysi tilda bo'lsa o'sha tilda; ` +
    `eng muhim 3–6 ta tuzatish, muhimligi bo'yicha tartiblangan; faqat hujjatda bor narsaga tayaning, fakt o'ylab topmang; ` +
    `hujjat o'qilmasa yoki boshqa turdagi bo'lsa score 0 va summary'da shuni ayting.` });

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 4000, messages: [{ role: "user", content }] }),
    });
    const out = await r.json();
    if (!r.ok) throw new Error(out?.error?.message || ("HTTP " + r.status));
    const t = (out.content || []).filter((x: any) => x.type === "text").map((x: any) => x.text).join("");
    const m = t.match(/\{[\s\S]*\}/);
    const p = JSON.parse(m ? m[0] : t);
    const arr = (v: unknown, n: number) => (Array.isArray(v) ? v.slice(0, n) : []);
    const s = (v: unknown, n = 2000) => String(v ?? "").slice(0, n);
    const result = {
      score: Math.max(0, Math.min(10, Math.round(Number(p.score) || 0))),
      summary: s(p.summary),
      strengths: arr(p.strengths, 6).map((x) => s(x, 500)),
      fixes: arr(p.fixes, 8).map((f: any) => ({ issue: s(f?.issue, 500), fix: s(f?.fix, 1000), before: s(f?.before, 1000), after: s(f?.after, 1500) })),
      criteria: arr(p.criteria, 10).map((c: any) => ({ name: s(c?.name, 200), ok: !!c?.ok, note: s(c?.note, 500) })),
    };
    await sb.from("course_doc_checks").update({ status: "tayyor", result }).eq("id", row!.id);
    return json({ ok: true, id: row!.id, result });
  } catch (e) {
    await sb.from("course_doc_checks").update({ status: "xato", result: { error: String((e as Error).message).slice(0, 300) } }).eq("id", row!.id);
    return json({ error: "AI" }, 502);
  }
});
