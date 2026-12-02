import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "node:fs";
import {
  classifyChannel,
  sanitizeAttribution,
  leadAttributionFromBody,
  channelFromVisitSource,
  ATTRIBUTION_CHANNELS,
} from "#utils";
import { attributionFromVisit } from "../scripts/backfillLeadAttribution.js";
import { Lead } from "#models";
import { PRIVATE_SETTING_FIELDS } from "../controllers/public/shared.js";
import { adminSections } from "#constants";

/**
 * MÜRACİƏTİN REKLAM MƏNBƏYİ (Google Ads atribusiyası).
 *
 * Tələb: admin paneldə hər müraciətin hansı Google Ads kampaniyasından
 * gəldiyini görmək — mənbə, kampaniya, açar söz, reklam qrupu.
 *
 * Əvvəl reklam məlumatı yalnız ANONİM ZİYARƏT hadisəsində saxlanılırdı
 * (`SiteEvent.source/campaign`), açar söz və reklam qrupu heç oxunmurdu,
 * `gclid`-in yalnız var/yox olduğu yazılırdı. Müraciətin öz qeydində isə
 * heç nə yox idi.
 */

afterEach(() => vi.restoreAllMocks());

describe("kanal təyini", () => {
  it("gclid UTM olmasa da Google Ads deməkdir", () => {
    expect(classifyChannel({ gclid: "Cj0KCQ" })).toBe("google-ads");
  });

  it("google + cpc → Google Ads", () => {
    expect(classifyChannel({ source: "google", medium: "cpc" })).toBe("google-ads");
  });

  it("ödənişli Meta reklamı ayrıca kanaldır", () => {
    expect(classifyChannel({ source: "facebook", medium: "paid_social" })).toBe("meta-ads");
    expect(classifyChannel({ source: "instagram", medium: "cpc" })).toBe("meta-ads");
  });

  it("UTM yoxdursa referer ilə: axtarış → organik, sosial → sosial, qalan → referal", () => {
    expect(classifyChannel({ referrerHost: "www.google.com" })).toBe("organic");
    expect(classifyChannel({ referrerHost: "l.instagram.com" })).toBe("social");
    expect(classifyChannel({ referrerHost: "t.co" })).toBe("social");
    expect(classifyChannel({ referrerHost: "edu.gov.az" })).toBe("referral");
  });

  it("heç bir iz yoxdursa birbaşa", () => {
    expect(classifyChannel({})).toBe("direct");
  });

  it("saytın öz qısa linki ayrıca kanaldır (lib/utm.js bu medium-u qoyur)", () => {
    expect(classifyChannel({ source: "yay-kampaniyasi", medium: "qisa-link" })).toBe("short-link");
  });

  it("hər nəticə icazəli kanallar siyahısındadır", () => {
    for (const a of [{ gclid: "x" }, { source: "x" }, { referrerHost: "a.com" }, {}]) {
      expect(ATTRIBUTION_CHANNELS).toContain(classifyChannel(a));
    }
  });
});

