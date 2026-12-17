# web

The Setu app: Next.js 15 (App Router), TypeScript, Tailwind and Supabase.
Setup steps are in the [root README](../README.md#running-locally).

## Routes

| Route | Purpose |
| --- | --- |
| `/login` | Operator sign-in (Supabase auth) |
| `/queue` | Live triage queue, grouped by urgency band |
| `/intake` | Patient intake form; scores vitals with the NEWS2 rules engine |
| `/patients/[patientId]` | Patient page with consent withdrawal, data export and erasure |
| `/d/[token]` | Public, single-use doctor share link |

## Code map

| Path | Contents |
| --- | --- |
| `src/lib/triage/` | NEWS2 scoring and banding rules; pure functions, no I/O |
| `src/lib/intake/` | Intake form validation |
| `src/lib/queue/` | Queue display helpers |
| `src/lib/share/` | Share-link tokens, validation and rendering |
| `src/lib/dpdp/` | Erasure plan and patient data export |
| `src/lib/summary/` | AI summary layer, off unless `AI_SUMMARY_ENABLED=true` |
| `src/lib/supabase/` | Supabase clients; `server.ts` uses the service role and bypasses RLS |

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, no output |
| `npm test` | Vitest unit tests |
| `npm run db:seed` | Delete and recreate the two test clinics |
| `npm run smoke` | Insert, read back and delete a row in each table |
| `npm run rls:check` | Check clinic isolation using real signed-in sessions |

The last three run against the Supabase project in `.env.local`. Never point
them at a project that holds real patient data.
