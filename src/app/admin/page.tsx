import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import AdminConsole from "@/components/AdminConsole";

export default async function AdminPage() {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/");
  if (profile.status !== "approved") redirect("/pending");
  if (profile.role !== "admin" && profile.role !== "superadmin") redirect("/portal");

  return <AdminConsole adminProfile={profile} />;
}