describe("təmizləmə — açıq endpointdir", () => {
  it("Google Ads ValueTrack dəyərləri saxlanılır və kanal hesablanır", () => {
    const a = sanitizeAttribution({
      source: "google", medium: "cpc", campaign: "21458930412", term: "ingilis dili kursu",
      content: "158832211044", gclid: "Cj0KCQiA", landing: "/kurslar/ingilis-dili-kurslari",
      referrerHost: "www.google.com", ts: Date.now() - 3600_000,
    });
    expect(a).toMatchObject({
      channel: "google-ads", campaign: "21458930412", term: "ingilis dili kursu",
      content: "158832211044", gclid: "Cj0KCQiA", landing: "/kurslar/ingilis-dili-kurslari",
    });
    expect(a.capturedAt).toBeInstanceOf(Date);
  });

  it("kanal saytdan GƏLMİR — serverdə hesablanır", () => {
    // Saxta kanal göndərilsə belə nəzərə alınmır.
    expect(sanitizeAttribution({ channel: "google-ads", source: "x" }).channel).toBe("campaign");
  });

  it("yararsız giriş müraciəti sındırmır", () => {
    for (const bad of [null, undefined, "str", 5, []]) {
      expect(sanitizeAttribution(bad)).toBeUndefined();
    }
    // Boş obyekt = heç bir iz yoxdur = birbaşa gəliş (əvvəl «Məlum deyil» idi).
    expect(sanitizeAttribution({})).toEqual({ channel: "direct" });
    // İç-içə obyekt sahəyə yazılmır.
    expect(sanitizeAttribution({ source: { $gt: "" } })).toEqual({ channel: "direct" });
  });

  it("uzun dəyərlər kəsilir, idarə simvolları atılır", () => {
    const a = sanitizeAttribution({ campaign: "x".repeat(500), term: "a\u0000b\u0007c" });
    expect(a.campaign).toHaveLength(150);
    expect(a.term).toBe("abc");
  });

  it("açılış səhifəsi yalnız saytdaxili yoldur", () => {
    expect(sanitizeAttribution({ source: "g", landing: "javascript:alert(1)" }).landing).toBeUndefined();
    expect(sanitizeAttribution({ source: "g", landing: "https://evil.example/x" }).landing).toBeUndefined();
  });

  it("gələcək tarixli və ya çox köhnə klik vaxtı qəbul edilmir", () => {
    expect(sanitizeAttribution({ source: "g", ts: Date.now() + 864e5 }).capturedAt).toBeUndefined();
    expect(sanitizeAttribution({ source: "g", ts: Date.now() - 400 * 864e5 }).capturedAt).toBeUndefined();
  });
});

