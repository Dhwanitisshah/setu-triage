import { notFound, redirect } from "next/navigation";
import { PatientDpdpPanel } from "@/components/patient-dpdp-panel";
import { getCurrentUser } from "@/lib/auth";
import { createSupabaseRscClient } from "@/lib/supabase/rsc";

export default async function PatientPage({
  params,
}: {
  params: Promise<{ patientId: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { patientId } = await params;

  const supabase = await createSupabaseRscClient();
  const { data: patient, error } = await supabase
    .from("patients")
    .select("*")
    .eq("id", patientId)
    .maybeSingle();

  if (error) throw error;
  if (!patient) notFound();

  return (
    <div className="flex flex-col gap-4 p-4 sm:p-8">
      <div>
        <h1 className="text-lg font-semibold">{patient.full_name}</h1>
        <p className="text-xs text-black/60 dark:text-white/60">
          {patient.age !== null ? `${patient.age}y` : "Age unknown"}
          {patient.sex ? ` · ${patient.sex}` : ""}
        </p>
      </div>
      <PatientDpdpPanel patient={patient} />
    </div>
  );
}
