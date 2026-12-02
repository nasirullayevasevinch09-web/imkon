// Unlimited You — Telegram bot: kanalga obuna + 3 do'st => promokod (3 kun), keyin 1 oylik to'lov
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const API = `https://api.telegram.org/bot${TOKEN}`;

async function secretFor(): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("imkon-webhook:" + TOKEN));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48);
}

async function tg(method: string, body: Record<string, unknown>) {
  const r = await fetch(`${API}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return await r.json();
}

async function settings(): Promise<Record<string, string>> {
  const { data } = await db.from("settings").select("key,value");
  const s: Record<string, string> = {};
  (data ?? []).forEach((r: { key: string; value: string }) => (s[r.key] = r.value));
  return s;
}

const esc = (t: string) => String(t ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!));

function genCode() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const a = new Uint8Array(6);
  crypto.getRandomValues(a);
  return "UY-" + [...a].map((x) => abc[x % abc.length]).join("");
}

async function isMember(channel: string, userId: number): Promise<boolean | null> {
  if (!channel) return null;
  const r = await tg("getChatMember", { chat_id: "@" + channel.replace(/^@/, ""), user_id: userId });
  if (!r.ok) return null;
  return ["member", "administrator", "creator"].includes(r.result.status) ||
    (r.result.status === "restricted" && r.result.is_member);
}

async function refCount(tgId: number) {
  const { count } = await db.from("tg_users").select("tg_id", { count: "exact", head: true })
    .eq("ref_by", tgId).eq("subscribed", true);
  return count ?? 0;
}

async function getPromo(tgId: number) {
  const { data } = await db.from("promo_codes").select("*").eq("tg_id", tgId).maybeSingle();
  return data;
}

async function issuePromo(tgId: number, s: Record<string, string>) {
  const existing = await getPromo(tgId);
  if (existing) return existing;
  const days = parseInt(s.promo_days || "3");
  for (let i = 0; i < 5; i++) {
    const code = genCode();
    const { data, error } = await db.from("promo_codes").insert({
      code, tg_id: tgId, expires_at: new Date(Date.now() + days * 864e5).toISOString(),
    }).select().single();
    if (!error) {
      await db.from("events").insert({ tg_id: tgId, name: "promo_issued", meta: { code } });
      return data;
    }
    if (error.code === "23505" && error.message.includes("tg_id")) return await getPromo(tgId);
  }
  return null;
}

function siteButton(s: Record<string, string>) {
  if (!s.site_url) return [];
  return [[{ text: "🚀 Platformani ochish", web_app: { url: s.site_url } }], [{ text: "🌐 Saytda ochish", url: s.site_url }]];
}

function promoText(p: { code: string; expires_at: string }, s: Record<string, string>) {
  const d = new Date(p.expires_at);
  const dd = `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${d.getUTCFullYear()}`;
  return `🎉 <b>Tabriklaymiz! Sizning promokodingiz:</b>\n\n<code>${p.code}</code>\n\n` +
    `Promokod <b>${dd}</b> gacha amal qiladi (${s.promo_days || 3} kunlik bepul sinov). Keyin obuna — <b>${som(s.price || 47000)} so'm / oy</b>.\n\n` +
    (s.site_url
      ? `Pastdagi tugma orqali platformani oching. Telegram ichida promokod avtomatik ishlaydi, saytda esa uni kiritasiz.`
      : `Platforma havolasi tez orada shu yerda paydo bo'ladi.`);
}

async function sendPromo(chatId: number, p: { code: string; expires_at: string }, s: Record<string, string>) {
  await tg("sendMessage", {
    chat_id: chatId, parse_mode: "HTML", text: promoText(p, s),
    reply_markup: { inline_keyboard: siteButton(s) },
  });
}

const ddmm = (d: string | Date) => {
  const x = new Date(d);
  return `${String(x.getUTCDate()).padStart(2, "0")}.${String(x.getUTCMonth() + 1).padStart(2, "0")}.${x.getUTCFullYear()}`;
};
const som = (n: string | number) => Number(n).toLocaleString("ru-RU").replace(/ /g, " ");

function paymentText(s: Record<string, string>, reason: "trial_end" | "paid_end" | "info") {
  const price = som(s.price || "47000"), days = s.pay_days || "30";
  const head = reason === "trial_end"
    ? `⏰ <b>Unlimited You 1.0</b>: bepul sinov muddati tugadi.\n\nPlatformadan foydalanishda davom etish uchun <b>1 oylik obuna — ${price} so'm</b>.`
    : reason === "paid_end"
    ? `⏰ <b>Unlimited You 1.0</b> obunangiz muddati tugadi.\n\nDavom ettirish uchun <b>1 oylik obuna — ${price} so'm</b>.`
    : `💳 <b>Unlimited You 1.0 — 1 oylik obuna: ${price} so'm</b>`;
  const card = s.payment_card
    ? `💳 Karta: <code>${esc(s.payment_card)}</code>${s.payment_card_holder ? `\n👤 ${esc(s.payment_card_holder)}` : ""}`
    : `💳 Karta raqamini olish uchun @${esc((s.channel_username || "").replace(/^@/, ""))} kanali admini bilan bog'laning.`;
  return `${head}\n\n${card}\n\n` +
    `1️⃣ Kartaga <b>${price} so'm</b> o'tkazing\n` +
    `2️⃣ To'lov chekini (skrinshot) <b>shu botga yuboring</b>\n` +
    `3️⃣ Tasdiqlangach, kirish <b>${days} kunga</b> avtomatik ochiladi`;
}

async function sendPayment(chatId: number, s: Record<string, string>, reason: "trial_end" | "paid_end" | "info") {
  await tg("sendMessage", { chat_id: chatId, parse_mode: "HTML", text: paymentText(s, reason) });
}

async function sendAccess(chatId: number, until: string, s: Record<string, string>) {
  await tg("sendMessage", {
    chat_id: chatId, parse_mode: "HTML",
    text: `✅ <b>Unlimited You 1.0</b> obunangiz faol.\nKirish <b>${ddmm(until)}</b> gacha ochiq.` +
      (s.site_url ? `\n\nSaytda kirish uchun promokodingizni ishlatasiz, Telegram ichida esa avtomatik ochiladi.` : ""),
    reply_markup: { inline_keyboard: siteButton(s) },
  });
}

// What a user should see right now: active paid access, an active promo, an expired trial, or nothing yet.
async function accessState(tgId: number) {
  const { data: u } = await db.from("tg_users").select("paid_until").eq("tg_id", tgId).maybeSingle();
  const promo = await getPromo(tgId);
  const now = Date.now();
  if (u?.paid_until && new Date(u.paid_until).getTime() > now) return { kind: "paid" as const, until: u.paid_until, promo };
  if (promo && new Date(promo.expires_at).getTime() > now) return { kind: "promo" as const, until: promo.expires_at, promo };
  if (promo) return { kind: "expired" as const, until: null, promo, wasPaid: !!u?.paid_until };
  return { kind: "none" as const, until: null, promo: null };
}

async function showState(chatId: number, tgId: number, s: Record<string, string>): Promise<boolean> {
  const st = await accessState(tgId);
  if (st.kind === "paid") { await sendAccess(chatId, st.until!, s); return true; }
  if (st.kind === "promo") { await sendPromo(chatId, st.promo!, s); return true; }
  if (st.kind === "expired") { await sendPayment(chatId, s, st.wasPaid ? "paid_end" : "trial_end"); return true; }
  return false;
}

function inviteLink(s: Record<string, string>, tgId: number) {
  return `https://t.me/${s.bot_username}?start=ref_${tgId}`;
}

const PROMO_IMG = "https://nasirullayevasevinch09-web.github.io/imkon/promo.jpg?v=1";

function promoCardText(link: string) {
  return `🎓 <b>Grantlar yutib bepul ta'lim oling va bepul sayohat qiling!</b>\n\n` +
    `<b>Unlimited You</b> sizga mos grant, universitet, konferensiya va dasturlarni topib beradi:\n\n` +
    `✅ Chevening, DAAD, Erasmus Mundus, Stipendium Hungaricum, GKS, Türkiye Bursları va boshqalar\n` +
    `✅ Har bir talab bo'yicha tekshiruv: nimangiz bor, nimangiz yetishmaydi\n` +
    `✅ Motivatsion xatingizni AI aynan shu grant mezonlari bo'yicha baholab, o'zbek tilida tuzatib beradi\n` +
    `✅ Arizalar va deadline'lar bir joyda\n\n` +
    `🎁 <b>3 kun bepul</b> sinab ko'ring.\n👇 Shu havola orqali kiring:\n${esc(link)}`;
}

async function sendInviteStep(chatId: number, tgId: number, s: Record<string, string>) {
  const need = parseInt(s.referrals_needed || "3");
  const n = await refCount(tgId);
  const link = inviteLink(s, tgId);
  const shareText = "🎓 Grantlar yutib bepul ta'lim oling va bepul sayohat qiling! Unlimited You sizga mos grantlarni topadi va motivatsion xatingizni AI bilan tekshirib beradi. 3 kun bepul sinab ko'ring 👇";
  const share = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(shareText)}`;
  const bar = "🟢".repeat(Math.min(n, need)) + "⚪️".repeat(Math.max(need - n, 0));
  await tg("sendMessage", {
    chat_id: chatId, parse_mode: "HTML", disable_web_page_preview: true,
    text: `✅ <b>Obuna tasdiqlandi!</b>\n\n<b>2-qadam:</b> pastdagi xabarni ${need} ta do'stingizga yoki guruhingizga <b>forward qiling</b> 👇\n` +
      `Do'stingiz havola orqali kirib, kanalga obuna bo'lsa — hisoblanadi.\n\n` +
      `Holat: ${bar} <b>${n}/${need}</b>`,
    reply_markup: {
      inline_keyboard: [
        [{ text: "📤 Do'stlarga yuborish", url: share }],
        [{ text: "🔄 Holatni tekshirish", callback_data: "status" }],
      ],
    },
  });
  const kb = { inline_keyboard: [[{ text: "🎁 Bepul kirish", url: link }]] };
  const ph = await tg("sendPhoto", { chat_id: chatId, photo: PROMO_IMG, caption: promoCardText(link), parse_mode: "HTML", reply_markup: kb });
  if (!ph.ok) {
    await tg("sendMessage", { chat_id: chatId, parse_mode: "HTML", disable_web_page_preview: true, text: promoCardText(link), reply_markup: kb });
  }
}

