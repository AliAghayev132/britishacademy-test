"use client";

// Lib
import { useLocale, useT } from "@/lib";

// Utils
import { metroLabel } from "@/utils";

// ── Constants ──
const CC = ["#2E6BE6", "#12B5A5", "#7C4DFF", "#E0533D"];

// ── Subcomponents ──
function CustomPricing({ course }) {
  const rows = course.customPricing || [];
  return (
    <>
      <div style={{ border: "1px solid #ECEDF2", borderRadius: 20, background: "#fff", overflow: "hidden", maxWidth: 720 }}>
        {rows.map((r, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, padding: "16px 24px", borderBottom: i < rows.length - 1 ? "1px solid #ECEDF2" : "none" }}>
            <span style={{ fontSize: 15, fontWeight: 600, color: "#33333D" }}>{r.label}</span>
            <span style={{ fontSize: 15, fontWeight: 800, color: "var(--accent)", whiteSpace: "nowrap" }}>{r.value}</span>
          </div>
        ))}
      </div>
      {course.pricingNote && (
        <p style={{ fontSize: 14.5, color: "#33333D", margin: "18px 0 0", padding: "13px 16px", background: "var(--accent-soft)", borderRadius: 12, fontWeight: 600 }}>{course.pricingNote}</p>
      )}
    </>
  );
}

/** Formatın heç olmasa bir qiyməti varmı? Boş sütun göstərilməsin. */
const hasPrice = (x) => [x?.day, x?.evening].some((v) => typeof v === "number" && v > 0);

/** Qiymət xanası; həmin vaxt üçün qiymət yoxdursa «—». */
function PriceCell({ v }) {
  const t = useT();
  return <td>{typeof v === "number" && v > 0 ? <>{v} <i>{t("svc.perMonth")}</i></> : "—"}</td>;
}

function BranchPriceCard({ p, cc, groupSize }) {
  const t = useT();
  const locale = useLocale();
  const b = p.branch;
  // Sütun göstərilir: admin söndürməyibsə VƏ qiyməti yazılıbsa.
  const showGroup = !p.hideGroup && hasPrice(p.group);
  const showIndividual = !p.hideIndividual && hasPrice(p.individual);
  // Başlıq altındakı tərkib: filialın öz yazısı → kursun Qrup min/max → defolt.
  const min = groupSize?.min;
  const max = groupSize?.max;
  const groupText =
    p.groupLabel || (min && max ? `${min === max ? min : `${min}–${max}`} ${t("price.people")}` : t("price.group"));
  const individualText = p.individualLabel || t("price.onePerson");
  return (
    <div className="ba-pricecard" style={{ "--c": cc }}>
      <div className="ba-pricecard-head">
        <span className="ba-pricecard-name">{b?.name}</span>
        <span className="ba-pricecard-addr">{b?.address}{b?.metro ? ` · ${metroLabel(b.metro, locale)}` : ""}</span>
      </div>
      {(showGroup || showIndividual) && (
        <table className="ba-ptable">
          <thead>
            <tr>
              <th scope="col"><span className="ba-sr">{t("price.time")}</span></th>
              {showGroup && <th scope="col">{t("price.groupLabel")} <span>{groupText}</span></th>}
              {showIndividual && <th scope="col">{t("price.individual")} <span>{individualText}</span></th>}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">{t("price.day")} <span>09:00–17:00</span></th>
              {showGroup && <PriceCell v={p.group?.day} />}
              {showIndividual && <PriceCell v={p.individual?.day} />}
            </tr>
            <tr>
              <th scope="row">{t("price.evening")} <span>{t("price.afterEvening")}</span></th>
              {showGroup && <PriceCell v={p.group?.evening} />}
              {showIndividual && <PriceCell v={p.individual?.evening} />}
            </tr>
          </tbody>
        </table>
      )}
      {/* Filial üzrə qeyd (admin: kurs → filiallar və qiymət → «Qeyd»). Əvvəl
          saxlanılırdı, amma kartda göstərilmirdi. Sətir sonları qorunur. */}
      {p.note && <p className="ba-pricecard-note">{p.note}</p>}
    </div>
  );
}

/**
 * Per-branch price cards: group/individual × day/evening matrix.
 *
 * Kartların üstündəki ümumi izah («Axşam qrupları +10/+20 AZN…») çıxarıldı —
 * hər kurs üçün doğru deyildi; filiala aid fərqlər kartın öz qeydindədir.
 *
 * Müəllim çipləri buradan çıxarıldı — filial üzrə müəllim bölgüsü artıq API-də
 * yoxdur; müəllimlər kurs səhifəsində ayrı bölmədə göstərilir.
 */
export function PriceCards({ course }) {
  // ── Custom pricing mode ──
  if (course.pricingMode === "custom") {
    return <CustomPricing course={course} />;
  }

  // ── Render ──
  return (
    <div className="ba-pricegrid">
      {course.pricing.map((p, i) => (
        <BranchPriceCard key={i} p={p} cc={CC[i % CC.length]} groupSize={course.groupSize} />
      ))}
    </div>
  );
}
