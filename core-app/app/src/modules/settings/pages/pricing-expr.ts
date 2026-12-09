/**
 * 计费表达式：浏览器侧解析与模拟（不使用 eval / new Function，不访问全局对象）。
 * 语义按 rc.52 web/src/features/pricing/lib/billing-expression/{parser,runtime}.ts 与其 README：
 *  - 支持 `v1:` 前缀、数字/字符串/true/false/nil、+ - * / %、比较、! && ||、三元；
 *  - 函数 tier fixed param header has u hour minute weekday month day min max abs ceil floor；
 *  - 条件必须是布尔值（不采用 JS truthy），数值与字符串不隐式转换；
 *  - 请求规则 = 条件含 param/header/时间探针、两个分支是数字字面量且否则分支为 1 的三元节点。
 * 后端 pkg/billingexpr 才是实际扣费依据；这里只做预览，结果标注「模拟」。
 */

export type TokenVar = 'p' | 'c' | 'len' | 'cr' | 'cc' | 'img_cr' | 'cc1h' | 'cc12h' | 'img' | 'img_o' | 'ai' | 'ao';

/** 价格变量（顺序与原版 BILLING_EXTRA_VARS 一致），单位 USD / 百万 Token */
export const PRICE_VARS: { v: TokenVar; field: string; label: string }[] = [
  { v: 'p', field: 'input_unit_cost', label: '输入' },
  { v: 'c', field: 'output_unit_cost', label: '输出' },
  { v: 'cr', field: 'cache_read_unit_cost', label: '缓存读取' },
  { v: 'cc', field: 'cache_create_unit_cost', label: '缓存写入' },
  { v: 'img_cr', field: 'image_cache_unit_cost', label: '图像缓存输入' },
  { v: 'cc1h', field: 'cache_create_1h_unit_cost', label: '缓存写入（1 小时）' },
  { v: 'cc12h', field: 'cache_create_12h_unit_cost', label: '缓存写入（12 小时）' },
  { v: 'img', field: 'image_unit_cost', label: '图像输入' },
  { v: 'img_o', field: 'image_output_unit_cost', label: '图像输出' },
  { v: 'ai', field: 'audio_input_unit_cost', label: '音频输入' },
  { v: 'ao', field: 'audio_output_unit_cost', label: '音频输出' },
];
const TOKEN_VARS = new Set<string>(['len', 'image_count', ...PRICE_VARS.map((x) => x.v)]);
const TIME_FUNCS = ['hour', 'minute', 'weekday', 'month', 'day'] as const;
const FUNCS = new Set<string>(['tier', 'fixed', 'param', 'header', 'has', 'u', 'min', 'max', 'abs', 'ceil', 'floor', ...TIME_FUNCS]);
const ARITY: Record<string, number> = { tier: 2, fixed: 1, param: 1, header: 1, has: 2, u: 1, min: 2, max: 2, abs: 1, ceil: 1, floor: 1, hour: 1, minute: 1, weekday: 1, month: 1, day: 1 };

export type Node =
  | { kind: 'lit'; value: number | string | boolean | null; integer?: boolean; s: number; e: number }
  | { kind: 'var'; name: string; s: number; e: number }
  | { kind: 'un'; op: '!' | '-' | '+'; x: Node; s: number; e: number }
  | { kind: 'bin'; op: string; l: Node; r: Node; s: number; e: number }
  | { kind: 'cond'; c: Node; yes: Node; no: Node; s: number; e: number }
  | { kind: 'call'; name: string; args: Node[]; s: number; e: number };

export type DiagCode = 'syntax' | 'unsupported' | 'missing_context' | 'type' | 'number' | 'limit';
export const DIAG_LABEL: Record<DiagCode, string> = {
  syntax: '表达式语法错误',
  unsupported: '此表达式无法在浏览器中模拟',
  missing_context: '缺少模拟上下文',
  type: '表达式参数类型不匹配',
  number: '计费数值必须是有限的非负数',
  limit: '表达式超出浏览器模拟限制',
};

