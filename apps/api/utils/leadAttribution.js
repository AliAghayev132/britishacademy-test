/**
 * Müraciətin reklam mənbəyi (atribusiya).
 *
 * Sayt ziyarətçinin hansı reklamdan / saytdan gəldiyini İLK SƏHİFƏDƏ tutur və
 * iki «toxunuş» saxlayır (bax web/src/lib/attribution.js):
 *   • first — ilk gəliş (heç vaxt dəyişmir);
 *   • last  — sonuncu BİRBAŞA OLMAYAN gəliş (reklam / UTM / kənar sayt).
 * Müraciət göndəriləndə ikisi də gəlir. Burada TƏMİZLƏNİR (açıq endpointdir —
 * gələnə etibar etmirik) və kanala (Google Ads, organik, birbaşa …) ayrılır.
 *
 * ── GOOGLE ADS TƏRƏFİNDƏ AYAR TƏLƏB OLUNUR ──
 * Google Ads UTM-i ÖZÜ ƏLAVƏ ETMİR — avtomatik yalnız klik kodu qoyur (gclid;
 * iOS-da gbraid / wbraid). Kampaniya, açar söz və reklam qrupu yalnız hesabda
 * «Final URL suffix» yazılanda gəlir:
 *   utm_source=google&utm_medium=cpc&utm_campaign={campaignid}&utm_term={keyword}
 *   &utm_content={adgroupid}&matchtype={matchtype}&device={device}
 * Reklam qrupu üçün standart UTM yoxdur — `utm_content` işlədilir.
 */

/** Kanallar — admin paneldə «Mənbə» sütunu və süzgəci. */
export const ATTRIBUTION_CHANNELS = [
  "google-ads",
  "meta-ads",
  "paid-other",
  "organic",
  "social",
  "referral",
  "email",
  "short-link",
  "campaign",
  "direct",
  // Atribusiyadan əvvəlki müraciətlər, mənbəyi bərpa oluna bilməyənlər
  // (scripts/backfill-lead-attribution.js yazır). Panel: «Birbaşa / köhnə».
  "legacy",
];

/** Saxlanılan sahələr və uzunluq həddi. */
const LIMITS = {
  source: 80,
  medium: 80,
  campaign: 150,
  term: 150,
  content: 150,
  matchtype: 20,
  device: 20,
  gclid: 200,
  gbraid: 200,
  wbraid: 200,
  fbclid: 200,
  ttclid: 200,
  msclkid: 200,
  landing: 300,
  referrerHost: 120,
};

/** Mətn sahəsi: sətir, idarə simvolları atılır, uzunluq məhdudlaşdırılır. */
function clean(v, max) {
  if (v === null || v === undefined || typeof v === "object") return undefined;
  const s = String(v)
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, max);
  return s || undefined;
}

const SEARCH_RE = /(^|\.)(google|bing|yandex|yahoo|duckduckgo|baidu|ecosia)\./i;
const SOCIAL_RE =
  /(^|\.)(facebook|instagram|fb|t|twitter|x|linkedin|lnkd|tiktok|youtube|telegram|whatsapp|vk|ok)\.(com|me|co|ru|org|in)$/i;
const PAID_MEDIUM_RE = /^(cpc|ppc|cpm|paid|paid[-_ ]?search|paid[-_ ]?social|display|banner)$/i;
const META_RE = /^(facebook|instagram|meta|fb|ig)$|facebook|instagram/i;

/**
 * Kanal — müraciətin hansı növ trafikdən gəldiyi. Ardıcıllıq vacibdir:
 *   1. Google klik kodu (gclid / gbraid / wbraid) və ya google + ödənişli medium → Google Ads
 *   2. Meta (facebook / instagram / fb / ig) + ödənişli medium → Meta reklamı
 *   3. Digər ödənişli: ttclid (TikTok), msclkid (Microsoft), istənilən ödənişli medium
 *   4. E-poçt, saytın qısa linki, qalan istənilən UTM → kampaniya
 *   5. Referer: axtarış → organik, sosial → sosial, başqa sayt → yönləndirmə
 *   6. Heç nə → birbaşa (ünvanı yazıb, əlfəcin, mənbəni ötürməyən tətbiq)
 *
 * `fbclid` TƏK BAŞINA reklam sayılmır: Meta onu Facebook/Instagram-dan çıxan
 * HƏR linkə (adi paylaşım da daxil) əlavə edir. Reklamı ayırmaq üçün Meta
 * kampaniyasında UTM (utm_source=facebook&utm_medium=paid) yazılmalıdır;
 * yalnız fbclid olan gəliş «sosial şəbəkə» sayılır.
 */
