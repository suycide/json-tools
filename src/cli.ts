#!/usr/bin/env node
import { parseArgs } from "node:util";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { formatJson, formatSyntaxError, JsonSyntaxError, minifyJson, validateJson } from "./core.ts";

type Command = "validate" | "format" | "minify";

const VERSION = "1.0.0";
const COMMANDS: readonly Command[] = ["validate", "format", "minify"];
const DEFAULT_INDENT = 2;
const MIN_INDENT = 0;
const MAX_INDENT = 8;
const USAGE_HINT = "Try 'node src/cli.ts --help' for usage.";

const OPTION_NAMES: Readonly<Record<string, string>> = {
  i: "--indent",
  indent: "--indent",
  o: "--output",
  output: "--output",
  s: "--sort-keys",
  "sort-keys": "--sort-keys",
  q: "--quiet",
  quiet: "--quiet",
  stdin: "--stdin",
  h: "--help",
  help: "--help",
  V: "--version",
  version: "--version",
};

const HELP = `json-tools - validate, format and minify JSON with line/column error reporting

Usage:
  node src/cli.ts [options] [command] [file]
  node src/cli.ts [options] -

Commands (default: validate):
  validate            Check syntax and report line/column of errors; prints
                      '<source>: valid JSON' on success
  format              Pretty-print JSON (prints a trailing newline)
  minify              Compact JSON onto one line (no trailing newline)

Options:
  -i, --indent <n>    Indentation width for format, 0-8 (default: 2); validated
                      whenever given, even for validate and minify
  -o, --output <file> Write result to a file, or '-' for stdout; format and
                      minify only, requires a non-empty path
  -s, --sort-keys     Sort object keys alphabetically; format and minify only
  -q, --quiet         Suppress the validate success message; errors still print;
                      validate only
      --stdin         Read JSON from standard input; cannot combine with a file
  -                   Shorthand for --stdin
  -h, --help          Show this help message
  -V, --version       Show the version number
  --                  Stop parsing options; treat remaining arguments as
                      positional, including file paths starting with '-'
  Each option except --help and --version may be specified at most once
  (short and long forms count together); repeating one is a usage error.

Input:
  A file path is read as UTF-8. '-' or --stdin reads standard input.
  If neither is given, standard input is read when piped/redirected;
  in an interactive terminal an error and usage hint are reported.
  '<source>' in messages is the file path, or '<stdin>' for standard input.

Behavior:
  Strict RFC 8259 JSON: rejects trailing commas, comments, unescaped control
  characters, invalid numbers, unpaired surrogate escapes and trailing content.
  An optional leading UTF-8 BOM is accepted. Nesting depth is capped at 512.
  Syntax errors print the offending line with a caret under the exact column.

Exit codes:
  0   Success (including validate on valid JSON; EPIPE on stdout/stderr)
  1   Invalid JSON, unreadable input, or unwritable output
  2   Invalid command-line usage (bad or conflicting options, extra arguments)

Diagnostics:
  Usage errors print json-tools: <message> and a hint to run --help on stderr.
  Processing errors print 'json-tools: <source>: <message>' on stderr.

Examples:
  node src/cli.ts validate examples/sample.json
  node src/cli.ts examples/sample.json
  node src/cli.ts validate -q examples/sample.json
  node src/cli.ts validate -q examples/invalid.json
  node src/cli.ts format --indent 4 examples/sample.json
  node src/cli.ts format --indent 0 -s examples/sample.json
  node src/cli.ts minify --sort-keys --output compact.json examples/sample.json
  node src/cli.ts validate -- -weird.json
  echo '{"a":1,"b":[true,null]}' | node src/cli.ts format -
  echo '{"a":1}' | node src/cli.ts format --stdin
  echo '{"a":1}' | node src/cli.ts
  npm start -- --help
  npm start -- --version
`;

interface ParsedArgs {
  values: {
    indent?: string;
    output?: string;
    "sort-keys"?: boolean;
    quiet?: boolean;
    stdin?: boolean;
    help?: boolean;
    version?: boolean;
  };
  positionals: string[];
}

interface Settings {
  command: Command;
  file: string | undefined;
  fromStdin: boolean;
  indent: number;
  output: string | undefined;
  sortKeys: boolean;
  quiet: boolean;
}

function usageError(message: string): never {
  process.stderr.write(`json-tools: ${message}\n${USAGE_HINT}\n`);
  process.exit(2);
}

function fail(message: string): never {
  process.stderr.write(`json-tools: ${message}\n`);
  process.exit(1);
}

function isCommand(value: string): value is Command {
  return (COMMANDS as readonly string[]).includes(value);
}

function suggestCommand(name: string): string {
  let best: Command | undefined;
  let bestDistance = 3;
  for (const candidate of COMMANDS) {
    let distance = Math.abs(candidate.length - name.length);
    const max = Math.min(candidate.length, name.length);
    for (let i = 0; i < max; i += 1) {
      if (candidate[i] !== name[i]) distance += 1;
    }
    if (distance < bestDistance && distance <= 2) {
      bestDistance = distance;
      best = candidate;
    }
  }
  return best === undefined ? "" : ` Did you mean '${best}'?`;
}

