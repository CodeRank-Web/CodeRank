import crypto from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

export interface AIEvalInput {
  questionId: string;
  questionTitle: string;
  questionDescription: string;
  constraints: string;
  sampleCases: Array<{ input: string; expectedOutput: string }>;
  language: string;
  code: string;
  programStdout: string;
  programStderr: string;
  passedTests: number;
  totalTests: number;
  bypassCache?: boolean;
}

export interface AIEvalResult {
  isCorrect: boolean;
  verdict: "Correct" | "Incorrect";
  qualityScore: number;
  adminAnalysis: string;
  provider: string;
  cached: boolean;
  codeHash: string;
}

interface ParsedAIJson {
  is_correct?: boolean;
  quality_score?: number;
  admin_analysis?: string;
}

export function computeCodeHash(questionId: string, language: string, code: string): string {
  return crypto
    .createHash("sha256")
    .update(`${questionId}::${language.toLowerCase()}::${code.trim()}`)
    .digest("hex");
}

function buildEvaluationPrompt(input: AIEvalInput): string {
  const samplesText =
    input.sampleCases.length > 0
      ? input.sampleCases
          .slice(0, 5)
          .map(
            (tc, i) =>
              `Sample #${i + 1}:\nInput:\n${tc.input || "(empty)"}\nExpected Output:\n${
                tc.expectedOutput || "(empty)"
              }`
          )
          .join("\n\n")
      : "No explicit sample test cases provided — judge correctness directly from the problem statement and constraints.";

  const testSummary =
    input.totalTests > 0
      ? `Automated test runner passed ${input.passedTests} out of ${input.totalTests} test cases.`
      : "No automated test cases were configured; rely on thorough static code analysis and the actual program output below.";

  return `You are a strict, accurate competitive-programming judge (like LeetCode) evaluating a candidate's submitted code.

Analyze BOTH the question requirements AND the candidate's code and runtime output carefully:
1. Verify whether the algorithm and logic genuinely solve the problem for general valid inputs (not hardcoded outputs, no missing edge cases, no runtime/compile errors).
2. If automated test cases ran and failed (passed < total), or if there is a runtime/compiler error in stderr, is_correct MUST be false.
3. If no test cases were configured, judge strictly from the problem statement, code logic, and program output.
4. Provide a concise technical code review for the admin (correctness reasoning, edge cases, time/space complexity).

Respond ONLY with valid JSON matching this exact schema (no markdown fences, no extra text):
{
  "is_correct": true or false,
  "quality_score": integer from 0 to 100,
  "admin_analysis": "2-4 sentence technical analysis for the admin"
}

--- PROBLEM ---
Title: ${input.questionTitle}
Description:
${input.questionDescription}

Constraints:
${input.constraints || "None specified"}

Sample Cases:
${samplesText}

--- CANDIDATE SUBMISSION ---
Language: ${input.language}
Code:
${input.code}

--- EXECUTION RESULT ---
${testSummary}
Actual stdout:
${input.programStdout || "(empty)"}

Actual stderr:
${input.programStderr || "(none)"}
`;
}

function extractJsonObject(rawText: string): ParsedAIJson | null {
  const cleaned = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned) as ParsedAIJson;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as ParsedAIJson;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function callGemini(prompt: string): Promise<{ parsed: ParsedAIJson; provider: string } | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_AI_API_KEY?.trim();
  if (!apiKey) return null;

  const models = Array.from(
    new Set([
      process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash",
      "gemini-2.0-flash",
    ])
  );

  for (const model of models) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: "application/json",
            },
          }),
          signal: controller.signal,
        }
      );

      if (!res.ok) continue;
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
      const parsed = extractJsonObject(text);
      if (parsed && typeof parsed.is_correct === "boolean") {
        return { parsed, provider: `gemini (${model})` };
      }
    } catch {
      // Try next model or fallback provider
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function callGroq(prompt: string): Promise<{ parsed: ParsedAIJson; provider: string } | null> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) return null;

  const model = process.env.GROQ_MODEL?.trim() || "llama-3.3-70b-versatile";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: "You are a strict coding judge. Respond only with valid JSON.",
          },
          { role: "user", content: prompt },
        ],
      }),
      signal: controller.signal,
    });

    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content || "";
    const parsed = extractJsonObject(text);
    if (parsed && typeof parsed.is_correct === "boolean") {
      return { parsed, provider: `groq (${model})` };
    }
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
  return null;
}

function isFreeOpenRouterModel(model: string): boolean {
  const m = model.trim().toLowerCase();
  return m === "openrouter/free" || m.endsWith(":free");
}

