import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const admin = createAdminClient();
  const [
    { data: profiles },
    { data: assessments },
    { data: windows },
    { count: submissionsCount },
  ] = await Promise.all([
    admin.from("profiles").select("*").order("created_at", { ascending: false }),
    admin.from("assessments").select("*").order("created_at", { ascending: false }),
    admin.from("candidate_windows").select("id, assessment_id, status"),
    admin.from("submissions").select("id", { count: "exact", head: true }),
  ]);

  const allProfiles = profiles ?? [];
  const pendingCount = allProfiles.filter((p) => p.status === "pending").length;
  const activeAssessments = (assessments ?? []).filter(
    (a) => a.status === "Live" || a.status === "Upcoming"
  ).length;

  const windowCounts = new Map<string, number>();
  for (const w of windows ?? []) {
    windowCounts.set(w.assessment_id, (windowCounts.get(w.assessment_id) ?? 0) + 1);
  }

  const enrichedAssessments = (assessments ?? []).slice(0, 6).map((a) => ({
    ...a,
    assigned_count: windowCounts.get(a.id) ?? 0,
  }));

  const leaders = allProfiles
    .filter((p) => p.status === "approved" && p.role !== "admin")
    .sort((a, b) => b.points - a.points)
    .slice(0, 5);

  return NextResponse.json({
    stats: {
      totalCandidates: allProfiles.filter((p) => p.status === "approved").length,
      pendingApprovals: pendingCount,
      activeAssessments,
      totalSubmissions: submissionsCount ?? 0,
    },
    recentCandidates: allProfiles.slice(0, 5),
    assessments: enrichedAssessments,
    topLeaders: leaders,
  });
}