async function sendSubscribeStep(chatId: number, s: Record<string, string>, again = false) {
  const ch = s.channel_username.replace(/^@/, "");
  await tg("sendMessage", {
    chat_id: chatId, parse_mode: "HTML",
    text: again
      ? `🙁 Hali kanalga obuna bo'lmagansiz.\n\nAvval @${esc(ch)} kanaliga obuna bo'ling, keyin "Obunani tekshirish" tugmasini bosing.`
      : `👋 <b>Unlimited You</b>ga xush kelibsiz!\n\n` +
        `Bu yerda sizga mos <b>grantlar, universitetlar, konferensiyalar va dasturlar</b> bir joyda: ` +
        `talablar tekshiriladi, motivatsion xatingiz esa AI orqali baholanadi.\n\n` +
        `🎁 <b>3 kun bepul</b> sinab ko'rish uchun 2 qadam:\n` +
        `1️⃣ @${esc(ch)} kanaliga obuna bo'ling\n2️⃣ Platformani 3 ta do'stingizga yuboring\n\n` +
        `Promokod shu yerga avtomatik keladi 👇`,
    reply_markup: {
      inline_keyboard: [
        [{ text: "📢 Kanalga obuna bo'lish", url: `https://t.me/${ch}` }],
        [{ text: "✅ Obunani tekshirish", callback_data: "check_sub" }],
      ],
    },
  });
}

