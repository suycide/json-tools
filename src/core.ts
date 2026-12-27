export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export interface Position {
  line: number;
  column: number;
}

export const MIN_INDENT = 0;
export const MAX_INDENT = 8;
export const DEFAULT_INDENT = 2;
export const MAX_DEPTH = 512;

export class JsonSyntaxError extends Error {
  readonly line: number;
  readonly column: number;
  readonly detail: string;

  constructor(detail: string, line: number, column: number) {
    super(`JSON syntax error at line ${line}, column ${column}: ${detail}`);
    this.name = "JsonSyntaxError";
    this.detail = detail;
    this.line = line;
    this.column = column;
  }
}

class Parser {
  private readonly text: string;
  private index = 0;
  private line = 1;
  private column = 1;
  private depth = 0;

  constructor(text: string) {
    this.text = text;
  }

  parse(): JsonValue {
    if (this.text.charCodeAt(0) === 0xfeff) {
      this.advance();
      this.column = 1;
    }
    this.skipWhitespace();
    if (this.index >= this.text.length) {
      throw this.fail("unexpected end of input");
    }
    const value = this.parseValue();
    this.skipWhitespace();
    if (this.index < this.text.length) {
      throw this.fail("unexpected trailing content");
    }
    return value;
  }

  private fail(detail: string): JsonSyntaxError {
    return new JsonSyntaxError(detail, this.line, this.column);
  }

  private failAt(detail: string, pos: Position): JsonSyntaxError {
    return new JsonSyntaxError(detail, pos.line, pos.column);
  }

  private peek(offset = 0): string | undefined {
    return this.text[this.index + offset];
  }

  private advance(): string {
    const ch = this.text[this.index];
    this.index += 1;
    if (ch === "\n" || (ch === "\r" && this.peek() !== "\n")) {
      this.line += 1;
      this.column = 1;
    } else {
      this.column += 1;
    }
    return ch;
  }

  private position(): Position {
    return { line: this.line, column: this.column };
  }

