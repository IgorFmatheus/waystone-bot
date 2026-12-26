import { randomInt } from 'node:crypto';
import { UserError } from '../common/errors.js';

export class FormulaError extends UserError {
  override name = 'FormulaError';
}

/** Limites das fórmulas livres, para que uma rolagem não pese no Foundry. */
export const FORMULA_LIMITS = {
  maxLength: 120,
  maxDice: 100,
  maxFaces: 1000,
  maxNumber: 1_000_000,
  maxDepth: 10,
} as const;

type BinaryOp = '+' | '-' | '*' | '/';

export type FormulaNode =
  | { kind: 'number'; value: number }
  | { kind: 'dice'; count: number; faces: number; keep?: { mode: 'h' | 'l'; n: number } }
  | { kind: 'negate'; operand: FormulaNode }
  | { kind: 'binary'; op: BinaryOp; left: FormulaNode; right: FormulaNode }
  | { kind: 'group'; inner: FormulaNode };

export interface ParsedFormula {
  /** Fórmula normalizada; é ela que segue para o Foundry. */
  formula: string;
  ast: FormulaNode;
  diceCount: number;
}

export interface DiceRoll {
  notation: string;
  results: { value: number; kept: boolean }[];
}

export interface FormulaResult {
  formula: string;
  total: number;
  dice: DiceRoll[];
}

/** Devolve um inteiro de 1 até `faces`. */
export type Rng = (faces: number) => number;

export const secureRng: Rng = (faces) => randomInt(1, faces + 1);

/**
 * Valida uma fórmula no formato aceito pelo Foundry, restrita a dados (`2d6`, `4d6kh3`,
 * `2d20kl1`), inteiros, `+ - * /` e parênteses. Qualquer outra coisa é recusada.
 */
export function parseFormula(input: string): ParsedFormula {
  const source = input.trim().toLowerCase();
  if (source === '') throw new FormulaError('Informe uma fórmula, como 1d20 + 3.');
  if (source.length > FORMULA_LIMITS.maxLength) {
    throw new FormulaError(`A fórmula pode ter até ${FORMULA_LIMITS.maxLength} caracteres.`);
  }
  const parser = new Parser(source);
  const ast = parser.parse();
  return { formula: format(ast), ast, diceCount: parser.diceCount };
}

export function evaluateFormula(parsed: ParsedFormula, rng: Rng = secureRng): FormulaResult {
  const dice: DiceRoll[] = [];
  const total = evaluate(parsed.ast, rng, dice);
  return { formula: parsed.formula, total, dice };
}

export function rollFormula(input: string, rng?: Rng): FormulaResult {
  return evaluateFormula(parseFormula(input), rng);
}

class Parser {
  diceCount = 0;
  private pos = 0;
  private depth = 0;

  constructor(private readonly src: string) {}

  parse(): FormulaNode {
    const node = this.expr();
    this.skipSpaces();
    if (this.pos < this.src.length) throw this.unexpected();
    return node;
  }

  private expr(): FormulaNode {
    let left = this.term();
    for (let op = this.operator('+', '-'); op; op = this.operator('+', '-')) {
      left = { kind: 'binary', op, left, right: this.term() };
    }
    return left;
  }

  private term(): FormulaNode {
    let left = this.factor();
    for (let op = this.operator('*', '/'); op; op = this.operator('*', '/')) {
      left = { kind: 'binary', op, left, right: this.factor() };
    }
    return left;
  }

  private factor(): FormulaNode {
    this.skipSpaces();
    if (this.src[this.pos] === '-') {
      this.pos++;
      return { kind: 'negate', operand: this.factor() };
    }
    return this.primary();
  }

  private primary(): FormulaNode {
    this.skipSpaces();
    const char = this.src[this.pos];
    if (char === '(') {
      this.pos++;
      if (++this.depth > FORMULA_LIMITS.maxDepth) {
        throw new FormulaError('A fórmula tem parênteses demais.');
      }
      const inner = this.expr();
      this.skipSpaces();
      if (this.src[this.pos] !== ')') throw new FormulaError('Falta fechar um parêntese.');
      this.pos++;
      this.depth--;
      return { kind: 'group', inner };
    }
    if (char === 'd' || isDigit(char)) return this.diceOrNumber();
    throw this.unexpected();
  }

