# json-tools

A small, offline, zero-dependency TypeScript (Node.js) command-line utility to validate, pretty-print (format), and minify JSON files, with precise line and column reporting for syntax errors.

## Features

- Validate JSON syntax with exact line and column of the offending character.
- Pretty-print JSON with a configurable indentation width (0-8 spaces).
- Minify JSON by removing all optional whitespace.
- Read from a file, from standard input (`--stdin` or `-`), or from a pipe.
- Write formatted or minified output to stdout or to a file with `--output`.
- Strict JSON parsing: rejects trailing commas, comments, unescaped control characters, invalid numbers, unpaired UTF-16 surrogate escapes, and trailing content; accepts an optional leading UTF-8 BOM.
- Clear usage errors for conflicting options, such as `--output` with `validate`.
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
```

Commands (default: `validate`):

- `validate` - check syntax and report line/column of errors.
- `format` - pretty-print JSON.
- `minify` - compact JSON onto a single line.

Options:

- `--indent <n>` - indentation width for `format`, integer 0-8 (default `2`).
- `--output <file>` - write output to a file instead of stdout (`format` and `minify` only).
- `--stdin` or `-` - read JSON from standard input.
- `--help` - show help.
- `--version` - show the version.

Exit codes: `0` on success, `1` on invalid JSON or I/O errors, `2` on invalid CLI usage.

## Configuration

No configuration files are required. Command-line options (`--indent`, `--output`, `--stdin`) control behavior.

## How it works

`src/core.ts` contains a recursive-descent JSON parser that tracks line and column as it consumes characters. `parseJson` returns a typed `JsonValue`; `validateJson` wraps it to return a structured result, while `formatJson` and `minifyJson` serialize the parsed value using a single recursive serializer with different whitespace settings. `src/cli.ts` parses arguments with `node:util` `parseArgs`, reads the input, dispatches to the core function, and maps errors to friendly messages and exit codes.

## Examples

Validate a valid file:

```bash
node src/cli.ts validate examples/sample.json
```

Output:

```text
examples/sample.json: valid JSON
```

Validate an invalid file (line/column error):

```bash
node src/cli.ts validate examples/invalid.json
```

Output (exit code 1):

```text
json-tools: examples/invalid.json: JSON syntax error at line 4, column 1: unexpected character '}'
```

Format with 4-space indentation:

```bash
node src/cli.ts format --indent 4 examples/sample.json
```

Minify to a file:

```bash
node src/cli.ts minify --output compact.json examples/sample.json
```

Read from standard input:

```bash
echo '{"a":1,"b":[true,null]}' | node src/cli.ts format -
```

## Limitations

- Parses RFC 8259 JSON only; comments, trailing commas, and single-quoted strings are rejected.
- Very deeply nested input can hit the JavaScript call stack limit of the recursive parser.
- Numbers are parsed into IEEE 754 doubles, so integers beyond `Number.MAX_SAFE_INTEGER` lose precision; out-of-range values such as `1e400` are rejected.

## License

MIT (c) 2026 suycide. See [LICENSE](LICENSE).