  private skipWhitespace(): void {
    while (this.index < this.text.length) {
      const ch = this.text[this.index];
      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
        this.advance();
      } else {
        break;
      }
    }
  }

  private isDigit(ch: string | undefined): boolean {
    return ch !== undefined && ch >= "0" && ch <= "9";
  }

  private consumeDigits(): string {
    const start = this.index;
    while (this.isDigit(this.peek())) {
      this.advance();
    }
    return this.text.slice(start, this.index);
  }

  private parseValue(): JsonValue {
    if (this.index >= this.text.length) {
      throw this.fail("unexpected end of input");
    }
    const ch = this.text[this.index];
    if (ch === "{" || ch === "[") {
      if (this.depth >= MAX_DEPTH) {
        throw this.fail(`maximum nesting depth of ${MAX_DEPTH} exceeded`);
      }
      this.depth += 1;
      try {
        return ch === "{" ? this.parseObject() : this.parseArray();
      } finally {
        this.depth -= 1;
      }
    }
    if (ch === '"') return this.parseString();
    if (ch === "-") return this.parseNumber();
    if (ch >= "0" && ch <= "9") return this.parseNumber();
    if (ch === "t") return this.parseLiteral("true", true);
    if (ch === "f") return this.parseLiteral("false", false);
    if (ch === "n") return this.parseLiteral("null", null);
    throw this.fail(`unexpected character '${ch}'`);
  }

  private parseLiteral(word: string, value: JsonValue): JsonValue {
    for (let i = 0; i < word.length; i += 1) {
      if (this.index >= this.text.length) {
        throw this.fail(`unexpected end of input while reading '${word}'`);
      }
      const ch = this.advance();
      if (ch !== word[i]) {
        throw this.fail(`invalid literal, expected '${word}'`);
      }
    }
    return value;
  }

  private expect(ch: string, detail: string): void {
    if (this.peek() !== ch) {
      throw this.fail(detail);
    }
    this.advance();
  }

  private parseObject(): { [key: string]: JsonValue } {
    this.advance();
    const result: { [key: string]: JsonValue } = Object.create(null);
    this.skipWhitespace();
    if (this.peek() === "}") {
      this.advance();
      return result;
    }
    while (true) {
      this.skipWhitespace();
      if (this.index >= this.text.length) {
        throw this.fail("unexpected end of input in object");
      }
      if (this.peek() !== '"') {
        throw this.fail("expected a quoted object key");
      }
      const key = this.parseString();
      this.skipWhitespace();
      if (this.index >= this.text.length) {
        throw this.fail("unexpected end of input in object");
      }
      this.expect(":", "expected ':' after object key");
      this.skipWhitespace();
      result[key] = this.parseValue();
      this.skipWhitespace();
      if (this.index >= this.text.length) {
        throw this.fail("unclosed object, expected '}'");
      }
      const ch = this.peek();
      if (ch === "}") {
        this.advance();
        return result;
      }
      if (ch !== ",") {
        throw this.fail("expected ',' or '}' in object");
      }
      this.advance();
      this.skipWhitespace();
      if (this.peek() === "}") {
        throw this.fail("trailing comma in object");
      }
    }
  }

  private parseArray(): JsonValue[] {
    this.advance();
    const result: JsonValue[] = [];
    this.skipWhitespace();
    if (this.peek() === "]") {
      this.advance();
      return result;
    }
    while (true) {
      this.skipWhitespace();
      result.push(this.parseValue());
      this.skipWhitespace();
      if (this.index >= this.text.length) {
        throw this.fail("unclosed array, expected ']'");
      }
      const ch = this.peek();
      if (ch === "]") {
        this.advance();
        return result;
      }
      if (ch !== ",") {
        throw this.fail("expected ',' or ']' in array");
      }
      this.advance();
      this.skipWhitespace();
      if (this.peek() === "]") {
        throw this.fail("trailing comma in array");
      }
    }
  }

  private parseString(): string {
    this.advance();
    const chunks: string[] = [];
    let runStart = this.index;
    while (true) {
      if (this.index >= this.text.length) {
        throw this.fail("unterminated string");
      }
      const pos = this.position();
      const ch = this.advance();
      const code = ch.charCodeAt(0);
      if (ch === '"') {
        chunks.push(this.text.slice(runStart, this.index - 1));
        return chunks.length === 1 ? chunks[0] : chunks.join("");
      }
      if (code < 0x20) {
        throw this.failAt("unescaped control character in string", pos);
      }
      if (ch !== "\\") {
        continue;
      }
      chunks.push(this.text.slice(runStart, this.index - 1));
      if (this.index >= this.text.length) {
        throw this.fail("unterminated escape sequence");
      }
      const esc = this.advance();
      switch (esc) {
        case '"': chunks.push('"'); break;
        case "\\": chunks.push("\\"); break;
        case "/": chunks.push("/"); break;
        case "b": chunks.push("\b"); break;
        case "f": chunks.push("\f"); break;
        case "n": chunks.push("\n"); break;
        case "r": chunks.push("\r"); break;
        case "t": chunks.push("\t"); break;
        case "u": chunks.push(this.parseUnicodeEscape()); break;
        default: throw this.fail(`invalid escape sequence '\\${esc}'`);
      }
      runStart = this.index;
    }
  }

  private parseHex4(): number {
    const start = this.index;
    for (let i = 0; i < 4; i += 1) {
      if (this.index >= this.text.length) {
        throw this.fail("incomplete unicode escape");
      }
      const ch = this.advance();
      if (!/[0-9a-fA-F]/.test(ch)) {
        throw this.fail("invalid hexadecimal digit in unicode escape");
      }
    }
    return parseInt(this.text.slice(start, this.index), 16);
  }

  private parseUnicodeEscape(): string {
    const first = this.parseHex4();
    if (first >= 0xd800 && first <= 0xdbff) {
      if (this.peek() !== "\\" || this.peek(1) !== "u") {
        throw this.fail("unpaired high surrogate in unicode escape");
      }
      this.advance();
      this.advance();
      const second = this.parseHex4();
      if (second < 0xdc00 || second > 0xdfff) {
        throw this.fail("invalid low surrogate in unicode escape");
      }
      return String.fromCharCode(first, second);
    }
    if (first >= 0xdc00 && first <= 0xdfff) {
      throw this.fail("unpaired low surrogate in unicode escape");
    }
    return String.fromCharCode(first);
  }

  private parseNumber(): number {
    const start = this.position();
    const numStart = this.index;
    if (this.peek() === "-") {
      this.advance();
    }
    const first = this.peek();
    if (first === undefined) {
      throw this.failAt("unexpected end of input in number", start);
    }
    if (first === "0") {
      this.advance();
    } else if (first >= "1" && first <= "9") {
      this.advance();
      this.consumeDigits();
    } else {
      throw this.failAt("invalid number", start);
    }
    if (this.peek() === ".") {
      this.advance();
      if (!this.isDigit(this.peek())) {
        throw this.failAt("expected digit after decimal point", start);
      }
      this.consumeDigits();
    }
    const exp = this.peek();
    if (exp === "e" || exp === "E") {
      this.advance();
      const sign = this.peek();
      if (sign === "+" || sign === "-") {
        this.advance();
      }
      if (!this.isDigit(this.peek())) {
        throw this.failAt("expected digit in exponent", start);
      }
      this.consumeDigits();
    }
    const value = Number(this.text.slice(numStart, this.index));
    if (!Number.isFinite(value)) {
      throw this.failAt("number out of range", start);
    }
    return value;
  }
}

