"use client";

// React
import { useState } from "react";

// Icons
import {
  Search,
  X,
  SlidersHorizontal,
  ChevronDown,
  Megaphone,
  FileSpreadsheet,
} from "lucide-react";

// Components
import { notify, DateRangePicker, Pagination, QueryState } from "@/components";

// Hooks
import { useDebouncedValue } from "@/hooks";

// Store
import {
  useAdminListQuery,
  useAdminLeadStatusMutation,
  useAdminLookupsQuery,
  useAdCampaignsQuery,
  useLazyAdminLeadsExportQuery,
  useAdminLeadChannelSummaryQuery,
} from "@/store";

// Lib
import { pickAz, leadExportRows, downloadLeadsXlsx } from "@/lib";

// Utils
import { fmtDate, fmtTime, apiErrorMessage } from "@/utils";

// Local
import { NativeSelect } from "../_forms/kit";
import { AdCampaignsModal } from "./AdCampaignsModal";
import { AttributionModal } from "./AttributionModal";
import { AD_CHANNELS, AD_CHANNEL_OPTIONS, channelOf } from "./adChannels";

const STATUS = [
  { key: "new", label: "Yeni", cls: "bg-blue-100 text-blue-700", color: "#2563EB" },
  { key: "contacted", label: "Əlaqə saxlanıldı", cls: "bg-amber-100 text-amber-700", color: "#D97706" },
  { key: "waiting", label: "Gözləmədə", cls: "bg-violet-100 text-violet-700", color: "#7C4DFF" },
  { key: "enrolled", label: "Qeydiyyatdan keçdi", cls: "bg-emerald-100 text-emerald-700", color: "#059669" },
  { key: "rejected", label: "İmtina", cls: "bg-gray-200 text-gray-600", color: "#6B7280" },
];
const STATUS_OPTIONS = STATUS.map((s) => ({ value: s.key, label: s.label, color: s.color }));
const STATUS_BY_KEY = Object.fromEntries(STATUS.map((s) => [s.key, s]));

// FORMA — müraciət saytın hansı formasından gəlib. Reklam mənbəyi (Google Ads,
// organik…) ayrıdır: `attribution.channel`, bax adChannels.js.
const SOURCE_OPTIONS = [
  { value: "apply-modal", label: "Müraciət formu" },
  { value: "contact-page", label: "Əlaqə səhifəsi" },
  { value: "course-page", label: "Kurs səhifəsi" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "phone", label: "Telefon" },
  { value: "other", label: "Digər" },
];
const SOURCE_LABEL = Object.fromEntries(SOURCE_OPTIONS.map((s) => [s.value, s.label]));

// Excel faylında cədvəldəki adlar işlənir, daxili açarlar yox.
const EXPORT_LABELS = {
  status: Object.fromEntries(STATUS.map((s) => [s.key, s.label])),
  source: SOURCE_LABEL,
  channel: Object.fromEntries(AD_CHANNELS.map((c) => [c.key, c.label])),
};

/** Telefonu wa.me üçün rəqəmlərə çevir. */
const waNumber = (phone) => String(phone || "").replace(/[^\d]/g, "");

/**
 * Müraciətlər siyahısı.
 *
 * `abroadOnly` — yalnız xaricdə təhsil müraciətləri. Sidebar-da ayrıca bənd
 * var və o, bu komponenti həmin bayraqla render edir; siyahı, filtrlər və
 * əməliyyatlar eynidir, ona görə ayrı səhifə yazmaq təkrar olardı.
 */