export function classifyChannel(a = {}) {
  const source = String(a.source || "").toLowerCase();
  const medium = String(a.medium || "").toLowerCase();
  const paid = PAID_MEDIUM_RE.test(medium);

  if (a.gclid || a.gbraid || a.wbraid) return "google-ads";
  if (paid && /google|adwords/.test(source)) return "google-ads";
  if (paid && META_RE.test(source)) return "meta-ads";
  if (a.ttclid || a.msclkid || paid) return "paid-other";
  if (medium === "email" || medium === "e-mail") return "email";
  // Saytın öz qısa linkləri (/r/<kod>) bu medium-u qoyur — bax lib/utm.js.
  if (medium === "qisa-link") return "short-link";
  if (source) return "campaign";
  if (a.fbclid) return "social";

  const ref = String(a.referrerHost || "").toLowerCase();
  if (ref) {
    if (SEARCH_RE.test(ref)) return "organic";
    if (SOCIAL_RE.test(ref)) return "social";
    return "referral";
  }
  return "direct";
}

/**
 * Bir toxunuşu təmizlə. Obyekt gəlibsə HƏMİŞƏ nəticə qaytarır — heç bir iz
 * yoxdursa da «birbaşa» kimi (əvvəl `undefined` idi və birbaşa gələnlər
 * «Məlum deyil» görünürdü). Obyekt deyilsə `undefined`.
 */
export function sanitizeAttribution(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;

  const a = {};
  for (const [key, max] of Object.entries(LIMITS)) {
    const v = clean(raw[key], max);
    if (v) a[key] = v;
  }
  // Açılış səhifəsi yalnız saytdaxili yoldur — tam URL və ya «javascript:»
  // kimi dəyər qəbul edilmir.
  if (a.landing && !a.landing.startsWith("/")) delete a.landing;
  if (a.referrerHost && !/^[a-z0-9.-]+$/i.test(a.referrerHost)) delete a.referrerHost;

  const ts = Number(raw.ts);
  // Gələcək tarix və ya 1 ildən köhnə qeyd mənasızdır — saytın yaddaşı 90 gündür.
  if (Number.isFinite(ts) && ts > 0 && ts <= Date.now() + 60_000 && Date.now() - ts < 365 * 864e5) {
    a.capturedAt = new Date(ts);
  }

  a.channel = classifyChannel(a);
  return a;
}

/**
 * Müraciətlə gələn atribusiya → `{ attribution, firstTouch }`.
 *
 * Yeni sayt `{ first, last }` göndərir; köhnə keşlənmiş səhifə hələ düz
 * obyekt göndərə bilər — ikisi də qəbul olunur. `attribution` = son
 * (birbaşa olmayan) toxunuş, yoxdursa ilk; panel bu kanalı göstərir.
 */
export function leadAttributionFromBody(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  if (raw.first || raw.last) {
    const first = sanitizeAttribution(raw.first);
    const last = sanitizeAttribution(raw.last);
    return { attribution: last || first, firstTouch: first };
  }
  const flat = sanitizeAttribution(raw);
  return { attribution: flat, firstTouch: undefined };
}

/**
 * Köhnə ziyarət qeydinin mənbəyi (SiteEvent.source) → kanal. Bərpa üçün
 * (scripts/backfill-lead-attribution.js). Dəyərlər resolveSource-dandır:
 * utm_source, «google-ads», «facebook/instagram», «birbaşa» və ya referer domeni.
 */
export function channelFromVisitSource(source) {
  const s = String(source || "").toLowerCase();
  if (!s) return null;
  if (s === "birbaşa") return "direct";
  if (s === "google-ads") return "google-ads";
  if (s === "facebook/instagram") return "social";
  if (s === "google") return "organic";
  if (/\./.test(s)) {
    if (SEARCH_RE.test(s)) return "organic";
    if (SOCIAL_RE.test(s)) return "social";
    return "referral";
  }
  // Nöqtəsiz dəyər — utm_source.
  return "campaign";
}
