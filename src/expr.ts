// The expression language of GameScript: literals, names, member access, arithmetic, comparison,
// logic, ?:, lists ([1, 2, 3]) and calls. No assignment, no loops, no access to the host. Parsed once, then cached.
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
  | { k: "call"; fn: string; args: Node[] };

export class ExprError extends Error {}

type Token = { t: "num" | "str" | "id" | "op" | "end"; v: string; at: number };

const OPS = ["||", "&&", "==", "!=", "<=", ">=", "<", ">", "+", "-", "*", "/", "%", "!", "(", ")", "[", "]", ",", ".", "?", ":"];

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
      const m = /^[0-9]+(\.[0-9]+)?/.exec(src.slice(i))!;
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
      const end = src.indexOf(ch, i + 1);
      if (end < 0) throw new ExprError(`unterminated string starting at column ${i + 1}`);
      out.push({ t: "str", v: src.slice(i + 1, end), at: i });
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
          do args.push(ternary());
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
    if (tok.t === "op" && tok.v === "(") {
      const inner = ternary();
      expect(")");
      return inner;
    }
    throw new ExprError(`unexpected '${tok.v || "end of expression"}' at column ${tok.at + 1}`);
  }

  const node = ternary();
  if (peek().t !== "end") throw new ExprError(`unexpected '${peek().v}' at column ${peek().at + 1}`);
  return node;
}

const cache = new Map<string, Node>();

export function parse(src: string): Node {
  let node = cache.get(src);
  if (!node) {
    node = parseTokens(tokenize(src));
    cache.set(src, node);
  }
  return node;
}

/** Every node of an expression, for static checks. */
export function walk(node: Node, visit: (n: Node) => void): void {
  visit(node);
  const children: Node[] =
    node.k === "mem"
      ? [node.obj]
      : node.k === "idx"
        ? [node.obj, node.index]
        : node.k === "un"
          ? [node.arg]
          : node.k === "bin"
            ? [node.l, node.r]
            : node.k === "cond"
              ? [node.c, node.a, node.b]
              : node.k === "call"
                ? node.args
                : node.k === "list"
                  ? node.items
                  : [];
  for (const child of children) walk(child, visit);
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
          return typeof l === "string" || typeof r === "string" ? String(l) + String(r) : num(l, "+") + num(r, "+");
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
