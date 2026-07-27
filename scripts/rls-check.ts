// RLS verification: run with `npm run rls:check` from web/.
// Signs in as each seeded operator using the PUBLISHABLE key (never the
// service role) and asserts clinic isolation holds in both directions.
// A query that merely "doesn't throw" is not proof of anything — every
// assertion below checks row counts and, where a rejection is expected,
// the specific Postgres error code, so a wrong-reason failure still fails.
import {
  createClient,
  REALTIME_SUBSCRIBE_STATES,
  type RealtimeChannel,
  type RealtimePostgresChangesPayload,
  type SupabaseClient,
} from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import type { Database } from "../web/src/types/database";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const seedPasswordA = process.env.SEED_PASSWORD_A;
const seedPasswordB = process.env.SEED_PASSWORD_B;

if (!supabaseUrl || !anonKey || !serviceRoleKey) {
  console.error(
    "Missing NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, or " +
      "SUPABASE_SERVICE_ROLE_KEY in environment.",
  );
  process.exit(1);
}

if (!seedPasswordA || !seedPasswordB) {
  console.error(
    "Missing SEED_PASSWORD_A or SEED_PASSWORD_B in environment. Run " +
      "`npm run db:seed` with those set first.",
  );
  process.exit(1);
}

const CLINIC_A_NAME = "Setu Seed Clinic A";
const CLINIC_B_NAME = "Setu Seed Clinic B";
const OPERATOR_A_EMAIL = "operator-a@setu.test";
const OPERATOR_B_EMAIL = "operator-b@setu.test";

// RLS_VIOLATION is the Postgres SQLSTATE Postgres raises when a row fails
// a policy's WITH CHECK / USING clause (insufficient_privilege).
const RLS_VIOLATION = "42501";

let anyFailed = false;

function pass(label: string): void {
  console.log(`PASS  ${label}`);
}

function fail(label: string, reason: string): void {
  anyFailed = true;
  console.log(`FAIL  ${label}: ${reason}`);
}

function assert(condition: boolean, label: string, reason: string): void {
  if (condition) pass(label);
  else fail(label, reason);
}

interface ClinicFixtures {
  clinicAId: string;
  clinicBId: string;
  clinicAVisitId: string;
  clinicBVisitId: string;
}

async function loadFixtures(
  admin: SupabaseClient<Database>,
): Promise<ClinicFixtures> {
  const { data: clinicA, error: clinicAErr } = await admin
    .from("clinics")
    .select("id")
    .eq("name", CLINIC_A_NAME)
    .single();
  if (clinicAErr || !clinicA) {
    throw new Error(
      `Could not find seeded clinic "${CLINIC_A_NAME}". Run npm run db:seed first.`,
    );
  }

  const { data: clinicB, error: clinicBErr } = await admin
    .from("clinics")
    .select("id")
    .eq("name", CLINIC_B_NAME)
    .single();
  if (clinicBErr || !clinicB) {
    throw new Error(
      `Could not find seeded clinic "${CLINIC_B_NAME}". Run npm run db:seed first.`,
    );
  }

  const { data: visitA, error: visitAErr } = await admin
    .from("visits")
    .select("id")
    .eq("clinic_id", clinicA.id)
    .limit(1)
    .single();
  if (visitAErr || !visitA) {
    throw new Error(`Could not find a seeded visit for "${CLINIC_A_NAME}".`);
  }

  const { data: visitB, error: visitBErr } = await admin
    .from("visits")
    .select("id")
    .eq("clinic_id", clinicB.id)
    .limit(1)
    .single();
  if (visitBErr || !visitB) {
    throw new Error(`Could not find a seeded visit for "${CLINIC_B_NAME}".`);
  }

  return {
    clinicAId: clinicA.id,
    clinicBId: clinicB.id,
    clinicAVisitId: visitA.id,
    clinicBVisitId: visitB.id,
  };
}

async function signIn(
  email: string,
  password: string,
): Promise<SupabaseClient<Database>> {
  const client = createClient<Database>(supabaseUrl!, anonKey!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) {
    throw new Error(`Could not sign in as ${email}: ${error.message}`);
  }
  return client;
}