async function onSubscribed(user: { tg_id: number; ref_by: number | null; first_name: string | null; username: string | null }, s: Record<string, string>) {
  // first-time subscription: credit the referrer
  if (!user.ref_by) return;
  const need = parseInt(s.referrals_needed || "3");
  const n = await refCount(user.ref_by);
  const name = user.first_name || (user.username ? "@" + user.username : "Do'stingiz");
  const promo = await getPromo(user.ref_by);
  if (promo) return; // referrer already has (or had) a promo
  const { data: refUser } = await db.from("tg_users").select("subscribed").eq("tg_id", user.ref_by).maybeSingle();
  if (n >= need && refUser?.subscribed) {
    const p = await issuePromo(user.ref_by, s);
    if (p) {
      await tg("sendMessage", { chat_id: user.ref_by, parse_mode: "HTML", text: `👏 ${esc(name)} qo'shildi. Shart bajarildi!` });
      await sendPromo(user.ref_by, p, s);
    }
  } else if (n >= need) {
    await tg("sendMessage", {
      chat_id: user.ref_by, parse_mode: "HTML",
      text: `👏 ${esc(name)} qo'shildi, do'stlar sharti bajarildi! Promokod olish uchun o'zingiz ham @${esc(s.channel_username.replace(/^@/, ""))} kanaliga obuna bo'ling va /holat buyrug'ini yuboring.`,
    });
  } else {
    await tg("sendMessage", {
      chat_id: user.ref_by, parse_mode: "HTML",
      text: `🎯 ${esc(name)} sizning havolangiz orqali qo'shildi: <b>${n}/${need}</b>.\nYana ${need - n} ta do'st qoldi.`,
    });
  }
}