  private diceOrNumber(): FormulaNode {
    const count = this.integer();
    if (this.src[this.pos] !== 'd') {
      // primary() só chega aqui com um dígito ou um "d"
      return { kind: 'number', value: count ?? 0 };
    }
    this.pos++;
    const faces = this.integer();
    if (faces === undefined) {
      throw new FormulaError('Informe as faces do dado, como em 1d20.');
    }
    const dice = count ?? 1;
    if (dice < 1) throw new FormulaError('Role pelo menos um dado.');
    if (faces < 1 || faces > FORMULA_LIMITS.maxFaces) {
      throw new FormulaError(`Os dados podem ter de 1 a ${FORMULA_LIMITS.maxFaces} faces.`);
    }
    this.diceCount += dice;
    if (this.diceCount > FORMULA_LIMITS.maxDice) {
      throw new FormulaError(`Uma rolagem pode ter até ${FORMULA_LIMITS.maxDice} dados.`);
    }
    return { kind: 'dice', count: dice, faces, ...this.keep(dice) };
  }

  private keep(dice: number): { keep?: { mode: 'h' | 'l'; n: number } } {
    if (this.src[this.pos] !== 'k') return {};
    this.pos++;
    let mode: 'h' | 'l' = 'h';
    const next = this.src[this.pos];
    if (next === 'h' || next === 'l') {
      mode = next;
      this.pos++;
    }
    const n = this.integer() ?? 1;
    if (n < 1 || n > dice) {
      throw new FormulaError(`Só é possível manter de 1 a ${dice} dados.`);
    }
    return { keep: { mode, n } };
  }

  private integer(): number | undefined {
    const start = this.pos;
    while (isDigit(this.src[this.pos])) this.pos++;
    if (this.pos === start) return undefined;
    const value = Number(this.src.slice(start, this.pos));
    if (value > FORMULA_LIMITS.maxNumber) {
      throw new FormulaError(`Os números podem ir até ${FORMULA_LIMITS.maxNumber}.`);
    }
    return value;
  }

  private operator<T extends BinaryOp>(...ops: T[]): T | undefined {
    this.skipSpaces();
    const char = this.src[this.pos] as T;
    if (!ops.includes(char)) return undefined;
    this.pos++;
    return char;
  }

  private skipSpaces() {
    while (this.src[this.pos] === ' ') this.pos++;
  }

  private unexpected(): FormulaError {
    const char = this.src[this.pos];
    return new FormulaError(
      char === undefined ? 'A fórmula está incompleta.' : `Não entendi "${char}" na fórmula.`,
    );
  }
}

function isDigit(char: string | undefined): boolean {
  return char !== undefined && char >= '0' && char <= '9';
}

function format(node: FormulaNode): string {
  switch (node.kind) {
    case 'number':
      return String(node.value);
    case 'dice':
      return `${node.count}d${node.faces}${node.keep ? `k${node.keep.mode}${node.keep.n}` : ''}`;
    case 'negate':
      return `-${format(node.operand)}`;
    case 'binary':
      return `${format(node.left)} ${node.op} ${format(node.right)}`;
    case 'group':
      return `(${format(node.inner)})`;
  }
}

function evaluate(node: FormulaNode, rng: Rng, dice: DiceRoll[]): number {
  switch (node.kind) {
    case 'number':
      return node.value;
    case 'dice':
      return rollDice(node, rng, dice);
    case 'negate':
      return -evaluate(node.operand, rng, dice);
    case 'group':
      return evaluate(node.inner, rng, dice);
    case 'binary': {
      const left = evaluate(node.left, rng, dice);
      const right = evaluate(node.right, rng, dice);
      switch (node.op) {
        case '+':
          return left + right;
        case '-':
          return left - right;
        case '*':
          return left * right;
        case '/':
          if (right === 0) throw new FormulaError('A fórmula tem uma divisão por zero.');
          return left / right;
      }
    }
  }
}

function rollDice(
  node: Extract<FormulaNode, { kind: 'dice' }>,
  rng: Rng,
  dice: DiceRoll[],
): number {
  const values = Array.from({ length: node.count }, () => rng(node.faces));
  const kept = new Set(values.map((_, i) => i));
  if (node.keep) {
    const { mode, n } = node.keep;
    const order = values
      .map((value, i) => ({ value, i }))
      .sort((a, b) => (mode === 'h' ? b.value - a.value : a.value - b.value));
    kept.clear();
    order.slice(0, n).forEach(({ i }) => kept.add(i));
  }
  dice.push({
    notation: format(node),
    results: values.map((value, i) => ({ value, kept: kept.has(i) })),
  });
  return values.reduce((sum, value, i) => (kept.has(i) ? sum + value : sum), 0);
}