export class ExprError extends Error {
  constructor(
    public code: DiagCode,
    public detail: string,
  ) {
    super(detail);
  }
}

export interface RequestRule {
  cond: string;
  multiplier: number;
  node: Node;
}

export type Compiled =
  | { status: 'ready'; source: string; body: string; offset: number; ast: Node; vars: Set<string>; rules: RequestRule[] }
  | { status: 'invalid'; code: DiagCode; detail: string };

/* ------------------------------ 词法 ------------------------------ */

type Tok = { t: 'num' | 'str' | 'id' | 'op' | 'end'; v: string; n?: number; int?: boolean; s: number; e: number };

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  if (src.length > 8000) throw new ExprError('limit', '表达式长度超过 8000 字符');
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const s = i;
    if (/[0-9.]/.test(ch) && (ch !== '.' || /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i));
      if (!m) throw new ExprError('syntax', `位置 ${i} 的数字无效`);
      i += m[0].length;
      out.push({ t: 'num', v: m[0], n: Number(m[0]), int: /^\d+$/.test(m[0]), s, e: i });
      continue;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      let str = '';
      while (j < src.length && src[j] !== ch) {
        if (src[j] === '\\') {
          const nx = src[j + 1];
          const map: Record<string, string> = { n: '\n', t: '\t', r: '\r', '\\': '\\', '"': '"', "'": "'" };
          if (nx === undefined) break;
          str += map[nx] ?? nx;
          j += 2;
        } else {
          str += src[j++];
        }
      }
      if (src[j] !== ch) throw new ExprError('syntax', `位置 ${i} 的字符串没有结束引号`);
      i = j + 1;
      out.push({ t: 'str', v: str, s, e: i });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      i += m[0].length;
      out.push({ t: 'id', v: m[0], s, e: i });
      continue;
    }
    const two = src.slice(i, i + 2);
    if (['&&', '||', '==', '!=', '<=', '>='].includes(two)) {
      out.push({ t: 'op', v: two, s, e: i + 2 });
      i += 2;
      continue;
    }
    if ('+-*/%<>!?:(),'.includes(ch)) {
      out.push({ t: 'op', v: ch, s, e: i + 1 });
      i++;
      continue;
    }
    throw new ExprError('syntax', `位置 ${i} 出现无法识别的字符「${ch}」`);
  }
  if (out.length > 2000) throw new ExprError('limit', 'Token 数量超过 2000');
  out.push({ t: 'end', v: '', s: src.length, e: src.length });
  return out;
}

/* ------------------------------ 语法 ------------------------------ */

