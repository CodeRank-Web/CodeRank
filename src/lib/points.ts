import { createAdminClient } from "@/lib/supabase/admin";
import { getQuestionDifficultyPoints } from "@/lib/questionPoints";

export interface CandidatePointSummary {
  candidateId: string;
  fullName: string;
  email: string;
  programId: string | null;
  programName: string;
  rankTitle: string;
  taskPoints: number;
  questionPoints: number;
  solvedQuestions: number;
  completedCount: number;
  assignedCount: number;
  totalPenalty: number;
  totalPoints: number;
  rank: number;
}

export function deriveRankTitle(totalPoints: number, completedItems: number): string {
  if (totalPoints >= 300 && completedItems >= 15) return "Grandmaster";
  if (totalPoints >= 200 && completedItems >= 10) return "Expert";
  if (totalPoints >= 100 && completedItems >= 5) return "Specialist";
  if (totalPoints >= 40 && completedItems >= 2) return "Apprentice";
  return "Beginner";
}

type LeaderboardResult = {
  ranked: CandidatePointSummary[];
  pointsByUserId: Map<string, CandidatePointSummary>;
};

const LEADERBOARD_CACHE_TTL_MS = 5_000;
const leaderboardCache = new Map<string, { expiresAt: number; value: LeaderboardResult }>();
const leaderboardInflight = new Map<string, Promise<LeaderboardResult>>();

export function invalidateLeaderboardCache(): void {
  leaderboardCache.clear();
}

export async function computeUnifiedLeaderboard(
  programId?: string | null
): Promise<LeaderboardResult> {
  const cacheKey = programId?.trim() || "__all__";
  const now = Date.now();
  const cached = leaderboardCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const inflight = leaderboardInflight.get(cacheKey);
  if (inflight) {
    return inflight;
  }

  const promise = _computeUnifiedLeaderboardUncached(programId)
    .then((value) => {
      leaderboardCache.set(cacheKey, {
        expiresAt: Date.now() + LEADERBOARD_CACHE_TTL_MS,
        value,
      });
      return value;
    })
    .finally(() => {
      leaderboardInflight.delete(cacheKey);
    });

  leaderboardInflight.set(cacheKey, promise);
  return promise;
}

interface RpcLeaderboardRow {
  candidate_id: string;
  full_name: string | null;
  email: string | null;
  program_id: string | null;
  program_name: string | null;
  task_points: number | string | null;
  question_points: number | string | null;
  solved_questions: number | string | null;
  completed_count: number | string | null;
  assigned_count: number | string | null;
  total_penalty: number | string | null;
  total_points: number | string | null;
}

