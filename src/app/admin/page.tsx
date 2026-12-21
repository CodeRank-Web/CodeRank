import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import AdminConsole, { type AdminInitialData } from "@/components/AdminConsole";
import { GET as getPrograms } from "@/app/api/admin/programs/route";
import { GET as getOverview } from "@/app/api/admin/overview/route";
import { GET as getCandidates } from "@/app/api/admin/candidates/route";
import { GET as getQuestions } from "@/app/api/admin/questions/route";
import { GET as getLeaderboard } from "@/app/api/leaderboard/route";
import { GET as getSettings } from "@/app/api/admin/settings/route";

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

  const [progData, ovData, candData, qData, lbData, setData] = await Promise.all([
    safeJson(getPrograms()),
    safeJson(getOverview(new Request("http://localhost/api/admin/overview"))),
    safeJson(getCandidates(new Request("http://localhost/api/admin/candidates"))),
    safeJson(getQuestions(new Request("http://localhost/api/admin/questions"))),
    safeJson(getLeaderboard(new Request("http://localhost/api/leaderboard"))),
    safeJson(getSettings()),
  ]);

  const initialData: AdminInitialData = {
    programs: ((progData as { programs?: AdminInitialData["programs"] } | null)?.programs) ?? [],
    overview: (ovData as AdminInitialData["overview"]) ?? null,
    candidates: ((candData as { candidates?: AdminInitialData["candidates"] } | null)?.candidates) ?? [],
    questions: ((qData as { questions?: AdminInitialData["questions"] } | null)?.questions) ?? [],
    leaderboard: ((lbData as { leaderboard?: AdminInitialData["leaderboard"] } | null)?.leaderboard) ?? [],
    settings: ((setData as { settings?: AdminInitialData["settings"] } | null)?.settings) ?? null,
  };

  return <AdminConsole adminProfile={profile} initialData={initialData} />;
}
