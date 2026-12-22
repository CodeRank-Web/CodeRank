import { normalizeLanguageId } from "@/lib/languages";

export interface ExecResult {
  stdout: string;
  stderr: string;
  timedOut?: boolean;
  infraError?: boolean;
  engine?: string;
}

export interface SuiteTestInput {
  input: string;
  expectedOutput: string;
  isHidden?: boolean;
}

export interface SuiteTestOutcome {
  passed: boolean;
  isHidden: boolean;
  verdict: string;
  stdout: string;
  stderr: string;
}

export interface SuiteExecResult {
  infraError?: boolean;
  infraMessage?: string;
  compileError: string;
  results: SuiteTestOutcome[];
  engine: string;
}

const API_BASE = (
  process.env.ONLINECOMPILER_API_URL?.trim() || "https://api.onlinecompiler.io"
).replace(/\/+$/, "");

const DEFAULT_TIME_LIMIT_SEC = 5;
const DEFAULT_MEMORY_LIMIT_MB = 256;
const MAX_TESTS_PER_REQUEST = 32; // OnlineCompiler.io Free plan limit

interface CompilerCatalogItem {
  id: string;
  name?: string;
  language?: string;
}

let compilerCache: { fetchedAt: number; items: CompilerCatalogItem[] } | null = null;
const CACHE_TTL_MS = 60 * 60 * 1000;

const STATIC_COMPILER_FALLBACKS: Record<string, string> = {
  python: "python-3.14",
  javascript: "nodejs-22",
  typescript: "typescript-5.8",
  cpp: "g++-15",
  c: "gcc-15",
  java: "openjdk-25",
  csharp: "dotnet-csharp-9",
  go: "go-1.26",
  rust: "rust-1.85",
  php: "php-8.4",
  ruby: "ruby-3.4",
  kotlin: "kotlin-2.1",
  swift: "swift-6.0",
  sql: "sqlite-3",
  bash: "bash-5.2",
  r: "r-4.4",
  lua: "lua-5.4",
  perl: "perl-5.40",
  haskell: "ghc-9.10",
  scala: "scala-3.6",
  dart: "dart-3.7",
  zig: "zig-0.14",
};

