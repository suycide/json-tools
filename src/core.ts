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

  constructor(text: string) {
    this.text = text;
  }

  parse(): JsonValue {
    if (this.text.charCodeAt(0) === 0xfeff) {
      this.advance();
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

  private advance(): string {
    const ch = this.text[this.index];
    this.index += 1;
    if (ch === "\n") {
      this.line += 1;
      this.column = 1;
    } else {
      this.column += 1;
    }
    return ch;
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

  private parseValue(): JsonValue {
    if (this.index >= this.text.length) {
      throw this.fail("unexpected end of input");
    }
    const ch = this.text[this.index];
    if (ch === "{") return this.parseObject();
    if (ch === "[") return this.parseArray();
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

  private parseObject(): { [key: string]: JsonValue } {
    this.advance();
    const result: { [key: string]: JsonValue } = Object.create(null);
    this.skipWhitespace();
    if (this.index < this.text.length && this.text[this.index] === "}") {
      this.advance();
      return result;
    }
    while (true) {
      this.skipWhitespace();
      if (this.index >= this.text.length) {
        throw this.fail("unexpected end of input in object");
      }
      if (this.text[this.index] !== '"') {
        throw this.fail("expected a quoted object key");
      }
      const key = this.parseString();
      this.skipWhitespace();
      if (this.index >= this.text.length) {
        throw this.fail("unexpected end of input in object");
      }
      if (this.text[this.index] !== ":") {
        throw this.fail("expected ':' after object key");
      }
      this.advance();
      this.skipWhitespace();
      result[key] = this.parseValue();
      this.skipWhitespace();
      if (this.index >= this.text.length) {
        throw this.fail("unclosed object, expected '}'");
      }
      const ch = this.text[this.index];
      if (ch === "}") {
        this.advance();
        return result;
      }
      if (ch !== ",") {
        throw this.fail("expected ',' or '}' in object");
      }
      this.advance();
      this.skipWhitespace();
      if (this.index < this.text.length && this.text[this.index] === "}") {
        throw this.fail("trailing comma in object");
      }
    }
  }

  private parseArray(): JsonValue[] {
    this.advance();
    const result: JsonValue[] = [];
    this.skipWhitespace();
    if (this.index < this.text.length && this.text[this.index] === "]") {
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
      const ch = this.text[this.index];
      if (ch === "]") {
        this.advance();
        return result;
      }
      if (ch !== ",") {
        throw this.fail("expected ',' or ']' in array");
      }
      this.advance();
      this.skipWhitespace();
      if (this.index < this.text.length && this.text[this.index] === "]") {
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
      const ch = this.advance();
      const code = ch.charCodeAt(0);
      if (ch === '"') {
        return out;
      }
      if (code < 0x20) {
        throw this.fail("unescaped control character in string");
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
      if (!/^[0-9a-fA-F]$/.test(ch)) {
        throw this.fail("invalid hexadecimal digit in unicode escape");
      }
      hex += ch;
    }
    return parseInt(hex, 16);
  }

  private parseUnicodeEscape(): string {
    const first = this.parseHex4();
    if (first >= 0xd800 && first <= 0xdbff) {
      if (this.text[this.index] !== "\\" || this.text[this.index + 1] !== "u") {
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
    if (this.text[this.index] === "-") {
      raw += this.advance();
    }
    if (this.index >= this.text.length) {
      throw new JsonSyntaxError("unexpected end of input in number", start.line, start.column);
    }
    const first = this.text[this.index];
    if (first === "0") {
      raw += this.advance();
    } else if (first >= "1" && first <= "9") {
      raw += this.advance();
      while (this.index < this.text.length && /^[0-9]$/.test(this.text[this.index])) {
        raw += this.advance();
      }
    } else {
      throw new JsonSyntaxError("invalid number", start.line, start.column);
    }
    if (this.index < this.text.length && this.text[this.index] === ".") {
      raw += this.advance();
      if (this.index >= this.text.length || !/^[0-9]$/.test(this.text[this.index])) {
        throw new JsonSyntaxError("expected digit after decimal point", start.line, start.column);
      }
      while (this.index < this.text.length && /^[0-9]$/.test(this.text[this.index])) {
        raw += this.advance();
      }
    }
    if (this.index < this.text.length && (this.text[this.index] === "e" || this.text[this.index] === "E")) {
      raw += this.advance();
      if (this.index < this.text.length && (this.text[this.index] === "+" || this.text[this.index] === "-")) {
        raw += this.advance();
      }
      if (this.index >= this.text.length || !/^[0-9]$/.test(this.text[this.index])) {
        throw new JsonSyntaxError("expected digit in exponent", start.line, start.column);
      }
      while (this.index < this.text.length && /^[0-9]$/.test(this.text[this.index])) {
        raw += this.advance();
      }
    }
    const value = Number(raw);
    if (!Number.isFinite(value)) {
      throw new JsonSyntaxError("number out of range", start.line, start.column);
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
  minified: boolean;
  sortKeys: boolean;
}

function serialize(value: JsonValue, level: number, opts: SerializeOptions): string {
  if (value === null) return "null";
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  if (typeof value === "string") return escapeString(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    if (opts.minified) {
      return "[" + value.map((item) => serialize(item, 0, opts)).join(",") + "]";
    }
    const pad = opts.indent.repeat(level + 1);
    const closePad = opts.indent.repeat(level);
    const items = value.map((item) => pad + serialize(item, level + 1, opts));
    return "[\n" + items.join(",\n") + "\n" + closePad + "]";
  }
  let keys = Object.keys(value);
  if (opts.sortKeys) {
    keys = keys.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }
  if (keys.length === 0) return "{}";
  if (opts.minified) {
    return "{" + keys.map((k) => escapeString(k) + ":" + serialize(value[k], 0, opts)).join(",") + "}";
  }
  const pad = opts.indent.repeat(level + 1);
  const closePad = opts.indent.repeat(level);
  const items = keys.map((k) => pad + escapeString(k) + ": " + serialize(value[k], level + 1, opts));
  return "{\n" + items.join(",\n") + "\n" + closePad + "}";
}

export function formatJson(text: string, options: FormatOptions = {}): string {
  const indentSize = options.indent ?? 2;
  if (!Number.isInteger(indentSize) || indentSize < 0 || indentSize > 8) {
    throw new RangeError("indent must be an integer between 0 and 8");
  }
  const value = parseJson(text);
  return serialize(value, 0, { indent: " ".repeat(indentSize), minified: false, sortKeys: options.sortKeys === true }) + "\n";
}

export function minifyJson(text: string, options: FormatOptions = {}): string {
  const value = parseJson(text);
  return serialize(value, 0, { indent: "", minified: true, sortKeys: options.sortKeys === true });
}

export function formatSyntaxError(text: string, error: JsonSyntaxError): string {
  const lines = text.split("\n");
  const sourceLine = lines[error.line - 1];
  if (sourceLine === undefined) {
    return error.message;
  }
  const clean = sourceLine.replace(/\r$/, "");
  const caret = " ".repeat(Math.max(0, error.column - 1)) + "^";
  return `${error.message}\n  ${error.line} | ${clean}\n    | ${caret}`;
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
