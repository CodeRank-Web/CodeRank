import { createAdminClient } from "@/lib/supabase/admin";

function computeRankTitle(avgPct: number, completedCount: number, threshold: number, minCompleted: number): string {
  if (completedCount === 0) return "Beginner";
  if (completedCount < minCompleted) {
    return avgPct >= 50 ? "Junior Developer" : "Beginner";
  }
  if (avgPct >= Math.max(90, threshold + 15)) return "Expert";
  if (avgPct >= Math.max(82, threshold + 7)) return "Advanced";
  if (avgPct >= threshold) return "Intermediate";
  if (avgPct >= 50) return "Junior Developer";
  return "Beginner";
}

export async function recalculateCandidateRank(userId: string) {
  const admin = createAdminClient();

  const [{ data: settings }, { data: subs }, { data: windows }] = await Promise.all([
    admin.from("platform_settings").select("*").eq("id", 1).single(),
    admin
      .from("submissions")
      .select("question_id, assessment_id, final_points, test_score")
      .eq("user_id", userId),
    admin
      .from("candidate_windows")
      .select("id, status")
      .eq("user_id", userId)
      .in("status", ["Submitted", "Expired"]),
  ]);

  // Best final_points and best test_score per (assessment_id, question_id)
  const bestPerQuestion = new Map<string, { points: number; pct: number }>();
  for (const s of subs ?? []) {
    const key = `${s.assessment_id}:${s.question_id}`;
    const prev = bestPerQuestion.get(key);
    const pts = Number(s.final_points ?? 0);
    const pct = Number(s.test_score ?? 0);
    if (!prev || pts > prev.points) {
      bestPerQuestion.set(key, { points: pts, pct });
    }
  }

  let totalPoints = 0;
  let pctSum = 0;
  for (const v of bestPerQuestion.values()) {
    totalPoints += v.points;
    pctSum += v.pct;
  }

  const avgPct = bestPerQuestion.size > 0 ? pctSum / bestPerQuestion.size : 0;
  const completedCount = (windows ?? []).length;
  const threshold = settings?.promotion_threshold ?? 75;
  const minCompleted = settings?.min_completed_assessments ?? 2;

  const { data: currentProfile } = await admin
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .single();

  const rankTitle =
    (currentProfile?.role === "admin" || currentProfile?.role === "superadmin")
      ? "Administrator"
      : computeRankTitle(avgPct, completedCount, threshold, minCompleted);

  await admin
    .from("profiles")
    .update({
      points: Math.round(totalPoints),
      completed_assessments: completedCount,
      rank_title: rankTitle,
      updated_at: new Date().toISOString(),
    })
    .eq("id", userId);
}