async function _computeUnifiedLeaderboardUncached(
  programId?: string | null
): Promise<LeaderboardResult> {
  const admin = createAdminClient();
  const targetProgramId = programId?.trim() || "";

  // Fast path: single-query Postgres RPC aggregation
  const { data: rpcRows, error: rpcErr } = await admin.rpc("get_unified_leaderboard", {
    p_program_id: targetProgramId || null,
  });

  if (!rpcErr && Array.isArray(rpcRows)) {
    const ranked: CandidatePointSummary[] = (rpcRows as RpcLeaderboardRow[]).map((row, idx) => {
      const taskPoints = Number(row.task_points ?? 0);
      const questionPoints = Number(row.question_points ?? 0);
      const solvedQuestions = Number(row.solved_questions ?? 0);
      const completedCount = Number(row.completed_count ?? 0);
      const assignedCount = Number(row.assigned_count ?? 0);
      const totalPenalty = Number(row.total_penalty ?? 0);
      const totalPoints = Number(row.total_points ?? taskPoints + questionPoints);
      const rankTitle = deriveRankTitle(totalPoints, completedCount + solvedQuestions);
      return {
        rank: idx + 1,
        candidateId: row.candidate_id,
        fullName: row.full_name || row.email || "Candidate",
        email: row.email || "",
        programId: row.program_id ?? null,
        programName: row.program_name || (row.program_id ? "—" : "Unassigned"),
        rankTitle,
        taskPoints,
        questionPoints,
        solvedQuestions,
        completedCount,
        assignedCount,
        totalPenalty,
        totalPoints,
      };
    });

    const pointsByUserId = new Map<string, CandidatePointSummary>();
    for (const item of ranked) {
      pointsByUserId.set(item.candidateId, item);
    }
    return { ranked, pointsByUserId };
  }

  // Fallback path if RPC is not yet deployed

  let profilesQuery = admin
    .from("profiles")
    .select("id, full_name, email, role, status, program_id, rank_title")
    .eq("role", "candidate")
    .eq("status", "approved");

  let assignmentsQuery = admin
    .from("task_assignments")
    .select("candidate_id, status, awarded_points, penalty_points")
    .neq("status", "cancelled");

  if (targetProgramId) {
    profilesQuery = profilesQuery.eq("program_id", targetProgramId);
    assignmentsQuery = assignmentsQuery.eq("program_id", targetProgramId);
  }

  const [
    { data: profiles },
    { data: assignments },
    { data: programs },
    { data: solutions },
    { data: questions },
  ] = await Promise.all([
    profilesQuery,
    assignmentsQuery,
    admin.from("programs").select("id, name"),
    admin
      .from("question_solutions")
      .select("candidate_id, question_id, solved, awarded_points")
      .eq("solved", true),
    admin.from("questions").select("id, difficulty, program_id"),
  ]);

  const programMap = new Map(
    ((programs ?? []) as Array<{ id: string; name: string }>).map((p) => [p.id, p.name])
  );
  const questionMetaMap = new Map(
    ((questions ?? []) as Array<{ id: string; difficulty?: string | null; program_id?: string | null }>).map(
      (q) => [q.id, q]
    )
  );

  const stats = new Map<
    string,
    {
      taskPoints: number;
      questionPoints: number;
      solvedQuestions: number;
      completedCount: number;
      assignedCount: number;
      totalPenalty: number;
    }
  >();

  const profileRows = (profiles ?? []) as Array<{
    id: string;
    full_name: string | null;
    email: string | null;
    program_id: string | null;
    rank_title: string | null;
  }>;

  for (const p of profileRows) {
    stats.set(p.id, {
      taskPoints: 0,
      questionPoints: 0,
      solvedQuestions: 0,
      completedCount: 0,
      assignedCount: 0,
      totalPenalty: 0,
    });
  }

  for (const row of (assignments ?? []) as Array<{
    candidate_id: string;
    status: string;
    awarded_points: number | null;
    penalty_points: number | null;
  }>) {
    const entry = stats.get(row.candidate_id);
    if (!entry) continue;
    entry.assignedCount += 1;
    if (row.status === "completed") {
      entry.completedCount += 1;
      entry.taskPoints += Number(row.awarded_points ?? 0);
      entry.totalPenalty += Number(row.penalty_points ?? 0);
    }
  }

  for (const sol of (solutions ?? []) as Array<{
    candidate_id: string;
    question_id: string;
    solved: boolean;
    awarded_points?: number | null;
  }>) {
    const entry = stats.get(sol.candidate_id);
    if (!entry || !sol.solved) continue;
    const qMeta = questionMetaMap.get(sol.question_id);
    if (targetProgramId && qMeta?.program_id && qMeta.program_id !== targetProgramId) {
      continue;
    }
    const fallbackPts = getQuestionDifficultyPoints(qMeta?.difficulty ?? "medium");
    const pts = Number(sol.awarded_points ?? 0) > 0 ? Number(sol.awarded_points) : fallbackPts;
    entry.solvedQuestions += 1;
    entry.questionPoints += pts;
  }

  const ranked: CandidatePointSummary[] = profileRows
    .map((p) => {
      const s = stats.get(p.id) ?? {
        taskPoints: 0,
        questionPoints: 0,
        solvedQuestions: 0,
        completedCount: 0,
        assignedCount: 0,
        totalPenalty: 0,
      };
      const totalPoints = s.taskPoints + s.questionPoints;
      const rankTitle = deriveRankTitle(totalPoints, s.completedCount + s.solvedQuestions);
      return {
        rank: 0,
        candidateId: p.id,
        fullName: p.full_name || p.email || "Candidate",
        email: p.email || "",
        programId: p.program_id,
        programName: p.program_id ? programMap.get(p.program_id) || "—" : "Unassigned",
        rankTitle,
        taskPoints: s.taskPoints,
        questionPoints: s.questionPoints,
        solvedQuestions: s.solvedQuestions,
        completedCount: s.completedCount,
        assignedCount: s.assignedCount,
        totalPenalty: s.totalPenalty,
        totalPoints,
      };
    })
    .sort((a, b) => {
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      if (b.completedCount + b.solvedQuestions !== a.completedCount + a.solvedQuestions) {
        return b.completedCount + b.solvedQuestions - (a.completedCount + a.solvedQuestions);
      }
      if (a.totalPenalty !== b.totalPenalty) return a.totalPenalty - b.totalPenalty;
      return a.fullName.localeCompare(b.fullName);
    })
    .map((item, idx) => ({
      ...item,
      rank: idx + 1,
    }));

  const pointsByUserId = new Map<string, CandidatePointSummary>();
  for (const item of ranked) {
    pointsByUserId.set(item.candidateId, item);
  }

  return { ranked, pointsByUserId };
}
export async function syncCandidateProfilePoints(candidateId: string): Promise<{
  totalPoints: number;
  rankTitle: string;
} | null> {
  invalidateLeaderboardCache();
  const admin = createAdminClient();
  const [{ data: assignments }, { data: solutions }, { data: questions }] = await Promise.all([
    admin
      .from("task_assignments")
      .select("status, awarded_points")
      .eq("candidate_id", candidateId)
      .eq("status", "completed"),
    admin
      .from("question_solutions")
      .select("question_id, solved, awarded_points")
      .eq("candidate_id", candidateId)
      .eq("solved", true),
    admin.from("questions").select("id, difficulty"),
  ]);

  const qDiffMap = new Map(
    ((questions ?? []) as Array<{ id: string; difficulty?: string | null }>).map((q) => [
      q.id,
      q.difficulty ?? "medium",
    ])
  );

  let taskPoints = 0;
  let completedTasks = 0;
  for (const a of (assignments ?? []) as Array<{ awarded_points?: number | null }>) {
    completedTasks += 1;
    taskPoints += Number(a.awarded_points ?? 0);
  }

  let questionPoints = 0;
  let solvedQuestions = 0;
  for (const s of (solutions ?? []) as Array<{
    question_id: string;
    awarded_points?: number | null;
  }>) {
    solvedQuestions += 1;
    const pts =
      Number(s.awarded_points ?? 0) > 0
        ? Number(s.awarded_points)
        : getQuestionDifficultyPoints(qDiffMap.get(s.question_id));
    questionPoints += pts;
  }

  const totalPoints = taskPoints + questionPoints;
  const rankTitle = deriveRankTitle(totalPoints, completedTasks + solvedQuestions);

  await admin
    .from("profiles")
    .update({
      points: totalPoints,
      rank_title: rankTitle,
      completed_assessments: completedTasks + solvedQuestions,
    })
    .eq("id", candidateId);

  return { totalPoints, rankTitle };
}
