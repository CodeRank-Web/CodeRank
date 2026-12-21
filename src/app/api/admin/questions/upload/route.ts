import { NextResponse } from "next/server";
import { isAdminRole, requireApprovedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

interface ParsedTestCase {
  input: string;
  expected_output: string;
  is_hidden: boolean;
}

interface ParsedQuestionInput {
  title: string;
  difficulty: "Easy" | "Medium" | "Hard";
  statement: string;
  allowed_languages: string[];
  points: number;
  sample_input: string;
  sample_output: string;
  test_cases: ParsedTestCase[];
}

function normalizeDifficulty(raw: unknown): "Easy" | "Medium" | "Hard" {
  const norm = String(raw ?? "Medium").trim().toLowerCase();
  if (norm === "easy") return "Easy";
  if (norm === "hard") return "Hard";
  return "Medium";
}

function getPointsForDifficulty(
  difficulty: "Easy" | "Medium" | "Hard",
  explicitPoints?: unknown
): number {
  const n = Number(explicitPoints);
  if (Number.isFinite(n) && n >= 1) return Math.round(n);
  if (difficulty === "Easy") return 5;
  if (difficulty === "Hard") return 15;
  return 10;
}

function parseAllowedLanguages(raw: unknown): string[] {
  const canonical: Record<string, string> = {
    "*": "All",
    all: "All",
    any: "All",
    c: "C",
    "c++": "C++",
    cpp: "C++",
    python: "Python",
    py: "Python",
    python3: "Python",
    java: "Java",
    javascript: "JavaScript",
    js: "JavaScript",
  };

  let items: string[] = [];
  if (Array.isArray(raw)) {
    items = raw.map((x) => String(x).trim()).filter(Boolean);
  } else if (typeof raw === "string" && raw.trim()) {
    const trimmed = raw.trim();
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (Array.isArray(parsed)) {
          items = parsed.map((x) => String(x).trim()).filter(Boolean);
        }
      } catch {
        items = trimmed.split(/[;|,]/).map((x) => x.trim()).filter(Boolean);
      }
    } else {
      items = trimmed.split(/[;|,]/).map((x) => x.trim()).filter(Boolean);
    }
  }

  const normalized = Array.from(
    new Set(
      items
        .map((lang) => canonical[lang.toLowerCase()] || lang)
        .filter(Boolean)
    )
  );

  return normalized.length > 0 ? normalized : ["All"];
}

/**
 * Full RFC-4180 CSV parser (handles quoted commas, escaped "" quotes, and multiline fields).
 */
function parseCsvRows(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") i += 1;
      row.push(field);
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  row.push(field);
  if (row.some((cell) => cell.trim() !== "")) {
    rows.push(row);
  }
  return rows;
}

function parseTestCasesField(
  raw: unknown,
  sampleInput: string,
  sampleOutput: string
): ParsedTestCase[] {
  let list: unknown = raw;
  if (typeof raw === "string" && raw.trim()) {
    try {
      list = JSON.parse(raw.trim());
    } catch {
      list = [];
    }
  }

  const normalized: ParsedTestCase[] = [];
  if (Array.isArray(list)) {
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      normalized.push({
        input: String(obj.input ?? obj.stdin ?? ""),
        expected_output: String(
          obj.expected_output ?? obj.expectedOutput ?? obj.output ?? obj.expected ?? ""
        ),
        is_hidden: Boolean(obj.is_hidden ?? obj.isHidden ?? obj.hidden ?? false),
      });
    }
  }

  if (normalized.length === 0 && (sampleInput || sampleOutput)) {
    normalized.push({
      input: sampleInput,
      expected_output: sampleOutput,
      is_hidden: false,
    });
  }

  return normalized;
}