async function runChecksAsOperator(
  operatorLabel: string,
  client: SupabaseClient<Database>,
  admin: SupabaseClient<Database>,
  ownClinicId: string,
  ownClinicVisitId: string,
  otherClinicId: string,
  otherClinicVisitId: string,
): Promise<void> {
  const tag = (label: string) => `[${operatorLabel}] ${label}`;

  // ---- own-clinic reads ----
  for (const table of ["patients", "visits", "vitals"] as const) {
    const { data, error } = await client
      .from(table)
      .select("id")
      .eq("clinic_id", ownClinicId);
    assert(
      !error && !!data && data.length > 0,
      tag(`can select own clinic's ${table}`),
      error ? error.message : `expected rows, got ${data?.length ?? 0}`,
    );
  }
  {
    const { error } = await client
      .from("triage_results")
      .select("id")
      .eq("clinic_id", ownClinicId);
    assert(
      !error,
      tag("can select own clinic's triage_results"),
      error?.message ?? "",
    );
  }

  // ---- cross-clinic select returns zero rows ----
  {
    const { data, error } = await client
      .from("patients")
      .select("id")
      .eq("clinic_id", otherClinicId);
    assert(
      !error && !!data && data.length === 0,
      tag("selecting other clinic's patients returns zero rows"),
      error ? error.message : `expected 0 rows, got ${data?.length ?? -1}`,
    );
  }

  // ---- cross-clinic insert is rejected ----
  {
    const { error } = await client.from("patients").insert({
      clinic_id: otherClinicId,
      full_name: "RLS Check Intruder",
      consent_given_at: new Date().toISOString(),
    });
    assert(
      !!error && error.code === RLS_VIOLATION,
      tag("inserting a patient into other clinic is rejected"),
      error
        ? `expected code ${RLS_VIOLATION}, got ${error.code}: ${error.message}`
        : "insert succeeded — should have been rejected",
    );
  }

  // ---- cross-clinic update affects zero rows ----
  {
    const { data, error } = await client
      .from("visits")
      .update({ chief_complaint: "RLS check tampering attempt" })
      .eq("id", otherClinicVisitId)
      .select("id");
    assert(
      !error && !!data && data.length === 0,
      tag("updating other clinic's visit affects zero rows"),
      error ? error.message : `expected 0 rows affected, got ${data?.length ?? -1}`,
    );
  }

  // ---- share_links: no policy for authenticated beyond INSERT
  // (0007_share_link_insert_and_caveats.sql) ----
  // Invariant: share_links is unreadable and unwritable by any
  // authenticated client via ordinary select/update/delete -- full stop,
  // even within the clinic that created a row, even for a still-live link.
  // Every read or write beyond insert goes through a SECURITY DEFINER
  // function that checks clinic ownership itself: get_patient_share_links()
  // (read), revoke_patient_share_links() (consent withdrawal),
  // delete_patient_share_links() (erasure).
  //
  // This ended up narrower than Phase 7 first attempted: an earlier version
  // added SELECT/UPDATE policies scoped to "own clinic AND still live," but
  // that was empirically unworkable on this project, for two independent
  // reasons documented in 0009_share_links_select_unworkable.sql and
  // 0010_share_links_security_definer_writes.sql --
  // (1) PostgreSQL validates an UPDATE's resulting row against the table's
  //     SELECT policy even without RETURNING, so a SELECT policy requiring
  //     `revoked_at is null` can never survive the very UPDATE that sets it.
  // (2) PostgREST/PostgreSQL require SOME applicable SELECT policy to
  //     target a row for UPDATE or DELETE at all -- without one, both
  //     operations report success while silently affecting ZERO rows. A
  //     bare "no error" from an update/delete call is therefore not proof
  //     of anything; every positive control below confirms the actual
  //     effect via the admin client, which bypasses RLS entirely.
  //
  // A bare "selecting share_links returns zero rows" assertion would also
  // be proof of nothing on its own -- it would pass identically whether
  // isolation is correct or a policy is simply missing -- so every negative
  // assertion here is paired with proof via the admin client that the row
  // genuinely exists (or genuinely changed) first.
  {
    const makeProbe = async (clinicId: string) => {
      const { data: patient, error: patientErr } = await admin
        .from("patients")
        .insert({
          clinic_id: clinicId,
          full_name: `RLS Check Share Link Probe ${operatorLabel} ${Date.now()}`,
          consent_given_at: new Date().toISOString(),
        })
        .select("id")
        .single();
      if (patientErr || !patient) {
        throw new Error(`could not create probe patient: ${patientErr?.message ?? "no row returned"}`);
      }
      const { data: visit, error: visitErr } = await admin
        .from("visits")
        .insert({ clinic_id: clinicId, patient_id: patient.id })
        .select("id")
        .single();
      if (visitErr || !visit) {
        throw new Error(`could not create probe visit: ${visitErr?.message ?? "no row returned"}`);
      }
      const liveHash = createHash("sha256").update(`rls-check-live-${clinicId}-${Date.now()}`).digest("hex");
      const usedHash = createHash("sha256").update(`rls-check-used-${clinicId}-${Date.now()}`).digest("hex");
      const { data: liveLink, error: liveErr } = await admin
        .from("share_links")
        .insert({
          clinic_id: clinicId,
          visit_id: visit.id,
          token_hash: liveHash,
          expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        })
        .select("id")
        .single();
      const { data: usedLink, error: usedErr } = await admin
        .from("share_links")
        .insert({
          clinic_id: clinicId,
          visit_id: visit.id,
          token_hash: usedHash,
          expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
          used_at: new Date().toISOString(),
        })
        .select("id")
        .single();
      if (liveErr || !liveLink || usedErr || !usedLink) {
        throw new Error(`could not create probe share_links: ${liveErr?.message ?? usedErr?.message ?? "no row returned"}`);
      }
      return {
        patientId: patient.id as string,
        visitId: visit.id as string,
        liveLinkId: liveLink.id as string,
        usedLinkId: usedLink.id as string,
      };
    };

    const ownProbe = await makeProbe(ownClinicId);
    const otherProbe = await makeProbe(otherClinicId);

    try {
      // ---- select: neither probe's links are visible via a bare select,
      // including the operator's own still-live link. ----
      const { data: bareRead, error: bareReadError } = await client
        .from("share_links")
        .select("id")
        .in("id", [ownProbe.liveLinkId, ownProbe.usedLinkId, otherProbe.liveLinkId, otherProbe.usedLinkId]);
      assert(
        !bareReadError && !!bareRead && bareRead.length === 0,
        tag("operator reads zero rows from share_links via a bare select, even for their own still-live link"),
        bareReadError ? bareReadError.message : `expected 0 rows, got ${bareRead?.length ?? -1}`,
      );

      // ---- get_patient_share_links(): full history (live + used), own
      // clinic only ----
      const { data: ownRpcData, error: ownRpcError } = await client.rpc("get_patient_share_links", {
        p_patient_id: ownProbe.patientId,
      });
      assert(
        !ownRpcError && !!ownRpcData && ownRpcData.length === 2,
        tag("get_patient_share_links returns both live AND used links for own clinic's patient"),
        ownRpcError ? ownRpcError.message : `expected 2 rows, got ${ownRpcData?.length ?? -1}`,
      );

      const { data: otherRpcData, error: otherRpcError } = await client.rpc("get_patient_share_links", {
        p_patient_id: otherProbe.patientId,
      });
      assert(
        !otherRpcError && !!otherRpcData && otherRpcData.length === 0,
        tag("get_patient_share_links returns zero rows for another clinic's patient"),
        otherRpcError ? otherRpcError.message : `expected 0 rows, got ${otherRpcData?.length ?? -1}`,
      );

      // ---- revoke_patient_share_links(): revokes only the live link for
      // own clinic, leaves the used link untouched; no-ops for another
      // clinic's patient ----
      const { data: otherRevokeData, error: otherRevokeError } = await client.rpc(
        "revoke_patient_share_links",
        { p_patient_id: otherProbe.patientId },
      );
      assert(
        !otherRevokeError && !!otherRevokeData && otherRevokeData.length === 0,
        tag("revoke_patient_share_links returns zero rows for another clinic's patient"),
        otherRevokeError ? otherRevokeError.message : `expected 0 rows, got ${otherRevokeData?.length ?? -1}`,
      );
      const { data: otherLiveUntouched, error: otherLiveUntouchedError } = await admin
        .from("share_links")
        .select("revoked_at")
        .eq("id", otherProbe.liveLinkId)
        .single();
      assert(
        !otherLiveUntouchedError && otherLiveUntouched?.revoked_at === null,
        tag("another clinic's live share_links row is NOT revoked by a cross-clinic revoke attempt"),
        otherLiveUntouchedError
          ? otherLiveUntouchedError.message
          : `expected revoked_at to still be null, got ${otherLiveUntouched?.revoked_at}`,
      );

      const { data: ownRevokeData, error: ownRevokeError } = await client.rpc("revoke_patient_share_links", {
        p_patient_id: ownProbe.patientId,
      });
      assert(
        !ownRevokeError &&
          !!ownRevokeData &&
          ownRevokeData.length === 1 &&
          ownRevokeData[0].id === ownProbe.liveLinkId,
        tag("revoke_patient_share_links revokes exactly the live link for own clinic's patient"),
        ownRevokeError
          ? ownRevokeError.message
          : `expected exactly [liveLinkId], got ${JSON.stringify(ownRevokeData?.map((r) => r.id))}`,
      );
      const { data: ownStateAfterRevoke, error: ownStateAfterRevokeError } = await admin
        .from("share_links")
        .select("id, revoked_at")
        .in("id", [ownProbe.liveLinkId, ownProbe.usedLinkId]);
      const ownLiveRow = ownStateAfterRevoke?.find((r) => r.id === ownProbe.liveLinkId);
      const ownUsedRow = ownStateAfterRevoke?.find((r) => r.id === ownProbe.usedLinkId);
      assert(
        !ownStateAfterRevokeError && !!ownLiveRow?.revoked_at && ownUsedRow?.revoked_at === null,
        tag("own clinic's live link is actually revoked, and the used link is left untouched"),
        ownStateAfterRevokeError
          ? ownStateAfterRevokeError.message
          : `live.revoked_at=${ownLiveRow?.revoked_at}, used.revoked_at=${ownUsedRow?.revoked_at}`,
      );

      // ---- delete_patient_share_links(): removes every link (live and
      // used alike) for own clinic; no-ops for another clinic's patient ----
      const { data: otherDeleteData, error: otherDeleteError } = await client.rpc(
        "delete_patient_share_links",
        { p_patient_id: otherProbe.patientId },
      );
      assert(
        !otherDeleteError && !!otherDeleteData && otherDeleteData.length === 0,
        tag("delete_patient_share_links returns zero rows for another clinic's patient"),
        otherDeleteError ? otherDeleteError.message : `expected 0 rows, got ${otherDeleteData?.length ?? -1}`,
      );
      const { data: otherStillExists, error: otherStillExistsError } = await admin
        .from("share_links")
        .select("id")
        .in("id", [otherProbe.liveLinkId, otherProbe.usedLinkId]);
      assert(
        !otherStillExistsError && !!otherStillExists && otherStillExists.length === 2,
        tag("another clinic's share_links rows still exist after a cross-clinic delete attempt"),
        otherStillExistsError
          ? otherStillExistsError.message
          : `expected 2 rows still present, got ${otherStillExists?.length ?? -1}`,
      );

      const { data: ownDeleteData, error: ownDeleteError } = await client.rpc("delete_patient_share_links", {
        p_patient_id: ownProbe.patientId,
      });
      assert(
        !ownDeleteError && !!ownDeleteData && ownDeleteData.length === 2,
        tag("delete_patient_share_links removes both the live and used links for own clinic's patient"),
        ownDeleteError ? ownDeleteError.message : `expected 2 rows, got ${ownDeleteData?.length ?? -1}`,
      );
      const { data: ownGone, error: ownGoneError } = await admin
        .from("share_links")
        .select("id")
        .in("id", [ownProbe.liveLinkId, ownProbe.usedLinkId]);
      assert(
        !ownGoneError && !!ownGone && ownGone.length === 0,
        tag("own clinic's share_links rows are actually gone after erasure's delete"),
        ownGoneError ? ownGoneError.message : `expected 0 rows remaining, got ${ownGone?.length ?? -1}`,
      );
    } finally {
      // share_links rows cascade-delete with their visit
      // (0001_init.sql: on delete cascade), covering whichever of the two
      // probes' links survived the assertions above (own's are already
      // gone; other's are cleaned up here).
      await admin.from("visits").delete().eq("id", ownProbe.visitId);
      await admin.from("patients").delete().eq("id", ownProbe.patientId);
      await admin.from("visits").delete().eq("id", otherProbe.visitId);
      await admin.from("patients").delete().eq("id", otherProbe.patientId);
    }
  }

  // ---- DPDP: consent withdrawal, erasure, and export are clinic-scoped ----
  // Each check pairs a negative control (clinic B patient, rejected) with a
  // positive control (clinic A's own patient, succeeds), using disposable
  // patient fixtures created just for this check so the shared seeded
  // fixtures above are left untouched for the rest of the script.
  {
    const makeProbePatient = async (clinicId: string) => {
      const { data, error } = await admin
        .from("patients")
        .insert({
          clinic_id: clinicId,
          full_name: `RLS Check DPDP Probe ${operatorLabel} ${Date.now()}`,
          consent_given_at: new Date().toISOString(),
        })
        .select("id")
        .single();
      if (error || !data) {
        throw new Error(`could not create DPDP probe patient: ${error?.message ?? "no row returned"}`);
      }
      return data.id as string;
    };

    const ownPatientId = await makeProbePatient(ownClinicId);
    const otherPatientId = await makeProbePatient(otherClinicId);

    try {
      // ---- consent withdrawal ----
      const { data: otherWithdraw, error: otherWithdrawError } = await client
        .from("patients")
        .update({ consent_withdrawn_at: new Date().toISOString() })
        .eq("id", otherPatientId)
        .select("id");
      assert(
        !otherWithdrawError && !!otherWithdraw && otherWithdraw.length === 0,
        tag("cannot withdraw consent for another clinic's patient"),
        otherWithdrawError
          ? otherWithdrawError.message
          : `expected 0 rows affected, got ${otherWithdraw?.length ?? -1}`,
      );

      const { data: ownWithdraw, error: ownWithdrawError } = await client
        .from("patients")
        .update({ consent_withdrawn_at: new Date().toISOString() })
        .eq("id", ownPatientId)
        .select("id");
      assert(
        !ownWithdrawError && !!ownWithdraw && ownWithdraw.length === 1,
        tag("can withdraw consent for own clinic's patient"),
        ownWithdrawError
          ? ownWithdrawError.message
          : `expected 1 row affected, got ${ownWithdraw?.length ?? -1}`,
      );

      // ---- export (read path: full patient row) ----
      const { data: otherExportRead, error: otherExportReadError } = await client
        .from("patients")
        .select("id")
        .eq("id", otherPatientId);
      assert(
        !otherExportReadError && !!otherExportRead && otherExportRead.length === 0,
        tag("cannot read another clinic's patient for export"),
        otherExportReadError
          ? otherExportReadError.message
          : `expected 0 rows, got ${otherExportRead?.length ?? -1}`,
      );

      const { data: ownExportRead, error: ownExportReadError } = await client
        .from("patients")
        .select("id")
        .eq("id", ownPatientId);
      assert(
        !ownExportReadError && !!ownExportRead && ownExportRead.length === 1,
        tag("can read own clinic's patient for export"),
        ownExportReadError
          ? ownExportReadError.message
          : `expected 1 row, got ${ownExportRead?.length ?? -1}`,
      );

      // ---- erasure (delete path) ----
      const { data: otherErase, error: otherEraseError } = await client
        .from("patients")
        .delete()
        .eq("id", otherPatientId)
        .select("id");
      assert(
        !otherEraseError && !!otherErase && otherErase.length === 0,
        tag("cannot erase another clinic's patient"),
        otherEraseError
          ? otherEraseError.message
          : `expected 0 rows affected, got ${otherErase?.length ?? -1}`,
      );

      const { data: ownErase, error: ownEraseError } = await client
        .from("patients")
        .delete()
        .eq("id", ownPatientId)
        .select("id");
      assert(
        !ownEraseError && !!ownErase && ownErase.length === 1,
        tag("can erase own clinic's patient"),
        ownEraseError ? ownEraseError.message : `expected 1 row affected, got ${ownErase?.length ?? -1}`,
      );
    } finally {
      // ownPatientId was (expected to be) deleted by the positive control
      // above; otherPatientId was never touched by client (RLS rejected
      // it), so the admin client cleans up whichever of the two survived.
      await admin.from("patients").delete().eq("id", ownPatientId);
      await admin.from("patients").delete().eq("id", otherPatientId);
    }
  }

  // ---- audit_log: insert allowed, update/delete rejected ----
  let auditLogId: string | undefined;
  {
    const { data, error } = await client
      .from("audit_log")
      .insert({
        clinic_id: ownClinicId,
        actor: operatorLabel,
        action: "rls_check.probe",
        entity: "rls_check",
      })
      .select("id")
      .single();
    assert(
      !error && !!data,
      tag("can insert into audit_log for own clinic"),
      error?.message ?? "insert returned no row",
    );
    auditLogId = data?.id;
  }

  if (auditLogId) {
    const { data, error } = await client
      .from("audit_log")
      .update({ action: "rls_check.tampered" })
      .eq("id", auditLogId)
      .select("id");
    assert(
      !error && !!data && data.length === 0,
      tag("updating an audit_log row is rejected"),
      error ? error.message : `expected 0 rows affected, got ${data?.length ?? -1}`,
    );

    const { data: delData, error: delError } = await client
      .from("audit_log")
      .delete()
      .eq("id", auditLogId)
      .select("id");
    assert(
      !delError && !!delData && delData.length === 0,
      tag("deleting an audit_log row is rejected"),
      delError
        ? delError.message
        : `expected 0 rows affected, got ${delData?.length ?? -1}`,
    );
  } else {
    fail(
      tag("updating an audit_log row is rejected"),
      "skipped — no audit_log row was created to test against",
    );
    fail(
      tag("deleting an audit_log row is rejected"),
      "skipped — no audit_log row was created to test against",
    );
  }

  // ---- clinic_members: only own membership visible ----
  {
    const {
      data: { user },
    } = await client.auth.getUser();
    const { data, error } = await client.from("clinic_members").select("user_id, clinic_id");
    assert(
      !error &&
        !!data &&
        data.length === 1 &&
        data[0].user_id === user?.id &&
        data[0].clinic_id === ownClinicId,
      tag("clinic_members returns only own membership"),
      error
        ? error.message
        : `expected exactly 1 own membership row, got ${JSON.stringify(data)}`,
    );
  }

  // ---- structural guard: no view bypasses RLS via a missing
  // security_invoker setting. This doesn't depend on clinic membership at
  // all — it's schema hygiene, not data isolation — so it must come back
  // clean no matter which operator asks. v_queue previously bypassed RLS
  // entirely this way (it ran as the view owner, not the querying user)
  // until supabase/migrations/0003_queue_security_invoker.sql fixed it.
  {
    const { data, error } = await client.rpc("views_missing_security_invoker");
    assert(
      !error && !!data && data.length === 0,
      tag("no views are missing security_invoker"),
      error
        ? error.message
        : `views without security_invoker (bypass RLS): ${JSON.stringify(data)}`,
    );
  }

  // ---- v_queue: only own clinic's visits ----
  {
    const { data, error } = await client
      .from("v_queue")
      .select("visit_id, clinic_id");
    const allOwnClinic = (data ?? []).every((row) => row.clinic_id === ownClinicId);
    assert(
      !error && !!data && data.length > 0 && allOwnClinic,
      tag("v_queue returns only own clinic's visits"),
      error
        ? error.message
        : `expected only clinic ${ownClinicId}, got clinics ${JSON.stringify(
            [...new Set((data ?? []).map((r) => r.clinic_id))],
          )}`,
    );
  }
}

