// Tests whose title promises a check that no assertion makes: read from the syntax tree.
import ts from 'typescript';

export interface Source {
  path: string;
  text: string;
}

const parse = ({ path, text }: Source) =>
  ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

const walk = (node: ts.Node, visit: (node: ts.Node) => void) => {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
};

/** `it`, `it.each(…)`, `test.only` … → "it" / "test" / undefined. */
function testCall(call: ts.CallExpression): { kind: string; each?: ts.CallExpression } | undefined {
  let target: ts.Expression = call.expression;
  let each: ts.CallExpression | undefined;
  if (ts.isCallExpression(target)) {
    each = target;
    target = target.expression;
  } else if (ts.isTaggedTemplateExpression(target)) target = target.tag;
  const chain: string[] = [];
  while (ts.isPropertyAccessExpression(target)) {
    chain.unshift(target.name.text);
    target = target.expression;
  }
  if (!ts.isIdentifier(target) || !/^(it|test|describe)$/.test(target.text)) return undefined;
  if (chain.some((part) => /^(skip|todo|step|use|beforeEach|afterEach|setTimeout)$/.test(part))) {
    return undefined;
  }
  const kind = chain.includes('describe') ? 'describe' : target.text;
  return { kind, ...(each && chain.at(-1) === 'each' ? { each } : {}) };
}

/** The line vitest gives a test: where the title is handed over, behind the table of `.each`. */
const lineOf = (file: ts.SourceFile, node: ts.Node, each?: ts.CallExpression) =>
  file.getLineAndCharacterOfPosition(each ? each.getEnd() : node.getStart()).line + 1;

const calledName = (call: ts.CallExpression) => {
  let target: ts.Expression = call.expression;
  while (ts.isPropertyAccessExpression(target) || ts.isCallExpression(target)) {
    target = target.expression;
  }
  return ts.isIdentifier(target) ? target.text : '';
};

/**
 * The names of the functions, anywhere in the sources, that assert — directly or through others.
 * `sure`: only those that assert whatever way they run.
 */
export function assertingHelpers(sources: readonly Source[], sure = false): Set<string> {
  const bodies = new Map<string, ts.Node>();
  for (const source of sources) {
    walk(parse(source), (node) => {
      if (ts.isFunctionDeclaration(node) && node.name && node.body) {
        bodies.set(node.name.text, node.body);
      } else if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer &&
        (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
      ) {
        bodies.set(node.name.text, node.initializer.body);
      }
    });
  }
  const asserting = new Set<string>();
  for (let grown = true; grown;) {
    grown = false;
    for (const [name, body] of bodies) {
      if (!asserting.has(name) && asserts(body, asserting, sure)) {
        asserting.add(name);
        grown = true;
      }
    }
  }
  return asserting;
}

/** The root of a chain is `expect(…)`, `expect.soft(…)` or `expect.poll(…)`. */
function onExpect(node: ts.Expression): boolean {
  if (ts.isPropertyAccessExpression(node)) return onExpect(node.expression);
  if (!ts.isCallExpression(node)) return false;
  return isExpectCall(node) || onExpect(node.expression);
}

function isExpectCall(node: ts.CallExpression): boolean {
  const target = node.expression;
  if (ts.isIdentifier(target)) return target.text === 'expect';
  return (
    ts.isPropertyAccessExpression(target) &&
    ts.isIdentifier(target.expression) &&
    target.expression.text === 'expect' &&
    /^(soft|poll)$/.test(target.name.text)
  );
}

/** A call that checks something: a matcher behind `expect(…)`, `expect.fail()`, `assertX(…)`. */
function isAssertion(node: ts.CallExpression): boolean {
  const target = node.expression;
  if (ts.isPropertyAccessExpression(target)) {
    if (onExpect(target.expression)) return true;
    const root = target.expression;
    return (
      ts.isIdentifier(root) &&
      ((root.text === 'expect' && /^(fail|unreachable)$/.test(target.name.text)) ||
        /^assert/.test(root.text))
    );
  }
  return ts.isIdentifier(target) && /^(assert|expect[A-Z])/.test(target.text);
}

