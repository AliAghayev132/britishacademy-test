/**
 * Reklam mənbəyi (atribusiya) — ziyarətçi hansı reklamdan / saytdan gəlib.
 *
 * Mənbə İLK SƏHİFƏDƏ tutulur (SiteTracker, hər tam yüklənmədə). Müraciət
 * formunda tutmaq olmaz: ziyarətçi bir neçə səhifə gəzəndə document.referrer
 * artıq saytın öz ünvanıdır, ?gclid=… isə ilk səhifənin ünvanında qalıb.
 *
 * ── İKİ TOXUNUŞ ──
 *   • first — ilk gəliş; HEÇ VAXT dəyişmir (birbaşa gəlişdirsə də yazılır).
 *   • last  — sonuncu BİRBAŞA OLMAYAN gəliş: ünvanda UTM / klik kodu var və ya
 *             kənar saytdan gəlib. Birbaşa gəliş (ünvanı yazıb, əlfəcin) onu
 *             dəyişmir — reklamdan gəlib sonra birbaşa qayıdan reklama bağlı qalır.
 * Müraciət göndəriləndə ikisi də serverə gedir; kanal serverdə hesablanır.
 *
 * ── SAXLAMA ──
 * 90 gün: birinci tərəf cookie (SameSite=Lax) + localStorage ehtiyatı. Hər
 * ziyarətçidə — sahibinin qərarı (2026-12): razılıq gözlənilmir; bannerdə
 * «Rədd et» seçən olsa saxlanan silinir və bir daha yazılmır (yalnız açıq
 * vərəqdə qalır). Cookie və ya yaddaş bloklansa da forma işləyir.
 *
 * ŞƏXSİ MƏLUMAT YOXDUR: yalnız kampaniya parametrləri, klik kodları, açılış
 * yolu və refererin domen adı.
 */

const STORE_KEY = "ba-attr";
const COOKIE = "ba_attr";
const CONSENT_KEY = "ba-consent";
export const CONSENT_EVENT = "ba-consent";
export const ATTRIBUTION_TTL = 90 * 24 * 60 * 60 * 1000;

/** Saxlanılan sahə → URL parametri. Reklam qrupu üçün standart UTM yoxdur — utm_content. */
const PARAMS = {
  source: "utm_source",
  medium: "utm_medium",
  campaign: "utm_campaign",
  term: "utm_term",
  content: "utm_content",
  matchtype: "matchtype",
  device: "device",
  gclid: "gclid",
  gbraid: "gbraid",
  wbraid: "wbraid",
  fbclid: "fbclid",
  ttclid: "ttclid",
  msclkid: "msclkid",
};

let mem = null; // { first, last } — yaddaş bloklansa da bu vərəqdə qalır

const hasWindow = () => typeof window !== "undefined";
const storage = () => {
  try {
    return window.localStorage;
  } catch {
    return null; // gizli rejim / bloklanıb
  }
};

/** "granted" | "denied" | null (hələ seçilməyib). */
export function getConsent() {
  if (!hasWindow()) return null;
  try {
    const v = storage()?.getItem(CONSENT_KEY);
    return v === "granted" || v === "denied" ? v : null;
  } catch {
    return null;
  }
}

const fresh = (touch, now) => touch && typeof touch === "object" && now - Number(touch.ts) < ATTRIBUTION_TTL;

/** Saxlanılan qeyd: əvvəl cookie, yoxdursa localStorage. Pozulmuş / köhnə — yoxmuş kimi. */
function readStored(now) {
  let raw = null;
  try {
    const m = document.cookie.match(new RegExp(`(?:^|; )${COOKIE}=([^;]*)`));
    if (m) raw = decodeURIComponent(m[1]);
  } catch {
    /* cookie əlçatmazdır */
  }
  if (!raw) {
    try {
      raw = storage()?.getItem(STORE_KEY) || null;
    } catch {
      /* yaddaş əlçatmazdır */
    }
  }
  try {
    const rec = JSON.parse(raw || "null");
    if (!rec || typeof rec !== "object") return null;
    // Köhnə format (30 günlük, tək toxunuş) — onu son toxunuş sayırıq.
    if (!rec.first && !rec.last && rec.ts) return { first: rec, last: rec };
    const first = fresh(rec.first, now) ? rec.first : null;
    const last = fresh(rec.last, now) ? rec.last : null;
    return first || last ? { first, last } : null;
  } catch {
    return null;
  }
}