// =========================================================================
// Realtime isolation -- exercises the same postgres_changes subscription
// the live queue page uses (web/src/components/queue-list.tsx), not just
// the underlying SELECT policies. Supabase Realtime evaluates RLS
// separately from a plain query, so passing the query-based checks above
// does not prove the realtime channel is isolated too -- an event payload
// carries the full row, so a leaked event is a data leak even if v_queue
// itself (and therefore the UI) never renders that row.
// =========================================================================

const REALTIME_WATCH_MS = 4000;
const REALTIME_SUBSCRIBE_TIMEOUT_MS = 10000;
const WATCHED_TABLES = ["visits", "triage_results", "vitals"] as const;
type WatchedTable = (typeof WATCHED_TABLES)[number];

interface RealtimeEvent {
  table: WatchedTable;
  eventType: string;
  visitId: string | null;
}

// visits rows are keyed by `id`; triage_results/vitals rows carry their own
// `id` but reference the visit via `visit_id` -- normalize to visitId so a
// leaked event from any of the three tables can be tied back to the probe
// visit that caused it.
function extractVisitId(table: WatchedTable, row: Record<string, unknown>): string | null {
  if (table === "visits") return typeof row.id === "string" ? row.id : null;
  return typeof row.visit_id === "string" ? row.visit_id : null;
}

