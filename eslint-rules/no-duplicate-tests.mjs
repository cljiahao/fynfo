/**
 * Reports test cases that repeat another one in the same file: same callee, same
 * arguments, same body and same surrounding setup. Titles are ignored because a
 * new name does not make a test check anything new. Only reports, never fixes:
 * deciding which copy to keep (or what the copy was meant to test) needs a human.
 */

const TEST_ROOTS = new Set(['it', 'test']);
const SUITE_ROOTS = new Set(['describe', 'suite']);
// Anything else after `it.`/`test.` (e.g. `test.beforeEach`, `test.extend`) is not a test case.
const MODIFIERS = new Set([
  'concurrent',
  'each',
  'fails',
  'fixme',
  'for',
  'only',
  'parallel',
  'runIf',
  'sequential',
  'serial',
  'shuffle',
  'skip',
  'skipIf',
  'slow',
  'todo',
]);
const TABLE_MODIFIERS = new Set(['each', 'for']);
// A table row holding one of these can differ each time it is evaluated.
const FRESH_VALUE_NODES = new Set([
  'AssignmentExpression',
  'CallExpression',
  'ImportExpression',
  'NewExpression',
  'TaggedTemplateExpression',
  'UpdateExpression',
]);

/** Splits `it.skip.each(table)` into its root name and `.name` / `(args)` parts. */
function readCallee(node, modifiers = [], tables = []) {
  switch (node.type) {
    case 'Identifier':
      return { root: node.name, modifiers, tables };
    case 'MemberExpression':
      if (node.computed) return null;
      modifiers.unshift(node.property.name);
      return readCallee(node.object, modifiers, tables);
    case 'CallExpression': {
      const { callee } = node;
      if (
        callee.type === 'MemberExpression' &&
        TABLE_MODIFIERS.has(callee.property.name)
      ) {
        tables.push(node.arguments[0]);
      }
      return readCallee(callee, modifiers, tables);
    }
    case 'TaggedTemplateExpression':
      return readCallee(node.tag, modifiers, tables);
    default:
      return null;
  }
}

/** A function or parameter defined in the file may share a name with `it` and friends. */
function isTestApi(name, scope) {
  for (let current = scope; current; current = current.upper) {
    const variable = current.set.get(name);
    // Globals have no definition in the file.
    if (variable)
      return variable.defs.every((def) => def.type === 'ImportBinding');
  }
  return true;
}

function classify(node, scope) {
  const { parent } = node;
  // `it.each(table)` is only the first half of a test; the outer call is the test.
  if (parent.type === 'CallExpression' && parent.callee === node) return null;
  const callee = readCallee(node.callee);
  if (!callee || node.arguments.length < 2) return null;
  if (!isTestApi(callee.root, scope)) return null;
  let { root, modifiers } = callee;
  // Playwright style `test.describe(...)`.
  if (TEST_ROOTS.has(root) && modifiers[0] === 'describe') {
    root = 'describe';
    modifiers = modifiers.slice(1);
  }
  if (!modifiers.every((name) => MODIFIERS.has(name))) return null;
  if (TEST_ROOTS.has(root))
    return { kind: 'test', modifiers, tables: callee.tables };
  if (SUITE_ROOTS.has(root))
    return { kind: 'suite', modifiers, tables: callee.tables };
  return null;
}

const isFunction = (node) =>
  node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression';

