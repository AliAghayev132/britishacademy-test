// Local
import { baseApi } from "./baseApi";

/**
 * ADMIN endpoints (/api/admin/*) — every request is authenticated.
 *
 * ⚠️ Use these hooks ONLY inside src/app/(protected)/dashboard/**.
 * Public pages must use publicApi.js — importing an admin hook into a public
 * page would fire an authenticated request for anonymous visitors (401).
 *
 * Generic CRUD: one set of endpoints parameterised by `resource`, mirroring the
 * server's /api/admin/:resource registry (controllers/resourceRegistry.js).
 */
/**
 * Seçim siyahıları (`/admin/lookups`: filiallar, müəllimlər, kateqoriyalar,
 * kurslar, ölkələr) bu resurslardan qurulur.
 *
 * NASAZLIQ: lookups öz teqi ilə keşlənirdi, amma həmin resurslarda yaratma /
 * redaktə / silmə onu YENİLƏMİRDİ. Panel açıq qaldıqca yeni əlavə olunan
 * müəllim kurs formasındakı «Müəllimlər» seçimində görünmürdü — səhifəni tam
 * yeniləmək lazım gəlirdi.
 */
const LOOKUP_RESOURCES = new Set(["branches", "teachers", "course-categories", "courses", "destinations"]);
const LOOKUPS_TAG = { type: "Resource", id: "lookups" };
const withLookups = (resource, tags) => (LOOKUP_RESOURCES.has(resource) ? [...tags, LOOKUPS_TAG] : tags);