function subscribeToQueueTables(
  client: SupabaseClient<Database>,
  channelName: string,
  events: RealtimeEvent[],
): RealtimeChannel {
  const channel = client.channel(channelName);
  for (const table of WATCHED_TABLES) {
    channel.on(
      "postgres_changes",
      { event: "*", schema: "public", table },
      (payload: RealtimePostgresChangesPayload<Record<string, unknown>>) => {
        const row: Record<string, unknown> =
          Object.keys(payload.new).length > 0 ? payload.new : payload.old;
        events.push({ table, eventType: payload.eventType, visitId: extractVisitId(table, row) });
      },
    );
  }
  return channel;
}

async function waitForSubscribed(channel: RealtimeChannel, label: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label}: timed out waiting for realtime SUBSCRIBED status`)),
      REALTIME_SUBSCRIBE_TIMEOUT_MS,
    );
    channel.subscribe((status) => {
      if (status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) {
        clearTimeout(timer);
        resolve();
      } else if (
        status === REALTIME_SUBSCRIBE_STATES.CHANNEL_ERROR ||
        status === REALTIME_SUBSCRIBE_STATES.TIMED_OUT ||
        status === REALTIME_SUBSCRIBE_STATES.CLOSED
      ) {
        clearTimeout(timer);
        reject(new Error(`${label}: subscribe failed with status ${status}`));
      }
    });
  });
}

interface ProbeFixture {
  patientId: string;
  visitId: string;
}

async function insertProbeVisit(
  admin: SupabaseClient<Database>,
  clinicId: string,
): Promise<ProbeFixture> {
  const { data: patient, error: patientErr } = await admin
    .from("patients")
    .insert({
      clinic_id: clinicId,
      full_name: "Realtime Isolation Probe",
      consent_given_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (patientErr || !patient) {
    throw new Error(`could not create probe patient: ${patientErr?.message ?? "no row returned"}`);
  }

  const { data: visit, error: visitErr } = await admin
    .from("visits")
    .insert({ clinic_id: clinicId, patient_id: patient.id })
    .select("id")
    .single();
  if (visitErr || !visit) {
    throw new Error(`could not create probe visit: ${visitErr?.message ?? "no row returned"}`);
  }

  const { error: triageErr } = await admin.from("triage_results").insert({
    clinic_id: clinicId,
    visit_id: visit.id,
    band: "red",
    decided_by: "manual",
  });
  if (triageErr) throw new Error(`could not create probe triage_result: ${triageErr.message}`);

  const { error: vitalsErr } = await admin
    .from("vitals")
    .insert({ clinic_id: clinicId, visit_id: visit.id });
  if (vitalsErr) throw new Error(`could not create probe vitals: ${vitalsErr.message}`);

  return { patientId: patient.id, visitId: visit.id };
}

async function deleteProbeVisit(
  admin: SupabaseClient<Database>,
  fixture: ProbeFixture | undefined,
): Promise<void> {
  if (!fixture) return;
  // triage_results and vitals cascade-delete with the visit
  // (0001_init.sql: both reference visits(id) on delete cascade).
  await admin.from("visits").delete().eq("id", fixture.visitId);
  await admin.from("patients").delete().eq("id", fixture.patientId);
}

async function runRealtimeIsolationCheck(
  operatorLabel: string,
  client: SupabaseClient<Database>,
  admin: SupabaseClient<Database>,
  ownClinicId: string,
  otherClinicId: string,
  otherClinicLabel: string,
): Promise<void> {
  const tag = (label: string) => `[${operatorLabel}] ${label}`;
  const events: RealtimeEvent[] = [];
  const channel = subscribeToQueueTables(
    client,
    `rls-check-realtime-${operatorLabel}-${Date.now()}`,
    events,
  );

  let ownFixture: ProbeFixture | undefined;
  let otherFixture: ProbeFixture | undefined;

  try {
    await waitForSubscribed(channel, tag("realtime subscribe"));

    // ---- positive control ----
    // Without this, a "zero events" result below would be ambiguous: it
    // could mean RLS is correctly isolating clinic B's rows, or it could
    // mean the channel/publication is silently broken and delivers nothing
    // to anyone. Prove events flow at all before trusting their absence.
    ownFixture = await insertProbeVisit(admin, ownClinicId);
    await new Promise((resolve) => setTimeout(resolve, REALTIME_WATCH_MS));
    const ownEvents = events.filter((e) => e.visitId === ownFixture!.visitId);
    assert(
      ownEvents.length > 0,
      tag("realtime control: receives events for own clinic's rows"),
      "received zero events for a same-clinic insert -- the postgres_changes " +
        "subscription or realtime publication is misconfigured, which would make " +
        "the isolation assertion below pass for the wrong reason",
    );

    // ---- isolation assertion ----
    events.length = 0;
    otherFixture = await insertProbeVisit(admin, otherClinicId);
    await new Promise((resolve) => setTimeout(resolve, REALTIME_WATCH_MS));
    const leaked = events.filter((e) => e.visitId === otherFixture!.visitId);
    assert(
      leaked.length === 0,
      tag(`realtime isolation: receives zero events for ${otherClinicLabel}'s rows`),
      `received ${leaked.length} event(s) from: ${[...new Set(leaked.map((e) => e.table))].join(", ")} ` +
        "-- an event payload carries the row itself, so this is a leak even if the UI never renders it",
    );
  } finally {
    await client.removeChannel(channel);
    await deleteProbeVisit(admin, otherFixture);
    await deleteProbeVisit(admin, ownFixture);
  }
}

