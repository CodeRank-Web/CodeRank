import { NextResponse } from "next/server";
import { isAdminRole, requireApprovedUser } from "@/lib/auth";
import { computeUnifiedLeaderboard } from "@/lib/points";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;

  const isAdmin = isAdminRole(auth.profile.role);
  const { searchParams } = new URL(request.url);
  const requestedProgramId = searchParams.get("programId")?.trim() || "";

  const targetProgramId = isAdmin
    ? requestedProgramId
    : auth.profile.program_id || "";

  try {
    const { ranked, pointsByUserId } = await computeUnifiedLeaderboard(targetProgramId);
    const me = pointsByUserId.get(auth.profile.id) ?? null;
    return NextResponse.json({
      programId: targetProgramId || null,
      mySummary: me,
      leaderboard: ranked,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not load points leaderboard." },
      { status: 500 }
    );
  }
}
