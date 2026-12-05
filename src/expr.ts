// The expression language of MulmoGameScript: literals, names, member access, arithmetic, comparison,
// logic, ?:, lists ([1, 2, 3]), records ({ x: 1, y: 2 }), calls, and — as an argument of a call —
// a function of each item (c => c.value > 3, (total, c) => total + c). No assignment, no loops, no
// access to the host. Parsed once, then cached.
import { isEntity } from "./types.ts";

export type Node =
  | { k: "lit"; v: unknown }
  | { k: "id"; name: string }
  | { k: "mem"; obj: Node; prop: string }
  | { k: "idx"; obj: Node; index: Node }
  | { k: "un"; op: string; arg: Node }
  | { k: "bin"; op: string; l: Node; r: Node }
  | { k: "cond"; c: Node; a: Node; b: Node }
  | { k: "list"; items: Node[] }
  | { k: "rec"; fields: { key: string; value: Node }[] }
  | { k: "fn"; params: string[]; body: Node }
  | { k: "call"; fn: string; args: Node[] };

export class ExprError extends Error {}

type Token = { t: "num" | "str" | "id" | "op" | "end"; v: string; at: number };

/** The longest text an expression may build; a script cannot double a text until memory runs out. */
export const MAX_TEXT = 16384;

const OPS = ["=>", "{", "}", "||", "&&", "==", "!=", "<=", ">=", "<", ">", "+", "-", "*", "/", "%", "!", "(", ")", "[", "]", ",", ".", "?", ":"];

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      // 2, 2.5, and the way JSON writes the very large and the very small: 1e21, 1e-7.
      const m = /^[0-9]+(\.[0-9]+)?([eE][+-]?[0-9]+)?/.exec(src.slice(i))!;
      out.push({ t: "num", v: m[0], at: i });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      out.push({ t: "id", v: m[0], at: i });
      i += m[0].length;
      continue;
    }
    if (ch === "'" || ch === '"') {
      // \' \" \\ and \n stand for the character itself and a new line.
      let text = "";
      let end = i + 1;
      for (; end < src.length && src[end] !== ch; end++) {
        if (src[end] !== "\\") text += src[end];
        else {
          const next = src[++end];
          if (next === undefined) break;
          if (next !== "n" && next !== "\\" && next !== "'" && next !== '"')
            throw new ExprError(`unknown escape '\\${next}' at column ${end} — a text may hold \\n, \\\\, \\' and \\"`);
          text += next === "n" ? "\n" : next;
        }
      }
      if (end >= src.length) throw new ExprError(`unterminated string starting at column ${i + 1}`);
      out.push({ t: "str", v: text, at: i });
      i = end + 1;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new ExprError(`unexpected character '${ch}' at column ${i + 1}${ch === "=" ? " (use == to compare; expressions cannot assign)" : ""}`);
    out.push({ t: "op", v: op, at: i });
    i += op.length;
  }
  out.push({ t: "end", v: "", at: src.length });
  return out;
}

const BINARY: string[][] = [["||"], ["&&"], ["==", "!="], ["<", "<=", ">", ">="], ["+", "-"], ["*", "/", "%"]];