function requireText(text: string, fn: string): string {
  if (typeof text !== "string") {
    throw new TypeError(`${fn} expects a string input`);
  }
  return text;
}

export function parseJson(text: string): JsonValue {
  return new Parser(requireText(text, "parseJson")).parse();
}

export interface FormatOptions {
  indent?: number;
  sortKeys?: boolean;
}

const ESCAPE_MAP: Record<number, string> = {
  0x22: '\\"',
  0x5c: "\\\\",
  0x08: "\\b",
  0x0c: "\\f",
  0x0a: "\\n",
  0x0d: "\\r",
  0x09: "\\t",
};

function writeEscapedString(value: string, out: string[]): void {
  out.push('"');
  let runStart = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    const replacement = ESCAPE_MAP[code];
    if (replacement !== undefined) {
      if (i > runStart) out.push(value.slice(runStart, i));
      out.push(replacement);
      runStart = i + 1;
    } else if (code < 0x20 || (code >= 0xd800 && code <= 0xdfff)) {
      if (i > runStart) out.push(value.slice(runStart, i));
      out.push("\\u" + code.toString(16).padStart(4, "0"));
      runStart = i + 1;
    }
  }
  if (runStart < value.length) out.push(value.slice(runStart));
  out.push('"');
}

interface SerializeOptions {
  indentLevels: string[];
  sortKeys: boolean;
}

function makeSerializeOptions(indent: string, sortKeys: boolean): SerializeOptions {
  const indentLevels: string[] = [""];
  for (let level = 1; level <= MAX_DEPTH + 1; level += 1) {
    indentLevels.push(indent === "" ? "" : indentLevels[level - 1] + indent);
  }
  return { indentLevels, sortKeys };
}