async function checkSubscription(chatId: number, from: { id: number }, s: Record<string, string>) {
  const { data: user } = await db.from("tg_users").select("*").eq("tg_id", from.id).single();
  if (await showState(chatId, from.id, s)) return;
  const m = await isMember(s.channel_username, from.id);
  if (m === null) {
    await tg("sendMessage", { chat_id: chatId, text: "⚠️ Obunani hozir tekshirib bo'lmadi. Birozdan keyin qayta urinib ko'ring." });
    await db.from("events").insert({ tg_id: from.id, name: "sub_check_error" });
    return;
  }
  if (!m) return sendSubscribeStep(chatId, s, true);
  if (!user.subscribed) {
    await db.from("tg_users").update({ subscribed: true, subscribed_at: new Date().toISOString() }).eq("tg_id", from.id);
    await db.from("events").insert({ tg_id: from.id, name: "subscribed" });
    await onSubscribed(user, s);
  }
  // the user themself might already have enough referrals
  const need = parseInt(s.referrals_needed || "3");
  if ((await refCount(from.id)) >= need) {
    const p = await issuePromo(from.id, s);
    if (p) return sendPromo(chatId, p, s);
  }
  await sendInviteStep(chatId, from.id, s);
}

// "1 OY – 10 TA GRANT" kursi: platformadagi "Telegramni ulash" tugmasi /start c_xxxxxxxxxxxx bilan keladi.
async function linkCourse(msg: any, code: string) {
  const { data: st } = await db.from("course_students").update({ tg_id: msg.from.id, tg_link_code: null })
    .eq("tg_link_code", code).select("full_name").maybeSingle();
  const course = "https://nasirullayevasevinch09-web.github.io/imkon/kurs/";
  await tg("sendMessage", {
    chat_id: msg.chat.id, parse_mode: "HTML",
    text: st
      ? `✅ <b>${esc(st.full_name)}</b>, kurs platformasi Telegramga ulandi!\n\nEndi shu yerga keladi:\n• vazifangiz tekshirilganda baho va izoh\n• yangi dars ochilganda\n• vazifa va grant muddatlari yaqinlashganda`
      : `Bu havola eskirgan. Platformada "Telegramni ulash" tugmasini qayta bosing.`,
    reply_markup: { inline_keyboard: [[{ text: "📚 Platformani ochish", url: course }]] },
  });
}

