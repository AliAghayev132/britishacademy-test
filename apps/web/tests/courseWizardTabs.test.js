import { describe, it, expect } from "vitest";
import fs from "node:fs";

/**
 * KURS REDAKTORU — TAM EKRAN, TABLARLA.
 *
 * Əvvəl bütün forma (əsas məlumat, məzmun, qısa məlumat, FAQ, filiallar və
 * qiymət, SEO) bir modalda alt-alta idi — çox uzun və qarışıq.
 */

const wizard = fs.readFileSync("src/app/(protected)/dashboard/_forms/CourseWizard.jsx", "utf8");
const kit = fs.readFileSync("src/app/(protected)/dashboard/_forms/kit.jsx", "utf8");

describe("kurs redaktoru", () => {
  it("tam ekrandır və 5 taba bölünüb", () => {
    expect(wizard).toMatch(/<Overlay[\s\S]*?\bfullscreen\b/);
    for (const k of ["esas", "mezmun", "kart", "qiymet", "seo"]) {
      expect(wizard).toContain(`{ key: "${k}"`);
      expect(wizard).toContain(`hidden={tab !== "${k}"}`);
    }
  });

  it("gizli tablar DOM-da qalır (hidden) — tab dəyişəndə yazılan itmir", () => {
    expect(wizard).not.toMatch(/\{tab === "\w+" && /);
  });

  it("xəta başqa tabdakı sahəyə aiddirsə həmin taba keçilir", () => {
    expect(wizard).toMatch(/setTab\("esas"\);\s*return setError\("Kateqoriya seçin"\);/);
  });

  it("Overlay-in fullscreen və tab dəstəyi var (digər formalar dəyişmir)", () => {
    expect(kit).toContain("fullscreen ? \"h-full\"");
    expect(kit).toContain('role="tablist"');
  });
});
