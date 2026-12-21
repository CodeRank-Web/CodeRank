export interface LanguageSpec {
  id: string;
  label: string;
  group: "popular" | "other";
  aliases: string[];
  judge0Patterns: string[];
  wandboxLang?: string;
  template: string;
}

export const SUPPORTED_LANGUAGES: LanguageSpec[] = [
  // --- Popular Languages ---
  {
    id: "javascript",
    label: "JavaScript (Node.js)",
    group: "popular",
    aliases: ["js", "node", "nodejs", "javascript"],
    judge0Patterns: ["javascript (node.js", "javascript"],
    wandboxLang: "JavaScript",
    template:
      "// Read input from INPUT or readline(), print output with console.log()\nconst input = INPUT.trim();\nconsole.log(input);\n",
  },
  {
    id: "typescript",
    label: "TypeScript",
    group: "popular",
    aliases: ["ts", "typescript"],
    judge0Patterns: ["typescript"],
    wandboxLang: "TypeScript",
    template:
      'import * as fs from "fs";\nconst input: string = fs.readFileSync(0, "utf8").trim();\nconsole.log(input);\n',
  },
  {
    id: "python",
    label: "Python 3",
    group: "popular",
    aliases: ["py", "py3", "python", "python3"],
    judge0Patterns: ["python (3.", "python 3", "python"],
    wandboxLang: "Python",
    template: "import sys\ndata = sys.stdin.read().strip()\nprint(data)\n",
  },
  {
    id: "cpp",
    label: "C++ (GCC)",
    group: "popular",
    aliases: ["c++", "cpp", "cxx", "g++"],
    judge0Patterns: ["c++ (gcc", "c++"],
    wandboxLang: "C++",
    template:
      "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    // Write your solution here\n    return 0;\n}\n",
  },
  {
    id: "c",
    label: "C (GCC)",
    group: "popular",
    aliases: ["c", "gcc"],
    judge0Patterns: ["c (gcc", "c (clang"],
    wandboxLang: "C",
    template:
      "#include <stdio.h>\n\nint main(void) {\n    // Write your solution here\n    return 0;\n}\n",
  },
  {
    id: "java",
    label: "Java (OpenJDK)",
    group: "popular",
    aliases: ["java"],
    judge0Patterns: ["java (jdk", "java (openjdk", "java"],
    wandboxLang: "Java",
    template:
      "import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        // Write your solution here\n    }\n}\n",
  },
  {
    id: "csharp",
    label: "C# (.NET / Mono)",
    group: "popular",
    aliases: ["c#", "cs", "csharp", "dotnet"],
    judge0Patterns: ["c# (", "c#"],
    wandboxLang: "C#",
    template:
      "using System;\n\npublic class Program {\n    public static void Main() {\n        string input = Console.In.ReadToEnd().Trim();\n        Console.WriteLine(input);\n    }\n}\n",
  },
  {
    id: "go",
    label: "Go",
    group: "popular",
    aliases: ["go", "golang"],
    judge0Patterns: ["go ("],
    wandboxLang: "Go",
    template:
      'package main\n\nimport (\n\t"fmt"\n\t"io"\n\t"os"\n\t"strings"\n)\n\nfunc main() {\n\tb, _ := io.ReadAll(os.Stdin)\n\tfmt.Println(strings.TrimSpace(string(b)))\n}\n',
  },
  {
    id: "rust",
    label: "Rust",
    group: "popular",
    aliases: ["rs", "rust"],
    judge0Patterns: ["rust ("],
    wandboxLang: "Rust",
    template:
      "use std::io::{self, Read};\n\nfn main() {\n    let mut input = String::new();\n    io::stdin().read_to_string(&mut input).unwrap();\n    println!(\"{}\", input.trim());\n}\n",
  },
  {
    id: "kotlin",
    label: "Kotlin",
    group: "popular",
    aliases: ["kt", "kotlin"],
    judge0Patterns: ["kotlin ("],
    template:
      "fun main() {\n    val input = generateSequence(::readLine).joinToString(\"\\n\").trim()\n    println(input)\n}\n",
  },
  {
    id: "swift",
    label: "Swift",
    group: "popular",
    aliases: ["swift"],
    judge0Patterns: ["swift ("],
    wandboxLang: "Swift",
    template:
      "import Foundation\nlet data = FileHandle.standardInput.readDataToEndOfFile()\nif let input = String(data: data, encoding: .utf8) {\n    print(input.trimmingCharacters(in: .whitespacesAndNewlines))\n}\n",
  },
  {
    id: "dart",
    label: "Dart",
    group: "popular",
    aliases: ["dart"],
    judge0Patterns: ["dart ("],
    template:
      "import 'dart:io';\n\nvoid main() {\n  final input = stdin.readLineSync() ?? '';\n  print(input.trim());\n}\n",
  },
  {
    id: "php",
    label: "PHP",
    group: "popular",
    aliases: ["php"],
    judge0Patterns: ["php ("],
    wandboxLang: "PHP",
    template:
      "<?php\n$input = trim(stream_get_contents(STDIN));\necho $input . \"\\n\";\n",
  },
  {
    id: "ruby",
    label: "Ruby",
    group: "popular",
    aliases: ["rb", "ruby"],
    judge0Patterns: ["ruby ("],
    wandboxLang: "Ruby",
    template: "input = STDIN.read.strip\nputs input\n",
  },
  {
    id: "scala",
    label: "Scala",
    group: "popular",
    aliases: ["scala"],
    judge0Patterns: ["scala ("],
    wandboxLang: "Scala",
    template:
      "object Main extends App {\n  val input = scala.io.Source.stdin.mkString.trim\n  println(input)\n}\n",
  },

  // --- Additional Languages ---
  {
    id: "r",
    label: "R",
    group: "other",
    aliases: ["r", "rlang"],
    judge0Patterns: ["r ("],
    wandboxLang: "R",
    template:
      'input <- paste(readLines("stdin", warn = FALSE), collapse = "\\n")\ncat(trimws(input), "\\n")\n',
  },
  {
    id: "perl",
    label: "Perl",
    group: "other",
    aliases: ["pl", "perl"],
    judge0Patterns: ["perl ("],
    wandboxLang: "Perl",
    template:
      "use strict;\nuse warnings;\nlocal $/;\nmy $input = <STDIN> // '';\n$input =~ s/^\\s+|\\s+$//g;\nprint \"$input\\n\";\n",
  },
  {
    id: "lua",
    label: "Lua",
    group: "other",
    aliases: ["lua"],
    judge0Patterns: ["lua ("],
    wandboxLang: "Lua",
    template: 'local input = io.read("*a") or ""\nprint((input:gsub("^%s*(.-)%s*$", "%1")))\n',
  },
  {
    id: "bash",
    label: "Bash (Shell)",
    group: "other",
    aliases: ["sh", "bash", "shell"],
    judge0Patterns: ["bash ("],
    wandboxLang: "Bash script",
    template: '#!/usr/bin/env bash\nread -r line\necho "$line"\n',
  },
  {
    id: "sql",
    label: "SQL (SQLite)",
    group: "other",
    aliases: ["sql", "sqlite", "sqlite3"],
    judge0Patterns: ["sql (sqlite"],
    wandboxLang: "SQL",
    template: "-- Write your SQLite query here\nSELECT 1;\n",
  },
  {
    id: "haskell",
    label: "Haskell (GHC)",
    group: "other",
    aliases: ["hs", "haskell"],
    judge0Patterns: ["haskell ("],
    wandboxLang: "Haskell",
    template: "main :: IO ()\nmain = do\n  input <- getContents\n  putStrLn input\n",
  },
  {
    id: "elixir",
    label: "Elixir",
    group: "other",
    aliases: ["ex", "exs", "elixir"],
    judge0Patterns: ["elixir ("],
    wandboxLang: "Elixir",
    template: "input = IO.read(:stdio, :eof) |> String.trim()\nIO.puts(input)\n",
  },
  {
    id: "erlang",
    label: "Erlang",
    group: "other",
    aliases: ["erl", "erlang"],
    judge0Patterns: ["erlang ("],
    wandboxLang: "Erlang",
    template:
      'main(_) ->\n    io:format("Hello\\n").\n',
  },
  {
    id: "clojure",
    label: "Clojure",
    group: "other",
    aliases: ["clj", "clojure"],
    judge0Patterns: ["clojure ("],
    template: "(println (clojure.string/trim (slurp *in*)))\n",
  },
  {
    id: "ocaml",
    label: "OCaml",
    group: "other",
    aliases: ["ml", "ocaml"],
    judge0Patterns: ["ocaml ("],
    wandboxLang: "OCaml",
    template:
      'let () =\n  try\n    let line = read_line () in\n    print_endline line\n  with End_of_file -> ()\n',
  },
  {
    id: "fsharp",
    label: "F#",
    group: "other",
    aliases: ["fs", "f#", "fsharp"],
    judge0Patterns: ["f# ("],
    template:
      "open System\nlet input = Console.In.ReadToEnd().Trim()\nprintfn \"%s\" input\n",
  },
  {
    id: "groovy",
    label: "Groovy",
    group: "other",
    aliases: ["groovy"],
    judge0Patterns: ["groovy ("],
    wandboxLang: "Groovy",
    template: "def input = System.in.text.trim()\nprintln input\n",
  },
  {
    id: "zig",
    label: "Zig",
    group: "other",
    aliases: ["zig"],
    judge0Patterns: ["zig ("],
    wandboxLang: "Zig",
    template:
      'const std = @import("std");\n\npub fn main() !void {\n    const stdout = std.io.getStdOut().writer();\n    try stdout.print("Hello\\n", .{});\n}\n',
  },
  {
    id: "nim",
    label: "Nim",
    group: "other",
    aliases: ["nim"],
    judge0Patterns: ["nim ("],
    wandboxLang: "Nim",
    template: "import std/strutils\nlet input = stdin.readAll().strip()\necho input\n",
  },
  {
    id: "crystal",
    label: "Crystal",
    group: "other",
    aliases: ["cr", "crystal"],
    judge0Patterns: ["crystal ("],
    wandboxLang: "Crystal",
    template: "input = STDIN.gets_to_end.strip\nputs input\n",
  },
  {
    id: "d",
    label: "D (DMD/LDC)",
    group: "other",
    aliases: ["d", "dlang"],
    judge0Patterns: ["d ("],
    wandboxLang: "D",
    template:
      "import std.stdio, std.string;\nvoid main() {\n    auto line = readln().strip();\n    writeln(line);\n}\n",
  },
  {
    id: "julia",
    label: "Julia",
    group: "other",
    aliases: ["jl", "julia"],
    judge0Patterns: ["julia ("],
    wandboxLang: "Julia",
    template: "input = strip(read(stdin, String))\nprintln(input)\n",
  },
  {
    id: "pascal",
    label: "Pascal (FPC)",
    group: "other",
    aliases: ["pas", "pascal"],
    judge0Patterns: ["pascal ("],
    wandboxLang: "Pascal",
    template:
      "program Main;\nvar s: string;\nbegin\n  readln(s);\n  writeln(s);\nend.\n",
  },
  {
    id: "fortran",
    label: "Fortran (GFortran)",
    group: "other",
    aliases: ["f90", "fortran"],
    judge0Patterns: ["fortran ("],
    template:
      "program main\n  implicit none\n  character(len=256) :: line\n  read(*,'(A)') line\n  print '(A)', trim(line)\nend program main\n",
  },
  {
    id: "lisp",
    label: "Common Lisp (SBCL)",
    group: "other",
    aliases: ["lisp", "cl", "commonlisp", "sbcl"],
    judge0Patterns: ["common lisp ("],
    wandboxLang: "Lisp",
    template: '(let ((line (read-line *standard-input* nil "")))\n  (format t "~a~%" line))\n',
  },
  {
    id: "prolog",
    label: "Prolog (GNU)",
    group: "other",
    aliases: ["prolog", "plg"],
    judge0Patterns: ["prolog ("],
    template:
      ":- initialization(main).\nmain :- write('Hello'), nl, halt.\n",
  },
  {
    id: "cobol",
    label: "COBOL",
    group: "other",
    aliases: ["cob", "cobol"],
    judge0Patterns: ["cobol ("],
    template:
      "       IDENTIFICATION DIVISION.\n       PROGRAM-ID. MAIN.\n       PROCEDURE DIVISION.\n           DISPLAY 'Hello'.\n           STOP RUN.\n",
  },
  {
    id: "objectivec",
    label: "Objective-C",
    group: "other",
    aliases: ["objc", "objective-c", "objectivec"],
    judge0Patterns: ["objective-c ("],
    template:
      '#import <Foundation/Foundation.h>\nint main(void) {\n    @autoreleasepool {\n        printf("Hello\\n");\n    }\n    return 0;\n}\n',
  },
  {
    id: "vbnet",
    label: "Visual Basic.NET",
    group: "other",
    aliases: ["vb", "vbnet", "visualbasic", "visual basic.net"],
    judge0Patterns: ["visual basic.net"],
    template:
      "Imports System\nModule Program\n    Sub Main()\n        Console.WriteLine(Console.In.ReadToEnd().Trim())\n    End Sub\nEnd Module\n",
  },
  {
    id: "assembly",
    label: "Assembly (NASM x86_64)",
    group: "other",
    aliases: ["asm", "nasm", "assembly"],
    judge0Patterns: ["assembly (nasm"],
    template:
      'section .data\n    msg db "Hello", 10\n    len equ $ - msg\nsection .text\n    global _start\n_start:\n    mov rax, 1\n    mov rdi, 1\n    mov rsi, msg\n    mov rdx, len\n    syscall\n    mov rax, 60\n    xor rdi, rdi\n    syscall\n',
  },
];

const BY_ID = new Map<string, LanguageSpec>(SUPPORTED_LANGUAGES.map((l) => [l.id, l]));
const BY_ALIAS = new Map<string, LanguageSpec>();
for (const spec of SUPPORTED_LANGUAGES) {
  BY_ALIAS.set(spec.id.toLowerCase(), spec);
  BY_ALIAS.set(spec.label.toLowerCase(), spec);
  for (const a of spec.aliases) {
    BY_ALIAS.set(a.toLowerCase(), spec);
  }
}

export function getLanguageSpec(raw: string): LanguageSpec | null {
  const key = (raw || "").trim().toLowerCase();
  return BY_ID.get(key) || BY_ALIAS.get(key) || null;
}

export function normalizeLanguageId(raw: string): string {
  return getLanguageSpec(raw)?.id || (raw || "javascript").trim().toLowerCase();
}

export function getDefaultTemplate(langId: string): string {
  return getLanguageSpec(langId)?.template || "// Write your solution here\n";
}

export function isAnyDefaultTemplate(code: string): boolean {
  const trimmed = code.trim();
  if (!trimmed) return true;
  return SUPPORTED_LANGUAGES.some((l) => l.template.trim() === trimmed);
}