describe("müraciət modeli və endpoint", () => {
  it("müraciətin öz qeydində reklam bloku var", () => {
    for (const f of ["channel", "source", "medium", "campaign", "term", "content", "gclid", "landing", "capturedAt"]) {
      expect(Lead.schema.path(`attribution.${f}`), f).toBeTruthy();
    }
  });

  it("müraciət yaradılanda reklam məlumatı təmizlənib yazılır", () => {
    const src = fs.readFileSync("controllers/leadController.js", "utf8");
    expect(src).toContain("...leadAttributionFromBody(req.body?.attribution),");
  });

  it("admin siyahısı reklam kanalına görə süzülə bilir", () => {
    const src = fs.readFileSync("controllers/admin/crudController.js", "utf8");
    expect(src).toMatch(/"attribution\.channel",/);
  });

  it("kampaniya adları müraciətlər bölməsinin icazəsi ilə qorunur", () => {
    const routes = fs.readFileSync("routes/adminRoutes.js", "utf8");
    expect(routes).toMatch(/AdminRouter\.get\("\/ad-campaigns", requireSection\("leads"\)/);
    expect(routes).toMatch(/AdminRouter\.put\("\/ad-campaigns", requireSection\("leads"\)/);
  });

  it("kampaniya adları ictimai /api/site cavabına sızmır", () => {
    // Siyahı denylist-dir — yeni daxili sahə bura yazılmasa hamıya açılır.
    expect(PRIVATE_SETTING_FIELDS).toContain("adCampaigns");
  });
});

describe("marketinq hesabatları", () => {
  const routes = fs.readFileSync("routes/adminRoutes.js", "utf8");
  const crud = fs.readFileSync("controllers/admin/crudController.js", "utf8");
  const stats = fs.readFileSync("controllers/statsController.js", "utf8");

  it("kampaniya hesabatı və konversiya siyahısı AYRI «Reklam statistikası» icazəsi ilə", () => {
    expect(routes).toMatch(/AdminRouter\.get\("\/stats\/campaigns", requireSection\("ads"\)/);
    expect(routes).toMatch(/AdminRouter\.get\("\/stats\/google-conversions", requireSection\("ads"\)/);
    expect(adminSections).toContain("ads");
  });

  it("ixrac marşrutu generic /:resource-dan ƏVVƏL qeydiyyatdadır", () => {
    // Əks halda «leads/export» → getOne(id="export") olardı.
    const exp = routes.indexOf('AdminRouter.get("/leads/export"');
    const generic = routes.indexOf('AdminRouter.get("/:resource"');
    expect(exp).toBeGreaterThan(-1);
    expect(exp).toBeLessThan(generic);
  });

  it("ixrac siyahı ilə EYNİ süzgəcdən keçir (əhatə daxil) və jurnala yazılır", () => {
    const body = crud.slice(crud.indexOf("const exportLeads"));
    expect(body).toMatch(/denySection\(req, res, resource\)/);
    expect(body).toMatch(/buildListFilter\(req, entry, resource\)/);
    expect(body).toMatch(/action: "export"/);
    // Siyahının özü də həmin funksiyadan istifadə edir.
    expect(crud).toMatch(/const filter = buildListFilter\(req, entry, req\.params\.resource\)/);
    expect(crud.slice(crud.indexOf("function buildListFilter"), crud.indexOf("const list ="))).toMatch(/applyLeadScope[\s\S]*applyLeadAccess[\s\S]*applyLeadTopic/);
  });

  it("konversiya cavabında şəxsi məlumat yoxdur, 90 gündən köhnə klik atılır", () => {
    const body = stats.slice(stats.indexOf("const googleConversions"));
    const select = body.match(/\.select\("([^"]+)"\)/)[1];
    for (const pii of ["name", "phone", "email"]) expect(select.split(" ")).not.toContain(pii);
    expect(stats).toMatch(/GCLID_WINDOW_MS = 90 \* 864e5/);
  });

  it("qeydiyyat anı ayrıca saxlanılır və əl ilə yazıla bilməz", () => {
    expect(Lead.schema.path("enrolledAt")).toBeTruthy();
    expect(crud).toMatch(/"handledAt", "enrolledAt"/);
    const model = fs.readFileSync("models/lead.model.js", "utf8");
    expect(model).toMatch(/if \(this\.status === "enrolled"\) \{\s*if \(!this\.enrolledAt\) this\.enrolledAt = new Date\(\);/);
  });
});

describe("kurs: filialda format söndürülə bilər", () => {
  it("modeldə hideGroup / hideIndividual var, «…-dan AZN» söndürüləni saymır", async () => {
    const { Course } = await import("#models");
    expect(Course.schema.path("pricing").schema.path("hideIndividual")).toBeTruthy();
    expect(Course.schema.path("pricing").schema.path("hideGroup")).toBeTruthy();
    const c = new Course({ pricing: [
      { branch: "6a985ba5881477a2a7a7f4d5", group: { day: 50 }, hideGroup: true },
      { branch: "6a985ba5881477a2a7a7f4d6", group: { day: 80 } },
    ] });
    expect(c.priceFrom).toBe(80);
  });

  it("kurs sihirbazı bayraqları yazır və geri qaytarır", () => {
    const src = fs.readFileSync("controllers/courseComposer.js", "utf8");
    expect(src).toContain("hideIndividual: Boolean(b.pricing?.hideIndividual),");
    expect(src).toContain("hideIndividual: Boolean(p.hideIndividual),");
  });
});

describe("kurs: filialda qrup / fərdi tərkib yazısı", () => {
  it("modeldə 3 dilli groupLabel / individualLabel var və sihirbaz onları ötürür", async () => {
    const { Course } = await import("#models");
    expect(Course.schema.path("pricing").schema.path("groupLabel.az")).toBeTruthy();
    expect(Course.schema.path("pricing").schema.path("individualLabel.az")).toBeTruthy();
    const src = fs.readFileSync("controllers/courseComposer.js", "utf8");
    expect(src).toContain("groupLabel: b.pricing?.groupLabel || undefined,");
    expect(src).toContain('groupLabel: p.groupLabel || "",');
  });
});

describe("kanal təsnifatı — tapşırıqdakı ardıcıllıq", () => {
  const cases = [
    // 1. Google Ads
    [{ gclid: "x" }, "google-ads"],
    [{ gbraid: "x" }, "google-ads"],
    [{ wbraid: "x" }, "google-ads"],
    [{ source: "google", medium: "ppc" }, "google-ads"],
    [{ source: "google", medium: "paid" }, "google-ads"],
    // gclid UTM-dən üstündür (səhv UTM yazılsa belə)
    [{ gclid: "x", source: "newsletter", medium: "email" }, "google-ads"],
    // 2. Meta reklamı — yalnız ödənişli medium ilə
    [{ source: "fb", medium: "paid" }, "meta-ads"],
    [{ source: "ig", medium: "cpc" }, "meta-ads"],
    [{ source: "instagram", medium: "paid_social" }, "meta-ads"],
    // fbclid TƏK BAŞINA reklam deyil (adi paylaşımda da olur)
    [{ fbclid: "x" }, "social"],
    [{ fbclid: "x", referrerHost: "l.instagram.com" }, "social"],
    // 3. Digər ödənişli
    [{ ttclid: "x" }, "paid-other"],
    [{ msclkid: "x" }, "paid-other"],
    [{ source: "tiktok", medium: "cpc" }, "paid-other"],
    // 4. Qalan UTM
    [{ source: "newsletter", medium: "email" }, "email"],
    [{ source: "yay", medium: "qisa-link" }, "short-link"],
    [{ source: "partner" }, "campaign"],
    // 5–7. Referer
    [{ referrerHost: "google.com" }, "organic"],
    [{ referrerHost: "bing.com" }, "organic"],
    [{ referrerHost: "yandex.ru" }, "organic"],
    [{ referrerHost: "l.instagram.com" }, "social"],
    [{ referrerHost: "lm.facebook.com" }, "social"],
    [{ referrerHost: "t.co" }, "social"],
    [{ referrerHost: "linkedin.com" }, "social"],
    [{ referrerHost: "edu.gov.az" }, "referral"],
    // 8. Heç nə
    [{ landing: "/" }, "direct"],
  ];
  for (const [input, expected] of cases) {
    it(`${JSON.stringify(input)} → ${expected}`, () => {
      expect(classifyChannel(input)).toBe(expected);
    });
  }
});

describe("müraciətdə ilk və son toxunuş", () => {
  it("{ first, last } → son toxunuş panelə, ilk ayrıca", () => {
    const r = leadAttributionFromBody({
      first: { gclid: "AD1", landing: "/", ts: Date.now() - 864e5 },
      last: { referrerHost: "google.com", landing: "/kurslar", ts: Date.now() },
    });
    expect(r.attribution.channel).toBe("organic");
    expect(r.firstTouch).toMatchObject({ channel: "google-ads", gclid: "AD1" });
  });

  it("yalnız birbaşa ilk gəliş → «Birbaşa»", () => {
    const r = leadAttributionFromBody({ first: { landing: "/", ts: Date.now() } });
    expect(r.attribution.channel).toBe("direct");
  });

  it("köhnə keşlənmiş səhifənin düz formatı da qəbul olunur", () => {
    expect(leadAttributionFromBody({ gclid: "x" }).attribution.channel).toBe("google-ads");
  });

  it("göndərilməyibsə heç nə yazılmır", () => {
    expect(leadAttributionFromBody(undefined)).toEqual({});
  });

  it("modeldə firstTouch və yeni klik kodları var", () => {
    for (const f of ["firstTouch.channel", "attribution.gbraid", "attribution.wbraid", "attribution.fbclid", "attribution.matchtype", "attribution.device"]) {
      expect(Lead.schema.path(f), f).toBeTruthy();
    }
    expect(ATTRIBUTION_CHANNELS).toContain("legacy");
  });
});

describe("köhnə müraciətlərin bərpası", () => {
  it("ziyarət mənbəyi → kanal", () => {
    expect(channelFromVisitSource("birbaşa")).toBe("direct");
    expect(channelFromVisitSource("google-ads")).toBe("google-ads");
    expect(channelFromVisitSource("instagram.com")).toBe("social");
    expect(channelFromVisitSource("google")).toBe("organic");
    expect(channelFromVisitSource("edu.az")).toBe("referral");
    expect(channelFromVisitSource("newsletter")).toBe("campaign");
    expect(channelFromVisitSource("")).toBeNull();
  });

  it("bərpa olunan qeyd «visit» kimi işarələnir, domen / utm ayrılır", () => {
    expect(attributionFromVisit({ source: "instagram.com", ts: new Date() })).toMatchObject({ channel: "social", via: "visit", referrerHost: "instagram.com" });
    expect(attributionFromVisit({ source: "partner", campaign: "yay" })).toMatchObject({ channel: "campaign", source: "partner", campaign: "yay" });
  });

  it("skript yalnız mənbəsiz müraciətə yazır", () => {
    const src = fs.readFileSync("scripts/backfillLeadAttribution.js", "utf8");
    expect(src).toContain('filter: { _id: p.id, "attribution.channel": { $exists: false } },');
    expect(src).toContain('const APPLY = process.argv.includes("--apply");');
  });
});
