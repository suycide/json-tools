# json-tools

A small, offline, zero-dependency TypeScript (Node.js) command-line utility to validate, pretty-print (format), and minify JSON files, with precise line and column reporting for syntax errors.

## Features

- Validate JSON syntax with exact line and column of the offending character.
- Pretty-print JSON with a configurable indentation width (0-8 spaces).
- Minify JSON by removing all optional whitespace.
- Read from a file, from standard input (`--stdin` or `-`), or from a pipe.
- Write formatted or minified output to stdout or to a file with `-o`/`--output`.
- Sort object keys deterministically with `-s`/`--sort-keys` when formatting or minifying.
- Quiet validation with `-q`/`--quiet` for scripts and CI (no output on success; errors still reported).
- Short option aliases (`-i`, `-o`, `-s`, `-q`, `-h`, `-V`) and `--` to pass file paths starting with `-`.
- Syntax error messages include the offending source line and a caret pointing to the exact column (consistent for LF, CRLF, and CR line endings, and with a leading UTF-8 BOM).
- Strict JSON parsing: rejects trailing commas, comments, unescaped control characters, invalid numbers, unpaired UTF-16 surrogate escapes, and trailing content; accepts an optional leading UTF-8 BOM.
- Nesting depth is capped at 512 with a clear error instead of an uncaught JavaScript stack overflow.
- Clear usage errors for conflicting or repeated options, such as `--output` with `validate` or `-i 2 --indent 4`, plus suggestions for mistyped command names.
- Clear processing errors for unreadable inputs (including directories), stdin read failures, and unwritable outputs; programmatic core functions reject non-string inputs with a `TypeError`.
- Uses only Node.js built-in modules; no installation or network access required.

## Project structure

```text
.
├── LICENSE
├── README.md
├── .gitignore
├── package.json
├── tsconfig.json
├── src/
│   ├── cli.ts      # Argument parsing, I/O and exit codes
│   └── core.ts     # JSON parser, validator, formatter and minifier
└── examples/
    ├── sample.json   # Valid JSON example
    └── invalid.json  # Invalid JSON example for error reporting
```

## Requirements

- Node.js 24 or newer (native TypeScript type stripping).
- No external packages, no `npm install`.

## Installation / Getting started

Clone or copy the project directory, then run it directly with Node:

```bash
node src/cli.ts --help
```

Or use the npm script:

```bash
npm start -- --help
```

The `bin` entry maps `json-tools` to `./src/cli.ts` for environments that link package binaries.

## Usage

```text
node src/cli.ts [options] [command] [file]
node src/cli.ts [options] -
```

Commands (default: `validate`):

- `validate` - check syntax and report line/column of errors; prints `<source>: valid JSON` on success.
- `format` - pretty-print JSON with configurable indentation (prints a trailing newline).
- `minify` - compact JSON onto a single line (no trailing newline).

Options:

- `-i`, `--indent <n>` - indentation width for `format`, integer `0`-`8` (default `2`). Ignored by `validate` and `minify`, but still validated when provided.
- `-o`, `--output <file>` - write the result to a file instead of stdout, or `-` to write to stdout; allowed only with `format` and `minify`, and requires a non-empty path.
- `-s`, `--sort-keys` - sort object keys alphabetically; allowed only with `format` and `minify`.
- `-q`, `--quiet` - suppress the `<source>: valid JSON` success message of `validate`; syntax errors are still printed. Allowed only with `validate`.
- `--stdin` or `-` - read JSON from standard input. Cannot be combined with a file path.
- `-h`, `--help` - show help, including examples.
- `-V`, `--version` - show the version (`1.0.0`).
- `--` - stop parsing options so remaining arguments are treated as positional, including file paths starting with `-`.
- Each option except `-h`/`--help` and `-V`/`--version` may be given at most once; short and long aliases count as the same option (`-i 2 --indent 4` is a usage error).

Input selection:

