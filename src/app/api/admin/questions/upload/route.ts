import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

function parseCsvLine(line: string): string[] {
  const cols: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cols.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const formData = await request.formData();
  const file = formData.get("file");
  const rawProgramId = formData.get("program_id");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file uploaded." }, { status: 400 });
  }
  if (file.size > 20 * 1024 * 1024) {
    return NextResponse.json({ error: "File exceeds 20 MB limit." }, { status: 400 });
  }

  const admin = createAdminClient();
  let programId = typeof rawProgramId === "string" && rawProgramId.trim() ? rawProgramId.trim() : "";
  if (!programId) {
    const { data: firstProg } = await admin
      .from("programs")
      .select("id")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    programId = firstProg?.id ?? "";
  }

  const safeName = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
  const buffer = Buffer.from(await file.arrayBuffer());

  const { error: uploadError } = await admin.storage
    .from("question-files")
    .upload(safeName, buffer, {
      contentType: file.type || "application/octet-stream",
      upsert: false,
    });

  if (uploadError) {
    return NextResponse.json(
      { error: `Storage upload failed: ${uploadError.message}` },
      { status: 500 }
    );
  }

  // If CSV, also bulk-import rows into the active program's isolated Question Bank
  let importedCount = 0;
  if (file.name.toLowerCase().endsWith(".csv") && programId) {
    const text = buffer.toString("utf-8");
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length > 1) {
      const header = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
      const idx = (name: string) => header.indexOf(name);
      const tIdx = idx("title");
      const sIdx = idx("statement");

      if (tIdx !== -1 && sIdx !== -1) {
        const dIdx = idx("difficulty");
        const pIdx = idx("points");
        const inIdx = idx("sample_input");
        const outIdx = idx("sample_output");

        for (let i = 1; i < lines.length; i++) {
          const cols = parseCsvLine(lines[i]);
          const title = cols[tIdx];
          const statement = cols[sIdx];
          if (!title || !statement) continue;

          const diffRaw = dIdx !== -1 ? cols[dIdx] : "Medium";
          const difficulty = ["Easy", "Medium", "Hard"].includes(diffRaw) ? diffRaw : "Medium";
          const points = pIdx !== -1 ? Math.max(1, Number(cols[pIdx]) || 10) : 10;
          const sampleInput = inIdx !== -1 ? cols[inIdx] ?? "" : "";
          const sampleOutput = outIdx !== -1 ? cols[outIdx] ?? "" : "";

          const { data: q } = await admin
            .from("questions")
            .insert({
              program_id: programId,
              title,
              difficulty,
              statement,
              points,
              sample_input: sampleInput,
              sample_output: sampleOutput,
              attachment_url: safeName,
              created_by: auth.profile.id,
            })
            .select("id")
            .single();

          if (q && sampleOutput) {
            await admin.from("test_cases").insert({
              question_id: q.id,
              stdin: sampleInput,
              expected_stdout: sampleOutput,
              weight: 1,
              is_hidden: false,
            });
          }
          importedCount++;
        }
      }
    }
  }

  return NextResponse.json({
    ok: true,
    storagePath: safeName,
    importedCount,
  });
}