function parseTokens(tokens: Token[]): Node {
  let p = 0;
  const peek = () => tokens[p]!;
  const isOp = (v: string) => peek().t === "op" && peek().v === v;
  const expect = (v: string) => {
    if (!isOp(v)) throw new ExprError(`expected '${v}' at column ${peek().at + 1}, found '${peek().v || "end of expression"}'`);
    p++;
  };

  function ternary(): Node {
    const c = binary(0);
    if (!isOp("?")) return c;
    p++;
    const a = ternary();
    expect(":");
    const b = ternary();
    return { k: "cond", c, a, b };
  }
  function binary(level: number): Node {
    if (level >= BINARY.length) return unary();
    let left = binary(level + 1);
    while (peek().t === "op" && BINARY[level]!.includes(peek().v)) {
      const op = tokens[p++]!.v;
      left = { k: "bin", op, l: left, r: binary(level + 1) };
    }
    return left;
  }
  function unary(): Node {
    if (isOp("!") || isOp("-")) {
      const op = tokens[p++]!.v;
      return { k: "un", op, arg: unary() };
    }
    return postfix();
  }
  function postfix(): Node {
    let node = primary();
    for (;;) {
      if (isOp(".")) {
        p++;
        const name = tokens[p++]!;
        if (name.t !== "id") throw new ExprError(`expected a name after '.' at column ${name.at + 1}`);
        node = { k: "mem", obj: node, prop: name.v };
      } else if (isOp("[")) {
        p++;
        const index = ternary();
        expect("]");
        node = { k: "idx", obj: node, index };
      } else return node;
    }
  }
  function primary(): Node {
    const tok = tokens[p++]!;
    if (tok.t === "num") return { k: "lit", v: Number(tok.v) };
    if (tok.t === "str") return { k: "lit", v: tok.v };
    if (tok.t === "id") {
      if (tok.v === "true") return { k: "lit", v: true };
      if (tok.v === "false") return { k: "lit", v: false };
      if (tok.v === "null") return { k: "lit", v: null };
      if (isOp("(")) {
        p++;
        const args: Node[] = [];
        if (!isOp(")")) {
          do args.push(argument());
          while (isOp(",") && ++p);
        }
        expect(")");
        return { k: "call", fn: tok.v, args };
      }
      return { k: "id", name: tok.v };
    }
    if (tok.t === "op" && tok.v === "[") {
      const items: Node[] = [];
      if (!isOp("]")) {
        do items.push(ternary());
        while (isOp(",") && ++p);
      }
      expect("]");
      return { k: "list", items };
    }
    if (tok.t === "op" && tok.v === "{") {
      const fields: { key: string; value: Node }[] = [];
      if (!isOp("}")) {
        do {
          const key = tokens[p++]!;
          if (key.t !== "id" && key.t !== "str") throw new ExprError(`expected a field name at column ${key.at + 1}, found '${key.v || "end of expression"}'`);
          expect(":");
          fields.push({ key: key.v, value: ternary() });
        } while (isOp(",") && ++p);
      }
      expect("}");
      return { k: "rec", fields };
    }
    if (tok.t === "op" && tok.v === "(") {
      const inner = ternary();
      expect(")");
      return inner;
    }
    throw new ExprError(`unexpected '${tok.v || "end of expression"}' at column ${tok.at + 1}`);
  }

  /** An argument of a call: an expression, or a function of each item — `c => …`, `(a, b) => …`. */
  function argument(): Node {
    const params: string[] = [];
    let q = p;
    if (tokens[q]!.t === "id") params.push(tokens[q++]!.v);
    else if (tokens[q]!.t === "op" && tokens[q]!.v === "(") {
      q++;
      while (tokens[q]!.t === "id") {
        params.push(tokens[q++]!.v);
        if (tokens[q]!.t === "op" && tokens[q]!.v === ",") q++;
        else break;
      }
      if (!(tokens[q]!.t === "op" && tokens[q]!.v === ")")) return ternary();
      q++;
    }
    if (params.length === 0 || !(tokens[q]!.t === "op" && tokens[q]!.v === "=>")) return ternary();
    p = q + 1;
    return { k: "fn", params, body: ternary() };
  }

  const node = ternary();
  if (peek().t !== "end") {
    const hint = peek().v === "=>" ? " — a function of each item is written as an argument: map(list, n => n * 2)" : "";
    throw new ExprError(`unexpected '${peek().v}' at column ${peek().at + 1}${hint}`);
  }
  return node;
}

/** Parsed expressions, by their text. Bounded: a server that checks many games must not keep them all. */
const MAX_CACHED = 5000;
const cache = new Map<string, Node>();

export function parse(src: string): Node {
  let node = cache.get(src);
  if (!node) {
    node = parseTokens(tokenize(src));
    if (cache.size >= MAX_CACHED) cache.clear();
    cache.set(src, node);
  }
  return node;
}

/** The nodes directly inside a node. */
export function childrenOf(node: Node): Node[] {
  switch (node.k) {
    case "mem":
      return [node.obj];
    case "idx":
      return [node.obj, node.index];
    case "un":
      return [node.arg];
    case "bin":
      return [node.l, node.r];
    case "cond":
      return [node.c, node.a, node.b];
    case "call":
      return node.args;
    case "list":
      return node.items;
    case "rec":
      return node.fields.map((field) => field.value);
    case "fn":
      return [node.body];
    default:
      return [];
  }
}

