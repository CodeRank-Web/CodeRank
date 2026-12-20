import { NextResponse } from "next/server";
import { isAdminRole, requireApprovedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface CandidateProfile {
  id: string;
  full_name: string | null;
  email: string | null;
  role: string | null;
  program_id: string | null;
}

interface AssignmentPointsRow {
  candidate_id: string;
  status: string;
  awarded_points: number;
  penalty_points: number;
}

export async function GET(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const isAdmin = isAdminRole(auth.profile.role);
  const { searchParams } = new URL(request.url);
  const requestedProgramId = searchParams.get("programId")?.trim() || "";

  const targetProgramId = isAdmin
    ? requestedProgramId
    : auth.profile.program_id || "";

  const admin = createAdminClient();

  let profilesQuery = admin
    .from("profiles")
    .select("id, full_name, email, role, program_id")
    .eq("role", "candidate");

  let assignmentsQuery = admin
    .from("task_assignments")
    .select("candidate_id, status, awarded_points, penalty_points")
    .neq("status", "cancelled");

  if (targetProgramId) {
    profilesQuery = profilesQuery.eq("program_id", targetProgramId);
    assignmentsQuery = assignmentsQuery.eq("program_id", targetProgramId);
  }

  const [{ data: profiles, error: pErr }, { data: assignments, error: aErr }, { data: programs }] =
    await Promise.all([
      profilesQuery,
      assignmentsQuery,
      admin.from("programs").select("id, name"),
    ]);

  if (pErr) {
    return NextResponse.json({ error: pErr.message }, { status: 500 });
  }
  if (aErr) {
    return NextResponse.json(
      { error: `Could not load points leaderboard: ${aErr.message}` },
      { status: 500 }
    );
  }

  const programMap = new Map(
    ((programs ?? []) as Array<{ id: string; name: string }>).map((p) => [p.id, p.name])
  );

  const stats = new Map<
    string,
    { totalPoints: number; completedCount: number; assignedCount: number; totalPenalty: number }
  >();

  for (const p of (profiles ?? []) as CandidateProfile[]) {
    stats.set(p.id, { totalPoints: 0, completedCount: 0, assignedCount: 0, totalPenalty: 0 });
  }

  for (const row of (assignments ?? []) as AssignmentPointsRow[]) {
    const entry = stats.get(row.candidate_id);
    if (!entry) continue;
    entry.assignedCount += 1;
    if (row.status === "completed") {
      entry.completedCount += 1;
      entry.totalPoints += row.awarded_points || 0;
      entry.totalPenalty += row.penalty_points || 0;
    }
  }

  const ranked = ((profiles ?? []) as CandidateProfile[])
    .map((p) => {
      const s = stats.get(p.id) ?? {
        totalPoints: 0,
        completedCount: 0,
        assignedCount: 0,
        totalPenalty: 0,
      };
      return {
        candidateId: p.id,
        fullName: p.full_name || p.email || "Candidate",
        email: p.email || "",
        programName: p.program_id ? programMap.get(p.program_id) || "—" : "Unassigned",
        totalPoints: s.totalPoints,
        completedCount: s.completedCount,
        assignedCount: s.assignedCount,
        totalPenalty: s.totalPenalty,
      };
    })
    .sort((a, b) => {
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      if (b.completedCount !== a.completedCount) return b.completedCount - a.completedCount;
      if (a.totalPenalty !== b.totalPenalty) return a.totalPenalty - b.totalPenalty;
      return a.fullName.localeCompare(b.fullName);
    })
    .map((item, idx) => ({
      rank: idx + 1,
      ...item,
    }));

  return NextResponse.json({
    programId: targetProgramId || null,
    leaderboard: ranked,
  });
}
