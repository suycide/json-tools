#!/usr/bin/env node
import { parseArgs } from "node:util";
import { readFileSync, writeFileSync } from "node:fs";
import { formatJson, minifyJson, validateJson } from "./core.ts";

const VERSION = "1.0.0";

const HELP = `json-tools - validate, format and minify JSON with line/column error reporting

Usage:
  node src/cli.ts [options] [command] [file]
  node src/cli.ts [options] -

Commands (default: validate):
  validate            Check JSON syntax and report the exact line and column of errors
  format              Pretty-print JSON (default indent: 2 spaces)
  minify              Remove unnecessary whitespace

Options:
  --indent <n>        Indentation width for format, 0-8 (default: 2)
  --output <file>     Write result to a file instead of stdout (format and minify only)
  --stdin             Read JSON from standard input
  -                   Shorthand for --stdin
  --help              Show this help message
  --version           Show the version number

Input:
  If no command is given, 'validate' is assumed.
  If no file or --stdin is given, standard input is read when piped;
  otherwise an error is reported. Cannot combine --stdin with a file path.

Exit codes:
  0   Success (or valid JSON with validate)
  1   Invalid JSON or processing error
  2   Invalid command-line usage

Examples:
  node src/cli.ts validate examples/sample.json
  node src/cli.ts validate examples/invalid.json
  node src/cli.ts format --indent 4 examples/sample.json
  node src/cli.ts minify --output compact.json examples/sample.json
  echo '{"a":1,"b":[true,null]}' | node src/cli.ts format -
  npm start -- --version
`;

type Command = "validate" | "format" | "minify";

interface Settings {
  command: Command;
  file: string | undefined;
  fromStdin: boolean;
  indent: number;
  output: string | undefined;
}

function usageError(message: string): never {
  process.stderr.write(`json-tools: ${message}\nTry 'node src/cli.ts --help' for usage.\n`);
  process.exit(2);
}

function parseCli(argv: string[]): Settings {
  let raw: ReturnType<typeof parseArgs>;
  try {
    raw = parseArgs({
      args: argv,
      options: {
        indent: { type: "string" },
        output: { type: "string" },
        stdin: { type: "boolean" },
        help: { type: "boolean" },
        version: { type: "boolean" },
      },
      allowPositionals: true,
    });
  } catch (err) {
    usageError(err instanceof Error ? err.message : "invalid arguments");
  }

  if (raw.values.help) {
    process.stdout.write(HELP);
    process.exit(0);
  }
  if (raw.values.version) {
    process.stdout.write(`${VERSION}\n`);
    process.exit(0);
  }

  let indent = 2;
  if (raw.values.indent !== undefined) {
    const parsed = Number(raw.values.indent);
    if (!/^[0-9]+$/.test(raw.values.indent) || !Number.isInteger(parsed) || parsed < 0 || parsed > 8) {
      usageError("--indent must be an integer between 0 and 8");
    }
    indent = parsed;
  }

  const positionals = raw.positionals;
  let command: Command = "validate";
  let file: string | undefined;

  const first = positionals[0];
  if (first === "validate" || first === "format" || first === "minify") {
    command = first;
    file = positionals[1];
    if (positionals.length > 2) {
      usageError("too many positional arguments");
    }
  } else {
    file = first;
    if (positionals.length > 1) {
      usageError("too many positional arguments");
    }
  }

  let fromStdin = raw.values.stdin === true;
  if (file === "-") {
    fromStdin = true;
    file = undefined;
  }
  if (fromStdin && file !== undefined) {
    usageError("cannot combine --stdin with a file path");
  }
  if (raw.values.output !== undefined && raw.values.output === "") {
    usageError("--output requires a non-empty file path");
  }
  if (raw.values.output !== undefined && command === "validate") {
    usageError("--output is only valid with 'format' or 'minify'");
  }

  return { command, file, fromStdin, indent, output: raw.values.output };
}

function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    process.stdin.on("data", (chunk: Buffer) => chunks.push(chunk));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    process.stdin.on("error", reject);
  });
}

function fail(message: string): never {
  process.stderr.write(`json-tools: ${message}\n`);
  process.exit(1);
}

async function main(): Promise<void> {
  const settings = parseCli(process.argv.slice(2));

  let text: string;
  let source: string;
  if (settings.fromStdin) {
    text = await readStdin();
    source = "<stdin>";
  } else if (settings.file !== undefined) {
    try {
      text = readFileSync(settings.file, "utf8");
    } catch (err) {
      fail(`cannot read '${settings.file}': ${err instanceof Error ? err.message : String(err)}`);
    }
    source = settings.file;
  } else if (process.stdin.isTTY) {
    usageError("no input provided; pass a file path, '-', or --stdin");
  } else {
    text = await readStdin();
    source = "<stdin>";
  }

  if (settings.command === "validate") {
    const result = validateJson(text);
    if (result.valid) {
      process.stdout.write(`${source}: valid JSON\n`);
      return;
    }
    fail(`${source}: ${result.error.message}`);
  }

  const output = settings.command === "format"
    ? formatJson(text, { indent: settings.indent })
    : minifyJson(text);

  if (settings.output !== undefined) {
    try {
      writeFileSync(settings.output, output, "utf8");
    } catch (err) {
      fail(`cannot write '${settings.output}': ${err instanceof Error ? err.message : String(err)}`);
    }
    return;
  }

  process.stdout.write(output);
}

process.stdout.on("error", (err: Error & { code?: string }) => {
  if (err.code === "EPIPE") {
    process.exit(0);
  }
  fail(`cannot write to stdout: ${err.message}`);
});

main().catch((err: unknown) => {
  fail(err instanceof Error ? err.message : String(err));
});