export function LeadsView({ abroadOnly = false }) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatusFilter] = useState("");
  const [source, setSource] = useState("");
  const [channel, setChannel] = useState("");
  const [campaignsOpen, setCampaignsOpen] = useState(false);
  const [attrLead, setAttrLead] = useState(null); // xam mənbə pəncərəsi
  const [branch, setBranch] = useState("");
  const [course, setCourse] = useState("");
  const [destination, setDestination] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  // Filtr paneli yığcamdır: yalnız axtarış görünür, qalanı açılan paneldədir.
  // Filtr aktivdirsə panel avtomatik açıq gəlir — gizli süzgəc çaşdırardı.
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Filial və kurs siyahıları — filtr üçün.
  const { data: lookups } = useAdminLookupsQuery();
  const branchOptions = (lookups?.data?.branches || []).map((b) => ({
    value: b._id,
    label: pickAz(b.name),
  }));
  const courseOptions = (lookups?.data?.courses || []).map((c) => ({
    value: c._id,
    label: pickAz(c.title),
  }));

  // Ölkə siyahısı lookups-dan gəlir; boşdursa filtr ümumiyyətlə göstərilmir.
  const destinationOptions = (lookups?.data?.destinations || []).map((d) => ({
    value: d._id,
    label: pickAz(d.country),
  }));

  // Kampaniya ID → ad (Google Ads ünvana yalnız ID yazır).
  const { data: adCampaigns } = useAdCampaignsQuery();
  const campaignName = Object.fromEntries((adCampaigns?.data?.map || []).map((c) => [c.id, c.name]));

  const activeFilters = {
    // Xaricdə təhsil müraciətləri AYRI siyahıdır: bu bayraqla server yalnız
    // onları qaytarır, ümumi siyahıda isə onları süzüb atır (applyLeadTopic).
    ...(abroadOnly ? { abroad: 1 } : {}),
    ...(status ? { status } : {}),
    ...(source ? { source } : {}),
    ...(channel ? { "attribution.channel": channel } : {}),
    ...(branch ? { branch } : {}),
    ...(course ? { course } : {}),
    ...(destination ? { destinations: destination } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };
  const hasFilter = Boolean(search || status || source || channel || branch || course || destination || from || to);
  // Ölkə süzgəci ümumi siyahıda göstərilmir, ona görə sayğacda da yer almır.
  // Düymədəki rəqəm — neçə süzgəc aktivdir (axtarış ayrıca sahədir, sayılmır).
  const activeCount = [status, source, channel, branch, course, ...(abroadOnly ? [destination] : []), from, to].filter(Boolean).length;
  // Filtr aktivdirsə panel açıq qalır — gizli süzgəc nəticəni dəyişir,
  // amma səbəbi görünmür və bu, çaşdırıcıdır.
  const panelOpen = filtersOpen || activeCount > 0;

  // Backend leads-i həmişə createdAt: -1 (ən yenilər ən yuxarıda) qaytarır.
  const debouncedSearch = useDebouncedValue(search);
  const { data, isLoading, isFetching, isError, error, refetch } = useAdminListQuery({
    resource: "leads",
    page,
    limit: 20,
    search: debouncedSearch || undefined,
    ...activeFilters,
  });
  const [setStatus] = useAdminLeadStatusMutation();
  const { data: summaryData } = useAdminLeadChannelSummaryQuery({
    search: debouncedSearch || undefined,
    ...activeFilters,
  });
  const summary = summaryData?.data?.items || [];
  const [loadExport, { isFetching: exporting }] = useLazyAdminLeadsExportQuery();

  // Ekrandakı filtrlərlə eyni müraciətlər — bütün səhifələr birlikdə.
  const exportXlsx = async () => {
    try {
      const res = await loadExport({ search: search || undefined, ...activeFilters }).unwrap();
      const { items = [], truncated, limit } = res.data || {};
      if (!items.length) {
        notify.error("İxrac üçün müraciət yoxdur");
        return;
      }
      const rows = leadExportRows(items, { labels: EXPORT_LABELS, campaignName });
      const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Baku" });
      await downloadLeadsXlsx(rows, `muracietler${abroadOnly ? "-xaricde-tehsil" : ""}-${day}.xlsx`);
      notify.success(
        truncated ? `İlk ${limit} müraciət ixrac edildi — hamısı üçün tarix aralığını daraldın` : `${items.length} müraciət ixrac edildi`,
      );
    } catch (err) {
      notify.error(apiErrorMessage(err, "İxrac alınmadı"));
    }
  };

  const items = data?.data?.items || [];
  const pagination = data?.data?.pagination;

  const change = async (lead, next) => {
    try {
      await setStatus({ id: lead._id, status: next }).unwrap();
    } catch (err) {
      notify.error(apiErrorMessage(err, "Yenilənmədi"));
    }
  };

  // Hər filtr dəyişikliyi 1-ci səhifəyə qaytarır — əks halda 5-ci səhifədə
  // filtr seçəndə boş nəticə görünürdü.
  const setFilter = (setter) => (v) => {
    setter(v);
    setPage(1);
  };

  const resetFilters = () => {
    setSearch("");
    setStatusFilter("");
    setSource("");
    setChannel("");
    setBranch("");
    setCourse("");
    setDestination("");
    setFrom("");
    setTo("");
    setPage(1);
  };

  return (
    <div>
      {/* ── Filtrlər ──
          Yığcam sətir: axtarış + «Filtrlər» düyməsi. Qalan süzgəclər açılan
          paneldədir — beş seçici yan-yana duranda sətir dolurdu.
          Filtr aktivdirsə panel avtomatik açıq gəlir: gizli süzgəc nəticəni
          dəyişir, amma səbəbi görünmür və bu, çaşdırıcıdır. */}
      <div className="mb-4 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              value={search}
              onChange={(e) => setFilter(setSearch)(e.target.value)}
              placeholder="Ad, telefon və ya e-poçt…"
              className="w-64 rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-500"
            />
          </div>

          <button
            type="button"
            onClick={() => setFiltersOpen((o) => !o)}
            aria-expanded={panelOpen}
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold transition ${
              activeCount > 0
                ? "border-[#00157A] bg-[#00157A]/5 text-[#00157A]"
                : "border-gray-200 text-gray-600 hover:border-gray-300"
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            Filtrlər
            {activeCount > 0 && (
              <span className="rounded-full bg-[#00157A] px-1.5 text-[11px] font-bold text-white">
                {activeCount}
              </span>
            )}
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${panelOpen ? "rotate-180" : ""}`} />
          </button>

          {/* Ekrandakı filtrlərlə Excel faylı. */}
          <button
            type="button"
            onClick={exportXlsx}
            disabled={exporting}
            className="ml-auto inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-600 transition hover:border-gray-300 hover:text-[#00157A] disabled:opacity-60"
          >
            <FileSpreadsheet className="h-4 w-4" />
            {exporting ? "Hazırlanır…" : "Excel"}
          </button>

          {/* Google Ads ID-lərinə ad vermək — siyahıda ad görünsün. */}
          <button
            type="button"
            onClick={() => setCampaignsOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-600 transition hover:border-gray-300 hover:text-[#00157A]"
          >
            <Megaphone className="h-4 w-4" />
            Kampaniya adları
          </button>

          {hasFilter && (
            <button
              onClick={resetFilters}
              className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-500 transition hover:border-gray-300 hover:text-[#00157A]"
            >
              <X className="h-3.5 w-3.5" /> Təmizlə
            </button>
          )}
        </div>

        {panelOpen && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 bg-gray-50/60 p-3">
            <div className="w-44">
              <NativeSelect
                placeholder="Bütün statuslar"
                options={STATUS_OPTIONS}
                value={status}
                onChange={(e) => setFilter(setStatusFilter)(e.target.value)}
              />
            </div>
            <div className="w-44">
              <NativeSelect
                placeholder="Bütün formalar"
                options={SOURCE_OPTIONS}
                value={source}
                onChange={(e) => setFilter(setSource)(e.target.value)}
              />
            </div>

            <div className="w-48">
              <NativeSelect
                placeholder="Bütün reklam mənbələri"
                options={AD_CHANNEL_OPTIONS}
                value={channel}
                onChange={(e) => setFilter(setChannel)(e.target.value)}
              />
            </div>

            {/* Xaricdə təhsil müraciətlərində filial və kurs olmur — müraciət
                ölkə üzrədir, dərs filialda keçilmir. */}
            {!abroadOnly && (
              <div className="w-48">
                <NativeSelect
                  placeholder="Bütün filiallar"
                  options={branchOptions}
                  value={branch}
                  onChange={(e) => setFilter(setBranch)(e.target.value)}
                />
              </div>
            )}
            {!abroadOnly && (
              <div className="w-52">
                <NativeSelect
                  placeholder="Bütün kurslar"
                  options={courseOptions}
                  value={course}
                  onChange={(e) => setFilter(setCourse)(e.target.value)}
                />
              </div>
            )}

            {/* Ölkə süzgəci YALNIZ xaricdə təhsil bölməsindədir: ümumi
                siyahıda kurs müraciətlərində ölkə olmur, boş filtr çaşdırırdı.
                Siyahı istifadəçinin ölkə əhatəsinə görə serverdə süzülür —
                icazəsi olmayan ölkə burada ümumiyyətlə görünmür. */}
            {abroadOnly && destinationOptions.length > 0 && (
              <div className="w-52">
                <NativeSelect
                  placeholder="Bütün ölkələr"
                  options={destinationOptions}
                  value={destination}
                  onChange={(e) => setFilter(setDestination)(e.target.value)}
                />
              </div>
            )}

            <span className="text-xs font-semibold uppercase tracking-wide text-gray-400">Tarix</span>
            {/* İki ayrı input çox yer tuturdu — bir çərçivədə birləşdirildi. */}
            <div className="w-72">
              <DateRangePicker from={from} to={to} onFrom={setFilter(setFrom)} onTo={setFilter(setTo)} />
            </div>
          </div>
        )}
      </div>


      {/* ── Mənbə üzrə xülasə ── seçilmiş tarix / filtrlərlə. Klik — o mənbəyə süz. */}
      {summary.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-gray-400">Mənbə üzrə</span>
          {summary.map((r) => {
            const ch = channelOf(r.channel === "none" ? "legacy" : r.channel);
            const key = r.channel === "none" ? "legacy" : r.channel;
            const on = channel === key;
            return (
              <button
                key={r.channel}
                type="button"
                onClick={() => setFilter(setChannel)(on ? "" : key)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition ${ch.cls} ${
                  on ? "ring-2 ring-[#00157A] ring-offset-1" : "hover:brightness-95"
                }`}
              >
                {ch.label}
                <span className="tabular-nums opacity-80">{r.count}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        {isLoading || isError || items.length === 0 ? (
          <QueryState
            isLoading={isLoading}
            isError={isError}
            error={error}
            onRetry={refetch}
            isEmpty={items.length === 0}
            emptyText={hasFilter ? "Axtarışa uyğun müraciət tapılmadı." : "Hələ müraciət yoxdur."}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-4 py-3">Ad</th>
                  <th className="px-4 py-3">Əlaqə</th>
                  <th className="hidden px-4 py-3 lg:table-cell">Kurs / maraq</th>
                  {!abroadOnly && <th className="hidden px-4 py-3 xl:table-cell">Filial</th>}
                  <th className="hidden px-4 py-3 lg:table-cell">Mənbə</th>
                  <th className="hidden px-4 py-3 xl:table-cell">Kampaniya</th>
                  <th className="hidden px-4 py-3 xl:table-cell">Açar söz</th>
                  <th className="hidden px-4 py-3 xl:table-cell">Reklam qrupu</th>
                  <th className="hidden px-4 py-3 md:table-cell">Tarix</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className={isFetching ? "opacity-60" : ""}>
                {items.map((l) => (
                  <tr key={l._id} className="border-t border-gray-100 align-top hover:bg-gray-50">
                    {/* Ad + qeyd */}
                    <td className="px-4 py-3">
                      <div className="font-semibold text-gray-900">{l.name}</div>
                      {l.message && (
                        <div className="mt-1 max-w-xs text-xs text-gray-400" title={l.message}>
                          {l.message.length > 90 ? `${l.message.slice(0, 90)}…` : l.message}
                        </div>
                      )}
                    </td>

                    {/* Əlaqə — telefon və e-poçt ayrı sətirdə, kliklənə bilən */}
                    <td className="whitespace-nowrap px-4 py-3">
                      {l.phone && (
                        <div className="flex items-center gap-2">
                          <a href={`tel:${l.phone}`} className="font-medium text-gray-700 hover:text-[#00157A]">
                            {l.phone}
                          </a>
                          <a
                            href={`https://wa.me/${waNumber(l.phone)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="WhatsApp-da yaz"
                            className="text-xs font-bold text-emerald-600 hover:underline"
                          >
                            WA
                          </a>
                        </div>
                      )}
                      {l.email && (
                        <a href={`mailto:${l.email}`} className="block text-xs text-gray-500 hover:text-[#00157A]">
                          {l.email}
                        </a>
                      )}
                    </td>

                    <td className="hidden px-4 py-3 text-gray-600 lg:table-cell">
                      {pickAz(l.course?.title) || pickAz(l.interest) || "—"}
                      {/* Xaricdə təhsil müraciətlərində seçilən ölkələr — operator
                          ilk zəngdən əvvəl hansı istiqamətdən danışacağını bilsin. */}
                      {l.destinations?.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {l.destinations.map((d) => (
                            <span
                              key={d._id || d}
                              className="rounded-md bg-violet-50 px-1.5 py-0.5 text-[11px] font-semibold text-violet-700"
                            >
                              {pickAz(d.country) || "—"}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>

                    {!abroadOnly && (
                    <td className="hidden px-4 py-3 text-gray-600 xl:table-cell">
                      {pickAz(l.branch?.name) || "—"}
                    </td>
                    )}

                    {/* Mənbə — reklam kanalı (serverdə hesablanır); altında forma.
                        Atribusiyadan əvvəlki müraciətlərdə kanal yoxdur. */}
                    <td className="hidden px-4 py-3 lg:table-cell">
                      {(() => {
                        // Mənbəsi yazılmamış (köhnə) müraciət — «Birbaşa / köhnə».
                        const ch = channelOf(l.attribution?.channel);
                        return (
                          <button
                            type="button"
                            onClick={() => setAttrLead(l)}
                            className={`whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold hover:brightness-95 ${ch.cls}`}
                            title="Xam mənbə məlumatı (ilk və sonuncu toxunuş)"
                          >
                            {ch.label}
                          </button>
                        );
                      })()}
                      <div className="mt-1.5 whitespace-nowrap text-[11px] text-gray-400">
                        {SOURCE_LABEL[l.source] || l.source || "—"}
                        {l.attribution?.referrerHost && ` · ${l.attribution.referrerHost}`}
                      </div>
                    </td>

                    {/* Kampaniya — ad (uyğunluq cədvəlindən) + ID */}
                    <td className="hidden px-4 py-3 xl:table-cell">
                      {l.attribution?.campaign ? (
                        <>
                          {campaignName[l.attribution.campaign] && (
                            <div className="min-w-[10rem] max-w-[14rem] font-medium text-gray-700">
                              {campaignName[l.attribution.campaign]}
                            </div>
                          )}
                          <div className="max-w-[14rem] break-all font-mono text-[11px] text-gray-400">
                            {l.attribution.campaign}
                          </div>
                        </>
                      ) : (
                        <span className="text-gray-300">—</span>
                      )}
                    </td>

                    <td className="hidden min-w-[8rem] max-w-[12rem] px-4 py-3 text-gray-600 xl:table-cell">
                      {l.attribution?.term || <span className="text-gray-300">—</span>}
                    </td>

                    {/* utm_content — Google Ads üçün {adgroupid} */}
                    <td className="hidden px-4 py-3 xl:table-cell">
                      {l.attribution?.content ? (
                        <>
                          {campaignName[l.attribution.content] && (
                            <div className="min-w-[8rem] max-w-[12rem] font-medium text-gray-700">
                              {campaignName[l.attribution.content]}
                            </div>
                          )}
                          <div className="max-w-[12rem] break-all font-mono text-[11px] text-gray-400">{l.attribution.content}</div>
                        </>
                      ) : (
                        <span className="text-sm text-gray-300">—</span>
                      )}
                    </td>

                    {/* Tarix və saat ayrı sətirdə — cədvəl daha oxunaqlı olur */}
                    <td className="hidden whitespace-nowrap px-4 py-3 md:table-cell">
                      <div className="text-gray-700">{fmtDate(l.createdAt)}</div>
                      <div className="text-xs text-gray-400">{fmtTime(l.createdAt)}</div>
                    </td>

                    <td className="px-4 py-3">
                      <div className="w-44">
                        <NativeSelect
                          options={STATUS_OPTIONS}
                          value={l.status}
                          onChange={(e) => change(l, e.target.value)}
                        />
                      </div>
                      {l.handledBy && (
                        <div className="mt-1 text-xs text-gray-400">
                          {l.handledBy.firstName} {l.handledBy.lastName}
                        </div>
                      )}
                      {l.status && STATUS_BY_KEY[l.status] && l.handledAt && (
                        <div className="text-xs text-gray-400">{fmtDate(l.handledAt)}</div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AdCampaignsModal isOpen={campaignsOpen} onClose={() => setCampaignsOpen(false)} />
      <AttributionModal lead={attrLead} names={campaignName} onClose={() => setAttrLead(null)} />

      <Pagination
        page={pagination?.page || 1}
        pages={pagination?.pages || 1}
        total={pagination?.total}
        onChange={setPage}
      />
    </div>
  );
}