class Parser {
  private i = 0;
  private depth = 0;
  constructor(private toks: Tok[]) {}
  private peek() {
    return this.toks[this.i];
  }
  private next() {
    return this.toks[this.i++];
  }
  private isOp(v: string) {
    const t = this.peek();
    return t.t === 'op' && t.v === v;
  }
  private expect(v: string) {
    const t = this.next();
    if (t.t !== 'op' || t.v !== v) throw new ExprError('syntax', `位置 ${t.s} 处应为「${v}」`);
    return t;
  }
  parse(): Node {
    const n = this.ternary();
    const t = this.peek();
    if (t.t !== 'end') throw new ExprError('syntax', `位置 ${t.s} 处有多余内容「${t.v}」`);
    return n;
  }
  private guard<T>(f: () => T): T {
    if (++this.depth > 64) throw new ExprError('limit', '嵌套层级超过 64');
    try {
      return f();
    } finally {
      this.depth--;
    }
  }
  private ternary(): Node {
    return this.guard(() => {
      const c = this.or();
      if (!this.isOp('?')) return c;
      this.next();
      const yes = this.ternary();
      this.expect(':');
      const no = this.ternary();
      return { kind: 'cond', c, yes, no, s: c.s, e: no.e };
    });
  }
  private binLevel(ops: string[], sub: () => Node): Node {
    let l = sub();
    while (this.peek().t === 'op' && ops.includes(this.peek().v)) {
      const op = this.next().v;
      const r = sub();
      l = { kind: 'bin', op, l, r, s: l.s, e: r.e };
    }
    return l;
  }
  private or = (): Node => this.binLevel(['||'], this.and);
  private and = (): Node => this.binLevel(['&&'], this.eq);
  private eq = (): Node => this.binLevel(['==', '!='], this.cmp);
  private cmp = (): Node => this.binLevel(['<', '<=', '>', '>='], this.add);
  private add = (): Node => this.binLevel(['+', '-'], this.mul);
  private mul = (): Node => this.binLevel(['*', '/', '%'], this.unary);
  private unary = (): Node =>
    this.guard(() => {
      const t = this.peek();
      if (t.t === 'op' && (t.v === '!' || t.v === '-' || t.v === '+')) {
        this.next();
        const x = this.unary();
        return { kind: 'un', op: t.v as '!' | '-' | '+', x, s: t.s, e: x.e };
      }
      return this.primary();
    });
  private primary(): Node {
    const t = this.next();
    if (t.t === 'num') return { kind: 'lit', value: t.n!, integer: t.int, s: t.s, e: t.e };
    if (t.t === 'str') return { kind: 'lit', value: t.v, s: t.s, e: t.e };
    if (t.t === 'op' && t.v === '(') {
      const n = this.ternary();
      const close = this.expect(')');
      return { ...n, s: t.s, e: close.e };
    }
    if (t.t === 'id') {
      if (t.v === 'true' || t.v === 'false') return { kind: 'lit', value: t.v === 'true', s: t.s, e: t.e };
      if (t.v === 'nil') return { kind: 'lit', value: null, s: t.s, e: t.e };
      if (this.isOp('(')) {
        this.next();
        const args: Node[] = [];
        if (!this.isOp(')')) {
          args.push(this.ternary());
          while (this.isOp(',')) {
            this.next();
            args.push(this.ternary());
          }
        }
        const close = this.expect(')');
        if (!FUNCS.has(t.v)) throw new ExprError('unsupported', `不支持的函数 ${t.v}()`);
        if (ARITY[t.v] !== args.length) throw new ExprError('syntax', `${t.v}() 需要 ${ARITY[t.v]} 个参数，实际 ${args.length} 个`);
        return { kind: 'call', name: t.v, args, s: t.s, e: close.e };
      }
      return { kind: 'var', name: t.v, s: t.s, e: t.e };
    }
    throw new ExprError('syntax', t.t === 'end' ? '表达式意外结束' : `位置 ${t.s} 处不应出现「${t.v}」`);
  }
}

function walk(n: Node, f: (n: Node) => void) {
  f(n);
  if (n.kind === 'un') walk(n.x, f);
  else if (n.kind === 'bin') {
    walk(n.l, f);
    walk(n.r, f);
  } else if (n.kind === 'cond') {
    walk(n.c, f);
    walk(n.yes, f);
    walk(n.no, f);
  } else if (n.kind === 'call') n.args.forEach((a) => walk(a, f));
}

const PROBES = new Set<string>(['param', 'header', 'has', ...TIME_FUNCS]);
function hasProbe(n: Node) {
  let found = false;
  walk(n, (x) => {
    if (x.kind === 'call' && PROBES.has(x.name)) found = true;
  });
  return found;
}
const numLit = (n: Node) => (n.kind === 'lit' && typeof n.value === 'number' ? n.value : n.kind === 'un' && n.op === '-' && n.x.kind === 'lit' && typeof n.x.value === 'number' ? -n.x.value : null);

const cache = new Map<string, Compiled>();

