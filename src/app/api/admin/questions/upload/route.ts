import { NextResponse } from "next/server";
import { isAdminRole, requireApprovedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

interface ParsedQuestionInput {
  title: string;
  description: string;
  difficulty: string;
  language: string;
  points: number;
  constraints: string;
  sample_input: string;
  sample_output: string;
  starter_code: string;
  test_cases: Array<{ input: string; expected_output: string; is_hidden?: boolean }>;
  tags: string[];
}

function getPointsForDifficulty(difficulty: string, explicitPoints?: unknown): number {
  const n = Number(explicitPoints);
  if (Number.isFinite(n) && n > 0) return Math.round(n);
  const norm = difficulty.trim().toLowerCase();
  if (norm === "easy") return 5;
  if (norm === "hard") return 15;
  return 10;
}

function normalizeDifficulty(raw: unknown): "easy" | "medium" | "hard" {
  const norm = String(raw ?? "medium").trim().toLowerCase();
  if (norm === "easy") return "easy";
  if (norm === "hard") return "hard";
  return "medium";
}

function slugify(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  const suffix = Math.random().toString(36).slice(2, 7);
  return `${base || "question"}-${suffix}`;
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
): Array<{ input: string; expected_output: string; is_hidden: boolean }> {
  let list: unknown = raw;
  if (typeof raw === "string" && raw.trim()) {
    try {
      list = JSON.parse(raw.trim());
    } catch {
      list = [];
    }
  }

  const normalized: Array<{ input: string; expected_output: string; is_hidden: boolean }> = [];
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

  const description = String(
    lowerMap.description ??
      lowerMap.prompt ??
      lowerMap.statement ??
      lowerMap.body ??
      lowerMap.problem_statement ??
      ""
  ).trim();

  const difficulty = normalizeDifficulty(lowerMap.difficulty ?? lowerMap.level);
  const language = String(
    lowerMap.language ?? lowerMap.default_language ?? lowerMap.lang ?? "javascript"
  )
    .trim()
    .toLowerCase();

  const points = getPointsForDifficulty(
    difficulty,
    lowerMap.points ?? lowerMap.max_score ?? lowerMap.score
  );

  const constraints = String(lowerMap.constraints ?? "").trim();
  const sampleInput = String(lowerMap.sample_input ?? lowerMap.input ?? "");
  const sampleOutput = String(
    lowerMap.sample_output ?? lowerMap.expected_output ?? lowerMap.output ?? ""
  );
  const starterCode = String(
    lowerMap.starter_code ?? lowerMap.template_code ?? lowerMap.boilerplate ?? ""
  );

  const testCases = parseTestCasesField(
    lowerMap.test_cases ?? lowerMap.tests,
    sampleInput,
    sampleOutput
  );

  let tags: string[] = [];
  const rawTags = lowerMap.tags;
  if (Array.isArray(rawTags)) {
    tags = rawTags.map((t) => String(t).trim()).filter(Boolean);
  } else if (typeof rawTags === "string" && rawTags.trim()) {
    tags = rawTags
      .split(/[;|,]/)
      .map((t) => t.trim())
      .filter(Boolean);
  }

  return {
    title,
    description: description || title,
    difficulty,
    language: language || "javascript",
    points,
    constraints,
    sample_input: sampleInput,
    sample_output: sampleOutput,
    starter_code: starterCode,
    test_cases: testCases,
    tags,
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

  // Fallback for plain text / markdown single question file
  const cleaned = text.trim();
  if (!cleaned) return [];
  const lines = cleaned.split(/\r?\n/);
  const firstLine = lines[0].replace(/^#+\s*/, "").trim();
  const title = firstLine || fileName.replace(/\.[^.]+$/, "");
  const description = lines.slice(1).join("\n").trim() || cleaned;

  return [
    {
      title,
      description,
      difficulty: "medium",
      language: "javascript",
      points: 10,
      constraints: "",
      sample_input: "",
      sample_output: "",
      starter_code: "",
      test_cases: [],
      tags: [],
    },
  ];
}

function buildInsertPayload(
  q: ParsedQuestionInput,
  knownCols: Set<string> | null,
  programId: string | null,
  userId: string
): Record<string, unknown> {
  const has = (col: string) => (knownCols ? knownCols.has(col) : true);
  const payload: Record<string, unknown> = {};

  if (has("title")) payload.title = q.title;
  else if (has("name")) payload.name = q.title;

  if (has("slug")) payload.slug = slugify(q.title);

  if (has("description")) payload.description = q.description;
  if (has("prompt")) payload.prompt = q.description;
  if (has("statement")) payload.statement = q.description;
  if (has("body")) payload.body = q.description;

  if (has("difficulty")) payload.difficulty = q.difficulty;
  if (has("language")) payload.language = q.language;
  if (has("default_language")) payload.default_language = q.language;

  if (has("points")) payload.points = q.points;
  if (has("max_score")) payload.max_score = q.points;
  if (has("score")) payload.score = q.points;

  if (has("constraints")) payload.constraints = q.constraints;
  if (has("sample_input")) payload.sample_input = q.sample_input;
  if (has("sample_output")) payload.sample_output = q.sample_output;
  if (has("starter_code")) payload.starter_code = q.starter_code;
  if (has("test_cases")) payload.test_cases = q.test_cases;
  if (has("tags") && q.tags.length > 0) payload.tags = q.tags;

  if (has("program_id")) payload.program_id = programId;
  if (has("created_by")) payload.created_by = userId;

  // If no live schema was detected (empty table), start with the canonical column set
  if (!knownCols) {
    delete payload.name;
    delete payload.prompt;
    delete payload.statement;
    delete payload.body;
    delete payload.default_language;
    delete payload.max_score;
    delete payload.score;
    delete payload.slug;
    delete payload.tags;
  }

  return payload;
}

async function smartInsertQuestion(
  admin: ReturnType<typeof createAdminClient>,
  q: ParsedQuestionInput,
  knownCols: Set<string> | null,
  programId: string | null,
  userId: string
): Promise<{ row: Record<string, unknown> | null; error: string | null }> {
  const payload = buildInsertPayload(q, knownCols, programId, userId);

  for (let attempt = 0; attempt < 15; attempt += 1) {
    const { data, error } = await admin
      .from("questions")
      .insert(payload)
      .select("*")
      .single();

    if (!error && data) {
      return { row: data as Record<string, unknown>, error: null };
    }

    const msg = error?.message || "Unknown database error";

    // Case 1: PostgREST says a column doesn't exist -> remove that column and retry
    const missingMatch =
      msg.match(/Could not find the ['"]([^'"]+)['"] column/i) ||
      msg.match(/column ['"]([^'"]+)['"] of relation ['"]questions['"] does not exist/i);

    if (missingMatch) {
      const badCol = missingMatch[1];
      if (badCol in payload) {
        delete payload[badCol];
        continue;
      }
    }

    // Case 2: Postgres says a required NOT NULL column is missing -> populate it and retry
    const notNullMatch = msg.match(/null value in column ['"]([^'"]+)['"]/i);
    if (notNullMatch) {
      const reqCol = notNullMatch[1];
      if (reqCol === "slug") payload.slug = slugify(q.title);
      else if (
        reqCol === "prompt" ||
        reqCol === "statement" ||
        reqCol === "body" ||
        reqCol === "description"
      )
        payload[reqCol] = q.description;
      else if (reqCol === "name" || reqCol === "title") payload[reqCol] = q.title;
      else if (reqCol === "difficulty") payload.difficulty = q.difficulty;
      else if (reqCol === "language" || reqCol === "default_language")
        payload[reqCol] = q.language;
      else if (reqCol === "points" || reqCol === "max_score" || reqCol === "score")
        payload[reqCol] = q.points;
      else if (reqCol === "starter_code") payload.starter_code = q.starter_code;
      else if (reqCol === "test_cases") payload.test_cases = q.test_cases;
      else if (reqCol === "created_by") payload.created_by = userId;
      else if (reqCol === "constraints") payload.constraints = q.constraints;
      else if (reqCol === "sample_input") payload.sample_input = q.sample_input;
      else if (reqCol === "sample_output") payload.sample_output = q.sample_output;
      else if (reqCol === "tags") payload.tags = q.tags;
      else return { row: null, error: msg };
      continue;
    }

    // Case 3: Duplicate slug -> regenerate slug and retry
    if (/duplicate key.*slug/i.test(msg)) {
      payload.slug = slugify(q.title);
      continue;
    }

    return { row: null, error: msg };
  }

  return { row: null, error: "Exceeded schema adaptation retries while inserting question." };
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
  const programIdRaw = String(formData.get("programId") || formData.get("program_id") || "").trim();
  const programId = programIdRaw || null;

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

  // Discover live columns from existing row if available
  let knownCols: Set<string> | null = null;
  const { data: sampleRows } = await admin.from("questions").select("*").limit(1);
  if (Array.isArray(sampleRows) && sampleRows.length > 0 && sampleRows[0]) {
    knownCols = new Set(Object.keys(sampleRows[0] as Record<string, unknown>));
  }

  const inserted: Array<Record<string, unknown>> = [];
  const errors: string[] = [];

  for (const q of parsedQuestions) {
    const res = await smartInsertQuestion(admin, q, knownCols, programId, auth.profile.id);
    if (res.row) {
      inserted.push(res.row);
      if (!knownCols) {
        knownCols = new Set(Object.keys(res.row));
      }
    } else if (res.error) {
      errors.push(`${q.title}: ${res.error}`);
    }
  }

  if (inserted.length === 0) {
    return NextResponse.json(
      {
        error: `Failed to insert questions into database: ${errors.join("; ")}`,
      },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    insertedCount: inserted.length,
    failedCount: errors.length,
    errors,
    questions: inserted,
    question: inserted[0],
    message: `Uploaded ${inserted.length} question${
      inserted.length === 1 ? "" : "s"
    } directly to the database.`,
  });
}
