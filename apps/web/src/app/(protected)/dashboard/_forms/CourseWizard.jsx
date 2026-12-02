"use client";

// ── Course wizard ──
// Creates/edits a course together with its per-branch price matrix in one go,
// mapping to the composer endpoints (POST/PUT /api/admin/courses/full). This is
// the "kurs yarat" flow: fill the course, pick the teachers who run it, then add
// the branches it runs at with their prices.

// React
import { useEffect, useMemo, useState } from "react";

// Components
import { FileUpload } from "@/components";

// Store
import {
  useAdminLookupsQuery,
  useAdminCourseFullQuery,
  useAdminCreateCourseFullMutation,
  useAdminUpdateCourseFullMutation,
} from "@/store";

// Lib
import { IMAGE_SPECS } from "@/lib";

// Utils
import { apiErrorMessage, sanitizeHtml } from "@/utils";

// Local
import {
  Overlay,
  Field,
  SectionTitle,
  TextInput,
  NumberInput,
  TextArea,
  NativeSelect,
  Toggle,
  MultiSelectChips,
  SearchableMultiSelect,
  AddButton,
  RemoveButton,
  LEVELS,
  toId,
} from "./kit";
import { SeoFields } from "./SeoFields";
import {
  LocalizedInput,
  LocalizedEditor,
  toLoc,
  trimLoc,
  locAz,
  confirmLocalized,
} from "./Localized";

// ── Defaults / helpers ──
const emptyCourse = () => ({
  title: "", slug: "", category: "", h1: "", lead: "", excerpt: "",
  levels: [],
  teachers: [],
  lesson: { perWeek: 2, minutes: 90, levelDurationMonths: [1.5, 2] },
  groupSize: { min: 3, max: 6 },
  currency: "AZN", image: "", icon: "",
  seo: { metaTitle: "", metaDescription: "" },
  isFeatured: false, order: 0, isActive: true,
});

const emptyRow = (branch = "") => ({
  branch,
  pricing: { group: { day: "", evening: "" }, individual: { day: "", evening: "" }, note: "", groupLabel: "", individualLabel: "", hideGroup: false, hideIndividual: false },
});

/** Lokallaşdırılmış dəyərin hansısa dilində mətn varmı? */
const hasText = (v) => Object.values(toLoc(v)).some((x) => String(x || "").trim());

const num = (v) => (v === "" || v === null || v === undefined ? undefined : Number(v));