function normalizeQuestionRecord(rec: Record<string, unknown>): ParsedQuestionInput | null {
  const lowerMap: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) {
    lowerMap[k.trim().toLowerCase().replace(/[\s-]+/g, "_")] = v;
  }

  const title = String(
    lowerMap.title ?? lowerMap.name ?? lowerMap.question_title ?? lowerMap.problem ?? ""
  ).trim();
  if (!title) return null;

  const statement = String(
    lowerMap.statement ??
      lowerMap.description ??
      lowerMap.prompt ??
      lowerMap.body ??
      lowerMap.problem_statement ??
      ""
  ).trim();

  const difficulty = normalizeDifficulty(lowerMap.difficulty ?? lowerMap.level);
  const allowed_languages = parseAllowedLanguages(
    lowerMap.allowed_languages ?? lowerMap.languages ?? lowerMap.language
  );
  const points = getPointsForDifficulty(
    difficulty,
    lowerMap.points ?? lowerMap.max_score ?? lowerMap.score
  );

  const sample_input = String(lowerMap.sample_input ?? lowerMap.input ?? "");
  const sample_output = String(
    lowerMap.sample_output ?? lowerMap.expected_output ?? lowerMap.output ?? ""
  );
  const test_cases = parseTestCasesField(
    lowerMap.test_cases ?? lowerMap.tests,
    sample_input,
    sample_output
  );

  return {
    title,
    difficulty,
    statement: statement || title,
    allowed_languages,
    points,
    sample_input,
    sample_output,
    test_cases,
  };
}

