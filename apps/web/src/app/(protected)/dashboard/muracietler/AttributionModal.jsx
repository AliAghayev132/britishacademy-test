"use client";

// Components
import { Modal } from "@/components";

// Utils
import { fmtDate, fmtTime } from "@/utils";

// Local
import { channelLabel } from "./adChannels";

/** Göstərilən xam sahələr — sıra admin üçün oxunaqlı olsun deyə. */
const FIELDS = [
  ["source", "utm_source"],
  ["medium", "utm_medium"],
  ["campaign", "utm_campaign (kampaniya)"],
  ["term", "utm_term (açar söz)"],
  ["content", "utm_content (reklam qrupu)"],
  ["matchtype", "matchtype"],
  ["device", "device"],
  ["gclid", "gclid"],
  ["gbraid", "gbraid"],
  ["wbraid", "wbraid"],
  ["fbclid", "fbclid"],
  ["ttclid", "ttclid"],
  ["msclkid", "msclkid"],
  ["referrerHost", "Gəldiyi sayt"],
  ["landing", "Açılış səhifəsi"],
];

function Touch({ title, hint, t, names }) {
  return (
    <div className="rounded-xl border border-gray-200 p-4">
      <div className="text-sm font-bold text-gray-900">{title}</div>
      <p className="mt-0.5 text-xs text-gray-400">{hint}</p>
      {!t ? (
        <p className="mt-3 text-sm text-gray-400">Məlumat yoxdur.</p>
      ) : (
        <dl className="mt-3 space-y-1.5 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-gray-500">Mənbə</dt>
            <dd className="font-semibold text-gray-900">{channelLabel(t.channel)}</dd>
          </div>
          {t.capturedAt && (
            <div className="flex justify-between gap-3">
              <dt className="text-gray-500">Vaxt</dt>
              <dd className="tabular-nums text-gray-700">{fmtDate(t.capturedAt)} {fmtTime(t.capturedAt)}</dd>
            </div>
          )}
          {FIELDS.filter(([k]) => t[k]).map(([k, label]) => (
            <div key={k} className="flex justify-between gap-3">
              <dt className="flex-none text-gray-500">{label}</dt>
              <dd className="min-w-0 break-all text-right font-mono text-xs text-gray-700">
                {t[k]}
                {(k === "campaign" || k === "content") && names[t[k]] && (
                  <span className="ml-1.5 font-sans font-semibold text-gray-900">({names[t[k]]})</span>
                )}
              </dd>
            </div>
          ))}
          {t.via === "visit" && (
            <p className="pt-1 text-xs text-amber-600">Köhnə müraciət — mənbə ziyarət qeydindən bərpa olunub.</p>
          )}
        </dl>
      )}
    </div>
  );
}

/** Müraciətin xam mənbə məlumatı — ilk və sonuncu toxunuş. */
export function AttributionModal({ lead, names = {}, onClose }) {
  return (
    <Modal isOpen={Boolean(lead)} onClose={onClose} title={lead ? `Mənbə — ${lead.name}` : ""} size="xl">
      {lead && (
        <div className="grid gap-4 md:grid-cols-2">
          <Touch
            title="Sonuncu toxunuş"
            hint="Müraciətdən əvvəlki son reklam / kənar keçid — cədvəldə bu göstərilir."
            t={lead.attribution}
            names={names}
          />
          <Touch title="İlk toxunuş" hint="Sayta ilk gəlişi (90 gün ərzində)." t={lead.firstTouch} names={names} />
        </div>
      )}
    </Modal>
  );
}
