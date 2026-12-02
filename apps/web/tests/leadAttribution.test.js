import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import {
  captureAttribution,
  getAttribution,
  getConsent,
  setConsent,
  ATTRIBUTION_TTL,
  resetConsent,
  __resetAttributionForTests,
} from "../src/lib/attribution.js";
import { bakuDateTime, googleConversionsCsv, leadExportRows } from "../src/lib/leadExport.js";
import { PRIVACY } from "../src/app/(public)/mexfilik-siyaseti/content.js";
import { ROUTE_SLUGS } from "../src/lib/i18n/routes.js";

/**
 * MÜRACİƏTİN REKLAM MƏNBƏYİ — sayt tərəfi.
 *
 * Mənbə İLK SƏHİFƏDƏ tutulur və iki toxunuş saxlanılır: first (heç vaxt
 * dəyişmir) və last (sonuncu birbaşa olmayan gəliş). 90 gün, cookie +
 * localStorage, hər ziyarətçidə (razılıq gözlənilmir, «Rədd et» silir).
 *
 * Əvvəlki nasazlıqlar: razılıqsız ziyarətçidə mənbə yalnız açıq vərəqdə
 * qalırdı (yeni vərəqdə / tam yüklənmədə itirdi); gbraid / wbraid / fbclid
 * oxunmurdu; birbaşa gələn müraciət mənbəsiz yazılırdı («Məlum deyil»).
 */

const NOW = 1_800_000_000_000;

/** Brauzer: localStorage + sadə cookie qabı. `cookies: false` — cookie bloklanıb. */
function fakeWindow({ url = "https://britishacademy.az/", referrer = "", cookies = true, storage = true } = {}) {
  const store = new Map();
  const jar = new Map();
  const u = new URL(url);
  globalThis.window = {
    location: { search: u.search, pathname: u.pathname, hostname: u.hostname, protocol: u.protocol },
    document: { referrer },
    get localStorage() {
      if (!storage) throw new Error("blocked");
      return {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      };
    },
    dispatchEvent: () => true,
  };
  globalThis.document = {
    get cookie() {
      if (!cookies) throw new Error("blocked");
      return [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    },
    set cookie(str) {
      if (!cookies) throw new Error("blocked");
      const [pair, ...attrs] = str.split("; ");
      const [k, v] = [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)];
      if (attrs.some((a) => a === "Max-Age=0")) jar.delete(k);
      else jar.set(k, v);
    },
  };
  return { store, jar };
}

/** Yeni səhifə yüklənməsi — eyni brauzer (cookie / localStorage qalır), yaddaş sıfırlanır. */
function reload({ url, referrer = "" }) {
  __resetAttributionForTests();
  const u = new URL(url);
  window.location = { search: u.search, pathname: u.pathname, hostname: u.hostname, protocol: u.protocol };
  window.document = { referrer };
}

const SITE = "https://britishacademy.az";
const AD_URL = `${SITE}/kurslar/ingilis-dili?utm_source=google&utm_medium=cpc&utm_campaign=21458930412&utm_term=ingilis%20dili%20kursu&utm_content=158832211044&matchtype=e&device=m&gclid=Cj0KCQ`;

beforeEach(() => __resetAttributionForTests());
afterEach(() => {
  delete globalThis.window;
  delete globalThis.document;
});

describe("açılışda tutma", () => {
  it("Google Ads parametrləri (açar söz, reklam qrupu, matchtype, cihaz) götürülür", () => {
    fakeWindow({ url: AD_URL, referrer: "https://www.google.com/" });
    captureAttribution(NOW);
    expect(getAttribution(NOW).last).toEqual({
      source: "google", medium: "cpc", campaign: "21458930412", term: "ingilis dili kursu",
      content: "158832211044", matchtype: "e", device: "m", gclid: "Cj0KCQ",
      landing: "/kurslar/ingilis-dili", referrerHost: "google.com", ts: NOW,
    });
  });

  it("iOS Google Ads klik kodları (gbraid / wbraid) və digər reklam kodları da oxunur", () => {
    fakeWindow({ url: `${SITE}/?gbraid=GB1&wbraid=WB1&fbclid=FB1&ttclid=TT1&msclkid=MS1` });
    captureAttribution(NOW);
    expect(getAttribution(NOW).last).toMatchObject({ gbraid: "GB1", wbraid: "WB1", fbclid: "FB1", ttclid: "TT1", msclkid: "MS1" });
  });

  it("birbaşa gəliş də ilk toxunuş kimi yazılır (server «Birbaşa» göstərir)", () => {
    fakeWindow({ url: `${SITE}/` });
    captureAttribution(NOW);
    expect(getAttribution(NOW)).toEqual({ first: { landing: "/", ts: NOW }, last: undefined });
  });
});

