export interface AiReviewResult {
  score: number;
  feedback: string;
}

export async function reviewCodeWithGemini(params: {
  questionTitle: string;
  statement: string;
  language: string;
  sourceCode: string;
  passedTests: number;
  totalTests: number;
}): Promise<AiReviewResult | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const prompt = [
    "You are a concise technical code reviewer for a coding assessment platform.",
    "Evaluate the candidate's solution for algorithmic time/space complexity, edge-case safety, and readability.",
    'Respond ONLY with valid JSON: {"score": <integer 0-100>, "feedback": "<max 2 short sentences>"}.',
    "",
    `Problem: ${params.questionTitle}`,
    `Language: ${params.language}`,
    `Test Cases Passed: ${params.passedTests}/${params.totalTests}`,
    "Code:",
    params.sourceCode.slice(0, 6000),
  ].join("\n");

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: "application/json",
          },
        }),
      }
    );

    if (!res.ok) return null;
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!raw) return null;

    const parsed = JSON.parse(raw) as { score?: number; feedback?: string };
    const score = Math.max(0, Math.min(100, Math.round(Number(parsed.score ?? 0))));
    const feedback = String(parsed.feedback ?? "").trim();
    if (!feedback) return null;
    return { score, feedback };
  } catch {
    return null;
  }
}
