import vm from "node:vm";
import { getLanguageSpec, normalizeLanguageId } from "@/lib/languages";

export interface ExecResult {
  stdout: string;
  stderr: string;
  timedOut?: boolean;
  engine?: string;
}

interface Judge0Lang {
  id: number;
  name: string;
}

interface WandboxCompiler {
  name: string;
  language: string;
  version?: string;
}

let judge0Cache: { fetchedAt: number; langs: Judge0Lang[] } | null = null;
let wandboxCache: { fetchedAt: number; compilers: WandboxCompiler[] } | null = null;
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

function runJavaScriptInSandbox(code: string, stdin: string): ExecResult {
  const logs: string[] = [];
  const errors: string[] = [];
  const lines = stdin.replace(/\r\n/g, "\n").split("\n");
  let lineIdx = 0;

  const fsShim = {
    readFileSync: (fd: unknown) => {
      if (fd === 0 || fd === "/dev/stdin") return stdin;
      throw new Error("Filesystem access is disabled in sandbox.");
    },
  };

  const sandbox = {
    console: {
      log: (...args: unknown[]) =>
        logs.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ")),
      error: (...args: unknown[]) =>
        errors.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ")),
    },
    INPUT: stdin,
    readline: () => (lineIdx < lines.length ? lines[lineIdx++] : ""),
    print: (...args: unknown[]) => logs.push(args.map(String).join(" ")),
    require: (mod: string) => {
      if (mod === "fs" || mod === "node:fs") return fsShim;
      throw new Error(`Module '${mod}' is not available in sandbox.`);
    },
  };

  try {
    const context = vm.createContext(sandbox);
    const wrapped = `(function() {\n${code}\n})();`;
    vm.runInContext(wrapped, context, { timeout: 2500 });
    return {
      stdout: logs.join("\n").trim(),
      stderr: errors.join("\n").trim(),
      engine: "node-vm",
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      stdout: logs.join("\n").trim(),
      stderr: msg,
      timedOut: msg.toLowerCase().includes("timed out"),
      engine: "node-vm",
    };
  }
}