export function compile(source: string): Compiled {
  const hit = cache.get(source);
  if (hit) return hit;
  let result: Compiled;
  try {
    const m = /^\s*v(\d+):/.exec(source);
    if (m && m[1] !== '1') throw new ExprError('unsupported', `表达式版本 v${m[1]}`);
    const offset = m ? m[0].length : 0;
    const body = source.slice(offset);
    if (!body.trim()) throw new ExprError('syntax', '表达式为空');
    const ast = new Parser(lex(body)).parse();
    const vars = new Set<string>();
    const rules: RequestRule[] = [];
    walk(ast, (n) => {
      if (n.kind === 'var') {
        if (!TOKEN_VARS.has(n.name)) throw new ExprError('unsupported', `未知变量 ${n.name}`);
        vars.add(n.name);
      }
      if (n.kind === 'cond' && hasProbe(n.c)) {
        const y = numLit(n.yes);
        const no = numLit(n.no);
        if (y !== null && no === 1) rules.push({ cond: body.slice(n.c.s, n.c.e).trim(), multiplier: y, node: n });
      }
    });
    result = { status: 'ready', source, body, offset, ast, vars, rules };
  } catch (e) {
    result = e instanceof ExprError ? { status: 'invalid', code: e.code, detail: e.detail } : { status: 'invalid', code: 'syntax', detail: String(e) };
  }
  if (cache.size > 128) cache.clear();
  cache.set(source, result);
  return result;
}

/* ------------------------------ 求值 ------------------------------ */

export interface SimContext {
  tokens?: Partial<Record<TokenVar, number>>;
  imageCount?: number;
  request?: { body?: unknown; headers?: Record<string, string> };
  usage?: Record<string, unknown>;
  now?: Date;
}

export type EvalResult =
  | { status: 'success'; cost: number; matchedTier: string; billingUnit: 'token' | 'request'; fixedPrice?: number; rules: { cond: string; multiplier: number; matched: boolean }[] }
  | { status: 'invalid'; code: DiagCode; detail: string };

type V = number | string | boolean | null | object;

function timeIn(now: Date, zone: string): Record<(typeof TIME_FUNCS)[number], number> {
  const utc = { hour: now.getUTCHours(), minute: now.getUTCMinutes(), weekday: now.getUTCDay(), month: now.getUTCMonth() + 1, day: now.getUTCDate() };
  if (zone === 'Local') throw new ExprError('unsupported', 'Local 时区依赖服务端进程，浏览器无法模拟');
  if (!zone || !/^[A-Z][A-Za-z0-9_+-]*(?:\/[A-Z][A-Za-z0-9_+-]*)*$/.test(zone)) return utc;
  try {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', hour: 'numeric', minute: 'numeric', weekday: 'short', month: 'numeric', day: 'numeric' });
    const p = Object.fromEntries(f.formatToParts(now).map((x) => [x.type, x.value]));
    return { hour: Number(p.hour), minute: Number(p.minute), weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), month: Number(p.month), day: Number(p.day) };
  } catch {
    return utc;
  }
}

/** param 路径：a.b、items.0.price、items.#（长度）、\. 转义；不存在或 null → nil */
export function readPath(body: unknown, rawPath: string): V {
  const path = rawPath.trim();
  if (!path) return null;
  const parts: string[] = [];
  let cur = '';
  for (let i = 0; i < path.length; i++) {
    if (path[i] === '\\' && i + 1 < path.length) cur += path[++i];
    else if (path[i] === '.') {
      parts.push(cur);
      cur = '';
    } else cur += path[i];
  }
  parts.push(cur);
  let node: unknown = body;
  for (const part of parts) {
    if (/[*?|]/.test(part)) throw new ExprError('unsupported', `param 路径不支持通配/查询：${part}`);
    if (part === '#' && Array.isArray(node)) return node.length;
    if (Array.isArray(node) && /^\d+$/.test(part)) node = node[Number(part)];
    else if (node && typeof node === 'object' && !Array.isArray(node) && Object.prototype.hasOwnProperty.call(node, part)) node = (node as Record<string, unknown>)[part];
    else return null;
  }
  return node === undefined ? null : (node as V);
}

const show = (v: V) => (typeof v === 'string' ? v : v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v));