describe("qəbul testləri (sayt tərəfi)", () => {
  it("1) /?gclid=TEST123 → başqa səhifə (tam yüklənmə) → klik kodu qalır", () => {
    fakeWindow({ url: `${SITE}/?gclid=TEST123` });
    captureAttribution(NOW);
    reload({ url: `${SITE}/elaqe`, referrer: `${SITE}/` }); // saytdaxili keçid
    captureAttribution(NOW + 5000);
    expect(getAttribution(NOW + 5000).last.gclid).toBe("TEST123");
  });

  it("3) google.com-dan gəlib 3 səhifə gəzəndə mənbə itmir", () => {
    fakeWindow({ url: `${SITE}/`, referrer: "https://www.google.com/" });
    captureAttribution(NOW);
    for (const p of ["/kurslar", "/haqqimizda", "/elaqe"]) {
      reload({ url: SITE + p, referrer: `${SITE}/` });
      captureAttribution(NOW + 1000);
    }
    expect(getAttribution(NOW + 1000).last.referrerHost).toBe("google.com");
  });

  it("6) əvvəl reklamdan, sonra birbaşa gəliş → ilk da, son da reklam", () => {
    fakeWindow({ url: `${SITE}/?gclid=AD1` });
    captureAttribution(NOW);
    reload({ url: `${SITE}/` }); // ikinci gəliş — birbaşa
    captureAttribution(NOW + 864e5);
    const a = getAttribution(NOW + 864e5);
    expect(a.first.gclid).toBe("AD1");
    expect(a.last.gclid).toBe("AD1");
  });

  it("7) cookie və localStorage bloklanıb → xəta yoxdur, mənbə bu vərəqdə qalır", () => {
    fakeWindow({ url: `${SITE}/?gclid=X`, cookies: false, storage: false });
    expect(() => captureAttribution(NOW)).not.toThrow();
    expect(getAttribution(NOW).last.gclid).toBe("X");
  });
});

describe("toxunuşlar", () => {
  it("ilk toxunuş heç vaxt dəyişmir, son — hər yeni reklam / kənar gəlişdə", () => {
    fakeWindow({ url: `${SITE}/`, referrer: "https://l.instagram.com/" });
    captureAttribution(NOW);
    reload({ url: `${SITE}/?utm_source=google&utm_medium=cpc&utm_campaign=999` });
    captureAttribution(NOW + 1000);
    const a = getAttribution(NOW + 1000);
    expect(a.first.referrerHost).toBe("l.instagram.com");
    expect(a.last).toMatchObject({ campaign: "999" });
    expect(a.last.term).toBeUndefined(); // köhnə klikin açar sözü qarışmır
  });

  it("cookie-də saxlanılır (90 gün, SameSite=Lax) — yeni vərəqdə də oxunur", () => {
    const { jar, store } = fakeWindow({ url: AD_URL });
    captureAttribution(NOW);
    expect(jar.has("ba_attr")).toBe(true);
    store.clear(); // localStorage təmizlənsə də cookie kifayətdir
    reload({ url: `${SITE}/` });
    expect(getAttribution(NOW + 864e5).last.campaign).toBe("21458930412");
  });

  it("90 gündən köhnə toxunuş nəzərə alınmır", () => {
    fakeWindow({ url: AD_URL });
    captureAttribution(NOW);
    reload({ url: `${SITE}/` });
    expect(getAttribution(NOW + ATTRIBUTION_TTL + 1)).toBeUndefined();
  });
});

