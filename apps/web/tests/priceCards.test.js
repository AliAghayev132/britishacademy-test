import { describe, it, expect } from "vitest";
import fs from "node:fs";

/**
 * KURSUN FİLİAL QİYMƏT KARTLARI.
 *
 * 1) Filial üzrə «Qeyd» (admin: kurs → filiallar və qiymət) saxlanılırdı və
 *    API-dən gəlirdi, amma kartda göstərilmirdi.
 * 2) Kartların üstündəki ümumi izah («Axşam qrupları — qrup üçün +10 AZN,
 *    fərdi üçün +20 AZN») hər kurs üçün doğru deyildi — sahibinin istəyi ilə
 *    çıxarıldı.
 */

const cards = fs.readFileSync("src/components/site/PriceCards.jsx", "utf8");
const strings = fs.readFileSync("src/lib/i18n/strings.js", "utf8");
const css = fs.readFileSync("src/styles/globals.css", "utf8");

describe("qiymət kartları", () => {
  it("filial qeydi kartda göstərilir", () => {
    expect(cards).toContain('{p.note && <p className="ba-pricecard-note">{p.note}</p>}');
    // Admin qeydi bir neçə sətirlə yaza bilər — sətir sonları itməsin.
    expect(css).toMatch(/\.ba-pricecard-note \{[^}]*white-space: pre-line;/);
    // Yaşıl fon, ağ yazı.
    expect(css).toMatch(/\.ba-pricecard-note \{[^}]*background: #15803D; color: #fff;/);
  });

  it("«+10 / +20 AZN» ümumi izahı yoxdur (3 dildə)", () => {
    expect(cards).not.toContain("price.intro");
    expect(strings).not.toContain('"price.intro"');
    expect(strings).not.toContain("Axşam qrupları — qrup dərsi üçün +10 AZN");
  });
});

describe("qiymətlər səhifəsi", () => {
  it("«Axşam qrupları niyə baha olur?» sual-cavabı (+10/+20 AZN) 3 dildə yoxdur", () => {
    const page = fs.readFileSync("src/app/(public)/kurslar/qiymetler/page.js", "utf8");
    expect(page).not.toMatch(/\+10 AZN|\+20 AZN/);
    expect(page).not.toContain("Axşam qrupları niyə baha olur?");
  });
});

describe("filialda format söndürülə bilər (məs. danışıq klubunda fərdi yoxdur)", () => {
  const wizard = fs.readFileSync("src/app/(protected)/dashboard/_forms/CourseWizard.jsx", "utf8");
  const prices = fs.readFileSync("src/app/(public)/kurslar/qiymetler/page.js", "utf8");

  it("kurs formasında hər filial üçün «Qrup dərsi var» / «Fərdi dərs var»", () => {
    expect(wizard).toContain('label="Qrup dərsi var"');
    expect(wizard).toContain('label="Fərdi dərs var"');
    expect(wizard).toContain("hideIndividual: !!r.pricing.hideIndividual,");
  });

  it("kartda söndürülmüş və ya qiyməti yazılmamış format göstərilmir", () => {
    expect(cards).toContain("const showGroup = !p.hideGroup && hasPrice(p.group);");
    expect(cards).toContain("const showIndividual = !p.hideIndividual && hasPrice(p.individual);");
    expect(cards).toContain("{(showGroup || showIndividual) && (");
  });

  it("qiymətlər cədvəli söndürülmüş formatı hesablamır", () => {
    expect(prices).toContain(".filter((p) => !p?.[hidden])");
  });
});

describe("«Qrup» / «Fərdi» altındakı tərkib yazısı idarə olunur", () => {
  const wizard = fs.readFileSync("src/app/(protected)/dashboard/_forms/CourseWizard.jsx", "utf8");

  it("filialda «Qrup tərkibi» / «Fərdi tərkibi» sahələri var və göndərilir", () => {
    expect(wizard).toContain('label="Qrup tərkibi"');
    expect(wizard).toContain('label="Fərdi tərkibi"');
    expect(wizard).toContain("groupLabel: r.pricing.groupLabel || undefined,");
  });

  it("kart: filialın yazısı → kursun Qrup min/max → defolt", () => {
    expect(cards).toContain("p.groupLabel ||");
    expect(cards).toContain('t("price.people")');
    expect(cards).toContain('const individualText = p.individualLabel || t("price.onePerson");');
    expect(cards).toContain("groupSize={course.groupSize}");
    // Sabit «3–6 nəfər» artıq birbaşa başlığa yazılmır.
    expect(cards).not.toContain('<span>{t("price.group")}</span>');
  });
});