async function main(): Promise<void> {
  const admin = createClient<Database>(supabaseUrl!, serviceRoleKey!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const fixtures = await loadFixtures(admin);

  const clientA = await signIn(OPERATOR_A_EMAIL, seedPasswordA!);
  await runChecksAsOperator(
    "operator-a",
    clientA,
    admin,
    fixtures.clinicAId,
    fixtures.clinicAVisitId,
    fixtures.clinicBId,
    fixtures.clinicBVisitId,
  );
  await runRealtimeIsolationCheck(
    "operator-a",
    clientA,
    admin,
    fixtures.clinicAId,
    fixtures.clinicBId,
    CLINIC_B_NAME,
  );
  await clientA.auth.signOut();

  const clientB = await signIn(OPERATOR_B_EMAIL, seedPasswordB!);
  await runChecksAsOperator(
    "operator-b",
    clientB,
    admin,
    fixtures.clinicBId,
    fixtures.clinicBVisitId,
    fixtures.clinicAId,
    fixtures.clinicAVisitId,
  );
  await runRealtimeIsolationCheck(
    "operator-b",
    clientB,
    admin,
    fixtures.clinicBId,
    fixtures.clinicAId,
    CLINIC_A_NAME,
  );
  await clientB.auth.signOut();

  console.log(anyFailed ? "\nSUMMARY: FAIL" : "\nSUMMARY: PASS");
  if (anyFailed) process.exit(1);
}

main().catch((err) => {
  console.error("rls-check crashed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