describe("banner seçimi", () => {
  it("razılıq gözlənilmir — seçim etməyəndə də saxlanılır", () => {
    const { store } = fakeWindow({ url: AD_URL });
    captureAttribution(NOW);
    expect(getConsent()).toBeNull();
    expect(store.has("ba-attr")).toBe(true);
  });

  it("«Rədd et» saxlananı silir və bir daha yazılmır", () => {
    const { store, jar } = fakeWindow({ url: AD_URL });
    captureAttribution(NOW);
    setConsent("denied");
    expect(store.has("ba-attr")).toBe(false);
    expect(jar.has("ba_attr")).toBe(false);
    reload({ url: `${SITE}/?gclid=NEW` });
    captureAttribution(NOW + 1000);
    expect(store.has("ba-attr")).toBe(false);
    expect(getAttribution(NOW + 1000).last.gclid).toBe("NEW"); // bu vərəqdə qalır
  });

  it("«Seçimi dəyiş» həm seçimi, həm saxlananı silir", () => {
    const { store } = fakeWindow({ url: AD_URL });
    setConsent("granted");
    captureAttribution(NOW);
    resetConsent();
    expect(store.has("ba-consent")).toBe(false);
    expect(store.has("ba-attr")).toBe(false);
    expect(getConsent()).toBeNull();
  });
});