const COMPILER_PREFIXES: Record<string, string[]> = {
  python: ["python-3.", "python"],
  javascript: ["nodejs-", "node-", "javascript"],
  typescript: ["typescript-"],
  cpp: ["g++-", "cpp-", "clang++-"],
  c: ["gcc-", "clang-"],
  java: ["openjdk-", "java-"],
  csharp: ["dotnet-csharp-", "csharp-", "mono-"],
  go: ["go-"],
  rust: ["rust-"],
  php: ["php-"],
  ruby: ["ruby-"],
  kotlin: ["kotlin-"],
  swift: ["swift-"],
  sql: ["sqlite-", "duckdb-", "sql-"],
  bash: ["bash-"],
  r: ["r-"],
  lua: ["lua-"],
  perl: ["perl-"],
  haskell: ["ghc-", "haskell-"],
  scala: ["scala-"],
  dart: ["dart-"],
  zig: ["zig-"],
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getApiKey(): string | null {
  const key = process.env.ONLINECOMPILER_API_KEY?.trim();
  return key && key.length > 0 ? key : null;
}

async function getCompilers(): Promise<CompilerCatalogItem[]> {
  if (compilerCache && Date.now() - compilerCache.fetchedAt < CACHE_TTL_MS) {
    return compilerCache.items;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${API_BASE}/api/compilers/`, { signal: controller.signal });
    if (!res.ok) return compilerCache?.items ?? [];
    const raw = (await res.json()) as unknown;
    const list = Array.isArray(raw)
      ? raw
      : raw && typeof raw === "object" && Array.isArray((raw as { compilers?: unknown }).compilers)
      ? ((raw as { compilers: unknown[] }).compilers)
      : [];

    const items: CompilerCatalogItem[] = [];
    for (const entry of list) {
      if (typeof entry === "string") {
        items.push({ id: entry });
      } else if (entry && typeof entry === "object") {
        const obj = entry as Record<string, unknown>;
        const id = String(obj.id ?? obj.compiler ?? obj.slug ?? "").trim();
        if (id) {
          items.push({
            id,
            name: typeof obj.name === "string" ? obj.name : undefined,
            language: typeof obj.language === "string" ? obj.language : undefined,
          });
        }
      }
    }

    if (items.length > 0) {
      compilerCache = { fetchedAt: Date.now(), items };
      return items;
    }
  } catch {
    // Ignore transient catalog fetch errors
  } finally {
    clearTimeout(timer);
  }
  return compilerCache?.items ?? [];
}

async function resolveCompilerId(rawLanguage: string): Promise<string> {
  const norm = normalizeLanguageId(rawLanguage);
  const catalog = await getCompilers();

  if (catalog.length > 0) {
    const prefixes = COMPILER_PREFIXES[norm] ?? [`${norm}-`, norm];
    for (const pref of prefixes) {
      const p = pref.toLowerCase();
      const match = catalog.find((c) => c.id.toLowerCase().startsWith(p));
      if (match) return match.id;
    }
    const byLang = catalog.find(
      (c) =>
        c.language?.toLowerCase() === norm ||
        c.name?.toLowerCase().startsWith(norm) ||
        c.id.toLowerCase().includes(norm)
    );
    if (byLang) return byLang.id;
  }

  return STATIC_COMPILER_FALLBACKS[norm] ?? norm;
}

async function postOnlineCompiler(
  path: string,
  payload: Record<string, unknown>,
  timeoutMs: number
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> | null }> {
  const apiKey = getApiKey();
  if (!apiKey) {
    return {
      ok: false,
      status: 503,
      data: { error: "ONLINECOMPILER_API_KEY is not configured on the server." },
    };
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${API_BASE}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: apiKey,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (res.ok) {
        return { ok: true, status: res.status, data };
      }
      // Retry once on transient 429 (concurrency slot busy) or 5xx
      if ((res.status === 429 || res.status >= 500) && attempt === 0) {
        await sleep(900);
        continue;
      }
      return { ok: false, status: res.status, data };
    } catch {
      if (attempt === 0) {
        await sleep(600);
        continue;
      }
      return { ok: false, status: 503, data: null };
    } finally {
      clearTimeout(timer);
    }
  }

  return { ok: false, status: 503, data: null };
}

/**
 * Executes a single run via OnlineCompiler.io /api/run-code-sync/
 * with explicit CPU time and memory limits.
 */
export async function executeCode(
  language: string,
  code: string,
  stdin: string,
  opts?: { timeLimitSec?: number; memoryLimitMb?: number }
): Promise<ExecResult> {
  const compiler = await resolveCompilerId(language);
  const res = await postOnlineCompiler(
    "/api/run-code-sync/",
    {
      compiler,
      code,
      input: stdin,
      time_limit: opts?.timeLimitSec ?? DEFAULT_TIME_LIMIT_SEC,
      memory_limit: opts?.memoryLimitMb ?? DEFAULT_MEMORY_LIMIT_MB,
    },
    20_000
  );

  if (!res.ok || !res.data) {
    const msg =
      res.status === 429
        ? "Execution sandbox is busy right now (concurrency limit). Please retry in a moment."
        : String(res.data?.error || res.data?.detail || "Execution sandbox unavailable.");
    return {
      stdout: "",
      stderr: msg,
      infraError: true,
      engine: `onlinecompiler (${compiler})`,
    };
  }

  const stdout = String(res.data.output ?? res.data.stdout ?? "").trim();
  const stderr = String(res.data.error ?? res.data.stderr ?? "").trim();
  const statusStr = String(res.data.status ?? "").toLowerCase();
  const timedOut =
    statusStr.includes("time") ||
    stderr.toLowerCase().includes("time limit") ||
    res.data.signal === 9;

  return {
    stdout,
    stderr: timedOut && !stderr ? "Time Limit Exceeded" : stderr,
    timedOut,
    engine: `onlinecompiler (${compiler})`,
  };
}

/**
 * Judges code against multiple visible + hidden test cases via OnlineCompiler.io /api/run-tests/.
 * Compiles once per batch and enforces hidden-test isolation (no output/stderr returned for hidden cases).
 */
export async function executeTestSuite(
  language: string,
  code: string,
  tests: SuiteTestInput[],
  opts?: { timeLimitSec?: number; memoryLimitMb?: number }
): Promise<SuiteExecResult> {
  const compiler = await resolveCompilerId(language);
  const allOutcomes: SuiteTestOutcome[] = [];
  let sharedCompileError = "";

  for (let start = 0; start < tests.length; start += MAX_TESTS_PER_REQUEST) {
    const chunk = tests.slice(start, start + MAX_TESTS_PER_REQUEST);
    const res = await postOnlineCompiler(
      "/api/run-tests/",
      {
        compiler,
        code,
        time_limit: opts?.timeLimitSec ?? DEFAULT_TIME_LIMIT_SEC,
        memory_limit: opts?.memoryLimitMb ?? DEFAULT_MEMORY_LIMIT_MB,
        tests: chunk.map((tc) => ({
          input: tc.input,
          expected_output: tc.expectedOutput,
          hidden: Boolean(tc.isHidden),
        })),
      },
      35_000
    );

    if (!res.ok || !res.data) {
      return {
        infraError: true,
        infraMessage:
          res.status === 429
            ? "Execution sandbox is busy right now. Your submission was not marked wrong — please click Submit again."
            : "Execution sandbox was temporarily unavailable. Please click Submit again.",
        compileError: "",
        results: [],
        engine: `onlinecompiler (${compiler})`,
      };
    }

    const compileErr = String(res.data.compile_error ?? "").trim();
    if (compileErr && !sharedCompileError) {
      sharedCompileError = compileErr;
    }

    const rawResults = Array.isArray(res.data.results)
      ? (res.data.results as Array<Record<string, unknown>>)
      : Array.isArray(res.data.tests)
      ? (res.data.tests as Array<Record<string, unknown>>)
      : [];

    for (let i = 0; i < chunk.length; i += 1) {
      const tc = chunk[i];
      const item = rawResults[i] ?? {};
      const verdictRaw = String(item.verdict ?? item.status ?? "").trim();
      const verdictLower = verdictRaw.toLowerCase();
      const passed =
        item.passed === true ||
        verdictLower === "passed" ||
        verdictLower === "accepted" ||
        verdictLower === "ok";

      const isHidden = Boolean(tc.isHidden);
      allOutcomes.push({
        passed,
        isHidden,
        verdict: verdictRaw || (passed ? "Passed" : "Failed"),
        // Never expose stdout or stderr for hidden test cases
        stdout: isHidden ? "" : String(item.output ?? item.stdout ?? "").trim(),
        stderr: isHidden ? "" : String(item.error ?? item.stderr ?? "").trim(),
      });
    }
  }

  return {
    compileError: sharedCompileError,
    results: allOutcomes,
    engine: `onlinecompiler (${compiler})`,
  };
}