class Runtime {
  matchedTier = '';
  billingUnit: 'token' | 'request' = 'token';
  fixedPrice?: number;
  matched = new Set<Node>();
  private headers = new Map<string, string>();
  private zones = new Map<string, Record<string, number>>();
  private depth = 0;
  private now: Date;
  constructor(private ctx: SimContext) {
    this.now = ctx.now ?? new Date();
    for (const [k, v] of Object.entries(ctx.request?.headers ?? {})) {
      if (typeof v !== 'string') throw new ExprError('type', '请求头的值必须是字符串');
      const key = k.trim().toLowerCase();
      if (key && v.trim()) this.headers.set(key, v.trim());
    }
  }
  ev(n: Node): { v: V; int?: boolean } {
    if (++this.depth > 256) throw new ExprError('limit', '求值深度超过 256');
    try {
      const r = this.node(n);
      if (typeof r.v === 'number' && !Number.isFinite(r.v)) throw new ExprError('number', '结果不是有限数值');
      return r;
    } finally {
      this.depth--;
    }
  }
  bool(n: Node) {
    const v = this.ev(n).v;
    if (typeof v !== 'boolean') throw new ExprError('type', '条件必须是布尔值');
    return v;
  }
  num(n: Node) {
    const r = this.ev(n);
    if (typeof r.v !== 'number') throw new ExprError('type', '这里需要数值');
    return r as { v: number; int?: boolean };
  }
  str(n: Node) {
    const v = this.ev(n).v;
    if (typeof v !== 'string') throw new ExprError('type', '这里需要字符串');
    return v;
  }
  private node(n: Node): { v: V; int?: boolean } {
    switch (n.kind) {
      case 'lit':
        return { v: n.value, int: n.integer };
      case 'var': {
        if (n.name === 'image_count') {
          const c = this.ctx.imageCount ?? 1;
          if (!Number.isInteger(c) || c < 1 || c > 128) throw new ExprError('number', 'image_count 必须是 1–128 的整数');
          return { v: c };
        }
        const v = this.ctx.tokens?.[n.name as TokenVar];
        if (v === undefined) throw new ExprError('missing_context', `变量 ${n.name}`);
        if (typeof v !== 'number' || v < 0 || !Number.isFinite(v)) throw new ExprError('number', n.name);
        return { v };
      }
      case 'cond': {
        const c = this.bool(n.c);
        if (c) this.matched.add(n);
        return this.ev(c ? n.yes : n.no);
      }
      case 'un': {
        if (n.op === '!') return { v: !this.bool(n.x) };
        const x = this.num(n.x);
        return { v: n.op === '-' ? -x.v : x.v, int: x.int };
      }
      case 'bin':
        return this.bin(n);
      case 'call':
        return this.call(n);
    }
  }
  private bin(n: Extract<Node, { kind: 'bin' }>): { v: V; int?: boolean } {
    if (n.op === '&&') return { v: this.bool(n.l) && this.bool(n.r) };
    if (n.op === '||') return { v: this.bool(n.l) || this.bool(n.r) };
    const L = this.ev(n.l);
    const R = this.ev(n.r);
    const a = L.v;
    const b = R.v;
    if (n.op === '==' || n.op === '!=') {
      if (a !== null && b !== null && (typeof a === 'object' || typeof b === 'object')) throw new ExprError('unsupported', '对象比较');
      return { v: n.op === '==' ? a === b : a !== b };
    }
    if (typeof a === 'string' && typeof b === 'string') {
      if (n.op === '+') return { v: a + b };
      if (n.op === '<') return { v: a < b };
      if (n.op === '<=') return { v: a <= b };
      if (n.op === '>') return { v: a > b };
      if (n.op === '>=') return { v: a >= b };
    }
    if (typeof a !== 'number' || typeof b !== 'number') throw new ExprError('type', `运算符 ${n.op} 两侧类型不匹配`);
    const int = Boolean(L.int && R.int);
    switch (n.op) {
      case '<':
        return { v: a < b };
      case '<=':
        return { v: a <= b };
      case '>':
        return { v: a > b };
      case '>=':
        return { v: a >= b };
      case '+':
        return { v: a + b, int };
      case '-':
        return { v: a - b, int };
      case '*':
        return { v: a * b, int };
      case '/':
        return { v: a / b };
      case '%':
        if (!int) throw new ExprError('type', '取模要求整数');
        return { v: a % b, int: true };
    }
    throw new ExprError('unsupported', n.op);
  }
  private call(n: Extract<Node, { kind: 'call' }>): { v: V; int?: boolean } {
    const a = n.args;
    switch (n.name) {
      case 'fixed': {
        const amount = this.num(a[0]).v;
        this.billingUnit = 'request';
        this.fixedPrice = amount;
        return { v: amount * 1_000_000 };
      }
      case 'tier': {
        const name = this.str(a[0]);
        const v = this.num(a[1]).v;
        this.matchedTier = name;
        return { v };
      }
      case 'param':
        if (!this.ctx.request) throw new ExprError('missing_context', '请求体');
        return { v: readPath(this.ctx.request.body, this.str(a[0])) };
      case 'header':
        if (!this.ctx.request) throw new ExprError('missing_context', '请求头');
        return { v: this.headers.get(this.str(a[0]).trim().toLowerCase()) ?? '' };
      case 'u': {
        const k = this.str(a[0]);
        if (!this.ctx.usage) throw new ExprError('missing_context', '任务用量');
        return { v: Object.prototype.hasOwnProperty.call(this.ctx.usage, k) ? ((this.ctx.usage[k] as V) ?? null) : null };
      }
      case 'has': {
        const src = this.ev(a[0]).v;
        const sub = this.str(a[1]);
        return { v: src !== null && sub !== '' && show(src).includes(sub) };
      }
      case 'min':
        return { v: Math.min(this.num(a[0]).v, this.num(a[1]).v) };
      case 'max':
        return { v: Math.max(this.num(a[0]).v, this.num(a[1]).v) };
      case 'abs':
        return { v: Math.abs(this.num(a[0]).v) };
      case 'floor':
        return { v: Math.floor(this.num(a[0]).v) };
      case 'ceil':
        return { v: Math.ceil(this.num(a[0]).v) };
    }
    const zone = this.str(a[0]).trim();
    let t = this.zones.get(zone);
    if (!t) {
      t = timeIn(this.now, zone);
      this.zones.set(zone, t);
    }
    return { v: t[n.name], int: true };
  }
}