export const adminApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    adminList: builder.query({
      query: ({ resource, ...params }) => ({ url: `/admin/${resource}`, params }),
      providesTags: (r, e, { resource }) => [{ type: "Resource", id: resource }],
    }),
    adminGet: builder.query({
      query: ({ resource, id }) => `/admin/${resource}/${id}`,
      providesTags: (r, e, { resource, id }) => [{ type: "Resource", id: `${resource}-${id}` }],
    }),
    adminCreate: builder.mutation({
      query: ({ resource, data }) => ({ url: `/admin/${resource}`, method: "POST", body: data }),
      invalidatesTags: (r, e, { resource }) => withLookups(resource, [{ type: "Resource", id: resource }]),
    }),
    adminUpdate: builder.mutation({
      query: ({ resource, id, data }) => ({ url: `/admin/${resource}/${id}`, method: "PUT", body: data }),
      invalidatesTags: (r, e, { resource, id }) => withLookups(resource, [
        { type: "Resource", id: resource },
        { type: "Resource", id: `${resource}-${id}` },
      ]),
    }),
    adminDelete: builder.mutation({
      query: ({ resource, id }) => ({ url: `/admin/${resource}/${id}`, method: "DELETE" }),
      invalidatesTags: (r, e, { resource }) => withLookups(resource, [{ type: "Resource", id: resource }]),
    }),
    /**
     * Siyahının sırasını yaz. `ids` — CARİ SƏHİFƏNİN elementləri istənilən
     * sırada; `start` — həmin səhifənin qlobal sürüşməsi ((səhifə-1) × limit),
     * onsuz 2-ci səhifə də 0-dan nömrələnib 1-ci ilə toqquşardı.
     */
    adminReorder: builder.mutation({
      query: ({ resource, ids, start = 0 }) => ({
        url: `/admin/${resource}/reorder`, method: "PATCH", body: { ids, start },
      }),
      invalidatesTags: (r, e, { resource }) => withLookups(resource, [{ type: "Resource", id: resource }]),
    }),
    adminLeadStatus: builder.mutation({
      query: ({ id, status, note }) => ({ url: `/admin/leads/${id}/status`, method: "PATCH", body: { status, note } }),
      // Also refresh the dashboard home (stats + latestLeads) after a status change.
      invalidatesTags: [{ type: "Resource", id: "leads" }, { type: "Resource", id: "stats" }],
    }),
    // Google Ads kampaniya ID → ad uyğunluğu (müraciətlər siyahısında ad göstərilir).
    adCampaigns: builder.query({
      query: () => "/admin/ad-campaigns",
      providesTags: [{ type: "Site", id: "ad-campaigns" }],
    }),
    updateAdCampaigns: builder.mutation({
      query: (map) => ({ url: "/admin/ad-campaigns", method: "PUT", body: { map } }),
      invalidatesTags: [{ type: "Site", id: "ad-campaigns" }],
    }),
    // Müraciətlər siyahısının Excel ixracı — siyahı ilə eyni filtrlər, səhifələmə yoxdur.
    // Keşlənmir: hər basışda təzə məlumat.
    // Müraciətlər siyahısının filtrləri ilə mənbə üzrə say (mənbə filtri nəzərə alınmır).
    adminLeadChannelSummary: builder.query({
      query: (params) => ({ url: "/admin/leads/channel-summary", params }),
      providesTags: [{ type: "Resource", id: "leads" }],
    }),
    adminLeadsExport: builder.query({
      query: (params) => ({ url: "/admin/leads/export", params }),
      keepUnusedDataFor: 0,
    }),
    adminStats: builder.query({
      query: () => "/admin/stats",
      providesTags: [{ type: "Resource", id: "stats" }],
    }),

    // ── Course composer (wizard) ──
    // Select lists (branches / teachers / categories) for the wizard.
    adminLookups: builder.query({
      query: () => "/admin/lookups",
      providesTags: [{ type: "Resource", id: "lookups" }],
    }),
    // A course + its per-branch pricing rows (pre-fills the edit form).
    adminCourseFull: builder.query({
      query: (id) => `/admin/courses/full/${id}`,
      providesTags: (r, e, id) => [{ type: "Resource", id: `courses-${id}` }],
    }),
    // Create a course together with its per-branch pricing in one call.
    adminCreateCourseFull: builder.mutation({
      query: (data) => ({ url: "/admin/courses/full", method: "POST", body: data }),
      invalidatesTags: [
        { type: "Resource", id: "courses" },
        { type: "Resource", id: "teachers" },
        LOOKUPS_TAG,
      ],
    }),
    adminUpdateCourseFull: builder.mutation({
      query: ({ id, data }) => ({ url: `/admin/courses/full/${id}`, method: "PUT", body: data }),
      invalidatesTags: (r, e, { id }) => [
        { type: "Resource", id: "courses" },
        { type: "Resource", id: `courses-${id}` },
        { type: "Resource", id: "teachers" },
        LOOKUPS_TAG,
      ],
    }),

    // ── Developer: köhnə məzmunu 3-dilli { az,en,ru } formasına miqrasiya et ──
    adminMigrateI18n: builder.mutation({
      query: () => ({ url: "/admin/dev/migrate-i18n", method: "POST" }),
      invalidatesTags: ["Resource", "Site"],
    }),

    // ── SMTP test məktubu göndər ──
    adminTestMail: builder.mutation({
      query: (to) => ({ url: "/admin/dev/test-mail", method: "POST", body: { to } }),
    }),

    // ── WhatsApp (whatsapp-web.js): QR ilə qoşulma + mesaj göndərmə ──
    whatsappStatus: builder.query({
      query: () => "/admin/whatsapp/status",
      providesTags: [{ type: "Site", id: "whatsapp" }],
    }),
    whatsappInit: builder.mutation({
      // { pairPhone? } — verilsə QR əvəzinə 8 rəqəmli qoşulma kodu istənilir
      query: (body) => ({ url: "/admin/whatsapp/init", method: "POST", body: body || {} }),
      invalidatesTags: [{ type: "Site", id: "whatsapp" }],
    }),
    // İnteqrasiyanın açarı — söndürüləndə server QR yaratmır, Chromium açmır.
    whatsappSetAuto: builder.mutation({
      query: (enabled) => ({ url: "/admin/whatsapp/auto", method: "POST", body: { enabled } }),
      invalidatesTags: [{ type: "Site", id: "whatsapp" }],
    }),
    whatsappCheck: builder.query({
      query: (phone) => ({ url: "/admin/whatsapp/check", params: { phone } }),
    }),
    whatsappMessages: builder.query({
      query: (params) => ({ url: "/admin/whatsapp/messages", params }),
      providesTags: [{ type: "Site", id: "whatsapp-messages" }],
    }),
    // Bağlantının HADİSƏ jurnalı — mesaj tarixçəsindən ayrıdır.
    whatsappLogs: builder.query({
      query: (params) => ({ url: "/admin/whatsapp/logs", params }),
      providesTags: [{ type: "Site", id: "whatsapp-logs" }],
    }),
    whatsappClearLogs: builder.mutation({
      query: () => ({ url: "/admin/whatsapp/logs", method: "DELETE" }),
      invalidatesTags: [{ type: "Site", id: "whatsapp-logs" }],
    }),
    whatsappCheckVersion: builder.mutation({
      query: () => ({ url: "/admin/whatsapp/version/check", method: "POST" }),
      invalidatesTags: [{ type: "Site", id: "whatsapp" }],
    }),
    whatsappSendMedia: builder.mutation({
      query: (body) => ({ url: "/admin/whatsapp/send-media", method: "POST", body }),
      invalidatesTags: [{ type: "Site", id: "whatsapp-messages" }],
    }),
    whatsappSend: builder.mutation({
      // { phone, message, lead?, vars? }
      query: (body) => ({ url: "/admin/whatsapp/send", method: "POST", body }),
      invalidatesTags: [{ type: "Site", id: "whatsapp-messages" }],
    }),
    whatsappDisconnect: builder.mutation({
      query: () => ({ url: "/admin/whatsapp/disconnect", method: "POST" }),
      invalidatesTags: [{ type: "Site", id: "whatsapp" }],
    }),
    whatsappLogout: builder.mutation({
      query: () => ({ url: "/admin/whatsapp/logout", method: "POST" }),
      invalidatesTags: [{ type: "Site", id: "whatsapp" }],
    }),

    // ── Qalereya (media kitabxanası) ──
    // Hər yüklənən şəkil avtomatik ora düşür; picker buradan oxuyur.
    mediaFolders: builder.query({
      query: () => "/media/folders",
      providesTags: [{ type: "Resource", id: "media-folders" }],
    }),
    mediaUpdate: builder.mutation({
      query: ({ id, data }) => ({ url: `/admin/media/${id}`, method: "PUT", body: data }),
      invalidatesTags: [{ type: "Resource", id: "media" }, { type: "Resource", id: "media-folders" }],
    }),
    importFlags: builder.mutation({
      query: (body) => ({ url: "/admin/dev/import-flags", method: "POST", body: body || {} }),
      invalidatesTags: ["Resource", "Site"],
    }),
    importTeachers: builder.mutation({
      query: (body) => ({ url: "/admin/dev/import-teachers", method: "POST", body: body || {} }),
      invalidatesTags: ["Resource", "Site"],
    }),
    importBranches: builder.mutation({
      query: (body) => ({ url: "/admin/dev/import-branches", method: "POST", body: body || {} }),
      invalidatesTags: ["Resource", "Site"],
    }),
    // Kurs sluglarını köhnə saytın ünvanlarına uyğunlaşdırır (SEO trafiki).
    migrateSlugs: builder.mutation({
      query: (body) => ({ url: "/admin/dev/migrate-slugs", method: "POST", body: body || {} }),
      invalidatesTags: ["Resource", "Site"],
    }),
    // Başlıq menyusunu yenidən qurur — tam seed işlətmədən.
    importContact: builder.mutation({
      query: (body) => ({ url: "/admin/dev/import-contact", method: "POST", body: body || {} }),
      invalidatesTags: [{ type: "Site", id: "settings" }, "Site"],
    }),
    importMenu: builder.mutation({
      query: (body) => ({ url: "/admin/dev/import-menu", method: "POST", body: body || {} }),
      invalidatesTags: ["Resource", "Site"],
    }),
    // Səviyyə testlərini yüklə (mövcud test toxunulmur).
    importQuizzes: builder.mutation({
      query: (body) => ({ url: "/admin/dev/import-quizzes", method: "POST", body: body || {} }),
      invalidatesTags: [{ type: "Resource", id: "quizzes" }],
    }),
    /** SEO bloq yazılarını yükləyir — qaralama kimi. */
    importBlog: builder.mutation({
      query: (body) => ({ url: "/admin/dev/import-blog", method: "POST", body: body || {} }),
      invalidatesTags: ["Resource", "Site"],
    }),
    /** Kurs və ölkə səhifələrinin boş sahələrini doldurur. */
    importPageContent: builder.mutation({
      query: (body) => ({ url: "/admin/dev/import-page-content", method: "POST", body: body || {} }),
      invalidatesTags: ["Resource", "Site"],
    }),
    // Bütün məzmunu silib yenidən qurur — YALNIZ developer.
    adminSeed: builder.mutation({
      query: () => ({ url: "/admin/dev/seed", method: "POST" }),
      invalidatesTags: ["Resource", "Site"],
    }),

    // ── Toplu göndəriş (WhatsApp + e-poçt) ──
    // Mənbə: müraciətlər / Excel / əl ilə siyahı. Göndərişdən əvvəl
    // preview çağırılır — istifadəçi nəyin gedəcəyini görüb təsdiqləyir.
    bulkStatus: builder.query({
      query: () => "/admin/bulk/status",
      providesTags: [{ type: "Site", id: "bulk" }],
    }),
    bulkPreview: builder.mutation({
      query: (body) => ({ url: "/admin/bulk/preview", method: "POST", body }),
    }),
    bulkSend: builder.mutation({
      query: (body) => ({ url: "/admin/bulk/send", method: "POST", body }),
      invalidatesTags: [{ type: "Site", id: "bulk" }, { type: "Site", id: "whatsapp-messages" }],
    }),
    bulkCancel: builder.mutation({
      query: () => ({ url: "/admin/bulk/cancel", method: "POST" }),
      invalidatesTags: [{ type: "Site", id: "bulk" }],
    }),

    // ── Müştəri kurs məlumatlarını tətbiq et (3 dil + SEO + qiymətlər) ──
    adminImportCourses: builder.mutation({
      query: (body) => ({ url: "/admin/dev/import-courses", method: "POST", body: body || {} }),
      invalidatesTags: ["Resource", "Site"],
    }),

    // ── AI toplu tərcümə ──
    // İş ARXA FONDA gedir: bu çağırış yalnız başladır və dərhal qayıdır
    // (bütöv qaçış dəqiqələrlə çəkir və tək sorğuya sığmır). Gedişat
    //  ilə oxunur.
    // ── AI toplu tərcümə ──
    // İş ARXA FONDA gedir: bu çağırış yalnız başladır və dərhal qayıdır.
    // Bütöv qaçış dəqiqələrlə çəkir və tək sorğuya sığmır — əvvəl cavab
    // gözlənilirdi, sorğu Cloudflare-in 100 saniyə limitində kəsilirdi və
    // paneldə «yarıda dayandı» kimi görünürdü. Gedişat aşağıdakı sorğu ilə
    // oxunur.
    adminAutoTranslate: builder.mutation({
      query: (body) => ({ url: "/admin/dev/translate-all", method: "POST", body: body || {} }),
    }),
    adminAutoTranslateStatus: builder.query({
      query: () => "/admin/dev/translate-all/status",
    }),

    // ── AI köməkçi (OpenRouter): tərcümə / səliqə / slug / SEO ──
    // Body: { action, content?|fields?, sourceLang?, targetLang?, isHtml? }
    // Cavab: { data: { result } } (string | object | array).
    // AI işlək vəziyyətdədirmi — düymələri söndürmək üçün. Cavab açar
    // saxlamır, yalnız mövcudluğunu bildirir.
    aiStatus: builder.query({
      query: () => "/ai/status",
      providesTags: [{ type: "Site", id: "ai-status" }],
    }),
    aiProcess: builder.mutation({
      query: (body) => ({ url: "/ai/process", method: "POST", body }),
    }),

    // ── Admin users (multiple admins/editors) ──
    adminUsers: builder.query({
      query: (params) => ({ url: "/admin/users", params }),
      providesTags: [{ type: "Resource", id: "users" }],
    }),
    adminCreateUser: builder.mutation({
      query: (data) => ({ url: "/admin/users", method: "POST", body: data }),
      invalidatesTags: [{ type: "Resource", id: "users" }, { type: "Resource", id: "logs" }],
    }),
    adminUpdateUser: builder.mutation({
      query: ({ id, data }) => ({ url: `/admin/users/${id}`, method: "PUT", body: data }),
      invalidatesTags: [{ type: "Resource", id: "users" }, { type: "Resource", id: "logs" }],
    }),
    adminDeleteUser: builder.mutation({
      query: (id) => ({ url: `/admin/users/${id}`, method: "DELETE" }),
      invalidatesTags: [{ type: "Resource", id: "users" }, { type: "Resource", id: "logs" }],
    }),

    // ── Audit log (read-only) ──
    adminLogs: builder.query({
      query: (params) => ({ url: "/admin/logs", params }),
      providesTags: [{ type: "Resource", id: "logs" }],
    }),
    /** Süzgəc siyahıları — aktyorlar/əməliyyatlar/resurslar jurnalın özündən. */
    adminLogFilters: builder.query({
      query: () => "/admin/logs/filters",
      providesTags: [{ type: "Resource", id: "logs" }],
    }),
    // İzlənilən linkin detallı hesabatı (klik dinamikası, cihaz, mənbə, saat).
    linkStats: builder.query({
      query: ({ id, days = 30 }) => ({ url: `/admin/links/${id}/stats`, params: { days } }),
      providesTags: (r, e, { id }) => [{ type: "Resource", id: `link-stats-${id}` }],
    }),
    // Sınaq kliklərini təmizlə — kampaniya başlamazdan əvvəl sayğacı sıfırla.
    resetLinkClicks: builder.mutation({
      query: ({ id }) => ({ url: `/admin/links/${id}/clicks`, method: "DELETE" }),
      invalidatesTags: (r, e, { id }) => [
        { type: "Resource", id: "short-links" },
        { type: "Resource", id: `link-stats-${id}` },
      ],
    }),
    adminContentStats: builder.query({
      query: ({ days } = {}) => ({ url: "/admin/stats/content", params: { days } }),
      providesTags: [{ type: "Site", id: "content-stats" }],
    }),
    /** Konversiya: sayta giriş → forma açıldı → müraciət göndərildi. */
    adminFunnelStats: builder.query({
      query: ({ days } = {}) => ({ url: "/admin/stats/funnel", params: { days } }),
      providesTags: [{ type: "Site", id: "funnel-stats" }],
    }),
    // Reklam kampaniyaları hesabatı (kanal / kampaniya / açar söz / reklam qrupu).
    adminCampaignStats: builder.query({
      query: ({ days } = {}) => ({ url: "/admin/stats/campaigns", params: { days } }),
      providesTags: [{ type: "Site", id: "campaign-stats" }, { type: "Site", id: "ad-campaigns" }],
    }),
    // Google Ads-ə offline konversiya faylı üçün: qeydiyyatdan keçmiş, gclid-li müraciətlər.
    adminGoogleConversions: builder.query({
      query: ({ from, to } = {}) => ({ url: "/admin/stats/google-conversions", params: { from, to } }),
      keepUnusedDataFor: 0,
    }),
    adminGetSettings: builder.query({
      query: () => "/admin/settings",
      providesTags: [{ type: "Site", id: "settings" }],
    }),
    adminUpdateSettings: builder.mutation({
      query: (data) => ({ url: "/admin/settings", method: "PUT", body: data }),
      invalidatesTags: [{ type: "Site", id: "settings" }, "Site"],
    }),
  }),
});