async function callOpenRouter(
  prompt: string
): Promise<{ parsed: ParsedAIJson; provider: string } | null> {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) return null;

  // Hard $0 guardrail: ONLY allow "openrouter/free" or ":free" model IDs so paid credits are never spent
  const envModel = process.env.OPENROUTER_MODEL?.trim() || "";
  const candidateModels = Array.from(
    new Set(
      [
        envModel && isFreeOpenRouterModel(envModel) ? envModel : "",
        "z-ai/glm-5.3:free",
        "nvidia/nemotron-3-ultra-550b-a55b:free",
        "google/gemma-4-31b-it:free",
        "openrouter/free",
      ].filter((m) => Boolean(m) && isFreeOpenRouterModel(m))
    )
  );

  for (const model of candidateModels) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18000);
    try {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
          "HTTP-Referer": "https://code-rank-nine.vercel.app",
          "X-Title": "CodeRank AI Judge",
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          // Server-side hard price ceiling: reject rather than ever spending credits
          provider: {
            max_price: {
              prompt: 0,
              completion: 0,
            },
          },
          messages: [
            {
              role: "system",
              content: "You are a strict coding judge. Respond only with valid JSON.",
            },
            { role: "user", content: prompt },
          ],
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        // Stop retrying if the key/policy itself is blocked (401/402/403)
        if (res.status === 401 || res.status === 402 || res.status === 403) {
          return null;
        }
        continue;
      }

      const data = (await res.json()) as {
        model?: string;
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content || "";
      const parsed = extractJsonObject(text);
      if (parsed && typeof parsed.is_correct === "boolean") {
        const resolvedModel = data.model || model;
        return { parsed, provider: `openrouter (${resolvedModel})` };
      }
    } catch {
      // Try next free model in fallback list
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

export async function evaluateSubmissionWithAI(input: AIEvalInput): Promise<AIEvalResult> {
  const codeHash = computeCodeHash(input.questionId, input.language, input.code);
  const cacheKey = `${input.questionId}:${input.language.toLowerCase()}:${codeHash}`;
  const admin = createAdminClient();

  // 1. Check Supabase cache first (conserves free-tier quota)
  if (!input.bypassCache) {
    try {
      const { data: cached } = await admin
        .from("ai_evaluation_cache")
        .select("is_correct, verdict, ai_quality_score, ai_analysis, ai_provider")
        .eq("cache_key", cacheKey)
        .maybeSingle();

      if (cached) {
        const isCorrect = Boolean(cached.is_correct);
        return {
          isCorrect,
          verdict: isCorrect ? "Correct" : "Incorrect",
          qualityScore: Number(cached.ai_quality_score ?? (isCorrect ? 85 : 30)),
          adminAnalysis: String(cached.ai_analysis || ""),
          provider: String(cached.ai_provider || "gemini"),
          cached: true,
          codeHash,
        };
      }
    } catch {
      // Cache table may not exist yet; continue cleanly
    }
  }

  // 2. Call free-tier AI chain: Gemini -> Groq -> OpenRouter
  const prompt = buildEvaluationPrompt(input);
  let aiOutcome = await callGemini(prompt);
  if (!aiOutcome) aiOutcome = await callGroq(prompt);
  if (!aiOutcome) aiOutcome = await callOpenRouter(prompt);

  let isCorrect = false;
  let qualityScore = 0;
  let adminAnalysis = "";
  let provider = "fallback-runner";

  if (aiOutcome) {
    provider = aiOutcome.provider;
    const rawCorrect = Boolean(aiOutcome.parsed.is_correct);
    const hasRuntimeErr = Boolean(input.programStderr.trim());
    const failedTests = input.totalTests > 0 && input.passedTests < input.totalTests;

    // Hard safety guard: runtime error or failed test cases cannot be marked Correct
    isCorrect = rawCorrect && !hasRuntimeErr && !failedTests;
    qualityScore = Math.max(
      0,
      Math.min(100, Math.round(Number(aiOutcome.parsed.quality_score ?? (isCorrect ? 85 : 35))))
    );
    adminAnalysis =
      String(aiOutcome.parsed.admin_analysis || "").trim() ||
      (isCorrect
        ? "AI verified the submitted solution matches the problem requirements."
        : "AI detected logical issues or failed requirements in the submitted solution.");

    if (rawCorrect && (hasRuntimeErr || failedTests)) {
      adminAnalysis += ` (Overridden to Incorrect because ${
        hasRuntimeErr ? "execution produced stderr" : `only ${input.passedTests}/${input.totalTests} tests passed`
      }.)`;
    }
  } else {
    // Graceful fallback if no AI API keys are configured in Vercel yet
    const hasRuntimeErr = Boolean(input.programStderr.trim());
    if (input.totalTests > 0) {
      isCorrect = !hasRuntimeErr && input.passedTests === input.totalTests;
      qualityScore = isCorrect ? 80 : Math.round((input.passedTests / input.totalTests) * 50);
      adminAnalysis =
        "AI provider unavailable (add GEMINI_API_KEY, GROQ_API_KEY, or OPENROUTER_API_KEY in Vercel). Verdict determined from automated test cases.";
    } else {
      isCorrect = !hasRuntimeErr && Boolean(input.programStdout.trim());
      qualityScore = isCorrect ? 60 : 20;
      adminAnalysis =
        "AI provider unavailable (add GEMINI_API_KEY, GROQ_API_KEY, or OPENROUTER_API_KEY in Vercel) and no test cases exist. Configure GEMINI_API_KEY for full AI verification.";
    }
  }

  const verdict: "Correct" | "Incorrect" = isCorrect ? "Correct" : "Incorrect";

  // 3. Persist AI response in cache (only when an actual AI provider responded)
  if (aiOutcome) {
    await admin
      .from("ai_evaluation_cache")
      .upsert(
        {
          cache_key: cacheKey,
          question_id: input.questionId,
          language: input.language.toLowerCase(),
          code_hash: codeHash,
          is_correct: isCorrect,
          verdict,
          ai_quality_score: qualityScore,
          ai_analysis: adminAnalysis,
          ai_provider: provider,
        },
        { onConflict: "cache_key" }
      )
      .then(() => {})
      .catch(() => {});
  }

  return {
    isCorrect,
    verdict,
    qualityScore,
    adminAnalysis,
    provider,
    cached: false,
    codeHash,
  };
}