/** Every node of an expression, for static checks. */
export function walk(node: Node, visit: (n: Node) => void): void {
  visit(node);
  for (const child of childrenOf(node)) walk(child, visit);
}

export interface Host {
  lookup(name: string): unknown;
  call(fn: string, args: Node[]): unknown;
}

export function truthy(value: unknown): boolean {
  return Boolean(value);
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === "object" && typeof b === "object" && a !== null && b !== null) {
    if (isEntity(a) || isEntity(b)) return isEntity(a) && isEntity(b) && a.id === b.id;
    return JSON.stringify(a) === JSON.stringify(b);
  }
  return false;
}

function num(value: unknown, op: string): number {
  if (typeof value !== "number") throw new ExprError(`'${op}' needs numbers, got ${JSON.stringify(value) ?? typeof value}`);
  return value;
}

export function evaluate(node: Node, host: Host): unknown {
  switch (node.k) {
    case "lit":
      return node.v;
    case "id":
      return host.lookup(node.name);
    case "mem": {
      const obj = evaluate(node.obj, host);
      if (obj === null || typeof obj !== "object" || Array.isArray(obj)) return null;
      if (isEntity(obj)) {
        if (Object.hasOwn(obj.c, node.prop)) return obj.c[node.prop];
        return node.prop === "type" ? obj.type : node.prop === "id" ? obj.id : null;
      }
      return Object.hasOwn(obj, node.prop) ? (obj as Record<string, unknown>)[node.prop] : null;
    }
    case "idx": {
      const obj = evaluate(node.obj, host);
      const index = evaluate(node.index, host);
      if (Array.isArray(obj) && typeof index === "number") return obj[index] ?? null;
      // A letter of a text: 'crane'[1] is 'r'.
      if (typeof obj === "string" && typeof index === "number") return [...obj][index] ?? null;
      // A table looked up by a name worked out on the spot: data.kinds[it.kind].
      if (typeof obj === "object" && obj !== null && !Array.isArray(obj) && !isEntity(obj) && typeof index === "string")
        return Object.hasOwn(obj, index) ? (obj as Record<string, unknown>)[index] : null;
      return null;
    }
    case "un": {
      const v = evaluate(node.arg, host);
      return node.op === "!" ? !truthy(v) : -num(v, "-");
    }
    case "cond":
      return truthy(evaluate(node.c, host)) ? evaluate(node.a, host) : evaluate(node.b, host);
    case "call":
      return host.call(node.fn, node.args);
    case "list":
      return node.items.map((item) => evaluate(item, host));
    case "rec":
      return Object.fromEntries(node.fields.map((field) => [field.key, evaluate(field.value, host)]));
    case "fn":
      throw new ExprError(
        `'${node.params.join(", ")} => …' stands alone here; a function of each item is an argument of filter, map, count, any, all, sum, sortBy, most, least or fold`,
      );
    case "bin": {
      if (node.op === "&&") {
        const l = evaluate(node.l, host);
        return truthy(l) ? evaluate(node.r, host) : l;
      }
      if (node.op === "||") {
        const l = evaluate(node.l, host);
        return truthy(l) ? l : evaluate(node.r, host);
      }
      const l = evaluate(node.l, host);
      const r = evaluate(node.r, host);
      switch (node.op) {
        case "==":
          return same(l, r);
        case "!=":
          return !same(l, r);
        case "+":
          if (typeof l === "string" || typeof r === "string") {
            const text = String(l) + String(r);
            if (text.length > MAX_TEXT) throw new ExprError(`'+' would make a text of ${text.length} characters; the most is ${MAX_TEXT}`);
            return text;
          }
          return num(l, "+") + num(r, "+");
        case "-":
          return num(l, "-") - num(r, "-");
        case "*":
          return num(l, "*") * num(r, "*");
        case "/":
          return num(l, "/") / num(r, "/");
        case "%":
          return num(l, "%") % num(r, "%");
        case "<":
          return num(l, "<") < num(r, "<");
        case "<=":
          return num(l, "<=") <= num(r, "<=");
        case ">":
          return num(l, ">") > num(r, ">");
        case ">=":
          return num(l, ">=") >= num(r, ">=");
      }
    }
  }
  throw new ExprError("cannot evaluate expression");
}
