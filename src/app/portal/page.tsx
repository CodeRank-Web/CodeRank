import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import CandidatePortal from "@/components/CandidatePortal";
import { GET as getPointsLeaderboard } from "@/app/api/leaderboard/points/route";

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

export default async function PortalPage() {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/");
  if (profile.status !== "approved") redirect("/pending");

  const qs = profile.program_id ? `?programId=${encodeURIComponent(profile.program_id)}` : "";
  const data = await safeJson<{
    mySummary?: { totalPoints?: number; rankTitle?: string };
    leaderboard?: Array<{ candidateId?: string; totalPoints?: number; rankTitle?: string }>;
  }>(getPointsLeaderboard(new Request(`http://localhost/api/leaderboard/points${qs}`)));

  const me =
    data?.mySummary ||
    (data?.leaderboard ?? []).find((row) => row.candidateId === profile.id);

  const initialPoints =
    typeof me?.totalPoints === "number" ? me.totalPoints : (profile.points ?? 0);
  const initialRankTitle = me?.rankTitle || profile.rank_title || "Beginner";

  return (
    <CandidatePortal
      profile={profile}
      initialPoints={initialPoints}
      initialRankTitle={initialRankTitle}
    />
  );
}