function unwrap(node) {
  let current = node;
  while (
    current?.type === 'TSAsExpression' ||
    current?.type === 'TSSatisfiesExpression'
  ) {
    current = current.expression;
  }
  return current;
}

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'disallow test cases that repeat another test in the same file',
    },
    schema: [],
    messages: {
      duplicateTest:
        'Duplicate test: same input, setup and assertions as "{{title}}" (line {{line}}).',
      duplicateRow:
        'Duplicate .each row: same as the row at line {{line}} in the table of "{{title}}".',
    },
  },

  create(context) {
    const { sourceCode } = context;
    const calls = new Map();
    const holdsTests = new WeakSet();

    /**
     * Token text only, so that formatting and comments never make two tests look different.
     * `hole` is a child to leave out, replaced by a marker that keeps its position.
     */
    function tokensOf(node, hole) {
      const tokens = sourceCode.getTokens(node);
      const values = [];
      tokens.forEach((token, index) => {
        const next = tokens[index + 1]?.value;
        const previous = tokens[index - 1]?.value;
        // Trailing commas come and go with line wrapping; array holes must survive.
        const trailingComma =
          token.value === ',' &&
          (next === ')' || next === ']' || next === '}') &&
          previous !== ',' &&
          previous !== '[';
        if (trailingComma) return;
        if (
          hole &&
          token.range[0] >= hole.range[0] &&
          token.range[1] <= hole.range[1]
        ) {
          if (token.range[0] === hole.range[0]) values.push('<test>');
          return;
        }
        // Attribute strings are typed JSXText too, but their whitespace is kept.
        if (
          token.type !== 'JSXText' ||
          sourceCode.getNodeByRangeIndex(token.range[0]).type !== 'JSXText'
        ) {
          values.push(token.value);
          return;
        }
        // JSX drops whitespace that contains a line break, so re-indenting changes
        // nothing. Other spaces, such as a non-breaking one, are content.
        const text = token.value
          .replace(/^[ \t\r\n]*\n[ \t\r\n]*|[ \t\r]*\n[ \t\r\n]*$/g, '')
          .replace(/[ \t\r]*\n[ \t\r\n]*/g, ' ');
        if (text) values.push(text);
      });
      return values;
    }

    function titleOf(call) {
      const [title] = call.arguments;
      return title.type === 'Literal'
        ? String(title.value)
        : sourceCode.getText(title);
    }

    /**
     * Everything outside the test that can change what it does: hooks, variables and mocks of
     * every enclosing block, suite tables, and any loop or helper that wraps it. Module level
     * statements are left out because every test in the file shares them.
     */
    function setupOf(testNode) {
      const setup = [];
      let child = testNode;
      for (
        let node = child.parent;
        node.type !== 'Program';
        child = node, node = node.parent
      ) {
        const info = calls.get(node);
        if (node.type === 'BlockStatement') {
          const statements = node.body
            .filter(
              (statement) => statement !== child && !holdsTests.has(statement)
            )
            .map((statement) => tokensOf(statement));
          if (statements.length) setup.unshift(['block', statements]);
        } else if (info?.kind === 'suite') {
          const [, ...rest] = node.arguments;
          const options = rest
            .filter((argument) => !isFunction(argument))
            .map((arg) => tokensOf(arg));
          if (info.modifiers.length || options.length) {
            setup.unshift(['suite', tokensOf(node.callee), options]);
          }
        } else if (
          isFunction(node) &&
          calls.get(node.parent)?.kind === 'suite'
        ) {
          if (node.params.length)
            setup.unshift([
              'params',
              node.params.map((param) => tokensOf(param)),
            ]);
        } else if (node.type !== 'ExpressionStatement') {
          setup.unshift(['wrapper', tokensOf(node, child)]);
        }
      }
      return setup;
    }

    function buildsFreshValue(node) {
      if (FRESH_VALUE_NODES.has(node.type)) return true;
      return (sourceCode.visitorKeys[node.type] ?? []).some((key) =>
        [node[key]].flat().some((child) => child && buildsFreshValue(child))
      );
    }

    function reportRepeatedRows(call, table) {
      const array = unwrap(table);
      if (array?.type !== 'ArrayExpression') return;
      const seen = new Map();
      for (const row of array.elements) {
        if (!row || buildsFreshValue(row)) continue;
        const key = JSON.stringify(tokensOf(row));
        const first = seen.get(key);
        if (first) {
          context.report({
            node: row,
            messageId: 'duplicateRow',
            data: { title: titleOf(call), line: first.loc.start.line },
          });
        } else {
          seen.set(key, row);
        }
      }
    }

    return {
      CallExpression(node) {
        const info = classify(node, sourceCode.getScope(node));
        if (!info) return;
        calls.set(node, info);
        for (let current = node.parent; current; current = current.parent) {
          holdsTests.add(current);
        }
        holdsTests.add(node);
      },

      // Runs after the whole file is read: setup may be declared after the test that uses it.
      'Program:exit'() {
        const seen = new Map();
        for (const [node, info] of calls) {
          for (const table of info.tables) reportRepeatedRows(node, table);
          if (info.kind !== 'test') continue;

          const [, ...rest] = node.arguments;
          const key = JSON.stringify([
            tokensOf(node.callee),
            rest.map((argument) => tokensOf(argument)),
            setupOf(node),
          ]);
          const first = seen.get(key);
          if (first) {
            context.report({
              node: node.callee,
              messageId: 'duplicateTest',
              data: { title: titleOf(first), line: first.loc.start.line },
            });
          } else {
            seen.set(key, node);
          }
        }
      },
    };
  },
};

export default rule;
