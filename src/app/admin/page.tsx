import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import AdminConsole, { type AdminInitialData } from "@/components/AdminConsole";
import { GET as getPrograms } from "@/app/api/admin/programs/route";
import { GET as getOverview } from "@/app/api/admin/overview/route";

export const dynamic = "force-dynamic";

async function safeJson<T>(resPromise: Promise<Response>): Promise<T | null> {
  try {
    const res = await resPromise;
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export default async function AdminPage() {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/");
  if (profile.status !== "approved") redirect("/pending");
  if (profile.role !== "admin" && profile.role !== "superadmin") redirect("/portal");

  const [progData, ovData] = await Promise.all([
    safeJson(getPrograms()),
    safeJson(getOverview(new Request("http://localhost/api/admin/overview"))),
  ]);

  const initialData: AdminInitialData = {
    programs: ((progData as { programs?: AdminInitialData["programs"] } | null)?.programs) ?? [],
    overview: (ovData as AdminInitialData["overview"]) ?? null,
    candidates: [],
    questions: [],
    leaderboard: [],
    settings: null,
    deferredHydration: true,
  };

  return <AdminConsole adminProfile={profile} initialData={initialData} />;
}
