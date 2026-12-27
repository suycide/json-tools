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

const MIN_INDENT = 0;
const MAX_INDENT = 8;
const DEFAULT_INDENT = 2;
const MAX_DEPTH = 512;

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
    let digits = "";
    while (this.isDigit(this.peek())) {
      digits += this.advance();
    }
    return digits;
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
    let out = "";
    while (true) {
      if (this.index >= this.text.length) {
        throw this.fail("unterminated string");
      }
      const pos = this.position();
      const ch = this.advance();
      const code = ch.charCodeAt(0);
      if (ch === '"') {
        return out;
      }
      if (code < 0x20) {
        throw this.failAt("unescaped control character in string", pos);
      }
      if (ch !== "\\") {
        out += ch;
        continue;
      }
      if (this.index >= this.text.length) {
        throw this.fail("unterminated escape sequence");
      }
      const esc = this.advance();
      switch (esc) {
        case '"': out += '"'; break;
        case "\\": out += "\\"; break;
        case "/": out += "/"; break;
        case "b": out += "\b"; break;
        case "f": out += "\f"; break;
        case "n": out += "\n"; break;
        case "r": out += "\r"; break;
        case "t": out += "\t"; break;
        case "u": out += this.parseUnicodeEscape(); break;
        default: throw this.fail(`invalid escape sequence '\\${esc}'`);
      }
    }
  }

  private parseHex4(): number {
    let hex = "";
    for (let i = 0; i < 4; i += 1) {
      if (this.index >= this.text.length) {
        throw this.fail("incomplete unicode escape");
      }
      const ch = this.advance();
      if (!/[0-9a-fA-F]/.test(ch)) {
        throw this.fail("invalid hexadecimal digit in unicode escape");
      }
      hex += ch;
    }
    return parseInt(hex, 16);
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
    let raw = "";
    if (this.peek() === "-") {
      raw += this.advance();
    }
    const first = this.peek();
    if (first === undefined) {
      throw this.failAt("unexpected end of input in number", start);
    }
    if (first === "0") {
      raw += this.advance();
    } else if (first >= "1" && first <= "9") {
      raw += this.advance() + this.consumeDigits();
    } else {
      throw this.failAt("invalid number", start);
    }
    if (this.peek() === ".") {
      raw += this.advance();
      if (!this.isDigit(this.peek())) {
        throw this.failAt("expected digit after decimal point", start);
      }
      raw += this.consumeDigits();
    }
    const exp = this.peek();
    if (exp === "e" || exp === "E") {
      raw += this.advance();
      const sign = this.peek();
      if (sign === "+" || sign === "-") {
        raw += this.advance();
      }
      if (!this.isDigit(this.peek())) {
        throw this.failAt("expected digit in exponent", start);
      }
      raw += this.consumeDigits();
    }
    const value = Number(raw);
    if (!Number.isFinite(value)) {
      throw this.failAt("number out of range", start);
    }
    return value;
  }
}

export function parseJson(text: string): JsonValue {
  return new Parser(text).parse();
}

export interface FormatOptions {
  indent?: number;
  sortKeys?: boolean;
}

function escapeString(value: string): string {
  let out = '"';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    switch (code) {
      case 0x22: out += '\\"'; break;
      case 0x5c: out += "\\\\"; break;
      case 0x08: out += "\\b"; break;
      case 0x0c: out += "\\f"; break;
      case 0x0a: out += "\\n"; break;
      case 0x0d: out += "\\r"; break;
      case 0x09: out += "\\t"; break;
      default:
        if (code < 0x20 || (code >= 0xd800 && code <= 0xdfff)) {
          out += "\\u" + code.toString(16).padStart(4, "0");
        } else {
          out += value[i];
        }
    }
  }
  return out + '"';
}

interface SerializeOptions {
  indent: string;
  sortKeys: boolean;
}

function serializeCollection(
  entries: string[],
  open: string,
  close: string,
  level: number,
  opts: SerializeOptions,
): string {
  if (entries.length === 0) return open + close;
  if (opts.indent === "") {
    return open + entries.join(",") + close;
  }
  const pad = opts.indent.repeat(level + 1);
  const closePad = opts.indent.repeat(level);
  return open + "\n" + entries.map((entry) => pad + entry).join(",\n") + "\n" + closePad + close;
}

function serialize(value: JsonValue, level: number, opts: SerializeOptions): string {
  if (value === null) return "null";
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  if (typeof value === "string") return escapeString(value);
  if (level >= MAX_DEPTH) {
    throw new RangeError(`maximum nesting depth of ${MAX_DEPTH} exceeded`);
  }
  if (Array.isArray(value)) {
    return serializeCollection(
      value.map((item) => serialize(item, level + 1, opts)),
      "[",
      "]",
      level,
      opts,
    );
  }
  let keys = Object.keys(value);
  if (opts.sortKeys) {
    keys = keys.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }
  const separator = opts.indent === "" ? ":" : ": ";
  return serializeCollection(
    keys.map((k) => escapeString(k) + separator + serialize(value[k], level + 1, opts)),
    "{",
    "}",
    level,
    opts,
  );
}

function resolveIndent(indent: number | undefined): string {
  const size = indent ?? DEFAULT_INDENT;
  if (!Number.isInteger(size) || size < MIN_INDENT || size > MAX_INDENT) {
    throw new RangeError(`indent must be an integer between ${MIN_INDENT} and ${MAX_INDENT}`);
  }
  return " ".repeat(size);
}

export function formatJson(text: string, options: FormatOptions = {}): string {
  const indent = resolveIndent(options.indent);
  return serialize(parseJson(text), 0, { indent, sortKeys: options.sortKeys === true }) + "\n";
}

export function minifyJson(text: string, options: FormatOptions = {}): string {
  return serialize(parseJson(text), 0, { indent: "", sortKeys: options.sortKeys === true });
}

export function formatSyntaxError(text: string, error: JsonSyntaxError): string {
  const cleanText = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = cleanText.split(/\r\n|\n|\r/);
  const sourceLine = lines[error.line - 1];
  if (sourceLine === undefined) {
    return error.message;
  }
  const caret = " ".repeat(Math.min(sourceLine.length, Math.max(0, error.column - 1))) + "^";
  return `${error.message}\n  ${error.line} | ${sourceLine}\n    | ${caret}`;
}

export function validateJson(text: string): { valid: true } | { valid: false; error: JsonSyntaxError } {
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