function parseQuestionsFromFile(fileName: string, text: string): ParsedQuestionInput[] {
  const lower = fileName.toLowerCase();

  if (lower.endsWith(".json")) {
    const parsed = JSON.parse(text) as unknown;
    const rawList = Array.isArray(parsed)
      ? parsed
      : parsed &&
          typeof parsed === "object" &&
          Array.isArray((parsed as Record<string, unknown>).questions)
      ? ((parsed as Record<string, unknown>).questions as unknown[])
      : parsed && typeof parsed === "object"
      ? [parsed]
      : [];

    return rawList
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map(normalizeQuestionRecord)
      .filter((q): q is ParsedQuestionInput => q !== null);
  }

  if (lower.endsWith(".csv")) {
    const rows = parseCsvRows(text);
    if (rows.length < 2) return [];
    const headers = rows[0].map((h) => h.trim());
    const result: ParsedQuestionInput[] = [];

    for (let r = 1; r < rows.length; r += 1) {
      const cells = rows[r];
      const obj: Record<string, string> = {};
      for (let c = 0; c < headers.length; c += 1) {
        if (headers[c]) {
          obj[headers[c]] = cells[c] ?? "";
        }
      }
      const norm = normalizeQuestionRecord(obj);
      if (norm) result.push(norm);
    }
    return result;
  }

  const cleaned = text.trim();
  if (!cleaned) return [];
  const lines = cleaned.split(/\r?\n/);
  const firstLine = lines[0].replace(/^#+\s*/, "").trim();
  const title = firstLine || fileName.replace(/\.[^.]+$/, "");
  const statement = lines.slice(1).join("\n").trim() || cleaned;

  return [
    {
      title,
      difficulty: "Medium",
      statement,
      allowed_languages: ["All"],
      points: 10,
      sample_input: "",
      sample_output: "",
      test_cases: [],
    },
  ];
}

async function insertRelationalTestCases(
  admin: ReturnType<typeof createAdminClient>,
  questionId: string,
  cases: ParsedTestCase[]
): Promise<number> {
  if (cases.length === 0) return 0;

  // Try detected repo columns first, then fall back across common schema naming conventions
  const colPairs: Array<{ inCol: string; outCol: string }> = [
    { inCol: "stdin", outCol: "expected_stdout" },
    { inCol: "stdin", outCol: "expected_output" },
    { inCol: "stdin", outCol: "expected_stdout" },
    { inCol: "stdin", outCol: "expected" },
    { inCol: "input", outCol: "expected_output" },
    { inCol: "input", outCol: "output" },
    { inCol: "input_data", outCol: "expected_output" },
    { inCol: "input_data", outCol: "output_data" },
  ];

  const seen = new Set<string>();
  const uniquePairs = colPairs.filter((p) => {
    const k = `${p.inCol}::${p.outCol}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  for (const pair of uniquePairs) {
    let rows: Array<Record<string, unknown>> = cases.map((tc, idx) => ({
      question_id: questionId,
      [pair.inCol]: tc.input,
      [pair.outCol]: tc.expected_output,
      is_hidden: tc.is_hidden,
    }));

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const { error } = await admin.from("test_cases").insert(rows);
      if (!error) return rows.length;

      const msg = error.message || "";
      const missingMatch =
        msg.match(/Could not find the ['"]([^'"]+)['"] column/i) ||
        msg.match(/column ['"]([^'"]+)['"] of relation ['"]test_cases['"] does not exist/i);

      if (missingMatch) {
        const badCol = missingMatch[1];
        // Never silently drop input/output columns — switch to next column-name pair instead!
        if (badCol === pair.inCol || badCol === pair.outCol) {
          break;
        }
        rows = rows.map((r) => {
          const copy = { ...r };
          delete copy[badCol];
          return copy;
        });
        continue;
      }

      break;
    }
  }

  return 0;
}

export async function POST(request: Request) {
  const auth = await requireApprovedUser();
  if (auth.error) return auth.error;
  if (!isAdminRole(auth.profile.role)) {
    return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  }

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("multipart/form-data")) {
    return NextResponse.json(
      { error: "Upload a .csv or .json file using multipart/form-data." },
      { status: 400 }
    );
  }

  const formData = await request.formData();
  const maybeFile = formData.get("file");
  let programId = String(formData.get("programId") || formData.get("program_id") || "").trim();

  if (!(maybeFile instanceof File) || maybeFile.size === 0) {
    return NextResponse.json(
      { error: "Please select a non-empty file to upload." },
      { status: 400 }
    );
  }

  if (maybeFile.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: "File exceeds the 10 MB limit." }, { status: 400 });
  }

  const fileName = maybeFile.name.trim();
  const lowerName = fileName.toLowerCase();
  if (
    !lowerName.endsWith(".csv") &&
    !lowerName.endsWith(".json") &&
    !lowerName.endsWith(".txt") &&
    !lowerName.endsWith(".md")
  ) {
    return NextResponse.json(
      { error: "Please upload a .csv, .json, .txt, or .md file containing questions." },
      { status: 400 }
    );
  }

  let parsedQuestions: ParsedQuestionInput[] = [];
  try {
    const text = await maybeFile.text();
    parsedQuestions = parseQuestionsFromFile(fileName, text);
  } catch (err) {
    return NextResponse.json(
      {
        error: `Could not parse ${fileName}: ${
          err instanceof Error ? err.message : "Invalid file format"
        }`,
      },
      { status: 400 }
    );
  }

  if (parsedQuestions.length === 0) {
    return NextResponse.json(
      {
        error:
          "No valid questions found in the uploaded file. Ensure your CSV has a 'title' column and at least one data row.",
      },
      { status: 400 }
    );
  }

  const admin = createAdminClient();

  // Match /api/admin/questions: program_id is required, so fall back to the first program if unset
  if (!programId) {
    const { data: firstProg } = await admin
      .from("programs")
      .select("id")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    programId = firstProg?.id || "";
  }

  if (!programId) {
    return NextResponse.json(
      { error: "Program is required. Create a program first before uploading questions." },
      { status: 400 }
    );
  }

  const inserted: Array<Record<string, unknown>> = [];
  const errors: string[] = [];
  let insertedTestCasesCount = 0;

  for (const q of parsedQuestions) {
    const { data: created, error } = await admin
      .from("questions")
      .insert({
        program_id: programId,
        title: q.title,
        difficulty: q.difficulty,
        statement: q.statement,
        allowed_languages: q.allowed_languages,
        points: q.points,
        sample_input: q.sample_input,
        sample_output: q.sample_output,
        created_by: auth.profile.id,
      })
      .select("*")
      .single();

    if (error || !created) {
      errors.push(`${q.title}: ${error?.message || "Insert failed"}`);
      continue;
    }

    const qRow = created as Record<string, unknown>;
    inserted.push(qRow);

    if (qRow.id && q.test_cases.length > 0) {
      insertedTestCasesCount += await insertRelationalTestCases(
        admin,
        String(qRow.id),
        q.test_cases
      );
    }
  }

  if (inserted.length === 0) {
    return NextResponse.json(
      { error: `Failed to insert questions into database: ${errors.join("; ")}` },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    insertedCount: inserted.length,
    insertedTestCasesCount,
    failedCount: errors.length,
    errors,
    questions: inserted,
    question: inserted[0],
    message: `Uploaded ${inserted.length} question${
      inserted.length === 1 ? "" : "s"
    } (${insertedTestCasesCount} test case${
      insertedTestCasesCount === 1 ? "" : "s"
    }) directly to the database.`,
  });
}
