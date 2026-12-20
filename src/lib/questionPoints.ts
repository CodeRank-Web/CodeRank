export function getQuestionDifficultyPoints(difficulty: unknown): number {
  const norm = String(difficulty ?? "medium").trim().toLowerCase();
  if (norm === "easy") return 5;
  if (norm === "hard") return 15;
  return 10; // medium or default
}
