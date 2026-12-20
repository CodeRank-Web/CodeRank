export const COMPILER_MAP: Record<string, string> = {
  C: "gcc-15",
  "C++": "g++-15",
  Python: "python-3.14",
  Java: "openjdk-25",
};

export interface RunResult {
  output: string;
  error: string;
  status: string;
  exit_code: number;
  time_ms: number;
  memory_kb: number;
}

export interface TestCaseInput {
  id: string;
  stdin: string;
  expected_stdout: string;
  weight: number;
  is_hidden: boolean;
}

export interface GradedTestResult {
  id: string;
  is_hidden: boolean;
  passed: boolean;
  verdict: "Passed" | "Wrong Answer" | "Runtime Error" | "Time Limit Exceeded";
  time_ms: number;
  // Only populated for non-hidden test cases
  stdin?: string;
  expected_stdout?: string;
  actual_stdout?: string;
  stderr?: string;
}

export function normalizeOutput(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
}

export async function runCodeSync(params: {
  language: string;
  code: string;
  input?: string;
}): Promise<RunResult> {
  const compiler = COMPILER_MAP[params.language];
  if (!compiler) {
    throw new Error(`Unsupported language: ${params.language}`);
  }

  const apiKey = process.env.ONLINECOMPILER_API_KEY;
  if (!apiKey) {
    throw new Error("ONLINECOMPILER_API_KEY is not configured on the server.");
  }

  const res = await fetch("https://api.onlinecompiler.io/api/run-code-sync/", {
    method: "POST",
    headers: {
      Authorization: apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      compiler,
      code: params.code,
      input: params.input ?? "",
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Code execution service returned ${res.status}: ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    output?: string;
    error?: string;
    status?: string;
    exit_code?: number;
    time?: string | number;
    memory?: string | number;
  };

  const timeSec = Number(data.time ?? 0);
  return {
    output: data.output ?? "",
    error: data.error ?? "",
    status: data.status ?? "unknown",
    exit_code: typeof data.exit_code === "number" ? data.exit_code : 0,
    time_ms: Number.isFinite(timeSec) ? Math.round(timeSec * 1000) : 0,
    memory_kb: Number(data.memory ?? 0) || 0,
  };
}

export async function gradeSubmission(params: {
  language: string;
  code: string;
  testCases: TestCaseInput[];
}) {
  const results: GradedTestResult[] = [];
  let totalWeight = 0;
  let earnedWeight = 0;
  let passedCount = 0;
  let totalTimeMs = 0;
  let hasCompileOrRuntimeError = false;
  let hasTimeout = false;

  // Run sequentially to respect OnlineCompiler free-tier concurrency (4 concurrent runs)
  for (const tc of params.testCases) {
    totalWeight += tc.weight;
    const run = await runCodeSync({
      language: params.language,
      code: params.code,
      input: tc.stdin,
    });

    totalTimeMs += run.time_ms;
    const actual = normalizeOutput(run.output);
    const expected = normalizeOutput(tc.expected_stdout);

    let verdict: GradedTestResult["verdict"] = "Wrong Answer";
    let passed = false;

    if (run.exit_code === 124) {
      verdict = "Time Limit Exceeded";
      hasTimeout = true;
    } else if (run.exit_code !== 0 || (run.error && actual === "")) {
      verdict = "Runtime Error";
      hasCompileOrRuntimeError = true;
    } else if (actual === expected) {
      verdict = "Passed";
      passed = true;
      passedCount += 1;
      earnedWeight += tc.weight;
    }

    const entry: GradedTestResult = {
      id: tc.id,
      is_hidden: tc.is_hidden,
      passed,
      verdict,
      time_ms: run.time_ms,
    };

    if (!tc.is_hidden) {
      entry.stdin = tc.stdin;
      entry.expected_stdout = tc.expected_stdout;
      entry.actual_stdout = run.output;
      entry.stderr = run.error;
    }

    results.push(entry);
  }

  const testScore = totalWeight > 0 ? Math.round((earnedWeight / totalWeight) * 10000) / 100 : 0;

  let overallVerdict = "Wrong Answer";
  if (params.testCases.length === 0) {
    overallVerdict = "No Test Cases";
  } else if (passedCount === params.testCases.length) {
    overallVerdict = "Accepted";
  } else if (hasTimeout) {
    overallVerdict = "Time Limit Exceeded";
  } else if (hasCompileOrRuntimeError && passedCount === 0) {
    overallVerdict = "Compile / Runtime Error";
  } else if (passedCount > 0) {
    overallVerdict = "Partial";
  }

  return {
    results,
    passedCount,
    totalCount: params.testCases.length,
    testScore,
    overallVerdict,
    executionMs: totalTimeMs,
  };
}