async function handleStart(msg: any, s: Record<string, string>) {
  const from = msg.from;
  const payload = (msg.text.split(" ")[1] ?? "").trim();
  if (/^c_[a-f0-9]{12}$/.test(payload)) return linkCourse(msg, payload);
  const { data: existing } = await db.from("tg_users").select("*").eq("tg_id", from.id).maybeSingle();
  if (!existing) {
    let refBy: number | null = null;
    const m = payload.match(/^ref_(\d+)$/);
    if (m && Number(m[1]) !== from.id) {
      const { data: r } = await db.from("tg_users").select("tg_id").eq("tg_id", Number(m[1])).maybeSingle();
      if (r) refBy = r.tg_id;
    }
    await db.from("tg_users").insert({ tg_id: from.id, username: from.username, first_name: from.first_name, ref_by: refBy });
    await db.from("events").insert({ tg_id: from.id, name: "start", meta: { ref_by: refBy, payload } });
  } else {
    await db.from("tg_users").update({ username: from.username, first_name: from.first_name, last_seen: new Date().toISOString() }).eq("tg_id", from.id);
  }
  if (await showState(msg.chat.id, from.id, s)) return;
  if (existing?.subscribed) return checkSubscription(msg.chat.id, from, s);
  return sendSubscribeStep(msg.chat.id, s);
}

async function handleReceipt(msg: any, s: Record<string, string>) {
  const from = msg.from;
  const photo = msg.photo?.[msg.photo.length - 1];
  const doc = msg.document;
  const fileId = photo?.file_id ?? doc?.file_id;
  const fileType = photo ? "photo" : "document";
  const { data: u } = await db.from("tg_users").select("tg_id").eq("tg_id", from.id).maybeSingle();
  if (!u) await db.from("tg_users").insert({ tg_id: from.id, username: from.username, first_name: from.first_name });
  const price = Number(s.price || 47000);
  const { data: pay } = await db.from("payments").insert({ tg_id: from.id, amount: price, file_id: fileId, file_type: fileType }).select().single();
  await db.from("events").insert({ tg_id: from.id, name: "receipt", meta: { payment_id: pay?.id } });
  await tg("sendMessage", { chat_id: msg.chat.id, parse_mode: "HTML",
    text: `📩 Chek qabul qilindi! Admin tekshirgach, kirish avtomatik ochiladi va sizga xabar keladi.` });
  const admin = Number(s.admin_tg_id || 0);
  if (!admin || !pay) return;
  const who = `${esc(from.first_name ?? "")}${from.username ? " @" + esc(from.username) : ""} (ID ${from.id})`;
  const caption = `💳 <b>Yangi to'lov cheki #${pay.id}</b>\n👤 ${who}\n💰 ${som(price)} so'm · ${s.pay_days || 30} kun`;
  const kb = { inline_keyboard: [[{ text: "✅ Tasdiqlash", callback_data: `ap:${pay.id}` }, { text: "❌ Rad etish", callback_data: `rj:${pay.id}` }]] };
  const sent = fileType === "photo"
    ? await tg("sendPhoto", { chat_id: admin, photo: fileId, caption, parse_mode: "HTML", reply_markup: kb })
    : await tg("sendDocument", { chat_id: admin, document: fileId, caption, parse_mode: "HTML", reply_markup: kb });
  if (sent.ok) await db.from("payments").update({ admin_msg_id: sent.result.message_id }).eq("id", pay.id);
}