export function CourseWizard({ item, onClose }) {
  const editingId = item?._id || null;

  // ── Lookups + prefill ──
  // Forma hər açılanda TƏZƏ siyahı — başqa vərəqdə əlavə olunan müəllim də görünsün.
  const { data: lk } = useAdminLookupsQuery(undefined, { refetchOnMountOrArgChange: true });
  const { data: full, isFetching: loadingFull } = useAdminCourseFullQuery(editingId, { skip: !editingId });

  const branchOpts = useMemo(
    () => (lk?.data?.branches || []).map((b) => ({ value: b._id, label: locAz(b.name) })),
    [lk],
  );
  // Adın altında filial(lar) — eyniadlı müəllimləri ayırmaq və axtarmaq üçün.
  const teacherOpts = useMemo(() => {
    const branchName = Object.fromEntries((lk?.data?.branches || []).map((b) => [b._id, locAz(b.name)]));
    return (lk?.data?.teachers || []).map((t) => ({
      value: t._id,
      label: locAz(t.fullName) || "Adsız müəllim",
      sub: [locAz(t.title), (t.branches || []).map((b) => branchName[toId(b)]).filter(Boolean).join(", ")]
        .filter(Boolean)
        .join(" · "),
    }));
  }, [lk]);
  const categoryOpts = useMemo(
    () => (lk?.data?.categories || []).map((c) => ({ value: c._id, label: locAz(c.name) })),
    [lk],
  );
  const branchName = (id) => branchOpts.find((b) => String(b.value) === String(id))?.label || "Filial";

  // ── State ──
  const [course, setCourse] = useState(emptyCourse());
  const [seo, setSeo] = useState(emptyCourse().seo);
  const [contentHtml, setContentHtml] = useState(editingId ? (full?.data?.course?.contentHtml || "") : "");
  // «Qısa məlumat» kartı və FAQ — modeldə çoxdan var, saytda görünür, amma
  // formada sahəsi yox idi: paneldən dəyişmək mümkün deyildi.
  const [info, setInfo] = useState([]);
  // Tam ekran redaktorun tabı. Gizli tablar DOM-da qalır (hidden) — yazılan
  // mətn və redaktorun vəziyyəti tab dəyişəndə itmir.
  const [tab, setTab] = useState("esas");
  const [faq, setFaq] = useState([]);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");

  // Prefill from the composer response when editing.
  useEffect(() => {
    if (!editingId) return;
    const c = full?.data?.course;
    if (!c) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- server-dən gələn kurs datası forma state-inə köçürülür (mount deyil, data gəlişi)
    setCourse({
      ...emptyCourse(),
      ...c,
      category: toId(c.category),
      levels: c.levels || [],
      // Server müəllimləri həm id, həm də populate olunmuş obyekt kimi qaytarır.
      teachers: (c.teachers || []).map(toId),
      lesson: { ...emptyCourse().lesson, ...(c.lesson || {}), levelDurationMonths: c.lesson?.levelDurationMonths || [1.5, 2] },
      groupSize: { ...emptyCourse().groupSize, ...(c.groupSize || {}) },
    });
    setSeo(c.seo || emptyCourse().seo);
    setContentHtml(c.contentHtml || "");
    setInfo((c.info || []).map((r) => ({ label: toLoc(r.label), value: toLoc(r.value) })));
    setFaq((c.faq || []).map((r) => ({ question: toLoc(r.question), answer: toLoc(r.answer) })));
    setRows(
      (full.data.branches || []).map((r) => ({
        branch: toId(r.branch),
        pricing: {
          group: { day: r.pricing?.group?.day ?? "", evening: r.pricing?.group?.evening ?? "" },
          individual: { day: r.pricing?.individual?.day ?? "", evening: r.pricing?.individual?.evening ?? "" },
          note: r.pricing?.note || "",
          groupLabel: r.pricing?.groupLabel || "",
          individualLabel: r.pricing?.individualLabel || "",
          hideGroup: Boolean(r.pricing?.hideGroup),
          hideIndividual: Boolean(r.pricing?.hideIndividual),
        },
      })),
    );
  }, [editingId, full]);

  // ── Immutable nested updaters ──
  const patchCourse = (patch) => setCourse((c) => ({ ...c, ...patch }));
  const patchRow = (ri, patch) => setRows((rs) => rs.map((r, i) => (i === ri ? { ...r, ...patch } : r)));
  const patchPricing = (ri, section, key, val) =>
    setRows((rs) => rs.map((r, i) => (i === ri ? { ...r, pricing: { ...r.pricing, [section]: { ...r.pricing[section], [key]: val } } } : r)));

  const usedBranches = new Set(rows.map((r) => String(r.branch)).filter(Boolean));
  const freeBranchOpts = branchOpts.filter((b) => !usedBranches.has(String(b.value)));

  // ── Save ──
  const [create, { isLoading: creating }] = useAdminCreateCourseFullMutation();
  const [update, { isLoading: updating }] = useAdminUpdateCourseFullMutation();
  const saving = creating || updating || (editingId && loadingFull);

  const save = async () => {
    setError("");
    // Səhv sahə başqa tabdadırsa ora keçilir — xəta görünməyən yerdə qalmasın.
    if (!course.category) {
      setTab("esas");
      return setError("Kateqoriya seçin");
    }

    const guard = await confirmLocalized([
      { label: "Kurs adı", value: course.title, required: true },
      { label: "SEO başlıq (H1)", value: course.h1 },
      { label: "Qısa təsvir (lead)", value: course.lead },
      { label: "Excerpt", value: course.excerpt },
      { label: "Məzmun", value: contentHtml },
    ]);
    if (!guard.ok) {
      if (guard.error) {
        setError(guard.error);
        if (!locAz(course.title)) setTab("esas");
      }
      return;
    }

    const body = {
      course: {
        title: trimLoc(course.title),
        // Send slug only when set; blank lets the server auto-generate.
        ...(course.slug?.trim() ? { slug: course.slug.trim() } : {}),
        category: course.category,
        h1: trimLoc(course.h1),
        lead: trimLoc(course.lead),
        excerpt: trimLoc(course.excerpt),
        levels: course.levels,
        teachers: course.teachers,
        lesson: {
          perWeek: num(course.lesson.perWeek),
          minutes: num(course.lesson.minutes),
          levelDurationMonths: [num(course.lesson.levelDurationMonths[0]), num(course.lesson.levelDurationMonths[1])],
        },
        groupSize: { min: num(course.groupSize.min), max: num(course.groupSize.max) },
        currency: course.currency || "AZN",
        image: course.image || undefined,
        icon: course.icon || undefined,
        seo,
        isFeatured: !!course.isFeatured,
        order: num(course.order) || 0,
        isActive: !!course.isActive,
        contentHtml: trimLoc(contentHtml),
        // Yalnız TAM boş sətirlər atılır — hansısa dildə mətn varsa qalır
        // (AZ boş, EN/RU dolu olan element səssizcə itməsin).
        info: info.filter((r) => hasText(r.label) || hasText(r.value)).map((r) => ({ label: trimLoc(r.label), value: trimLoc(r.value) })),
        faq: faq.filter((r) => hasText(r.question) || hasText(r.answer)).map((r) => ({ question: trimLoc(r.question), answer: trimLoc(r.answer) })),
      },
      branches: rows.filter((r) => r.branch).map((r) => ({
        branch: r.branch,
        pricing: {
          group: { day: num(r.pricing.group.day), evening: num(r.pricing.group.evening) },
          individual: { day: num(r.pricing.individual.day), evening: num(r.pricing.individual.evening) },
          note: r.pricing.note || undefined,
          groupLabel: r.pricing.groupLabel || undefined,
          individualLabel: r.pricing.individualLabel || undefined,
          hideGroup: !!r.pricing.hideGroup,
          hideIndividual: !!r.pricing.hideIndividual,
        },
      })),
    };

    try {
      if (editingId) await update({ id: editingId, data: body }).unwrap();
      else await create(body).unwrap();
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err, "Yadda saxlanmadı"));
    }
  };

  const g2 = "grid grid-cols-2 gap-4";

  // ── Preview (as it will look on the site) ──
  const priceRows = rows
    .filter((r) => r.branch)
    .map((r) => {
      const prices = [
        r.pricing.group.day,
        r.pricing.group.evening,
        r.pricing.individual.day,
        r.pricing.individual.evening,
      ]
        .map((v) => Number(v))
        .filter((n) => Number.isFinite(n) && n > 0);
      const min = prices.length ? Math.min(...prices) : null;
      return { name: branchName(r.branch), min };
    });

  const preview = (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-lg font-bold text-gray-900">
        {course.icon && <span>{course.icon}</span>}
        <span>{locAz(course.title) || "Kurs adı"}</span>
      </div>
      {locAz(course.lead) && (
        <p className="text-sm text-gray-600">{locAz(course.lead)}</p>
      )}
      {course.levels?.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {course.levels.map((l) => (
            <span
              key={l}
              className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-900"
            >
              {l}
            </span>
          ))}
        </div>
      )}
      {priceRows.length > 0 && (
        <div className="space-y-1 text-sm text-gray-700">
          {priceRows.map((p, i) => (
            <div key={i} className="flex justify-between border-t border-gray-100 pt-1">
              <span>{p.name}</span>
              <span className="font-semibold">
                {p.min != null
                  ? `${p.min} ${course.currency || "AZN"}/ay`
                  : "—"}
              </span>
            </div>
          ))}
        </div>
      )}
      {locAz(contentHtml) && (
        <div
          className="bz-body mt-4"
          dangerouslySetInnerHTML={{ __html: sanitizeHtml(locAz(contentHtml)) }}
        />
      )}
    </div>
  );

  return (
    <Overlay
      active={course.isActive}
      onActiveChange={(v) => patchCourse({ isActive: v })}
      localized
      fullscreen
      tabs={[
        { key: "esas", label: "Əsas məlumat" },
        { key: "mezmun", label: "Məzmun" },
        { key: "kart", label: "Qısa məlumat və FAQ", count: info.length + faq.length },
        { key: "qiymet", label: "Filiallar və qiymət", count: rows.length },
        { key: "seo", label: "SEO" },
      ]}
      tab={tab}
      onTabChange={setTab}
      title={editingId ? `Kursu redaktə et${locAz(course.title) ? ` — ${locAz(course.title)}` : ""}` : "Yeni kurs"}
      subtitle="Tablar arasında keçəndə yazdıqlarınız itmir — «Yadda saxla» hamısını birlikdə saxlayır."
      onClose={onClose}
      onSave={save}
      saving={saving}
      error={error}
      preview={preview}
    >
      {editingId && loadingFull ? (
        <p className="text-sm text-gray-500">Yüklənir…</p>
      ) : (
        <>
          <div hidden={tab !== "esas"} className="space-y-6">
          {/* ── Course basics ── */}
          <section className="space-y-4">
            <SectionTitle>Kurs məlumatı</SectionTitle>
            <div className={g2}>
              <Field label="Kurs adı" required info="3 dildə — AZ mütləqdir"><LocalizedInput value={course.title} onChange={(v) => patchCourse({ title: v })} /></Field>
              <Field label="Kateqoriya" required info="Kursun aid olduğu bölmə (menyu/filtrləmə üçün)"><NativeSelect placeholder="Seç…" options={categoryOpts} value={course.category} onChange={(e) => patchCourse({ category: e.target.value })} /></Field>
            </div>
            <Field label="Slug (linki)" info="Boş buraxsan addan avtomatik yaranır"><TextInput value={course.slug} onChange={(e) => patchCourse({ slug: e.target.value })} placeholder="ielts-hazirliq" /></Field>
            <Field label="SEO başlıq (H1)" hint="3 dildə — boş qalsa kurs adı işlənir"><LocalizedInput value={course.h1} onChange={(v) => patchCourse({ h1: v })} /></Field>
            <Field label="Qısa təsvir (lead)" info="3 dildə — səhifə başında görünən qısa mətn"><LocalizedInput value={course.lead} onChange={(v) => patchCourse({ lead: v })} multiline rows={2} /></Field>
            <Field label="Excerpt (kart mətni)" info="3 dildə — kurs kartında görünən bir cümlə"><LocalizedInput value={course.excerpt} onChange={(v) => patchCourse({ excerpt: v })} /></Field>
            <Field label="Səviyyələr" info="Kursun əhatə etdiyi səviyyələr (A1–C2)"><MultiSelectChips options={LEVELS.map((l) => ({ value: l, label: l }))} value={course.levels} onChange={(v) => patchCourse({ levels: v })} /></Field>
            {/* Müəllim–kurs bağlılığı ARTIQ kursda saxlanılır — müəllim
                formasında kurs siyahısı yoxdur, təkrar yazılış olmasın. */}
            <Field label="Müəllimlər" info="Kursu keçən müəllimlər — müəllim səhifəsində bu kurs görünür.">
              <SearchableMultiSelect
                options={teacherOpts}
                value={course.teachers}
                onChange={(v) => patchCourse({ teachers: v })}
                empty="Müəllim tapılmadı"
                searchPlaceholder="Müəllim adı və ya filial…"
              />
            </Field>
            <div className="grid grid-cols-4 gap-4">
              <Field label="Həftədə dərs" info="Həftədə neçə dərs keçilir"><NumberInput value={course.lesson.perWeek} onChange={(e) => patchCourse({ lesson: { ...course.lesson, perWeek: e.target.value } })} /></Field>
              <Field label="Dəqiqə" info="Bir dərsin uzunluğu (dəq)"><NumberInput value={course.lesson.minutes} onChange={(e) => patchCourse({ lesson: { ...course.lesson, minutes: e.target.value } })} /></Field>
              <Field label="Qrup min" info="Qrupdakı minimum tələbə"><NumberInput value={course.groupSize.min} onChange={(e) => patchCourse({ groupSize: { ...course.groupSize, min: e.target.value } })} /></Field>
              <Field label="Qrup max" info="Qrupdakı maksimum tələbə"><NumberInput value={course.groupSize.max} onChange={(e) => patchCourse({ groupSize: { ...course.groupSize, max: e.target.value } })} /></Field>
            </div>
            <div className={g2}>
              <Field label="Şəkil" info="Kursun kart/başlıq şəkli"><FileUpload value={course.image} onChange={(url) => patchCourse({ image: url })} kind="image" spec={IMAGE_SPECS.courseImage} /></Field>
              <Field label="İkon (emoji/ad)" info="Kart üçün emoji, məs. 🎯"><TextInput value={course.icon} onChange={(e) => patchCourse({ icon: e.target.value })} /></Field>
            </div>
            <Field label="Sıra (order)"><NumberInput value={course.order} onChange={(e) => patchCourse({ order: e.target.value })} /></Field>
            <div className="flex gap-8">
              <Toggle checked={course.isFeatured} onChange={(v) => patchCourse({ isFeatured: v })} label="Ana səhifədə göstər" />
            </div>
          </section>

          </div>

          <div hidden={tab !== "kart"} className="space-y-6">
          {/* ── Qısa məlumat kartı ── */}
          <section className="space-y-4">
            <SectionTitle right={<AddButton onClick={() => setInfo((rs) => [...rs, { label: toLoc(""), value: toLoc("") }])}>Sətir əlavə et</AddButton>}>
              Qısa məlumat kartı
            </SectionTitle>
            <p className="text-xs text-gray-400">Kurs səhifəsindəki «Qısa məlumat» kartı — məs. Müddət: 3 ay, Müəllim: IELTS 8.5 · 10 il təcrübə.</p>
            {info.length === 0 && <p className="text-sm text-gray-400">Sətir yoxdur.</p>}
            {info.map((r, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_auto] items-end gap-3">
                <Field label="Ad"><LocalizedInput value={r.label} onChange={(v) => setInfo((rs) => rs.map((x, j) => (j === i ? { ...x, label: v } : x)))} /></Field>
                <Field label="Dəyər"><LocalizedInput value={r.value} onChange={(v) => setInfo((rs) => rs.map((x, j) => (j === i ? { ...x, value: v } : x)))} /></Field>
                <div className="pb-1"><RemoveButton onClick={() => setInfo((rs) => rs.filter((_, j) => j !== i))} /></div>
              </div>
            ))}
          </section>

          {/* ── FAQ ── */}
          <section className="space-y-4">
            <SectionTitle right={<AddButton onClick={() => setFaq((rs) => [...rs, { question: toLoc(""), answer: toLoc("") }])}>Sual əlavə et</AddButton>}>
              Tez-tez verilən suallar
            </SectionTitle>
            {faq.length === 0 && <p className="text-sm text-gray-400">Sual yoxdur.</p>}
            {faq.map((r, i) => (
              <div key={i} className="space-y-3 rounded-xl border border-gray-200 p-4">
                <div className="flex items-end gap-3">
                  <Field label={`Sual ${i + 1}`} className="flex-1"><LocalizedInput value={r.question} onChange={(v) => setFaq((rs) => rs.map((x, j) => (j === i ? { ...x, question: v } : x)))} /></Field>
                  <div className="pb-1"><RemoveButton onClick={() => setFaq((rs) => rs.filter((_, j) => j !== i))} /></div>
                </div>
                <Field label="Cavab"><LocalizedInput multiline rows={2} value={r.answer} onChange={(v) => setFaq((rs) => rs.map((x, j) => (j === i ? { ...x, answer: v } : x)))} /></Field>
              </div>
            ))}
          </section>

          </div>

          <div hidden={tab !== "mezmun"} className="space-y-6">
          {/* ── Məzmun ── */}
          <section className="space-y-4">
            <SectionTitle>Məzmun</SectionTitle>
            <Field as="div" label="Məzmun" info="3 dildə">
              <LocalizedEditor value={contentHtml} onChange={setContentHtml} />
            </Field>
          </section>

          </div>

          <div hidden={tab !== "qiymet"} className="space-y-6">
          {/* ── Branches + pricing ── */}
          <section className="space-y-4">
            <SectionTitle
              right={<AddButton onClick={() => setRows((rs) => [...rs, emptyRow(freeBranchOpts[0]?.value || "")])}>Filial əlavə et</AddButton>}
            >
              Filiallar və qiymət
            </SectionTitle>

            {rows.length === 0 && <p className="text-sm text-gray-400">Hələ filial əlavə edilməyib. Bu kursun keçiriləcəyi filialları əlavə et.</p>}

            {rows.map((r, ri) => (
              <div key={ri} className="rounded-xl border border-gray-200 p-4 space-y-4">
                <div className="flex items-end gap-3">
                  <Field label="Filial" className="flex-1">
                    <NativeSelect
                      placeholder="Seç…"
                      value={r.branch}
                      options={branchOpts.filter((b) => !usedBranches.has(String(b.value)) || String(b.value) === String(r.branch))}
                      onChange={(e) => patchRow(ri, { branch: e.target.value })}
                    />
                  </Field>
                  <RemoveButton onClick={() => setRows((rs) => rs.filter((_, i) => i !== ri))} />
                </div>

                {/* pricing */}
                <div className="rounded-lg bg-gray-50 p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs font-bold uppercase tracking-wide text-gray-500">Qiymət (AZN/ay)</div>
                    {/* Bu filialda təklif olunmayan format saytda göstərilmir. */}
                    <div className="flex flex-wrap gap-5">
                      <Toggle checked={!r.pricing.hideGroup} onChange={(v) => patchRow(ri, { pricing: { ...r.pricing, hideGroup: !v } })} label="Qrup dərsi var" />
                      <Toggle checked={!r.pricing.hideIndividual} onChange={(v) => patchRow(ri, { pricing: { ...r.pricing, hideIndividual: !v } })} label="Fərdi dərs var" />
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-3">
                    {!r.pricing.hideGroup && <Field label="Qrup · gündüz"><NumberInput value={r.pricing.group.day} onChange={(e) => patchPricing(ri, "group", "day", e.target.value)} /></Field>}
                    {!r.pricing.hideGroup && <Field label="Qrup · axşam"><NumberInput value={r.pricing.group.evening} onChange={(e) => patchPricing(ri, "group", "evening", e.target.value)} /></Field>}
                    {!r.pricing.hideIndividual && <Field label="Fərdi · gündüz"><NumberInput value={r.pricing.individual.day} onChange={(e) => patchPricing(ri, "individual", "day", e.target.value)} /></Field>}
                    {!r.pricing.hideIndividual && <Field label="Fərdi · axşam"><NumberInput value={r.pricing.individual.evening} onChange={(e) => patchPricing(ri, "individual", "evening", e.target.value)} /></Field>}
                  </div>
                  {/* Kartda «Qrup» / «Fərdi» sözünün altındakı yazı. */}
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    {!r.pricing.hideGroup && (
                      <Field label="Qrup tərkibi" info={`3 dildə — kartda «Qrup» altında. Boş qalsa: ${course.groupSize.min || 3}–${course.groupSize.max || 6} nəfər (Əsas məlumat → Qrup min/max)`}>
                        <LocalizedInput value={r.pricing.groupLabel} onChange={(v) => patchRow(ri, { pricing: { ...r.pricing, groupLabel: v } })} />
                      </Field>
                    )}
                    {!r.pricing.hideIndividual && (
                      <Field label="Fərdi tərkibi" info="3 dildə — kartda «Fərdi» altında. Boş qalsa: 1 nəfər">
                        <LocalizedInput value={r.pricing.individualLabel} onChange={(v) => patchRow(ri, { pricing: { ...r.pricing, individualLabel: v } })} />
                      </Field>
                    )}
                  </div>
                  {r.pricing.hideGroup && r.pricing.hideIndividual && (
                    <p className="text-xs text-amber-600">Hər iki format söndürülüb — kartda yalnız filial adı və qeyd görünəcək.</p>
                  )}
                  <Field label="Qeyd" info="3 dildə — qiymətə dair əlavə qeyd (məs. endirim)" className="mt-3"><LocalizedInput value={r.pricing.note} onChange={(v) => patchRow(ri, { pricing: { ...r.pricing, note: v } })} /></Field>
                </div>

              </div>
            ))}
          </section>

          </div>

          <div hidden={tab !== "seo"} className="space-y-6">
          {/* ── SEO ── */}
          <SeoFields
            value={seo}
            onChange={setSeo}
            context={{ kind: "dil kursu", title: course.title, body: [course.h1, course.lead, course.excerpt, contentHtml] }}
          />
          </div>
        </>
      )}
    </Overlay>
  );
}
