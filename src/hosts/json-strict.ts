class JsonShapeError extends Error {
  constructor() {
    super("invalid");
    this.name = "JsonShapeError";
  }
}

/**
 * Rejects duplicate object keys, then returns JSON.parse of the same text.
 * The walk exists only to see keys JSON.parse would collapse.
 */
export function parseJsonStrict(text: string): unknown {
  const walk = new JsonWalk(text);
  walk.parseValue();
  walk.skipWs();
  if (!walk.done()) throw new JsonShapeError();
  return JSON.parse(text) as unknown;
}

class JsonWalk {
  private index = 0;

  constructor(private readonly text: string) {}

  done(): boolean {
    return this.index >= this.text.length;
  }

  skipWs(): void {
    while (this.index < this.text.length && " \n\r\t".includes(this.text[this.index]!)) this.index += 1;
  }

  parseValue(): void {
    this.skipWs();
    const char = this.text[this.index];
    if (char === "{") this.parseObject();
    else if (char === "[") this.parseArray();
    else if (char === '"') this.parseString();
    else if (char === "-" || (char !== undefined && char >= "0" && char <= "9")) this.parseNumber();
    else if (this.text.startsWith("true", this.index)) this.index += 4;
    else if (this.text.startsWith("false", this.index)) this.index += 5;
    else if (this.text.startsWith("null", this.index)) this.index += 4;
    else throw new JsonShapeError();
  }

  private parseObject(): void {
    this.index += 1;
    const keys = new Set<string>();
    this.skipWs();
    if (this.text[this.index] === "}") {
      this.index += 1;
      return;
    }
    for (;;) {
      this.skipWs();
      if (this.text[this.index] !== '"') throw new JsonShapeError();
      const key = this.parseString();
      if (keys.has(key)) throw new JsonShapeError();
      keys.add(key);
      this.skipWs();
      if (this.text[this.index] !== ":") throw new JsonShapeError();
      this.index += 1;
      this.parseValue();
      this.skipWs();
      if (this.text[this.index] === "}") {
        this.index += 1;
        return;
      }
      if (this.text[this.index] !== ",") throw new JsonShapeError();
      this.index += 1;
    }
  }

  private parseArray(): void {
    this.index += 1;
    this.skipWs();
    if (this.text[this.index] === "]") {
      this.index += 1;
      return;
    }
    for (;;) {
      this.parseValue();
      this.skipWs();
      if (this.text[this.index] === "]") {
        this.index += 1;
        return;
      }
      if (this.text[this.index] !== ",") throw new JsonShapeError();
      this.index += 1;
    }
  }

  private parseString(): string {
    this.index += 1;
    let value = "";
    while (this.index < this.text.length) {
      const char = this.text[this.index]!;
      if (char === '"') {
        this.index += 1;
        return value;
      }
      if (char === "\\") {
        const escaped = this.text[this.index + 1];
        if (escaped === undefined) throw new JsonShapeError();
        this.index += 2;
        if (escaped === "u") {
          const hex = this.text.slice(this.index, this.index + 4);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new JsonShapeError();
          value += String.fromCharCode(Number.parseInt(hex, 16));
          this.index += 4;
          continue;
        }
        const mapped: Record<string, string> = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
        if (!(escaped in mapped)) throw new JsonShapeError();
        value += mapped[escaped];
        continue;
      }
      if (char < " ") throw new JsonShapeError();
      value += char;
      this.index += 1;
    }
    throw new JsonShapeError();
  }

  private parseNumber(): void {
    const start = this.index;
    if (this.text[this.index] === "-") this.index += 1;
    if (this.text[this.index] === "0") this.index += 1;
    else if (this.text[this.index] !== undefined && this.text[this.index]! >= "1" && this.text[this.index]! <= "9") {
      while (this.text[this.index] !== undefined && this.text[this.index]! >= "0" && this.text[this.index]! <= "9") this.index += 1;
    } else throw new JsonShapeError();
    if (this.text[this.index] === ".") {
      this.index += 1;
      if (!this.consumeDigits()) throw new JsonShapeError();
    }
    if (this.text[this.index] === "e" || this.text[this.index] === "E") {
      this.index += 1;
      if (this.text[this.index] === "+" || this.text[this.index] === "-") this.index += 1;
      if (!this.consumeDigits()) throw new JsonShapeError();
    }
    if (this.index === start) throw new JsonShapeError();
  }

  private consumeDigits(): boolean {
    const start = this.index;
    while (this.text[this.index] !== undefined && this.text[this.index]! >= "0" && this.text[this.index]! <= "9") this.index += 1;
    return this.index > start;
  }
}