function serialize(value: JsonValue, level: number, opts: SerializeOptions, out: string[]): void {
  if (value === null) {
    out.push("null");
    return;
  }
  if (typeof value === "boolean" || typeof value === "number") {
    out.push(String(value));
    return;
  }
  if (typeof value === "string") {
    writeEscapedString(value, out);
    return;
  }
  if (level >= MAX_DEPTH) {
    throw new RangeError(`maximum nesting depth of ${MAX_DEPTH} exceeded`);
  }
  if (Array.isArray(value)) {
    out.push("[");
    for (let i = 0; i < value.length; i += 1) {
      if (i > 0) out.push(",");
      if (opts.indentLevels[1] !== "") out.push("\n", opts.indentLevels[level + 1]);
      serialize(value[i], level + 1, opts, out);
    }
    if (opts.indentLevels[1] !== "") out.push("\n", opts.indentLevels[level]);
    out.push("]");
    return;
  }
  let keys = Object.keys(value);
  if (opts.sortKeys) {
    keys = keys.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }
  const pretty = opts.indentLevels[1] !== "";
  const separator = pretty ? ": " : ":";
  out.push("{");
  for (let i = 0; i < keys.length; i += 1) {
    if (i > 0) out.push(",");
    if (pretty) out.push("\n", opts.indentLevels[level + 1]);
    writeEscapedString(keys[i], out);
    out.push(separator);
    serialize(value[keys[i]], level + 1, opts, out);
  }
  if (pretty) out.push("\n", opts.indentLevels[level]);
  out.push("}");
}

export function parseIndent(value: string): number {
  if (!/^[0-9]+$/.test(value)) {
    throw new RangeError(`--indent must be an integer between ${MIN_INDENT} and ${MAX_INDENT}`);
  }
  return validateIndent(Number(value), "--indent");
}

function validateIndent(size: number, label: string): number {
  if (!Number.isInteger(size) || size < MIN_INDENT || size > MAX_INDENT) {
    throw new RangeError(`${label} must be an integer between ${MIN_INDENT} and ${MAX_INDENT}`);
  }
  return size;
}

function resolveIndent(indent: number | undefined): string {
  return " ".repeat(validateIndent(indent ?? DEFAULT_INDENT, "indent"));
}

export function formatJson(text: string, options: FormatOptions = {}): string {
  const indent = resolveIndent(options.indent);
  const out: string[] = [];
  serialize(parseJson(requireText(text, "formatJson")), 0, makeSerializeOptions(indent, options.sortKeys === true), out);
  out.push("\n");
  return out.join("");
}

export function minifyJson(text: string, options: FormatOptions = {}): string {
  const out: string[] = [];
  serialize(parseJson(requireText(text, "minifyJson")), 0, makeSerializeOptions("", options.sortKeys === true), out);
  return out.join("");
}

function lineTextAt(text: string, line: number): string | undefined {
  if (line < 1) return undefined;
  let current = 1;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch !== "\n" && ch !== "\r") continue;
    if (current === line) return text.slice(start, i);
    if (ch === "\r" && text[i + 1] === "\n") i += 1;
    start = i + 1;
    current += 1;
  }
  return current === line ? text.slice(start) : undefined;
}

export function formatSyntaxError(text: string, error: JsonSyntaxError): string {
  if (!(error instanceof JsonSyntaxError)) {
    throw new TypeError("formatSyntaxError expects a JsonSyntaxError");
  }
  const cleanText = requireText(text, "formatSyntaxError");
  const stripped = cleanText.charCodeAt(0) === 0xfeff ? cleanText.slice(1) : cleanText;
  const sourceLine = lineTextAt(stripped, error.line);
  if (sourceLine === undefined) {
    return error.message;
  }
  const caret = " ".repeat(Math.min(sourceLine.length, Math.max(0, error.column - 1))) + "^";
  return `${error.message}\n  ${error.line} | ${sourceLine}\n    | ${caret}`;
}

export function validateJson(text: string): { valid: true } | { valid: false; error: JsonSyntaxError } {
  requireText(text, "validateJson");
  try {
    parseJson(text);
    return { valid: true };
  } catch (err) {
    if (err instanceof JsonSyntaxError) {
      return { valid: false, error: err };
    }
    throw err;
  }
}