export function evaluate(source: string, ctx: SimContext = {}): EvalResult {
  const c = compile(source);
  if (c.status !== 'ready') return c;
  try {
    for (const [k, v] of Object.entries(ctx.tokens ?? {})) {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new ExprError('number', k);
    }
    const rt = new Runtime(ctx);
    const r = rt.ev(c.ast).v;
    if (typeof r !== 'number') throw new ExprError('type', '表达式结果必须是数值');
    if (r < 0) throw new ExprError('number', '结果为负数');
    return {
      status: 'success',
      cost: r,
      matchedTier: rt.matchedTier,
      billingUnit: rt.billingUnit,
      fixedPrice: rt.fixedPrice,
      rules: c.rules.map((x) => ({ cond: x.cond, multiplier: x.multiplier, matched: rt.matched.has(x.node) })),
    };
  } catch (e) {
    return e instanceof ExprError ? { status: 'invalid', code: e.code, detail: e.detail } : { status: 'invalid', code: 'syntax', detail: String(e) };
  }
}

/* ------------------------------ 基础价 × 请求规则 ------------------------------ */

/** 按顶层 `*` 拆分（忽略括号与字符串内部） */
function splitTopMul(src: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === '*' && depth === 0) {
      parts.push(src.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(src.slice(start).trim());
  return parts;
}

function unwrap(s: string): string {
  let x = s.trim();
  while (x.startsWith('(') && x.endsWith(')')) {
    let depth = 0;
    let wraps = true;
    for (let i = 0; i < x.length; i++) {
      if (x[i] === '(') depth++;
      else if (x[i] === ')') depth--;
      if (depth === 0 && i < x.length - 1) {
        wraps = false;
        break;
      }
    }
    if (!wraps) break;
    x = x.slice(1, -1).trim();
  }
  return x;
}

/** 原版 splitBillingExprAndRequestRules：无法无损拆分时整体视为基础表达式 */
export function splitRules(expr: string): { base: string; rules: string } {
  const t = (expr || '').trim();
  if (!t) return { base: '', rules: '' };
  const parts = splitTopMul(t);
  if (parts.length <= 1) return { base: t, rules: '' };
  const ruleParts: string[] = [];
  const baseParts: string[] = [];
  for (const p of parts) {
    const c = compile(unwrap(p));
    if (c.status === 'ready' && c.ast.kind === 'cond' && c.rules.some((r) => r.node === c.ast)) ruleParts.push(p);
    else baseParts.push(p);
  }
  const qty = baseParts.filter((p) => unwrap(p) === 'image_count');
  if (!ruleParts.length || baseParts.length - qty.length !== 1) return { base: t, rules: '' };
  return { base: baseParts.map(unwrap).join(' * '), rules: ruleParts.join(' * ') };
}

export function combineRules(base: string, rules: string): string {
  const b = base.trim();
  const r = rules.trim();
  if (!b) return '';
  return r ? `(${b}) * ${r}` : b;
}

/* ------------------------------ 可视化阶梯（原版 tier-expr.ts） ------------------------------ */

export interface TierCond {
  v: 'p' | 'c' | 'len';
  op: '<' | '<=' | '>' | '>=';
  value: string;
}

export interface Tier {
  label: string;
  conditions: TierCond[];
  unit: 'token' | 'request';
  /** unit=request 时的 USD / 次 */
  fixed: string;
  /** 变量 → USD / 百万 Token（空 = 不计） */
  prices: Partial<Record<TokenVar, string>>;
}

export const emptyTier = (label = 'base'): Tier => ({ label, conditions: [], unit: 'token', fixed: '', prices: { p: '0', c: '0' } });

const fmtNum = (s: string | undefined) => {
  const n = Number(s);
  return Number.isFinite(n) ? String(n) : '0';
};

function tierBody(t: Tier): string {
  if (t.unit === 'request') return `fixed(${fmtNum(t.fixed)})`;
  const parts = [`p * ${fmtNum(t.prices.p)}`, `c * ${fmtNum(t.prices.c)}`];
  for (const pv of PRICE_VARS.slice(2)) {
    const raw = t.prices[pv.v];
    if (raw !== undefined && raw !== '' && Number(raw) !== 0) parts.push(`${pv.v} * ${fmtNum(raw)}`);
  }
  return parts.join(' + ');
}

const quote = (s: string) => JSON.stringify(s);
const condStr = (cs: TierCond[]) =>
  cs
    .filter((c) => c.value.trim() !== '')
    .map((c) => `${c.v} ${c.op} ${fmtNum(c.value)}`)
    .join(' && ');

export function tiersToExpr(tiers: Tier[]): string {
  if (!tiers.length) return 'p * 0 + c * 0';
  if (tiers.length === 1) {
    const t = tiers[0];
    const body = `tier(${quote(t.label || 'default')}, ${tierBody(t)})`;
    const c = condStr(t.conditions);
    return c ? `${c} ? ${body} : p * 0 + c * 0` : body;
  }
  return tiers
    .map((t, i) => {
      const body = `tier(${quote(t.label || `tier_${i + 1}`)}, ${tierBody(t)})`;
      const c = condStr(t.conditions);
      return i < tiers.length - 1 && c ? `${c} ? ${body}` : body;
    })
    .join(' : ');
}

/** 只在能无损重建时返回阶梯；否则 null（编辑器保留原文） */
export function exprToTiers(expr: string): Tier[] | null {
  let body = (expr || '').trim();
  if (!body) return null;
  const vm = /^v1:([\s\S]*)$/.exec(body);
  if (vm) body = vm[1].trim();
  const num = '([\\d.eE+-]+)';
  const extra = PRICE_VARS.slice(2)
    .map((pv) => `(?:\\s*\\+\\s*${pv.v}\\s*\\*\\s*${num})?`)
    .join('');
  const tokenBody = `p\\s*\\*\\s*${num}\\s*\\+\\s*c\\s*\\*\\s*${num}${extra}`;
  const cond = '((?:(?:p|c|len)\\s*(?:<=|>=|<|>)\\s*[\\d.eE+]+)(?:\\s*&&\\s*(?:p|c|len)\\s*(?:<=|>=|<|>)\\s*[\\d.eE+]+)*)';
  const re = new RegExp(`(?:${cond}\\s*\\?\\s*)?tier\\("((?:[^"\\\\]|\\\\.)*)",\\s*(?:fixed\\(${num}\\)|${tokenBody})\\)`, 'g');
  const tiers: Tier[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    const conditions: TierCond[] = [];
    if (m[1]) {
      for (const part of m[1].split(/\s*&&\s*/)) {
        const cm = /^(p|c|len)\s*(<=|>=|<|>)\s*([\d.eE+]+)$/.exec(part.trim());
        if (cm) conditions.push({ v: cm[1] as TierCond['v'], op: cm[2] as TierCond['op'], value: String(Number(cm[3])) });
      }
    }
    let label: string;
    try {
      label = JSON.parse(`"${m[2]}"`) as string;
    } catch {
      return null;
    }
    if (m[3] !== undefined) {
      tiers.push({ label, conditions, unit: 'request', fixed: String(Number(m[3])), prices: { p: '0', c: '0' } });
    } else {
      const prices: Tier['prices'] = { p: String(Number(m[4])), c: String(Number(m[5])) };
      PRICE_VARS.slice(2).forEach((pv, i) => {
        const raw = m![6 + i];
        if (raw !== undefined) prices[pv.v] = String(Number(raw));
      });
      tiers.push({ label, conditions, unit: 'token', fixed: '', prices });
    }
  }
  if (!tiers.length) return null;
  return tiersToExpr(tiers).replace(/\s+/g, '') === body.replace(/\s+/g, '') ? tiers : null;
}

/* ------------------------------ 请求规则构造 ------------------------------ */

export type RuleSource = 'param' | 'header' | 'time';

/** 生成一条 `(条件 ? 倍率 : 1)`；返回 null 表示输入不完整 */
export function buildRule(r: { source: RuleSource; path: string; op: string; value: string; tz: string; fn: string; multiplier: string }): string | null {
  const m = Number(r.multiplier);
  if (!Number.isFinite(m) || m < 0 || r.multiplier.trim() === '') return null;
  const lit = (v: string) => (/^-?\d+(\.\d+)?$/.test(v.trim()) || v.trim() === 'true' || v.trim() === 'false' ? v.trim() : JSON.stringify(v));
  let cond: string;
  if (r.source === 'time') {
    if (!/^\d+$/.test(r.value.trim())) return null;
    cond = `${r.fn}(${JSON.stringify(r.tz || 'Asia/Shanghai')}) ${r.op} ${r.value.trim()}`;
  } else {
    if (!r.path.trim()) return null;
    const probe = `${r.source}(${JSON.stringify(r.path.trim())})`;
    if (r.op === 'exists') cond = r.source === 'header' ? `${probe} != ""` : `${probe} != nil`;
    else if (r.op === 'contains') cond = `has(${probe}, ${JSON.stringify(r.value)})`;
    else cond = `${probe} ${r.op} ${lit(r.value)}`;
  }
  return `(${cond} ? ${m} : 1)`;
}
