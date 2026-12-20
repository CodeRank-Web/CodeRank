export interface PenaltyCalculation {
  delayMinutes: number;
  penaltyPoints: number;
  awardedPoints: number;
}

/**
 * Calculates late penalty: -1 point for every 15 minutes of delay after due_at.
 * Never drops below 0 points.
 */
export function calculateTaskPoints(
  basePoints: number,
  dueAtIso: string,
  referenceDate: Date = new Date()
): PenaltyCalculation {
  const safeBase = Math.max(0, Math.floor(basePoints));
  const dueMs = new Date(dueAtIso).getTime();
  if (Number.isNaN(dueMs)) {
    return { delayMinutes: 0, penaltyPoints: 0, awardedPoints: safeBase };
  }

  const diffMs = referenceDate.getTime() - dueMs;
  if (diffMs <= 0) {
    return { delayMinutes: 0, penaltyPoints: 0, awardedPoints: safeBase };
  }

  const delayMinutes = Math.floor(diffMs / 60000);
  const penaltyPoints = Math.floor(delayMinutes / 15);
  const awardedPoints = Math.max(0, safeBase - penaltyPoints);

  return { delayMinutes, penaltyPoints, awardedPoints };
}
