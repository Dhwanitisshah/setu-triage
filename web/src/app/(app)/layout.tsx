import { redirect } from "next/navigation";
import { NavHeader } from "@/components/nav-header";
import { getCurrentUser, getUserClinics } from "@/lib/auth";

export default async function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const clinics = await getUserClinics();

  return (
    <div className="flex min-h-screen flex-col">
      <NavHeader userEmail={user.email} clinicName={clinics[0]?.name ?? null} />
      <main className="flex-1">{children}</main>
    </div>
  );
}
