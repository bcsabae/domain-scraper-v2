export interface JsonSyntaxError {
  readonly at: number;
  readonly expected: string;
}

const WHITESPACE = new Set([' ', '\t', '\n', '\r']);
const NUMBER = /-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/y;
const ESCAPE = /\\(["\\/bfnrt]|u[0-9a-fA-F]{4})/y;
const LITERALS = ['true', 'false', 'null'] as const;

class Fail {
  constructor(readonly error: JsonSyntaxError) {}
}

class Scanner {
  private at = 0;

  constructor(private readonly text: string) {}

  check(): JsonSyntaxError | null {
    try {
      this.value();
      this.space();
      if (this.at < this.text.length) this.fail('the end of the JSON');
      return null;
    } catch (thrown) {
      if (thrown instanceof Fail) return thrown.error;
      throw thrown;
    }
  }

  private fail(expected: string): never {
    throw new Fail({ at: this.at, expected });
  }

  private space() {
    while (WHITESPACE.has(this.text[this.at] ?? '')) this.at += 1;
  }

  private peek(): string | undefined {
    this.space();
    return this.text[this.at];
  }

  private value(expected = 'a value') {
    const next = this.peek();
    if (next === '{') return this.object();
    if (next === '[') return this.array();
    if (next === '"') return this.string();
    if (next === '-' || (next !== undefined && next >= '0' && next <= '9')) return this.number(expected);
    const literal = LITERALS.find((word) => this.text.startsWith(word, this.at));
    if (!literal) this.fail(expected);
    this.at += literal.length;
  }

  private number(expected: string) {
    NUMBER.lastIndex = this.at;
    const match = NUMBER.exec(this.text);
    if (!match) this.fail(expected);
    this.at += match[0].length;
  }

  private string() {
    this.at += 1;
    while (this.at < this.text.length) {
      const char = this.text[this.at] as string;
      if (char === '"') {
        this.at += 1;
        return;
      }
      if (char === '\\') {
        ESCAPE.lastIndex = this.at;
        const match = ESCAPE.exec(this.text);
        if (!match) this.fail('a valid escape such as \\n or \\"');
        this.at += match[0].length;
        continue;
      }
      if (char < ' ') this.fail('a closing \'"\' before the line ends');
      this.at += 1;
    }
    this.fail('a closing \'"\'');
  }

  private object() {
    this.at += 1;
    if (this.peek() === '}') {
      this.at += 1;
      return;
    }
    let expectedKey = "a property name or '}'";
    for (;;) {
      if (this.peek() !== '"') this.fail(expectedKey);
      this.string();
      if (this.peek() !== ':') this.fail("':' after the property name");
      this.at += 1;
      this.value();
      const next = this.peek();
      if (next === '}') {
        this.at += 1;
        return;
      }
      if (next !== ',') this.fail("',' or '}'");
      this.at += 1;
      expectedKey = 'a property name in double quotes';
    }
  }

  private array() {
    this.at += 1;
    if (this.peek() === ']') {
      this.at += 1;
      return;
    }
    let expectedItem = "a value or ']'";
    for (;;) {
      this.value(expectedItem);
      const next = this.peek();
      if (next === ']') {
        this.at += 1;
        return;
      }
      if (next !== ',') this.fail("',' or ']'");
      this.at += 1;
      expectedItem = 'a value';
    }
  }
}

export function findSyntaxError(text: string): JsonSyntaxError | null {
  return new Scanner(text).check();
}

export function lineAndColumn(text: string, position: number): { readonly line: number; readonly column: number } {
  const before = text.slice(0, position).split('\n');
  return { line: before.length, column: (before[before.length - 1]?.length ?? 0) + 1 };
}