- A file path reads that file as UTF-8. `-` or `--stdin` reads standard input.
- If neither a file nor `--stdin` is given, standard input is read when it is piped/redirected; in an interactive terminal an error is reported and usage is shown.
- `<source>` in `validate` messages is the file path, or `<stdin>` for standard input.

Exit codes:

| Code | Meaning |
| --- | --- |
| `0` | Success (including `validate` on valid JSON) |
| `1` | Invalid JSON, unreadable input, or unwritable output |
| `2` | Invalid command-line usage (bad option, conflicting options, extra arguments, missing input) |

Usage errors print a `json-tools: <message>` line followed by `Try 'node src/cli.ts --help' for usage.` on stderr. Processing errors print `json-tools: <source>: <message>`; for syntax errors, the offending source line and a caret (`^`) under the exact column follow on stderr. Reading a directory as input reports `cannot read '<path>': is a directory`. Writing to a closed stdout or stderr pipe (for example `| head`) exits with `0`.

## Getting help

The built-in help text (`node src/cli.ts --help`, or `npm start -- --help`) is a compact reference of the same commands, options, input rules, strictness guarantees, exit codes and examples documented in this README. Use `-V`/`--version` to print the version alone; it is also available through `npm start -- --version`.

## Configuration

No configuration files are required. Command-line options (`--indent`, `--output`, `--sort-keys`, `--quiet`, `--stdin`) control behavior.

## Troubleshooting

- **Exit code `2` (usage error):** the message names the problem (for example `--indent must be an integer between 0 and 8`, `--output is only valid with 'format' or 'minify'`, `cannot combine --stdin with a file path`, or `unknown command 'formt'. Did you mean 'format'?`). Fix the arguments; `--` lets you pass a file path that begins with `-`.
- **Exit code `1` with a line/column and caret:** the JSON is invalid at the indicated position. Common causes are trailing commas, comments, single-quoted strings, unescaped control characters, unpaired surrogate escapes, or extra content after the root value.
- **Exit code `1` with `cannot read '<path>': is a directory`:** the path points to a directory rather than a file; pass a JSON file instead.
- **No input in an interactive terminal:** `no input provided; pass a file path, '-', or --stdin`. Pipe data or provide a file path.
- **Deeply nested or very large numbers:** nesting past 512 levels (`maximum nesting depth of 512 exceeded`) and non-finite numbers (`number out of range`) are rejected with a clear error instead of crashing.
- **Use in CI/scripts:** add `-q`/`--quiet` to `validate` so valid input produces no stdout; rely on the exit code (`0` valid, `1` invalid).

## How it works

`src/core.ts` contains a recursive-descent JSON parser that tracks line and column as it consumes characters (LF, CRLF, and CR each advance the line) and enforces a maximum nesting depth of 512 in both parsing and serialization. String, number, and hex-escape tokens are extracted by slicing contiguous runs from the source rather than appending character by character. `parseJson` returns a typed `JsonValue`; `validateJson` wraps it to return a structured result, `formatSyntaxError` scans only up to the offending line (instead of splitting the entire input) to render it with a column caret (ignoring a leading BOM), and `formatJson`/`minifyJson` serialize the parsed value into a single chunk buffer using a recursive serializer with precomputed indentation levels, configurable whitespace, and optional key sorting. `src/cli.ts` parses arguments with `node:util` `parseArgs` (including short aliases and `--`), reads the input, dispatches to the core function, and maps errors to friendly messages and exit codes.

## Examples

Show help and version:

```bash
node src/cli.ts --help
npm start -- --help
node src/cli.ts --version
```

Validate a valid file (omitting the command also runs `validate`):

```bash
node src/cli.ts validate examples/sample.json
node src/cli.ts examples/sample.json
```

Output:

```text
examples/sample.json: valid JSON
```

Validate an invalid file (line/column error, exit code `1`):

```bash
node src/cli.ts validate examples/invalid.json
```

Output (exit code `1`):

```text
json-tools: examples/invalid.json: JSON syntax error at line 4, column 1: expected a quoted object key
  4 | ]
    | ^
```

