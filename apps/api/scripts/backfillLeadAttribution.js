/**
 * Köhnə müraciətlərin mənbəyini bərpa et.
 *
 * Mənbəsi olmayan (`attribution.channel` yoxdur) müraciətlər panelde «Məlum
 * deyil» görünürdü. Onların çoxu üçün iz QALIB: müraciət göndəriləndə eyni
 * sorğuda anonim `lead_submit` hadisəsi yazılır və o, ziyarətin mənbəyini
 * (utm_source / Google klik kodu / referer domeni) daşıyır. Müraciətin özü
 * həmin hadisəyə istinad etmir, ona görə uyğunlaşdırma ƏLAMƏTLƏRLƏ gedir:
 *   • vaxt: hadisə müraciətdən 0–30 saniyə sonra yazılır (eyni sorğu);
 *   • forma: hadisənin `form`-u = müraciətin `source`-u (apply-modal, contact-page).
 * Ən yaxın vaxtlı hadisə götürülür; bir hadisə iki müraciətə verilmir.
 *
 * Tapılmayanlar «legacy» olur — panel «Birbaşa / köhnə» göstərir.
 *
 * YALNIZ ƏLAVƏ EDİR: mənbəyi artıq olan müraciətə toxunmur ($exists: false).
 * Bərpa olunan qeyd `via: "visit"` ilə işarələnir — sonradan ayırmaq olsun.
 *
 * İstifadə:
 *   node scripts/backfillLeadAttribution.js           — quru icra: yalnız hesabat
 *   node scripts/backfillLeadAttribution.js --apply   — bazaya yaz
 */

// Models
import { Lead, SiteEvent } from "#models";

// Services
import { mongoDBService } from "#services";

// Utils
import { channelFromVisitSource } from "#utils";

const APPLY = process.argv.includes("--apply");
const WINDOW_MS = 30_000;

/** Ziyarət mənbəyi → atribusiya alt-sənədi (yalnız bilinən sahələr). */
export function attributionFromVisit(event) {
  const channel = channelFromVisitSource(event?.source);
  if (!channel) return null;
  const a = { channel, via: "visit" };
  const src = String(event.source);
  if (/\./.test(src)) a.referrerHost = src; // referer domeni
  else if (!["birbaşa", "google-ads", "facebook/instagram", "google"].includes(src)) a.source = src; // utm_source
  if (event.campaign) a.campaign = String(event.campaign).slice(0, 150);
  if (event.ts) a.capturedAt = event.ts;
  return a;
}

async function main() {
  await mongoDBService.connect();

  const leads = await Lead.find({ "attribution.channel": { $exists: false } })
    .select("_id source createdAt")
    .sort({ createdAt: 1 })
    .lean();

  const used = new Set();
  const plan = [];
  for (const l of leads) {
    const t = new Date(l.createdAt).getTime();
    const events = await SiteEvent.find({
      type: "lead_submit",
      ts: { $gte: new Date(t - 2000), $lte: new Date(t + WINDOW_MS) },
      ...(l.source ? { $or: [{ form: l.source }, { form: { $exists: false } }] } : {}),
    })
      .select("_id ts source campaign form")
      .lean();
    const match = events
      .filter((e) => !used.has(String(e._id)))
      .sort((a, b) => Math.abs(a.ts - t) - Math.abs(b.ts - t))[0];
    const attribution = match ? attributionFromVisit(match) : null;
    if (match && attribution) used.add(String(match._id));
    plan.push({ id: l._id, attribution: attribution || { channel: "legacy" } });
  }

  const byChannel = {};
  for (const p of plan) byChannel[p.attribution.channel] = (byChannel[p.attribution.channel] || 0) + 1;
  console.log(`Mənbəsiz müraciət: ${leads.length}`);
  console.log("Bərpadan sonra kanal üzrə:", byChannel);

  if (APPLY && plan.length) {
    const res = await Lead.bulkWrite(
      plan.map((p) => ({
        updateOne: {
          filter: { _id: p.id, "attribution.channel": { $exists: false } },
          update: { $set: { attribution: p.attribution } },
        },
      })),
    );
    console.log(`Yazıldı: ${res.modifiedCount}`);
  } else if (!APPLY) {
    console.log("Quru icra — heç nə yazılmadı. Yazmaq üçün: --apply");
  }

  await mongoDBService.disconnect();
  process.exit(0);
}

// Test importu zamanı işə düşməsin.
if (process.argv[1] && process.argv[1].endsWith("backfillLeadAttribution.js")) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
