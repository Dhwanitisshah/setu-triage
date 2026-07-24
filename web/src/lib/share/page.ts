// Pure HTML page builders for /d/[token] (web/src/app/d/[token]/route.ts).
// The route returns these strings directly as the response body -- there is
// no React tree here, so every untrusted string (patient name, chief
// complaint, clinic name, rules_triggered, caveats) MUST be passed through
// escapeHtml before interpolation.
//
// renderRejectionPage takes no arguments at all: expired, used, revoked and
// unknown tokens must be byte-identical (docs/DATA_MODEL.md, Phase 6 spec)
// so a caller can never distinguish "never existed" from "already used" by
// diffing responses. The reason is for the audit log only, computed
// separately by lib/share/validate.ts.

import { escapeHtml } from "./html";
import {
  formatAge,
  formatBandLabel,
  formatCaveat,
  formatChiefComplaint,
  formatConsciousness,
  formatNews2Score,
  formatOxygen,
  formatPulse,
  formatRespiratoryRate,
  formatSex,
  formatSpo2,
  formatSystolicBp,
  formatTemperature,
  type RecordViewInput,
} from "./record-view";

const STYLE = `
  body { font-family: system-ui, -apple-system, sans-serif; max-width: 40rem; margin: 2rem auto; padding: 0 1rem; color: #111827; line-height: 1.5; }
  h1 { font-size: 1.25rem; margin-bottom: 0.5rem; }
  dl { display: grid; grid-template-columns: 11rem 1fr; gap: 0.35rem 1rem; margin: 1.5rem 0; }
  dt { font-weight: 500; color: #4b5563; }
  dd { margin: 0; }
  ul { padding-left: 1.25rem; }
  .band { font-weight: 700; }
  .band-red { color: #b91c1c; }
  .band-yellow { color: #92400e; }
  .band-green { color: #15803d; }
  .band-manual { color: #374151; }
  .caveats { color: #92400e; }
  .disclaimer { margin-top: 2rem; padding: 0.75rem 1rem; border: 1px solid #d1d5db; border-radius: 0.375rem; font-size: 0.9rem; }
  button { font-size: 1rem; padding: 0.6rem 1.25rem; border-radius: 0.375rem; border: none; background: #111827; color: #fff; cursor: pointer; }
  small { color: #6b7280; }
`;

function shell(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body>
${body}
</body>
</html>
`;
}

const DISCLAIMER =
  '<p class="disclaimer">This is an urgency aid, not a diagnosis. The treating doctor makes the clinical decision.</p>';

/**
 * The single response for every invalid token, regardless of WHY it's
 * invalid (expired / used / revoked / never existed). Takes no parameters
 * on purpose -- there is nothing here that could vary between reasons.
 */
export function renderRejectionPage(): string {
  return shell(
    "Link unavailable — Setu",
    `<h1>Link unavailable</h1>
<p>This link is no longer valid. It may have expired, already been used, or been revoked.</p>
<p>Ask the clinic to send a new link.</p>`,
  );
}

export function renderLandingPage(clinicName: string): string {
  return shell(
    "Patient record ready — Setu",
    `<h1>${escapeHtml(clinicName)}</h1>
<p>Patient record ready.</p>
<form method="POST">
<button type="submit">View patient record</button>
</form>
<p><small>This link can be opened only once.</small></p>`,
  );
}

function bandClass(band: RecordViewInput["band"]): string {
  return band === null ? "band-manual" : `band-${band}`;
}

export function renderRecordPage(input: RecordViewInput): string {
  const v = input.vitals;
  const rows: Array<[string, string]> = [
    ["Patient", escapeHtml(input.patientName)],
    ["Age", formatAge(input.age)],
    ["Sex", formatSex(input.sex)],
    ["Chief complaint", escapeHtml(formatChiefComplaint(input.chiefComplaint))],
    ["Respiratory rate", formatRespiratoryRate(v?.respiratoryRate ?? null)],
    ["SpO2", formatSpo2(v?.spo2 ?? null)],
    ["Oxygen", formatOxygen(v?.onSupplementalOxygen ?? null)],
    ["Temperature", formatTemperature(v?.temperatureC ?? null)],
    ["Systolic BP", formatSystolicBp(v?.systolicBp ?? null)],
    ["Pulse", formatPulse(v?.pulse ?? null)],
    ["Consciousness", formatConsciousness(v?.consciousness ?? null)],
    ["NEWS2 score", formatNews2Score(input.news2Score)],
  ];

  const dl = rows.map(([k, val]) => `<dt>${k}</dt><dd>${val}</dd>`).join("\n");

  const bandLine = `<p class="band ${bandClass(input.band)}">${formatBandLabel(input.band, input.isPartialScore)}</p>`;

  const rulesList =
    input.rulesTriggered.length > 0
      ? `<ul>${input.rulesTriggered.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}</ul>`
      : "<p><small>No rules triggered.</small></p>";

  const caveatsBlock =
    input.caveats.length > 0
      ? `<p class="caveats"><strong>Caveats:</strong></p><ul class="caveats">${input.caveats
          .map((c) => `<li>${escapeHtml(formatCaveat(c))}</li>`)
          .join("")}</ul>`
      : "";

  const manualReviewNote = input.requiresManualReview
    ? '<p class="caveats"><strong>Requires manual review.</strong></p>'
    : "";

  return shell(
    "Patient record — Setu",
    `<h1>Patient record</h1>
${bandLine}
${manualReviewNote}
<dl>
${dl}
</dl>
${caveatsBlock}
<h2>Rules triggered</h2>
${rulesList}
${DISCLAIMER}`,
  );
}