async function decidePayment(cq: any, s: Record<string, string>) {
  if (String(cq.from.id) !== String(s.admin_tg_id)) return;
  const [act, idStr] = String(cq.data).split(":");
  const { data: pay } = await db.from("payments").select("*").eq("id", Number(idStr)).maybeSingle();
  if (!pay) return;
  const oldCaption = cq.message?.caption ?? "";
  if (pay.status !== "pending") {
    await tg("answerCallbackQuery", { callback_query_id: cq.id, text: "Bu chek allaqachon ko'rib chiqilgan" });
    return;
  }
  if (act === "ap") {
    const { data: u } = await db.from("tg_users").select("paid_until").eq("tg_id", pay.tg_id).maybeSingle();
    const promo = await getPromo(pay.tg_id);
    const base = Math.max(Date.now(), u?.paid_until ? new Date(u.paid_until).getTime() : 0,
      promo ? new Date(promo.expires_at).getTime() : 0);
    const until = new Date(base + Number(s.pay_days || 30) * 864e5).toISOString();
    await db.from("tg_users").update({ paid_until: until, paid_expiry_notified: false }).eq("tg_id", pay.tg_id);
    await db.from("payments").update({ status: "approved", decided_at: new Date().toISOString(), period_end: until }).eq("id", pay.id);
    await db.from("events").insert({ tg_id: pay.tg_id, name: "payment_approved", meta: { payment_id: pay.id } });
    await tg("sendMessage", { chat_id: pay.tg_id, parse_mode: "HTML",
      text: `🎉 <b>To'lov tasdiqlandi!</b>\nUnlimited You 1.0 ga kirish <b>${ddmm(until)}</b> gacha ochiq.`,
      reply_markup: { inline_keyboard: siteButton(s) } });
    await tg("editMessageCaption", { chat_id: cq.message.chat.id, message_id: cq.message.message_id, parse_mode: "HTML",
      caption: `${esc(oldCaption)}\n\n✅ <b>Tasdiqlandi</b> · ${ddmm(until)} gacha` });
  } else {
    await db.from("payments").update({ status: "rejected", decided_at: new Date().toISOString() }).eq("id", pay.id);
    await db.from("events").insert({ tg_id: pay.tg_id, name: "payment_rejected", meta: { payment_id: pay.id } });
    await tg("sendMessage", { chat_id: pay.tg_id, parse_mode: "HTML",
      text: `❌ Chek tasdiqlanmadi.\nIltimos, to'lov summasi va chek aniq ko'rinadigan skrinshotni qayta yuboring.` });
    await tg("editMessageCaption", { chat_id: cq.message.chat.id, message_id: cq.message.message_id, parse_mode: "HTML",
      caption: `${esc(oldCaption)}\n\n❌ <b>Rad etildi</b>` });
  }
}