function findDuplicateOption(args: string[]): string | undefined {
  const seen = new Set<string>();
  for (const arg of args) {
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      const name = (eq === -1 ? arg.slice(2) : arg.slice(2, eq)).toLowerCase();
      const canonical = OPTION_NAMES[name];
      if (canonical === undefined || canonical === "--help" || canonical === "--version") continue;
      if (seen.has(canonical)) return canonical;
      seen.add(canonical);
    } else if (arg.startsWith("-") && arg.length > 1) {
      for (const ch of arg.slice(1)) {
        const canonical = OPTION_NAMES[ch];
        if (canonical === undefined || canonical === "--help" || canonical === "--version") continue;
        if (seen.has(canonical)) return canonical;
        seen.add(canonical);
      }
    }
  }
  return undefined;
}

function parseCli(argv: string[]): Settings {
  const separator = argv.indexOf("--");
  const optionArgs = separator === -1 ? argv : argv.slice(0, separator);
  const trailingArgs = separator === -1 ? [] : argv.slice(separator + 1);

  const duplicate = findDuplicateOption(optionArgs);
  if (duplicate !== undefined) {
    usageError(`option '${duplicate}' specified more than once`);
  }

  let raw: ParsedArgs;
  try {
    raw = parseArgs({
      args: optionArgs,
      options: {
        indent: { type: "string", short: "i" },
        output: { type: "string", short: "o" },
        "sort-keys": { type: "boolean", short: "s" },
        quiet: { type: "boolean", short: "q" },
        stdin: { type: "boolean" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "V" },
      },
      allowPositionals: true,
    });
  } catch (err) {
    usageError(err instanceof Error ? err.message : "invalid arguments");
  }
  raw.positionals.push(...trailingArgs);
  return finalizeCli(raw, separator !== -1);
}

function finalizeCli(raw: ParsedArgs, hasSeparator: boolean): Settings {
  if (raw.values.help) {
    process.stdout.write(HELP);
    process.exit(0);
  }
  if (raw.values.version) {
    process.stdout.write(`${VERSION}\n`);
    process.exit(0);
  }

  let indent = DEFAULT_INDENT;
  if (raw.values.indent !== undefined) {
    const parsed = Number(raw.values.indent);
    if (
      !/^[0-9]+$/.test(raw.values.indent) ||
      !Number.isInteger(parsed) ||
      parsed < MIN_INDENT ||
      parsed > MAX_INDENT
    ) {
      usageError(`--indent must be an integer between ${MIN_INDENT} and ${MAX_INDENT}`);
    }
    indent = parsed;
  }

  const positionals = raw.positionals;
  let command: Command = "validate";
  let file: string | undefined;

  const first = positionals[0];
  if (!hasSeparator && first !== undefined && isCommand(first)) {
    command = first;
    file = positionals[1];
    if (positionals.length > 2) {
      usageError("too many positional arguments");
    }
  } else if (!hasSeparator && first !== undefined && first.startsWith("-") && first !== "-") {
    usageError(`unknown option '${first}'; use -- to pass a file path starting with '-'`);
  } else {
    file = first;
    if (positionals.length > 1) {
      const maybeCommand = /^[a-z]+$/.test(first ?? "") ? first! : positionals[positionals.length - 1];
      if (/^[a-z]+$/.test(maybeCommand)) {
        usageError(`unknown command '${maybeCommand}'.${suggestCommand(maybeCommand)}`);
      }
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
  const sortKeys = raw.values["sort-keys"] === true;
  if (sortKeys && command === "validate") {
    usageError("--sort-keys is only valid with 'format' or 'minify'");
  }
  const quiet = raw.values.quiet === true;
  if (quiet && command !== "validate") {
    usageError("--quiet is only valid with 'validate'");
  }

  return { command, file, fromStdin, indent, output: raw.values.output, sortKeys, quiet };
}

function readStdin(): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    process.stdin.on("data", (chunk: Buffer) => chunks.push(chunk));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    process.stdin.on("error", (err: Error) => {
      inputError(`cannot read from stdin: ${err.message}`);
    });
    process.stdin.resume();
  });
}

function inputError(message: string): never {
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
      const stat = statSync(settings.file);
      if (stat.isDirectory()) {
        inputError(`cannot read '${settings.file}': is a directory`);
      }
      text = readFileSync(settings.file, "utf8");
    } catch (err) {
      if (err instanceof Error && "code" in err && err.code === "EISDIR") {
        inputError(`cannot read '${settings.file}': is a directory`);
      }
      inputError(`cannot read '${settings.file}': ${err instanceof Error ? err.message : String(err)}`);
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
      if (!settings.quiet) {
        process.stdout.write(`${source}: valid JSON\n`);
      }
      return;
    }
    fail(`${source}: ${formatSyntaxError(text, result.error)}`);
  }

  const options = { indent: settings.indent, sortKeys: settings.sortKeys };
  let output: string;
  try {
    output = settings.command === "format"
      ? formatJson(text, options)
      : minifyJson(text, options);
  } catch (err) {
    if (err instanceof JsonSyntaxError) {
      fail(`${source}: ${formatSyntaxError(text, err)}`);
    }
    inputError(`${source}: ${err instanceof Error ? err.message : String(err)}`);
  }

  if (settings.output !== undefined && settings.output !== "-") {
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

process.stderr.on("error", (err: Error & { code?: string }) => {
  if (err.code === "EPIPE") {
    process.exit(0);
  }
  process.exit(1);
});

main().catch((err: unknown) => {
  fail(err instanceof Error ? err.message : String(err));
});