export const {
  useAdminListQuery,
  useAdminGetQuery,
  useAdminCreateMutation,
  useAdminUpdateMutation,
  useAdminDeleteMutation,
  useAdminReorderMutation,
  useAdminLeadStatusMutation,
  useAdCampaignsQuery,
  useUpdateAdCampaignsMutation,
  useAdminStatsQuery,
  useAdminContentStatsQuery,
  useAdminFunnelStatsQuery,
  useAdminCampaignStatsQuery,
  useLazyAdminGoogleConversionsQuery,
  useLazyAdminLeadsExportQuery,
  useAdminLeadChannelSummaryQuery,
  useLinkStatsQuery,
  useResetLinkClicksMutation,
  useAdminGetSettingsQuery,
  useAdminUpdateSettingsMutation,
  useAdminLookupsQuery,
  useAdminCourseFullQuery,
  useAdminCreateCourseFullMutation,
  useAdminUpdateCourseFullMutation,
  useAdminMigrateI18nMutation,
  useAdminTestMailMutation,
  useAiProcessMutation,
  useAiStatusQuery,
  useAdminAutoTranslateMutation,
  useAdminAutoTranslateStatusQuery,
  useAdminImportCoursesMutation,
  useMediaFoldersQuery,
  useMediaUpdateMutation,
  useImportFlagsMutation,
  useImportTeachersMutation,
  useImportBranchesMutation,
  useMigrateSlugsMutation,
  useImportContactMutation,
  useImportMenuMutation,
  useImportQuizzesMutation,
  useImportBlogMutation,
  useImportPageContentMutation,
  useAdminSeedMutation,
  useBulkStatusQuery,
  useBulkPreviewMutation,
  useBulkSendMutation,
  useBulkCancelMutation,
  useWhatsappStatusQuery,
  useWhatsappInitMutation,
  useWhatsappSetAutoMutation,
  useWhatsappSendMutation,
  useWhatsappSendMediaMutation,
  useWhatsappCheckQuery,
  useWhatsappMessagesQuery,
  useWhatsappLogsQuery,
  useWhatsappClearLogsMutation,
  useWhatsappCheckVersionMutation,
  useWhatsappDisconnectMutation,
  useWhatsappLogoutMutation,
  useAdminUsersQuery,
  useAdminCreateUserMutation,
  useAdminUpdateUserMutation,
  useAdminDeleteUserMutation,
  useAdminLogsQuery,
  useAdminLogFiltersQuery,
} = adminApi;