function persist(rec) {
  if (!rec || getConsent() === "denied") return;
  const json = JSON.stringify(rec);
  try {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${COOKIE}=${encodeURIComponent(json)}; Max-Age=${ATTRIBUTION_TTL / 1000}; Path=/; SameSite=Lax${secure}`;
  } catch {
    /* cookie bloklanıb — localStorage qalır */
  }
  try {
    storage()?.setItem(STORE_KEY, json);
  } catch {
    /* yaddaş dolu / bloklanıb — yaddaşdakı nüsxə işləyir */
  }
}

function clearStored() {
  try {
    document.cookie = `${COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
  } catch {
    /* yoxdur */
  }
  try {
    storage()?.removeItem(STORE_KEY);
  } catch {
    /* yoxdur */
  }
}

/** Kənar refererin domeni; saytın özü və ya yararsız dəyər — boş. */
function referrerHostOf(ref, ownHost) {
  try {
    const h = new URL(ref).hostname.replace(/^www\./, "");
    return h && h !== String(ownHost || "").replace(/^www\./, "") ? h : "";
  } catch {
    return "";
  }
}

/** Bu səhifə yüklənməsinin toxunuşu: ünvandakı parametrlər + kənar referer. */
function currentTouch(now) {
  const q = new URLSearchParams(window.location.search);
  const touch = {};
  for (const [field, param] of Object.entries(PARAMS)) {
    const v = q.get(param);
    if (v) touch[field] = v.slice(0, 200);
  }
  const referrerHost = referrerHostOf(window.document?.referrer, window.location.hostname);
  if (referrerHost) touch.referrerHost = referrerHost;
  const external = Object.keys(touch).length > 0; // birbaşa deyil
  return { touch: { ...touch, landing: window.location.pathname || "/", ts: now }, external };
}

/**
 * Səhifə tam yükləndikdə çağırılır (SiteTracker). Reklam klikləri və kənar
 * keçidlər həmişə tam yüklənmədir; saytdaxili keçidlərdə referer saytın özüdür
 * və parametr olmur — heç nə dəyişmir.
 */
export function captureAttribution(now = Date.now()) {
  if (!hasWindow()) return null;
  const current = mem || readStored(now) || { first: null, last: null };
  const { touch, external } = currentTouch(now);

  const next = {
    first: current.first || touch, // ilk gəliş heç vaxt dəyişmir
    last: external ? touch : current.last, // birbaşa gəliş sonuncunu silmir
  };
  mem = next;
  if (next.first !== current.first || next.last !== current.last) persist(next);
  return next;
}

/** Müraciətlə göndəriləcək `{ first, last }` — heç nə yoxdursa `undefined`. */
export function getAttribution(now = Date.now()) {
  if (!hasWindow()) return undefined;
  const rec = mem || readStored(now);
  if (!rec || (!rec.first && !rec.last)) return undefined;
  mem = rec;
  return { first: rec.first || undefined, last: rec.last || undefined };
}

/**
 * Banner seçimi. «Qəbul et» → saxlanılır (əvvəlki kimi). «Rədd et» →
 * brauzerdə saxlanan silinir və bir daha yazılmır; bu vərəqdəki nüsxə qalır.
 */
export function setConsent(value) {
  if (!hasWindow() || (value !== "granted" && value !== "denied")) return;
  try {
    storage()?.setItem(CONSENT_KEY, value);
  } catch {
    /* seçim yaddaşa yazılmadı — banner növbəti dəfə yenə soruşacaq */
  }
  if (value === "granted") persist(mem);
  else clearStored();
  window.dispatchEvent(new Event(CONSENT_EVENT));
}

/**
 * Seçimi sıfırla — məxfilik səhifəsindəki «Seçimi dəyiş». Banner yenidən
 * görünür; saxlanılan mənbə də silinir.
 */
export function resetConsent() {
  if (!hasWindow()) return;
  try {
    storage()?.removeItem(CONSENT_KEY);
  } catch {
    /* yaddaş əlçatmazdır */
  }
  clearStored();
  window.dispatchEvent(new Event(CONSENT_EVENT));
}

/** Testlər üçün — modul vəziyyətini sıfırla. */
export function __resetAttributionForTests() {
  mem = null;
}
