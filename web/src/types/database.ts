// Hand-written types mirroring supabase/migrations/0001_init.sql.
// Keep in sync with the migration by hand — there is no codegen step yet.
//
// Row/Insert/Update shapes must be `type` aliases (object type literals),
// not `interface` declarations: only object type literals get TypeScript's
// implicit string index signature, which is what makes them structurally
// assignable to `Record<string, unknown>` — the constraint Supabase's
// `GenericTable` requires. An `interface` here silently fails that check
// and collapses every `.from(...)` call's inferred type to `never`.

export type TriageBand = "green" | "yellow" | "red";

export type ClinicRole = "operator" | "doctor" | "admin";

export type Sex = "male" | "female" | "other";

export type VisitStatus = "waiting" | "in_consult" | "done";

export type Consciousness =
  | "alert"
  | "confusion"
  | "voice"
  | "pain"
  | "unresponsive";

export type DecidedBy = "rules" | "model" | "manual";

export type AiSummaryStatus = "pending" | "ok" | "failed" | "skipped";

export type ClinicRow = {
  id: string;
  name: string;
  created_at: string;
};

export type ClinicMemberRow = {
  user_id: string;
  clinic_id: string;
  role: ClinicRole;
  created_at: string;
};

export type PatientRow = {
  id: string;
  clinic_id: string;
  full_name: string;
  age: number | null;
  sex: Sex | null;
  consent_given_at: string;
  consent_withdrawn_at: string | null;
  /** DPDP right to erasure: set when erasure was requested, before the (irreversible) deletion runs. supabase/migrations/0008_dpdp_consent_lifecycle.sql. */
  erasure_requested_at: string | null;
  /** DPDP right to erasure: documents the obligation, but is never observed non-null in practice -- erasure deletes this row. See the column comment in 0008_dpdp_consent_lifecycle.sql. */
  erased_at: string | null;
  created_at: string;
};

export type VisitRow = {
  id: string;
  clinic_id: string;
  patient_id: string;
  arrived_at: string;
  chief_complaint: string | null;
  status: VisitStatus;
  /** null = not pregnant or unknown. docs/TRIAGE_BANDS.md §2.3/§3. */
  pregnancy_weeks: number | null;
  /** null = unknown, not "no". docs/TRIAGE_BANDS.md §3. */
  has_spinal_cord_injury: boolean | null;
  created_at: string;
};

export type VitalsRow = {
  id: string;
  clinic_id: string;
  visit_id: string;
  respiratory_rate: number | null;
  spo2: number | null;
  on_supplemental_oxygen: boolean | null;
  temperature_c: number | null;
  systolic_bp: number | null;
  pulse: number | null;
  consciousness: Consciousness | null;
  recorded_at: string;
  created_at: string;
};

export type TriageResultRow = {
  id: string;
  clinic_id: string;
  visit_id: string;
  band: TriageBand | null;
  decided_by: DecidedBy;
  news2_score: number | null;
  is_partial_score: boolean;
  rules_triggered: unknown[];
  /** e.g. "paediatric", "obstetric", "spinal-cord-injury". docs/TRIAGE_BANDS.md §3. */
  caveats: unknown[];
  model_score: number | null;
  model_version: string | null;
  rationale: string | null;
  requires_manual_review: boolean;
  /** Phase 8 AI summary. See the column comments in supabase/migrations/0011_ai_summary.sql -- ai_summary_status = 'pending' is not a liveness guarantee, see docs/AI_SUMMARY_PHASE8.md and web/src/lib/summary/staleness.ts. */
  ai_summary: string | null;
  ai_summary_status: AiSummaryStatus;
  ai_generated_at: string | null;
  created_at: string;
};

export type ShareLinkRow = {
  id: string;
  clinic_id: string;
  visit_id: string;
  token_hash: string;
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
  created_by: string | null;
  created_at: string;
};

export type AuditLogRow = {
  id: string;
  clinic_id: string | null;
  actor: string;
  action: string;
  entity: string;
  entity_id: string | null;
  payload: Record<string, unknown>;
  created_at: string;
};

export type QueueRow = {
  visit_id: string;
  clinic_id: string;
  patient_id: string;
  full_name: string;
  age: number | null;
  sex: Sex | null;
  chief_complaint: string | null;
  arrived_at: string;
  band: TriageBand | null;
  news2_score: number | null;
  is_partial_score: boolean | null;
  requires_manual_review: boolean | null;
  /** True when a triage_results row exists (even with band = null, i.e. unbanded). */
  triaged: boolean;
  /** True when the patient has withdrawn consent -- still shown in the queue, but flagged (docs/DPDP.md). */
  consent_withdrawn: boolean;
};

