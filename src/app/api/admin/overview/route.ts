import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const programId = new URL(request.url).searchParams.get("programId");
  const admin = createAdminClient();

  const [
    { data: programs },
    { data: profiles },
    { data: assessments },
    { data: windows },
    { data: submissions },
  ] = await Promise.all([
    admin.from("programs").select("*").order("created_at", { ascending: true }),
    admin.from("profiles").select("*, programs(id, name, slug)").order("created_at", { ascending: false }),
    admin.from("assessments").select("*, programs(id, name, slug)").order("created_at", { ascending: false }),
    admin.from("candidate_windows").select("id, assessment_id, status"),
    admin.from("submissions").select("id, assessment_id"),
  ]);

  const allProfiles = profiles ?? [];
  const scopedAssessments = programId
    ? (assessments ?? []).filter((a) => a.program_id === programId)
    : assessments ?? [];
  const assessmentIds = new Set(scopedAssessments.map((a) => a.id));

  const scopedWindows = programId
    ? (windows ?? []).filter((w) => assessmentIds.has(w.assessment_id))
    : windows ?? [];

  const scopedSubmissions = programId
    ? (submissions ?? []).filter((s) => assessmentIds.has(s.assessment_id))
    : submissions ?? [];

  const scopedApprovedCandidates = allProfiles.filter(
    (p) =>
      p.status === "approved" &&
      p.role === "candidate" &&
      (!programId || p.program_id === programId)
  );

  const pendingCount = allProfiles.filter((p) => p.status === "pending").length;
  const activeAssessments = scopedAssessments.filter(
    (a) => a.status === "Live" || a.status === "Upcoming"
  ).length;

  const windowCounts = new Map<string, number>();
  for (const w of scopedWindows) {
    windowCounts.set(w.assessment_id, (windowCounts.get(w.assessment_id) ?? 0) + 1);
  }

  const enrichedAssessments = scopedAssessments.slice(0, 6).map((a) => ({
    ...a,
    assigned_count: windowCounts.get(a.id) ?? 0,
  }));

  const leaders = scopedApprovedCandidates
    .sort((a, b) => b.points - a.points)
    .slice(0, 5);

  const recentCandidates = programId
    ? allProfiles
        .filter((p) => p.status === "pending" || p.program_id === programId || p.role !== "candidate")
        .slice(0, 5)
    : allProfiles.slice(0, 5);

  return NextResponse.json({
    programs: programs ?? [],
    stats: {
      totalCandidates: programId
        ? scopedApprovedCandidates.length
        : allProfiles.filter((p) => p.status === "approved").length,
      pendingApprovals: pendingCount,
      activeAssessments,
      totalSubmissions: scopedSubmissions.length,
    },
    recentCandidates,
    assessments: enrichedAssessments,
    topLeaders: leaders,
  });
}
