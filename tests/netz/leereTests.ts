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
  return { kind: target.text, ...(each && chain.at(-1) === 'each' ? { each } : {}) };
}

/** The line vitest gives a test: where the title is handed over, behind the table of `.each`. */
const lineOf = (file: ts.SourceFile, node: ts.CallExpression, each?: ts.CallExpression) =>
  file.getLineAndCharacterOfPosition(each ? each.getEnd() : node.getStart()).line + 1;

const calledName = (call: ts.CallExpression) => {
  let target: ts.Expression = call.expression;
  while (ts.isPropertyAccessExpression(target) || ts.isCallExpression(target)) {
    target = target.expression;
  }
  return ts.isIdentifier(target) ? target.text : '';
};
const ASSERTS = /^(expect|assert)/;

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

/** Whether a node asserts whenever it runs through: not only in one branch or per list entry. */
function asserts(node: ts.Node, helpers: ReadonlySet<string>, sure: boolean): boolean {
  if (ts.isCallExpression(node)) {
    const name = calledName(node);
    if (ASSERTS.test(name) || helpers.has(name)) return true;
  }
  if (sure) {
    // A callback may never be called.
    if (
      (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
      ts.isCallExpression(node.parent)
    ) {
      return false;
    }
    // One branch of two, or a loop over a list that may be empty, does not count.
    if (ts.isIfStatement(node)) {
      return (
        asserts(node.expression, helpers, sure) ||
        (node.elseStatement !== undefined &&
          asserts(node.thenStatement, helpers, sure) &&
          asserts(node.elseStatement, helpers, sure))
      );
    }
    if (ts.isForOfStatement(node) && !filledList(node.expression)) return false;
  }
  return ts.forEachChild(node, (child) => asserts(child, helpers, sure) || undefined) === true;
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
  /** `open`: whether it asserts only shows when it runs (`npx vitest … --expect.requireAssertions`). */
  why: 'empty table' | 'no assertion' | 'open';
  /** A table computed by the test: the rule may not apply to every row, to one it must. */
  computed?: boolean;
}

/** A `return` of the test itself in front of the end: what follows it may not run. */
function leavesEarly(body: ts.Node): boolean {
  if (!ts.isBlock(body)) return false;
  return body.statements.slice(0, -1).some((statement) => {
    let found = false;
    const look = (node: ts.Node) => {
      if (ts.isReturnStatement(node)) found = true;
      else if (!ts.isFunctionLike(node)) ts.forEachChild(node, look);
    };
    look(statement);
    return found;
  });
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
    else if (leavesEarly(body.body) || !asserts(body.body, sureHelpers, true)) {
      const computed = table !== undefined && !filledList(table);
      found.push({ ...at, why: 'open', ...(computed ? { computed } : {}) });
    }
  });
  return found;
}

/** The lines of the table-driven tests: a computed table that is empty leaves no test there. */
export function tableTests(source: Source): { line: number; title: string }[] {
  const file = parse(source);
  const found: { line: number; title: string }[] = [];
  walk(file, (node) => {
    if (!ts.isCallExpression(node)) return;
    const call = testCall(node);
    if (!call?.each || call.kind === 'describe') return;
    found.push({
      line: lineOf(file, node, call.each),
      title: node.arguments[0]?.getText() ?? '',
    });
  });
  return found;
}