export type Database = {
  public: {
    Tables: {
      clinics: {
        Row: ClinicRow;
        Insert: Partial<Omit<ClinicRow, "id" | "created_at">> &
          Pick<ClinicRow, "name">;
        Update: Partial<ClinicRow>;
        Relationships: [];
      };
      clinic_members: {
        Row: ClinicMemberRow;
        Insert: Partial<Omit<ClinicMemberRow, "created_at">> &
          Pick<ClinicMemberRow, "user_id" | "clinic_id" | "role">;
        Update: Partial<ClinicMemberRow>;
        Relationships: [];
      };
      patients: {
        Row: PatientRow;
        Insert: Partial<Omit<PatientRow, "id" | "created_at">> &
          Pick<PatientRow, "clinic_id" | "full_name" | "consent_given_at">;
        Update: Partial<PatientRow>;
        Relationships: [];
      };
      visits: {
        Row: VisitRow;
        Insert: Partial<Omit<VisitRow, "id" | "created_at">> &
          Pick<VisitRow, "clinic_id" | "patient_id">;
        Update: Partial<VisitRow>;
        Relationships: [];
      };
      vitals: {
        Row: VitalsRow;
        Insert: Partial<Omit<VitalsRow, "id" | "created_at">> &
          Pick<VitalsRow, "clinic_id" | "visit_id">;
        Update: Partial<VitalsRow>;
        Relationships: [];
      };
      triage_results: {
        Row: TriageResultRow;
        Insert: Partial<Omit<TriageResultRow, "id" | "created_at">> &
          Pick<TriageResultRow, "clinic_id" | "visit_id" | "band" | "decided_by">;
        Update: Partial<TriageResultRow>;
        Relationships: [];
      };
      share_links: {
        Row: ShareLinkRow;
        // "id" is deliberately NOT omitted here (unlike every other table's
        // Insert type): share_links has no SELECT policy for authenticated
        // users, so a client-side insert can never chain .select() to read
        // the generated id back -- the caller must generate and supply it
        // (see web/src/app/(app)/queue/share-actions.ts).
        Insert: Partial<Omit<ShareLinkRow, "created_at">> &
          Pick<ShareLinkRow, "clinic_id" | "visit_id" | "token_hash" | "expires_at">;
        Update: Partial<ShareLinkRow>;
        Relationships: [];
      };
      audit_log: {
        Row: AuditLogRow;
        Insert: Partial<Omit<AuditLogRow, "id" | "created_at">> &
          Pick<AuditLogRow, "actor" | "action" | "entity">;
        Update: Partial<AuditLogRow>;
        Relationships: [];
      };
    };
    Views: {
      v_queue: {
        Row: QueueRow;
        Relationships: [];
      };
    };
    Functions: {
      views_missing_security_invoker: {
        Args: Record<string, never>;
        Returns: string[];
      };
      /** SECURITY DEFINER accessor for a patient's full share_links history (used, unused, revoked alike) -- see supabase/migrations/0008_dpdp_consent_lifecycle.sql. share_links has no select policy at all (0009_share_links_select_unworkable.sql), so this is the only read path. */
      get_patient_share_links: {
        Args: { p_patient_id: string };
        Returns: ShareLinkRow[];
      };
      /** SECURITY DEFINER: revokes every still-live (unused, unrevoked) share_link across a patient's visits in one statement and returns exactly which rows were revoked -- see supabase/migrations/0010_share_links_security_definer_writes.sql. share_links has no update policy for authenticated at all; a bare UPDATE would silently affect zero rows. */
      revoke_patient_share_links: {
        Args: { p_patient_id: string };
        Returns: ShareLinkRow[];
      };
      /** SECURITY DEFINER: deletes every share_link (used, unused, revoked alike) across a patient's visits -- used by DPDP erasure. See supabase/migrations/0010_share_links_security_definer_writes.sql. share_links has no delete policy for authenticated at all; a bare DELETE would silently affect zero rows. */
      delete_patient_share_links: {
        Args: { p_patient_id: string };
        Returns: ShareLinkRow[];
      };
    };
  };
};