Add `-q`/`--quiet` when only the exit code matters (no output for valid JSON):

```bash
node src/cli.ts validate -q examples/sample.json
```

Format with the default 2-space indentation:

```bash
node src/cli.ts format examples/sample.json
```

Format with 4-space indentation, or with no indentation (`--indent 0`):

```bash
node src/cli.ts format --indent 4 examples/sample.json
node src/cli.ts format --indent 0 examples/sample.json
```

Format or minify with sorted keys, using short aliases:

```bash
node src/cli.ts format -s -i 4 examples/sample.json
node src/cli.ts minify -s -o compact.json examples/sample.json
```

Minify to stdout or to a file:

```bash
node src/cli.ts minify examples/sample.json
node src/cli.ts minify --output compact.json examples/sample.json
```

Pass a file path that starts with `-` using `--`:

```bash
node src/cli.ts validate -- -weird.json
```

Read from standard input using `-`, `--stdin`, or a pipe (command defaults to `validate` when piped):

```bash
echo '{"a":1,"b":[true,null]}' | node src/cli.ts format -
echo '{"a":1}' | node src/cli.ts format --stdin
echo '{"a":1}' | node src/cli.ts
```

Example `format` output for `echo '{"a":1,"b":[true,null]}' | node src/cli.ts format -`:

```json
{
  "a": 1,
  "b": [
    true,
    null
  ]
}
```

Example `minify` output for the same input: `{"a":1,"b":[true,null]}`.

Common usage errors (exit code `2`):

```bash
node src/cli.ts format --indent 9 examples/sample.json
node src/cli.ts validate --output out.json examples/sample.json
node src/cli.ts format --stdin examples/sample.json
```

These print, respectively, `--indent must be an integer between 0 and 8`, `--output is only valid with 'format' or 'minify'`, and `cannot combine --stdin with a file path`, each followed by the `--help` hint. Repeating an option (for example `node src/cli.ts format -i 2 --indent 4 examples/sample.json`) prints `option '--indent' specified more than once`. Mistyped command names include a suggestion, e.g. `node src/cli.ts formt examples/sample.json` prints `unknown command 'formt'. Did you mean 'format'?`.

## Programmatic use

`src/core.ts` exports `parseJson(text): JsonValue`, `validateJson(text)`, `formatJson(text, options?)`, `minifyJson(text, options?)`, `formatSyntaxError(text, error)`, and `parseIndent(value): number` (validates an integer indent string `0`-`8` or throws `RangeError`), plus the `MIN_INDENT`, `MAX_INDENT`, `DEFAULT_INDENT`, and `MAX_DEPTH` constants, the `JsonValue`, `Position`, and `FormatOptions` types, and the `JsonSyntaxError` class (with `line`, `column`, and `detail`). `FormatOptions` accepts `indent` (integer `0`-`8`) and `sortKeys` (boolean, default `false`). Syntax errors throw `JsonSyntaxError`, while `validateJson` returns `{ valid: true }` or `{ valid: false, error }`. `formatJson` throws `RangeError` if `indent` is not an integer between `0` and `8`, or if the value exceeds the nesting depth limit of 512. All exported functions throw `TypeError` when given a non-string `text`, and `formatSyntaxError` throws `TypeError` if `error` is not a `JsonSyntaxError`.

```ts
import { formatJson, minifyJson, validateJson } from "./src/core.ts";

const result = validateJson('{"a":1}');
if (result.valid) {
  console.log(formatJson('{"a":1}', { indent: 4 }));
  console.log(minifyJson('{"a":1}'));
}
```

## Limitations

- Parses RFC 8259 JSON only; comments, trailing commas, and single-quoted strings are rejected.
- Nesting deeper than 512 levels is rejected with a clear error rather than overflowing the call stack.
- Numbers are parsed into IEEE 754 doubles, so integers beyond `Number.MAX_SAFE_INTEGER` lose precision; out-of-range values such as `1e400` are rejected.

## License

MIT (c) 2026 suycide. See [LICENSE](LICENSE).