/** `expect(x);` checks nothing, but counts as an assertion when it runs. */
export function bareExpects(source: Source): { path: string; line: number; title: string }[] {
  const file = parse(source);
  const found: { path: string; line: number; title: string }[] = [];
  walk(file, (node) => {
    if (!ts.isCallExpression(node) || !isExpectCall(node)) return;
    if (ts.isPropertyAccessExpression(node.parent)) return;
    found.push({ path: source.path, line: lineOf(file, node), title: node.getText().slice(0, 80) });
  });
  return found;
}

/** Whether a node asserts; `sure`: whatever way it runs, not only in one branch or per list entry. */
function asserts(node: ts.Node, helpers: ReadonlySet<string>, sure: boolean): boolean {
  const inside = (part: ts.Node | undefined) => part !== undefined && asserts(part, helpers, sure);
  if (sure) {
    // `a?.(…)` may call nothing.
    if (ts.isCallExpression(node) && ts.isOptionalChain(node)) return false;
  }
  if (ts.isCallExpression(node)) {
    if (isAssertion(node)) return true;
    const name = calledName(node);
    if (name !== 'expect' && helpers.has(name)) return true;
  }
  if (sure) {
    // A callback may never be called; a step of Playwright always is.
    if (
      (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
      ts.isCallExpression(node.parent) &&
      !/^test\.step$/.test(node.parent.expression.getText())
    ) {
      return overFilledList(node.parent) && inside(node.body);
    }
    // One branch of two, or a loop that may not run, does not count.
    if (ts.isIfStatement(node)) {
      return inside(node.expression) || (inside(node.thenStatement) && inside(node.elseStatement));
    }
    if (ts.isConditionalExpression(node)) {
      return inside(node.condition) || (inside(node.whenTrue) && inside(node.whenFalse));
    }
    if (ts.isBinaryExpression(node) && /^(&&|\|\||\?\?)$/.test(node.operatorToken.getText())) {
      return inside(node.left);
    }
    if (ts.isForOfStatement(node)) return filledList(node.expression) && inside(node.statement);
    if (ts.isForStatement(node)) return countsUp(node) && inside(node.statement);
    if (ts.isForInStatement(node) || ts.isCatchClause(node)) return false;
    if (ts.isWhileStatement(node)) return inside(node.expression);
    if (ts.isSwitchStatement(node)) return inside(node.expression);
  }
  return ts.forEachChild(node, (child) => asserts(child, helpers, sure) || undefined) === true;
}

/** `[…].map(…)`, `[…].forEach(…)` over a list with entries. */
const overFilledList = (call: ts.CallExpression) =>
  ts.isPropertyAccessExpression(call.expression) &&
  /^(map|flatMap|forEach)$/.test(call.expression.name.text) &&
  filledList(call.expression.expression);

/** `for (let i = 0; i < 3; …)`: a loop whose first round is certain. */
function countsUp(node: ts.ForStatement): boolean {
  const start =
    node.initializer && ts.isVariableDeclarationList(node.initializer)
      ? node.initializer.declarations[0]?.initializer
      : undefined;
  const end = node.condition;
  if (!start || !end || !ts.isBinaryExpression(end)) return false;
  if (!ts.isNumericLiteral(start) || !ts.isNumericLiteral(end.right)) return false;
  const [from, to] = [Number(start.text), Number(end.right.text)];
  return end.operatorToken.getText() === '<'
    ? from < to
    : end.operatorToken.getText() === '<=' && from <= to;
}

/** A list written out with entries, or a constant of the same file written out so. */
function filledList(node: ts.Expression): boolean {
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return filledList(node.expression);
  if (ts.isArrayLiteralExpression(node)) return node.elements.some((e) => !ts.isSpreadElement(e));
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const name = node.expression.name.text;
    if (/^(entries|keys|values)$/.test(name)) {
      const [first] = node.arguments;
      return first !== undefined && filledList(first);
    }
    if (/^(map|entries)$/.test(name)) return filledList(node.expression.expression);
    return false;
  }
  if (ts.isObjectLiteralExpression(node)) return node.properties.length > 0;
  if (ts.isIdentifier(node)) {
    let value: ts.Expression | undefined;
    walk(node.getSourceFile(), (inner) => {
      if (
        ts.isVariableDeclaration(inner) &&
        ts.isIdentifier(inner.name) &&
        inner.name.text === node.text
      ) {
        value = inner.initializer;
      }
    });
    return value !== undefined && value !== node && filledList(value);
  }
  return false;
}