describe("bağlantılar", () => {
  const read = (p) => fs.readFileSync(p, "utf8");

  it("hər iki müraciət forması mənbəni müraciətlə birlikdə göndərir", () => {
    expect(read("src/components/site/ApplyModal.jsx")).toMatch(/attribution: getAttribution\(\)/);
    expect(read("src/components/site/ContactForm.jsx")).toMatch(/attribution: getAttribution\(\)/);
  });

  it("açılışda tutulur, razılıq banneri bütün saytda var", () => {
    expect(read("src/components/site/SiteTracker.jsx")).toMatch(/captureAttribution\(\)/);
    expect(read("src/components/site/SiteProvider.jsx")).toMatch(/<ConsentBanner \/>/);
  });

  it("banner mətnləri üç dildədir", () => {
    const strings = read("src/lib/i18n/strings.js");
    for (const key of ["consent.text", "consent.accept", "consent.decline"]) {
      expect(strings.split(`"${key}"`).length - 1, key).toBe(3);
    }
  });

  it("admin siyahısında reklam sütunları və kanal filtri var", () => {
    const view = read("src/app/(protected)/dashboard/muracietler/LeadsView.jsx");
    for (const col of ["Mənbə", "Kampaniya", "Açar söz", "Reklam qrupu"]) {
      expect(view).toContain(`>${col}</th>`);
    }
    expect(view).toMatch(/"attribution\.channel": channel/);
    expect(view).toMatch(/<AdCampaignsModal /);
  });

  it("kanal açarları serverdəki siyahı ilə eynidir", () => {
    // `apps/web` ayrıca repo kimi də klonlana bilir — qonşu yoxdursa ötür.
    const API = "../api/utils/leadAttribution.js";
    if (!fs.existsSync(API)) return;
    const api = read(API);
    const web = read("src/app/(protected)/dashboard/muracietler/adChannels.js");
    const serverKeys = [...api.match(/ATTRIBUTION_CHANNELS = \[([^\]]+)\]/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    const webKeys = [...web.matchAll(/key: "([^"]+)"/g)].map((m) => m[1]);
    expect(webKeys.sort()).toEqual([...serverKeys].sort());
  });
});

describe("Google Ads offline konversiya faylı", () => {
  it("Bakı vaxtı ilə, Google şablonunun başlıqları ilə", () => {
    const csv = googleConversionsCsv(
      [{ gclid: "CjABC", conversionAt: "2026-10-27T12:44:34.601Z" }],
      { name: "Qeydiyyat" },
    );
    expect(csv.split(/\r\n/)).toEqual([
      "Parameters:TimeZone=+0400",
      "Google Click ID,Conversion Name,Conversion Time,Conversion Value,Conversion Currency",
      "CjABC,Qeydiyyat,2026-10-27 16:44:34,,",
      "",
    ]);
  });

  it("dəyər verilibsə valyuta da yazılır; vergüllü ad dırnaqlanır", () => {
    const csv = googleConversionsCsv([{ gclid: "x", conversionAt: "2026-01-01T00:00:00Z" }], { name: "Kurs, qeydiyyat", value: "150" });
    expect(csv).toContain('x,"Kurs, qeydiyyat",2026-01-01 04:00:00,150,AZN');
  });

  it("Bakı vaxtı gecə yarısını düzgün keçir", () => {
    expect(bakuDateTime("2026-03-31T20:30:00Z")).toBe("2026-04-01 00:30:00");
  });
});

describe("Excel ixracı", () => {
  it("reklam sütunları və oxunaqlı adlar", () => {
    const [r] = leadExportRows(
      [{
        createdAt: "2026-10-27T12:00:00Z", name: "Aysel", phone: "+994501112233", source: "apply-modal", status: "enrolled",
        course: { title: { az: "IELTS" } },
        attribution: { channel: "google-ads", campaign: "214", term: "ielts kursu", content: "158", gclid: "Cj" },
      }],
      { labels: { status: { enrolled: "Qeydiyyatdan keçdi" }, source: { "apply-modal": "Müraciət formu" }, channel: { "google-ads": "Google Ads" } }, campaignName: { 214: "IELTS — Bakı" } },
    );
    expect(r).toMatchObject({
      Telefon: "+994501112233", // mətn kimi — «+» itmir
      "Kurs / maraq": "IELTS", Status: "Qeydiyyatdan keçdi", Forma: "Müraciət formu",
      "Reklam mənbəyi": "Google Ads", "Kampaniya adı": "IELTS — Bakı", "Kampaniya ID": "214",
      "Açar söz": "ielts kursu", "Reklam qrupu ID": "158",
    });
  });

  it("müraciətlər siyahısında Excel düyməsi ekrandakı filtrlərlə işləyir", () => {
    const view = fs.readFileSync("src/app/(protected)/dashboard/muracietler/LeadsView.jsx", "utf8");
    expect(view).toContain("loadExport({ search: search || undefined, ...activeFilters })");
  });
});

describe("statistika və məxfilik səhifəsi", () => {
  it("Statistika-da «Reklam» tabı var", () => {
    const page = fs.readFileSync("src/app/(protected)/dashboard/statistika/page.js", "utf8");
    expect(page).toContain('{ key: "campaigns", label: "Reklam", section: "ads" }');
    expect(page).toContain("<CampaignsTab days={days} />");
  });

  it("məxfilik səhifəsinin hər dildə öz ünvanı var", () => {
    expect(ROUTE_SLUGS["mexfilik-siyaseti"]).toEqual({ az: "mexfilik-siyaseti", en: "privacy-policy", ru: "politika-konfidencialnosti" });
    expect(fs.existsSync("src/app/(public)/mexfilik-siyaseti/page.js")).toBe(true);
  });

  it("defolt mətn üç dildə eyni quruluşdadır", () => {
    const shape = (d) => d.sections.map((x) => x.p.length);
    expect(shape(PRIVACY.en)).toEqual(shape(PRIVACY.az));
    expect(shape(PRIVACY.ru)).toEqual(shape(PRIVACY.az));
    for (const l of ["az", "en", "ru"]) expect(JSON.stringify(PRIVACY[l])).toContain("{email}");
  });

  it("banner və footer məxfilik səhifəsinə keçid verir", () => {
    expect(fs.readFileSync("src/components/site/ConsentBanner.jsx", "utf8")).toContain('href="/mexfilik-siyaseti"');
    expect(fs.readFileSync("src/components/site/Footer.jsx", "utf8")).toContain('href="/mexfilik-siyaseti"');
  });
});

describe("reklam statistikası — ayrıca icazə", () => {
  it("«ads» bölməsi var və Statistika səhifəsi «stats» VƏ YA «ads» ilə açılır", async () => {
    const { SECTIONS, sectionForPath, canSee } = await import("../src/lib/permissions.js");
    expect(SECTIONS.map((s) => s.key)).toContain("ads");
    expect(sectionForPath("/dashboard/statistika")).toEqual(["stats", "ads"]);
    const u = (permissions) => ({ role: "admin", permissions });
    expect(canSee(u(["ads"]), ["stats", "ads"])).toBe(true);
    expect(canSee(u(["stats"]), ["stats", "ads"])).toBe(true);
    expect(canSee(u(["leads"]), ["stats", "ads"])).toBe(false);
    // Yalnız ümumi statistika verilmiş adam reklam rəqəmlərini görmür.
    expect(canSee(u(["stats"]), "ads")).toBe(false);
  });

  it("Statistika tabları öz icazəsi ilə süzülür", () => {
    const page = fs.readFileSync("src/app/(protected)/dashboard/statistika/page.js", "utf8");
    expect(page).toContain('{ key: "campaigns", label: "Reklam", section: "ads" }');
    expect(page).toContain('{ key: "content", label: "Məzmun", section: "stats" }');
    expect(page).toContain("TABS.filter((x) => canSee(user, x.section))");
  });
});