async function getJudge0Languages(): Promise<Judge0Lang[]> {
  if (judge0Cache && Date.now() - judge0Cache.fetchedAt < CACHE_TTL_MS) {
    return judge0Cache.langs;
  }

  const baseUrl = (process.env.JUDGE0_API_URL?.trim() || "https://ce.judge0.com").replace(/\/+$/, "");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${baseUrl}/languages`, { signal: controller.signal });
    if (!res.ok) return judge0Cache?.langs ?? [];
    const data = (await res.json()) as Judge0Lang[];
    if (Array.isArray(data) && data.length > 0) {
      judge0Cache = { fetchedAt: Date.now(), langs: data };
      return data;
    }
  } catch {
    // Ignore transient catalog fetch failures
  } finally {
    clearTimeout(timer);
  }
  return judge0Cache?.langs ?? [];
}

async function resolveJudge0LanguageId(rawLanguage: string): Promise<number | null> {
  const langs = await getJudge0Languages();
  if (langs.length === 0) return null;

  const spec = getLanguageSpec(rawLanguage);
  const patterns = spec ? spec.judge0Patterns : [rawLanguage.trim().toLowerCase()];

  for (const pat of patterns) {
    const p = pat.toLowerCase();
    // Pick the highest language id matching the pattern (usually the newest compiler version)
    const matches = langs.filter((l) => l.name.toLowerCase().startsWith(p));
    if (matches.length > 0) {
      matches.sort((a, b) => b.id - a.id);
      return matches[0].id;
    }
  }

  for (const pat of patterns) {
    const p = pat.toLowerCase();
    const matches = langs.filter((l) => l.name.toLowerCase().includes(p));
    if (matches.length > 0) {
      matches.sort((a, b) => b.id - a.id);
      return matches[0].id;
    }
  }

  return null;
}

function decodeBase64(val?: string | null): string {
  if (!val) return "";
  try {
    return Buffer.from(val, "base64").toString("utf8");
  } catch {
    return val;
  }
}

async function runViaJudge0(
  rawLanguage: string,
  code: string,
  stdin: string
): Promise<ExecResult | null> {
  const languageId = await resolveJudge0LanguageId(rawLanguage);
  if (!languageId) return null;

  const baseUrl = (process.env.JUDGE0_API_URL?.trim() || "https://ce.judge0.com").replace(/\/+$/, "");
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.JUDGE0_API_KEY?.trim()) {
    headers["X-Auth-Token"] = process.env.JUDGE0_API_KEY.trim();
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18000);
  try {
    const res = await fetch(`${baseUrl}/submissions?base64_encoded=true&wait=true`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        language_id: languageId,
        source_code: Buffer.from(code, "utf8").toString("base64"),
        stdin: Buffer.from(stdin, "utf8").toString("base64"),
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      return null;
    }

    const data = (await res.json()) as {
      stdout?: string | null;
      stderr?: string | null;
      compile_output?: string | null;
      message?: string | null;
      status?: { id?: number; description?: string };
    };

    const stdout = decodeBase64(data.stdout).trim();
    const compileErr = decodeBase64(data.compile_output).trim();
    const runErr = decodeBase64(data.stderr).trim();
    const msg = decodeBase64(data.message).trim();
    const statusDesc = data.status?.description || "";
    const timedOut = data.status?.id === 5 || statusDesc.toLowerCase().includes("time limit");

    const errParts = [compileErr, runErr, msg];
    if (timedOut && errParts.every((p) => !p)) {
      errParts.push("Time Limit Exceeded");
    }

    return {
      stdout,
      stderr: errParts.filter(Boolean).join("\n").trim(),
      timedOut,
      engine: `judge0 (#${languageId})`,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function getWandboxCompilers(): Promise<WandboxCompiler[]> {
  if (wandboxCache && Date.now() - wandboxCache.fetchedAt < CACHE_TTL_MS) {
    return wandboxCache.compilers;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch("https://wandbox.org/api/list.json", { signal: controller.signal });
    if (!res.ok) return wandboxCache?.compilers ?? [];
    const data = (await res.json()) as WandboxCompiler[];
    if (Array.isArray(data) && data.length > 0) {
      wandboxCache = { fetchedAt: Date.now(), compilers: data };
      return data;
    }
  } catch {
    // Ignore transient catalog fetch failures
  } finally {
    clearTimeout(timer);
  }
  return wandboxCache?.compilers ?? [];
}

async function resolveWandboxCompiler(rawLanguage: string): Promise<string | null> {
  const compilers = await getWandboxCompilers();
  if (compilers.length === 0) return null;

  const spec = getLanguageSpec(rawLanguage);
  const targetLang = (spec?.wandboxLang || rawLanguage).trim().toLowerCase();

  const matches = compilers.filter((c) => c.language.toLowerCase() === targetLang);
  if (matches.length === 0) return null;

  // Prefer stable release over "-head" when available
  const stable = matches.filter((c) => !c.name.toLowerCase().includes("head"));
  const pool = stable.length > 0 ? stable : matches;

  // For Python, prefer cpython-3.*
  if (targetLang === "python") {
    const py3 = pool.find((c) => c.name.startsWith("cpython-3."));
    if (py3) return py3.name;
  }
  // For C++ / C, prefer gcc
  if (targetLang === "c++" || targetLang === "c") {
    const gcc = pool.find((c) => c.name.startsWith("gcc-"));
    if (gcc) return gcc.name;
  }

  return pool[0].name;
}

async function runViaWandbox(
  rawLanguage: string,
  code: string,
  stdin: string
): Promise<ExecResult | null> {
  const compiler = await resolveWandboxCompiler(rawLanguage);
  if (!compiler) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 16000);
  try {
    const res = await fetch("https://wandbox.org/api/compile.json", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        compiler,
        code,
        stdin,
      }),
      signal: controller.signal,
    });

    if (!res.ok) return null;

    const data = (await res.json()) as {
      program_output?: string;
      program_error?: string;
      compiler_error?: string;
    };

    const stderr = [data.compiler_error, data.program_error].filter(Boolean).join("\n").trim();
    return {
      stdout: (data.program_output || "").trim(),
      stderr,
      engine: `wandbox (${compiler})`,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Executes code in any of 40+ programming languages using:
 * 1. Local Node VM sandbox for standard JavaScript (instant)
 * 2. Judge0 CE public API (90+ languages, dynamic catalog)
 * 3. Wandbox public API fallback (35+ languages, dynamic catalog)
 */
export async function executeCode(
  language: string,
  code: string,
  stdin: string
): Promise<ExecResult> {
  const normLang = normalizeLanguageId(language);

  if (normLang === "javascript") {
    const localRes = runJavaScriptInSandbox(code, stdin);
    // If the code tried to use Node-only features unavailable in VM, fall through to Judge0/Wandbox
    if (!localRes.stderr.includes("not available in sandbox")) {
      return localRes;
    }
  }

  // Try Judge0 CE first (supports 90+ languages including Kotlin, Dart, TS, Go, Rust, C#, Swift, etc.)
  const judge0Res = await runViaJudge0(normLang, code, stdin);
  if (judge0Res) return judge0Res;

  // Fallback to Wandbox (covers Zig, Nim, Crystal, Julia, or if Judge0 is momentarily busy)
  const wandboxRes = await runViaWandbox(normLang, code, stdin);
  if (wandboxRes) return wandboxRes;

  return {
    stdout: "",
    stderr: `Could not execute '${language}' right now (both Judge0 CE and Wandbox execution services were unavailable or do not support this runtime).`,
  };
}