export interface Finding {
  path: string;
  line: number;
  title: string;
  /** `open`: whether it asserts shows only when it runs (unit tests: `expect.requireAssertions`). */
  why: 'empty table' | 'no assertion' | 'open';
}

/** A `return` of the test itself before anything was asserted: what follows it may not run. */
function leavesEarly(body: ts.Node, helpers: ReadonlySet<string>): boolean {
  if (!ts.isBlock(body)) return false;
  for (const statement of body.statements.slice(0, -1)) {
    let found = false;
    const look = (node: ts.Node) => {
      if (ts.isReturnStatement(node)) found = true;
      else if (!ts.isFunctionLike(node)) ts.forEachChild(node, look);
    };
    look(statement);
    if (found) return true;
    if (asserts(statement, helpers, true)) return false;
  }
  return false;
}

export function emptyTests(
  source: Source,
  helpers: ReadonlySet<string>,
  sureHelpers: ReadonlySet<string>,
): Finding[] {
  const file = parse(source);
  const found: Finding[] = [];
  walk(file, (node) => {
    if (!ts.isCallExpression(node)) return;
    const call = testCall(node);
    if (!call) return;
    const [title, ...rest] = node.arguments;
    const at = {
      path: source.path,
      line: lineOf(file, node, call.each),
      title: title?.getText() ?? '',
    };
    const table = call.each?.arguments[0];
    if (table && ts.isArrayLiteralExpression(table) && table.elements.length === 0) {
      found.push({ ...at, why: 'empty table' });
    }
    if (call.kind === 'describe') return;
    const body = rest.find(
      (arg): arg is ts.ArrowFunction | ts.FunctionExpression =>
        ts.isArrowFunction(arg) || ts.isFunctionExpression(arg),
    );
    const named = rest.find(ts.isIdentifier);
    if (!body) {
      if (named && !helpers.has(named.text)) found.push({ ...at, why: 'no assertion' });
      return;
    }
    if (!asserts(body, helpers, false)) found.push({ ...at, why: 'no assertion' });
    else if (leavesEarly(body.body, sureHelpers) || !asserts(body.body, sureHelpers, true)) {
      found.push({ ...at, why: 'open' });
    }
  });
  return found;
}

/** Tests written in a loop over a computed list: an empty one leaves no test and no word. */
export function computedLoops(source: Source): { path: string; line: number; title: string }[] {
  const file = parse(source);
  const found: { path: string; line: number; title: string }[] = [];
  walk(file, (node) => {
    if (!ts.isCallExpression(node) || !testCall(node)) return;
    for (let up: ts.Node = node.parent; !ts.isSourceFile(up); up = up.parent) {
      const list = ts.isForOfStatement(up)
        ? up.expression
        : ts.isCallExpression(up) &&
            ts.isPropertyAccessExpression(up.expression) &&
            /^(forEach|map|flatMap)$/.test(up.expression.name.text)
          ? up.expression.expression
          : undefined;
      if (list !== undefined && !filledList(list)) {
        found.push({
          path: source.path,
          line: lineOf(file, up),
          title: list.getText().slice(0, 80),
        });
      }
    }
  });
  return found;
}
