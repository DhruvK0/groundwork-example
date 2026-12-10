// Tiny safe arithmetic expression evaluator for assembly quantity formulas.
// Grammar: expr := term (('+'|'-') term)* ; term := factor (('*'|'/') factor)* ;
// factor := number | ident | ident '(' args ')' | '(' expr ')' | '-' factor
const FUNCS: Record<string, (...a: number[]) => number> = {
  ceil: Math.ceil,
  floor: Math.floor,
  round: Math.round,
  min: Math.min,
  max: Math.max,
  abs: Math.abs,
};

type Tok = { t: "num"; v: number } | { t: "id"; v: string } | { t: "op"; v: string };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      let j = i; while (j < src.length && /[0-9.]/.test(src[j])) j++;
      const v = Number(src.slice(i, j));
      if (Number.isNaN(v)) throw new Error(`Bad number "${src.slice(i, j)}"`);
      out.push({ t: "num", v }); i = j; continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i; while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      out.push({ t: "id", v: src.slice(i, j) }); i = j; continue;
    }
    if ("+-*/(),".includes(c)) { out.push({ t: "op", v: c }); i++; continue; }
    throw new Error(`Unexpected "${c}" in formula`);
  }
  return out;
}

export function evaluateFormula(src: string, vars: Record<string, number>): number {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const eat = (v?: string) => {
    const t = toks[p];
    if (!t || (v !== undefined && !(t.t === "op" && t.v === v))) throw new Error(`Expected "${v ?? "token"}" in formula "${src}"`);
    p++; return t;
  };
  function expr(): number {
    let v = term();
    while (peek()?.t === "op" && (peek().v === "+" || peek().v === "-")) {
      const op = eat().v; const r = term(); v = op === "+" ? v + r : v - r;
    }
    return v;
  }
  function term(): number {
    let v = factor();
    while (peek()?.t === "op" && (peek().v === "*" || peek().v === "/")) {
      const op = eat().v; const r = factor();
      if (op === "/" && r === 0) throw new Error("Division by zero in formula");
      v = op === "*" ? v * r : v / r;
    }
    return v;
  }
  function factor(): number {
    const t = peek();
    if (!t) throw new Error(`Unexpected end of formula "${src}"`);
    if (t.t === "op" && t.v === "-") { eat(); return -factor(); }
    if (t.t === "op" && t.v === "(") { eat("("); const v = expr(); eat(")"); return v; }
    if (t.t === "num") { eat(); return t.v; }
    if (t.t === "id") {
      eat();
      if (peek()?.t === "op" && peek().v === "(") {
        const fn = FUNCS[t.v];
        if (!fn) throw new Error(`Unknown function "${t.v}"`);
        eat("(");
        const args: number[] = [expr()];
        while (peek()?.t === "op" && peek().v === ",") { eat(","); args.push(expr()); }
        eat(")");
        return fn(...args);
      }
      if (!(t.v in vars)) throw new Error(`Unknown input "${t.v}" in formula`);
      return vars[t.v];
    }
    throw new Error(`Unexpected "${t.v}" in formula "${src}"`);
  }
  const v = expr();
  if (p !== toks.length) throw new Error(`Unexpected trailing input in formula "${src}"`);
  if (!Number.isFinite(v)) throw new Error(`Formula "${src}" is not a finite number`);
  return v;
}

export function formulaVariables(src: string): string[] {
  return [...new Set(tokenize(src).filter((t, i, a) => t.t === "id" && !(a[i + 1]?.t === "op" && a[i + 1].v === "(")).map((t) => t.v as string))];
}