// Runs on a schedule: tells users when their free trial or paid month has ended.
async function runCron(s: Record<string, string>) {
  const now = new Date().toISOString();
  let trial = 0, paid = 0;
  const { data: promos } = await db.from("promo_codes").select("tg_id,code").lt("expires_at", now).eq("expiry_notified", false).limit(200);
  for (const p of promos ?? []) {
    const { data: u } = await db.from("tg_users").select("paid_until").eq("tg_id", p.tg_id).maybeSingle();
    const active = u?.paid_until && new Date(u.paid_until).getTime() > Date.now();
    if (!active) { await sendPayment(p.tg_id, s, "trial_end"); trial++; }
    await db.from("promo_codes").update({ expiry_notified: true }).eq("code", p.code);
  }
  const { data: users } = await db.from("tg_users").select("tg_id").lt("paid_until", now).eq("paid_expiry_notified", false).limit(200);
  for (const u of users ?? []) {
    await sendPayment(u.tg_id, s, "paid_end"); paid++;
    await db.from("tg_users").update({ paid_expiry_notified: true }).eq("tg_id", u.tg_id);
  }
  return { trial, paid };
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (!TOKEN) return new Response("TELEGRAM_BOT_TOKEN sozlanmagan", { status: 500 });

  // One-time setup: registers the webhook and saves the bot username.
  if (req.method === "GET" && url.searchParams.get("action") === "setup") {
    const me = await tg("getMe", {});
    if (!me.ok) return Response.json({ ok: false, step: "getMe", me });
    await db.from("settings").update({ value: me.result.username }).eq("key", "bot_username");
    const hook = `${Deno.env.get("SUPABASE_URL")}/functions/v1/tg-bot`;
    const wh = await tg("setWebhook", {
      url: hook, secret_token: await secretFor(), allowed_updates: ["message", "callback_query"], drop_pending_updates: true,
    });
    await tg("setMyCommands", {
      commands: [
        { command: "start", description: "Boshlash" },
        { command: "holat", description: "Do'stlar va promokod holati" },
        { command: "promokod", description: "Promokodimni ko'rsatish" },
        { command: "tolov", description: "Obuna to'lovi (47 000 so'm / oy)" },
      ],
    });
    await tg("setMyName", { name: "Unlimited You" });
    await tg("setMyShortDescription", { short_description: "Sizga mos grantlar, universitetlar va dasturlar + AI motivatsion xat tekshiruvi. 3 kun bepul sinov." });
    await tg("setMyDescription", { description:
      "🎓 Grantlar yutib bepul ta'lim oling va bepul sayohat qiling!\n\n" +
      "Unlimited You — sizga mos grantlar, universitetlar, konferensiyalar va dasturlarni topib beradigan platforma.\n\n" +
      "✅ Har bir talab bo'yicha tekshiruv: nimangiz bor, nimangiz yetishmaydi\n" +
      "✅ Motivatsion xatingizni AI grant mezonlari bo'yicha baholab, o'zbek tilida tuzatib beradi\n" +
      "✅ Arizalar va deadline'lar bir joyda\n\n" +
      "🎁 3 kun bepul sinov, keyin 47 000 so'm / oy. «Start» tugmasini bosing!" });
    const s = await settings();
    const ch = await tg("getChat", { chat_id: "@" + (s.channel_username || "").replace(/^@/, "") });
    const admin = ch.ok ? await tg("getChatMember", { chat_id: ch.result.id, user_id: me.result.id }) : null;
    return Response.json({
      ok: wh.ok, bot: me.result.username, webhook: wh,
      channel: s.channel_username || "(kiritilmagan)",
      channel_found: !!ch.ok, bot_is_channel_admin: admin?.result?.status === "administrator",
    });
  }

  if (url.searchParams.get("action") === "cron") {
    const s = await settings();
    if (!s.cron_key || req.headers.get("x-cron-key") !== s.cron_key) return new Response("forbidden", { status: 403 });
    return Response.json({ ok: true, ...(await runCron(s)) });
  }

  if (req.headers.get("x-telegram-bot-api-secret-token") !== (await secretFor())) {
    return new Response("forbidden", { status: 403 });
  }

  try {
    const upd = await req.json();
    const s = await settings();
    if (upd.message && (upd.message.photo || upd.message.document) && upd.message.chat.type === "private") {
      await handleReceipt(upd.message, s);
    } else if (upd.message?.text) {
      const msg = upd.message;
      if (msg.chat.type !== "private") return new Response("ok");
      const cmd = msg.text.split(" ")[0].split("@")[0];
      if (cmd === "/start") await handleStart(msg, s);
      else if (cmd === "/tolov") await sendPayment(msg.chat.id, s, "info");
      else if (cmd === "/holat" || cmd === "/promokod") {
        const { data: u } = await db.from("tg_users").select("tg_id").eq("tg_id", msg.from.id).maybeSingle();
        if (!u) await handleStart({ ...msg, text: "/start" }, s);
        else await checkSubscription(msg.chat.id, msg.from, s);
      } else {
        await tg("sendMessage", { chat_id: msg.chat.id, text: "Holatni ko'rish uchun /holat, to'lov uchun /tolov buyrug'ini yuboring. To'lov chekini rasm qilib yuborsangiz bo'ladi." });
      }
    } else if (upd.callback_query) {
      const cq = upd.callback_query;
      if (/^(ap|rj):\d+$/.test(String(cq.data))) { await decidePayment(cq, s); await tg("answerCallbackQuery", { callback_query_id: cq.id }); return new Response("ok"); }
      await tg("answerCallbackQuery", { callback_query_id: cq.id });
      const { data: u } = await db.from("tg_users").select("tg_id").eq("tg_id", cq.from.id).maybeSingle();
      if (!u) await db.from("tg_users").insert({ tg_id: cq.from.id, username: cq.from.username, first_name: cq.from.first_name });
      if (cq.data === "check_sub" || cq.data === "status") await checkSubscription(cq.message.chat.id, cq.from, s);
    }
  } catch (e) {
    console.error(e);
  }
  return new Response("ok");
});
