// Minimal HTML escaping for the hand-built /d/[token] response pages
// (web/src/app/d/[token]/route.ts). That route returns a raw string
// response, not JSX, so nothing escapes patient-supplied text
// automatically the way React does -- every untrusted string (patient
// name, chief complaint, clinic name, rules_triggered) MUST go through
// this before being interpolated into the page.

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
