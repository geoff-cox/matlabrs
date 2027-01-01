/* Tests for the book's interactives.  Run with: node scripts/test_interactives.js
 *
 * 1. The small MATLAB interpreter: values, displays, and error messages, for
 *    single commands and for files with functions and fprintf.
 * 2. The order-of-operations stepper: every accepted order gives the same value.
 * 3. The settings in the book's source: every ready-made program, expression,
 *    and command does what the page around it says.
 * 4. The answers that readers type: a condition is accepted exactly when it
 *    means what the question asks for.
 */
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), folder = path.join(root, 'assets/interactives');

global.document = { getElementById() {}, createElement() { return {}; } };
global.window = {};
global.Viz = { el() {}, code(field) { return field; } };
const load = name => require(path.join(folder, name + '.js'));
const M = global.MiniMatlab = load('mini-matlab');
const Machine = global.Machine = load('machine');
const Precedence = load('precedence'), Tracer = load('tracer'), Names = load('names'), Display = load('display'), Desktop = load('desktop');
const Calls = load('calls'), Printer = load('printer'), NumberLine = load('numberline'), Paths = load('paths');

const value = text => M.evaluate(M.parse(M.tokenize(text)), {});
let checks = 0;
const same = (got, want, what) => { checks++; assert.deepStrictEqual(got, want, what); };

/* ---------- 1. the interpreter ---------- */

Object.entries({
  '7 - 2 * 3': 1, '20 / 2 * 5': 50, '10 - 4 + 3': 9, '2 * 5^2': 50, '-3^2': -9, '(-3)^2': 9,
  '2^3^2': 64, '2^-1': 0.5, '5 - -3': 8, 'mod(17, 5)': 2, 'floor(-7.9)': -8, 'ceil(-7.1)': -7,
  'round(7.5)': 8, 'sqrt(144)': 12, 'abs(-7.5)': 7.5
}).forEach(([text, want]) => same(value(text), want, text));

[[Math.PI, '3.1416', '3.141592653589793'], [1157.625, '1.1576e+03', '1.157625000000000e+03'],
 [0.00012, '1.2000e-04', '1.200000000000000e-04'], [12, '12', '12'], [2.5, '2.5000', '2.500000000000000']
].forEach(([x, short, long]) => {
  same(M.formatNumber(x, 'short'), short);
  same(M.formatNumber(x, 'long'), long);
});

function lastError(code) {
  const moments = Tracer.record(code.split('\n'));
  return moments[moments.length - 1].error;
}
same(lastError('area = depth * 2').message, "Unrecognized function or variable 'depth'.");
['2x', '2pi', 'sqrt(16', 'x + 2 = 7', '5 = x', '2ndScore = 1'].forEach(code => {
  checks++;
  assert(lastError(code), code + ' must be an error');
});

['help round', 'iskeyword', 'max(3, 4)', 'round(3.14159, 2)', 'triangle.m', 'x = 2; x(3)', 'f(2) = 5', 'sqrt 16', '>> x = 5', 'clear(x)'].forEach(code => {
  checks++;
  assert(lastError(code) instanceof M.Unsupported, code + ' must not be reported as an error text of MATLAB');
});
same(value('factorial(1/0)'), Infinity, 'a factorial must not run forever');

const session = new M.Session();
same(session.run('x = 5;').events[0].lines, [], 'a semicolon hides the output');
same(session.run('x').events[0].lines, ['x =', '     5']);
same(session.run('clc').events[0].type, 'clc');
same(session.vars, { x: 5 }, 'clc keeps the variables');
session.run('clear');
same(session.vars, {}, 'clear removes the variables');
same(session.run('clc()').events[0].type, 'clc');
same(lastError('total cost = 5').message, "Unrecognized function or variable 'total'.");
same(session.run('1234.5678').events[0].lines[1], '   1.2346e+03');
same(session.run('-1234.5678').events[0].lines[1], '  -1.2346e+03');

const typed = code => Object.keys(Tracer.lastChange(Tracer.record(code.split('\n'))));
same(typed('n = 7;\nn = n + 1'), ['2'], 'a typed program gets a question');
same(typed('x = 4;\ny = 7;\nx = y;\ny = x;'), ['3'], 'the question is about the last line that changes a value');
same(typed('x = 5\nx = 6, y = 7'), [], 'a line with two commands gets no question');

// files, functions, and fprintf
const run = (code, more) => Machine.run(Object.assign({ code }, more));
const printed = text => run(text).screen;
Object.entries({
  "fprintf('Row %i, seat %i\\n', 7, 12)": 'Row 7, seat 12\n',
  "fprintf('%i\\n', 4.5)": '4.500000e+00\n',
  "fprintf('%i of %i', 5)": '5 of ',
  "fprintf('%i s\\n', 58, 61)": '58 s\n61 s\n',
  "fprintf('%i%%\\n', 80)": '80%\n',
  "fprintf('%8.2f|\\n', 3.14159)": '    3.14|\n',
  "fprintf('%g %g\\n', 0.5, 2)": '0.5 2\n',
  "fprintf('%.1f %.1f\\n', 0.25, 0.35)": '0.2 0.3\n',
  "name = 'Ana'; fprintf('Hi, %s!\\n', name)": 'Hi, Ana!\n',
  "fprintf('It''s %i\\n', 6)": "It's 6\n",
  "fprintf('%.2i %E\\n', 5, 2.5)": '05 2.500000E+00\n',
  "fprintf('%.2f\\n', 1e25)": '10000000000000000905969664.00\n',
  "disp('done')": 'done\n',
  'name = "Ana"': 'name =\n    "Ana"\n\n'.slice(0, -1)
}).forEach(([code, want]) => same(printed(code), want, code));

const files = {
  'plan.m': 'function nights = plan(pages)\n    pages = pages - 30;\n    nights = pages / 20;\nend',
  'split.m': 'function [h, m] = split(t)\n    h = floor(t / 60);\n    m = mod(t, 60);\nend',
  'tell.m': "function tell(n)\n    fprintf('%i\\n', n)\nend",
  'slip.m': 'function fee = slip(n)\n    Fee = 2 * n;\nend',
  'outer.m': 'function y = outer(x)\n    y = plan(x) + 1;\nend',
  'loop.m': 'function y = loop(x)\n    y = loop(x);\nend'
};
same(run('pages = 90;\nn = plan(pages);', { files }).vars, { pages: 90, n: 3 }, 'a function changes its own copy');
same(run('[a, b] = split(135); x = split(135); [~, y] = split(75);', { files }).vars, { a: 2, b: 15, x: 2, y: 15 });
same(run('outer(90);', { files }).vars, { ans: 4 }, 'a function calls another one');
Object.entries({
  'plan()': 'Not enough input arguments.', 'plan(1, 2)': 'Too many input arguments.', '[a, b] = plan(9)': 'Too many output arguments.',
  'x = tell(3)': 'Too many output arguments.', 'plam(9)': "Unrecognized function or variable 'plam'."
}).forEach(([code, want]) => same(run(code, { files }).error.message, want, code));
same(run('x = slip(3)', { files }).message, 'Output argument "fee" (and possibly others) not assigned a value in the execution with "slip" function.\n');
[["x = 4;\nx'"], ['plan = 5;\nplan(9)'], ['function y = f(x)'], ['loop(1)'], ["fprintf('Row %i\\n')"], ["fprintf('%i\\n', 'Ana')"], ["n = 'Ana';\nwhos"]].forEach(([code]) => {
  checks++;
  assert(run(code, { files }).error instanceof M.Unsupported, code + ' must not be reported as an error text of MATLAB');
});

same(run('a = 4;\nb = 2a').vars, { a: 4 }, 'at the prompt, the commands before a mistake have run');
same(run('a = 4;\nb = 2a', { name: 'party' }).vars, {}, 'in a file, nothing runs');
const left = run('boxes = 10;\nrolls = packs * 8', { name: 'party', vars: { packs: 6 } });
same([left.leftovers, left.stored], [[{ name: 'packs', line: 1, value: 6 }], ['boxes', 'rolls']]);
same(run('x = depth', { name: 'pool' }).message, "Unrecognized function or variable 'depth'.\n\nError in pool (line 1)\nx = depth\n");
same(Printer.compare('Row 7, seat 12', 'Row 7, seat 12\n'), null);
checks++;
assert(Printer.compare('Row 12, seat 7', 'Row 7, seat 12\n'));

// comparisons, logical values, if, and switch; every value was checked in Octave
Object.entries({
  '4 > 3': true, '4 == 3': false, '4 ~= 3': true, '3 <= 3': true, '5 < 50 < 10': true, '~50 > 5': false, '~(50 > 5)': false, '1 | 0 & 0': true,
  '(1 | 0) & 0': false, '3 > 2 == 1': true, '2 + 3 > 4 & 1': true, '-2^2 < 0': true, '~3 == 0': true, 'true + true': 2, '0.1 + 0.2 == 0.3': false,
  '3 == 1 | 2': true, 'mod(12, 5) == 2': true, '0 && 1': false, '1 || 0': true, '~~5': true, '-(3 > 2)': -1
}).forEach(([text, want]) => same(value(text), want, text));
same(printed('full = 80 >= 80'), 'full =\n  logical\n   1\n');
same(printed('disp(3 > 4)'), '   0\n');
same(printed("fprintf('%i\\n', 3 > 2)"), '1\n');
const script = (code, more) => Machine.run(Object.assign({ code, name: 'demo' }, more));
Object.entries({
  "x = 7;\nif x > 9\n  disp('a')\nelseif x > 5\n  disp('b')\nelseif x > 3\n  disp('c')\nelse\n  disp('d')\nend\ndisp('e')": 'b\ne\n',
  "x = 1;\nif x > 9\n  disp('a')\nend\ndisp('e')": 'e\n',
  "x = 1;\nif x > 9, disp('a'), else, disp('b'), end": 'b\n',
  "x = 1;\nif x > 9\n  disp('a')\nelse if x > 0\n  disp('b')\nend\nend": 'b\n',
  "d = 'Sun';\nswitch d\n  case {'Sat', 'Sun'}\n    disp('rest')\n  case 'Sun'\n    disp('no')\n  otherwise\n    disp('work')\nend": 'rest\n',
  "d = 'sun';\nswitch d\n  case 'Sun'\n    disp('rest')\n  otherwise\n    disp('work')\nend": 'work\n',
  "n = 4;\nswitch n\n  case 2 + 2\n    disp('four')\nend": 'four\n'
}).forEach(([code, want]) => same(script(code).screen, want, code));
same(script('x = 5;\nif x = 5\n  disp(1)\nend').message, "Error: File: demo.m Line: 2 Column: 6\nIncorrect use of '=' operator. Assign a value to a variable using '=' and compare values for equality using '=='.\n");
same(script('if 1\n  disp(1)').message, 'Error: File: demo.m Line: 1 Column: 1\nAt least one END is missing: the statement may begin here.\n');
same(script('if 1\n  disp(1)\nend\nend').error.message, 'Illegal use of reserved keyword "end".');
[script("if 'a' == 'b'\nend"), run('if 1, disp(1), end'), script('for k = 1\nend')].forEach(out => {
  checks++;
  assert(out.error instanceof M.Unsupported);
});
same(run('y = f(3)', { files: { 'f.m': 'function y = f(x)\n  if x > 5\n    y = 1;\n  end\nend' } }).error.message.slice(0, 19), 'Output argument "y"');

/* ---------- 2. the stepper ---------- */

let seed = 5;
const pick = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
function random(depth) {
  if (depth <= 0 || pick(4) === 0) { return String(1 + pick(9)); }
  const a = () => random(depth - 1);
  return [() => a() + ' + ' + a(), () => a() + ' - ' + a(), () => a() + ' * ' + a(), () => a() + ' / ' + a(),
    () => '(' + a() + ')^2', () => '(' + a() + ')', () => '-(' + a() + ')'][pick(7)]();
}
function stepThrough(text, choose) {
  let tokens = Precedence.start(text);
  for (let k = 0; tokens.length > 1 && k < 80; k++) {
    const node = choose(tokens);
    tokens = Precedence.settle(Precedence.replace(tokens, node, Precedence.result(node)));
  }
  return tokens[0].v;
}
const anyReady = tokens => {
  const ready = Precedence.open(tokens);
  return ready[pick(ready.length)].node;
};
const close = (a, b) => Number(a) === Number(b) || (isNaN(a) && isNaN(b)) || Math.abs(a - b) <= 1e-9 * Math.abs(b);
function condition(depth) {
  if (depth <= 0 || pick(4) === 0) { return random(1) + [' < ', ' <= ', ' > ', ' >= ', ' == ', ' ~= '][pick(6)] + random(1); }
  const a = () => condition(depth - 1);
  return [() => a() + [' & ', ' && '][pick(2)] + a(), () => a() + [' | ', ' || '][pick(2)] + a(), () => '~(' + a() + ')', () => '(' + a() + ')'][pick(4)]();
}
for (let i = 0; i < 2000; i++) {
  const text = i % 2 ? condition(3) : random(4);
  checks += 2;
  assert(close(stepThrough(text, Precedence.best), value(text)), text);
  assert(close(stepThrough(text, anyReady), value(text)), text);
}

// `&&` and `||` skip their right side when the left side settles the answer
const press = (text, symbol) => { const t = Precedence.start(text), o = Precedence.operations(Precedence.tree(t), 0, []).find(x => (x.node.op || x.node.name) === symbol); return [!o.after && Precedence.ready(o.node), o]; };
[['false && factorial(-1) > 0', false], ['true || factorial(-1) > 0', true], ['1 > 2 && factorial(-1) > 0', false], ['(2 > 1 || factorial(-1) > 0) & 3 > 2', true], ['true && 3 > 2', true]].forEach(([text, want]) => {
  checks += 2;
  assert.strictEqual(stepThrough(text, Precedence.best), want, text);
  for (let k = 0; k < 20; k++) { assert.strictEqual(stepThrough(text, anyReady), want, text); }
});
[['false && factorial(-1) > 0', '&&', true], ['false && factorial(-1) > 0', 'factorial', false], ['1 > 2 && factorial(-1) > 0', 'factorial', false], ['true && 3 > 2', '&&', false], ['false & 3 > 2', '>', true]].forEach(([text, symbol, can]) => same(press(text, symbol)[0], can, text + ', ' + symbol));
[['false && factorial(-1) > 0', 'factorial', 'never does that one'], ['1 > 2 && factorial(3) > 0', 'factorial', 'left side of `&&` first'], ['1 > 2 || 2 > 1', '||', 'comparison comes before OR'], ['1 & 0 && 1', '&&', '`&` comes before `&&`'], ['0 || 0 | 1', '||', '`|` comes before `||`']].forEach(([text, symbol, want]) => {
  const o = press(text, symbol)[1];
  checks++;
  assert(Precedence.whyNot(o.node, o.after).includes(want), Precedence.whyNot(o.node, o.after));
});

/* ---------- names and displays ---------- */

Object.entries({ x6: true, '6x': false, x_6: true, 'x.6': false, _lastValue: false, lastValue_: true, 'n!': false, end: false, pi: true, 'total cost': false })
  .forEach(([name, want]) => same(Names.legal(Names.check(name)), want, name));
['true', 'false', 'NaN', 'nan', 'pi', 'lower', 'strcmp', 'sqrt'].forEach(name => same(Names.check(name).builtIn, true, name));

// Paths: a reader's own program.  [code, what is printed, { line: part of the reason }]
const walked = code => Paths.walk(code, 'demo');
[
  ["coin = 'Dime';\nswitch lower(coin)\n  case 'dime'\n    disp(10)\nend", '    10\n', { 4: 'Its case fits' }],
  ["coin = 'dime';\nif strcmp(coin, 'dime')\n  disp('yes')\nend", 'yes\n', { 3: "strcmp('dime', 'dime')` is true" }],
  ["x = -2;\nif x^2 == 4\n  disp('a')\nelse\n  disp('b')\nend", 'a\n', { 3: '(-2)^2 == 4` is true' }],
  ['t = -5;\nif t > 3\n  disp(1)\nend', '', { 3: '`-5 > 3` is false' }],
  ['x = 0.1 + 0.2;\nif x == 0.3\n  disp(1)\nelse\n  disp(2)\nend', '     2\n', { 3: '`x == 0.3` is false' }],
  ['x = 5;\nif x > 3 | y\n  disp(1)\nend', '     1\n', { 3: 'is true' }],
  ['x = 5;\nif x < 3 & y > 1\n  disp(1)\nend\ndisp(2)', '     2\n', { 3: 'is false', 5: 'below `end`' }],
  ['x = 7;\nif x > 9\n  disp(1)\nelse if x > 8\n  disp(2)\nend\nend', '', { 3: '7 > 9` is false', 5: '7 > 8` is false' }],
  ['x = 1;\nif x > 9\n  if x > 3\n    disp(1)\n  end\nend', '', { 4: 'inside lines that MATLAB skips' }],
].forEach(([code, screen, reasons]) => {
  const made = walked(code);
  same([made.run.screen, made.crowded, made.run.error], [screen, false, null], code);
  Object.keys(reasons).forEach(line => { checks++; assert(Paths.why(made, line - 1).includes(reasons[line]), code + '\n' + Paths.why(made, line - 1)); });
});
// a program that stops: the lines that did not run say so, and the others keep their reason
[
  ['if y > 1\n  disp(1)\nelse\n  disp(2)\nend\ndisp(3)', { 2: 'error at line 1', 4: 'error at line 1', 6: 'error at line 1' }],
  ['x = 1;\nif x == 2\n  disp(1)\nelseif y\n  disp(2)\nelse\n  disp(3)\nend', { 3: '1 == 2` is false', 5: 'error at line 4', 7: 'error at line 4' }],
  ['x = 1;\nif x == 1\n  disp(y)\n  disp(2)\nelse\n  disp(3)\nend', { 4: 'error at line 3', 6: 'A condition above it was true' }],
  ['x = 1;\nswitch x\n  case y\n    disp(1)\n  otherwise\n    disp(2)\nend', { 4: 'error at line 3', 6: 'error at line 3' }],
].forEach(([code, reasons]) => {
  const made = walked(code);
  Object.keys(reasons).forEach(line => { checks++; assert(Paths.why(made, line - 1).includes(reasons[line]), code + '\n' + Paths.why(made, line - 1)); });
});
["x = 5;\nif x > 3, disp('a'), end", "x = 5;\nif x > 3\n  disp(1)\nelse disp(2)\nend", "x = 5;\nif x > 3\n  disp(1), end", 'x = 5; if x > 3\n  disp(1)\nend', 'x = 5;\nswitch x\n  case 5, disp(1)\nend'].forEach(code => same(walked(code).crowded, true, code));
["{6 7}", "{'a' 'b'}", '{6 -7}'].forEach(list => { checks++; assert(/Put commas/.test(walked('x = 6;\nswitch x\n  case ' + list + '\n    disp(1)\nend').run.error.message), list); });
['{6, -7}', '{6 - 7, 2}', '{6-7}', "{'a', 'b'}", '{mod(7, 4), 2}'].forEach(list => same(walked('x = 1;\nswitch x\n  case ' + list + '\n    disp(1)\nend').run.error, null, list));

['if (x > 3) disp(1), end', 'if (x > 3) y = 1; end', 'if (x > 3) disp(1)\nend', 'if x > 9\n  disp(1)\nelseif (x > 3) disp(2)\nend'].forEach(code => { checks++; assert(/on a line of its own/.test(walked('x = 4;\n' + code).run.error.message), code); });

// a function that a line calls keeps its own conditions
{
  const made = walked('x = 3;\nif x > 1\n  y = f(x)\nend\nfunction y = f(x)\n  y = 8;\n  if x > 10\n    y = 1;\n  end\nend');
  same([made.run.screen, made.lines[2].note, made.lines[2].truth, made.lines.slice(4).some(l => l.ran || l.note)], ['y =\n     8\n', '', undefined, false], 'local function');
  same(Paths.answer(made), [2], 'local function');
  const stops = walked('x = 3;\nif x > 1\n  y = f(x)\nend\nfunction y = f(x)\n  if x > 2\n    y = z;\n  end\nend');
  same(stops.lines[2].note, 'MATLAB stops here', 'an error in a local function');
}

// Desktop: a repaired script also has to show the value
[['rolls =\n    80\n', true], ['boxes =\n    10\n', false], ['', false], ['rolls = 80\n', true], ['rolls =\n    48\n', false], ['myrolls =\n    80\n', false], ['boxes =\n    10\nrolls =\n    80\n', true]].forEach(([screen, want]) => same(Desktop.shows(screen, { rolls: 80 }), want, screen));

// NumberLine: the last row is the whole condition, and a skipped part has no value
const ten = NumberLine.list(0, 10);
['((x == 4) + (x == 5) + (x == 6))', '(x > 3)', '((x > 3))', 'x > 2 & x < 5', '(x > 2 & x < 5) | x == 9', '(mod(x, 2))', 'x', '~(x >= 4)', 'x > 0 && factorial(x - 1) > 0', 'x < 3 || sqrt(x) > 2', '(x > 0 && factorial(x - 1) > 0) | x == 0'].forEach(text => {
  const tree = NumberLine.read(text), all = NumberLine.table(tree, ten), last = all[all.length - 1];
  same([last.on, last.skipped], [NumberLine.solve(tree, ten), []], text);
  ten.forEach(x => { checks++; assert(NumberLine.why(text, tree, x).startsWith('Look at x = ' + x), text); });
});
{
  const text = 'x > 0 && factorial(x - 1) > 0', all = NumberLine.table(NumberLine.read(text), ten);
  same(all.map(p => p.skipped), [[], [0], []], text);
  same(NumberLine.why(text, NumberLine.read(text), 0), 'Look at x = 0. `0 > 0` is false. That settles it, so MATLAB skips `factorial(0 - 1) > 0`. So the whole condition is false.', text);
}

// NumberLine: reasons that are true
[
  ['4 <= x <= 6', 0, 'Look at x = 0. `4 <= 0` is false. That counts as 0. Then MATLAB asks `0 <= 6`, and that is true. For a range, write `x` in both comparisons and join them with `&`.'],
  ['x == 3 | 5', 0, 'Look at x = 0. `0 == 3` is false. `5` is a number, not a comparison, and every number but 0 counts as true. So the whole condition is true.'],
  ['x > 2 & x < 5', 1, 'Look at x = 1. `1 > 2` is false. `1 < 5` is true. So the whole condition is false.'],
  ['~(x > 2)', 1, 'Look at x = 1. `1 > 2` is false. So the whole condition is true.'],
  ['~x > 5', 7, 'Look at x = 7. `7` stands alone, and every number but 0 counts as true. So `~7` is false. That counts as 0. Then MATLAB asks `0 > 5`, and that is false. Put the comparison in parentheses, after the `~`.'],
  ['x > 6', 7, 'Look at x = 7. `7 > 6` is true.'],
  ['x', 7, 'Look at x = 7. `7` counts as true.'],
].forEach(([text, x, want]) => { const got = NumberLine.why(text, NumberLine.read(text), x); checks++; assert(got.startsWith(want), got); });
[['>= 4', 'Put `x` in front'], ['~= 5', 'Put `x` in front'], ['x != 4', '`~=`'], ['>> x > 3', 'prints the `>>`']].forEach(([text, want]) => {
  checks++;
  assert.throws(() => NumberLine.read(text), err => err.message.includes(want), text);
});
same(Display.unpack('1.2346e+03').plain, '1234.6');
same(Display.unpack('1.2000e-04').plain, '0.00012');

/* ---------- 3. the settings in the book ---------- */

function sources(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.name === 'drafts' ? [] :
    e.isDirectory() ? sources(path.join(dir, e.name)) : /\.ptx$/.test(e.name) ? [path.join(dir, e.name)] : []);
}
const plain = xml => xml.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const TESTS = {
  Tracer(o, where) {
    o.programs.forEach(p => {
      const moments = Tracer.record(p.code.split('\n')), end = moments[moments.length - 1];
      checks++;
      const wantsError = Object.values(p.ask || {}).some(a => /error/i.test((a.answers || [])[a.right] || ''));
      assert.strictEqual(Boolean(end.error), wantsError, where + ', ' + p.title);
      Object.keys(p.ask || {}).forEach(line => { checks++; assert(p.code.split('\n')[line - 1], where + ' asks about a line that is not there'); });
      Object.entries(p.ask || {}).filter(([, a]) => a.value).forEach(([line, a]) => {
        const vars = moments.filter(m => m.line === line - 1).pop().vars;
        checks += 2;
        assert(M.has(vars, a.value), where + ', ' + p.title + ' asks about ' + a.value);
        assert(!M.has((p.traps || {})[a.value] || {}, vars[a.value]), where + ', ' + p.title + ' calls the right answer wrong');
      });
    });
  },
  Precedence(o, where) {
    o.expressions.forEach(text => { checks++; assert(close(stepThrough(text, Precedence.best), value(text)), where + ', ' + text); });
    Object.keys(o.traps || {}).forEach(text => { checks++; assert(o.expressions.includes(text), where + ' has no expression ' + text); });
    if (o.goal) { same(value(`(${o.goal.top}) / (${o.goal.bottom})`), o.goal.answer, where + ', goal'); }
  },
  Desktop(o, where) {
    Object.values(o.files || {}).forEach(code => { checks++; assert(!lastError(code), where + ', a file has an error'); });
    (o.goals || []).forEach(goal => { checks++; assert(goal.vars || M.has(Desktop.GOALS, goal), where + ' has no goal ' + goal); });
    if (o.edit) {                // press the buttons from left to right
      const name = o.edit.replace(/\.m$/, '');
      (o.steps || []).forEach((step, i) => {
        checks++;
        assert(step.name && step.say && (step.fix || step.run === o.edit || o.edits.some(e => e.label === step.change)), where + ', step ' + (i + 1));
      });
      let vars = run(o.files[o.edit], { name }).vars;
      o.edits.forEach(e => {
        const out = run(e.code, { name, vars });
        checks++;
        assert(Object.entries(e.needs || {}).every(([n, v]) => vars[n] === v), where + ', ' + e.label);
        question(e, where);
        same(out.screen, e.expect, where + ', ' + e.label);
        vars = out.vars;
      });
      return;
    }
    if (o.steps) {               // the reader can do every step in order, and none stops with an error
      const walk = new M.Session();
      let opened = '';
      o.steps.forEach((step, i) => {
        const here = where + ', step ' + (i + 1), kinds = ['press', 'open', 'run', 'type'].filter(k => step[k]);
        same(kinds.length, 1, here + ' needs one of press, open, run, type');
        checks += 2;
        assert(step.name && step.say, here + ' needs a name and a sentence');
        assert(step.press ? o.commands.includes(step.press) : step.type || M.has(o.files, step.open || step.run), here + ' uses something that is not there');
        if (step.open) { opened = step.open; }
        if (step.run) { same(opened, step.run, here + ' runs a file that is not open'); }
        (step.run ? o.files[step.run].split('\n') : [step.press || step.type || '']).forEach(line => same(walk.run(line).error, null, here));
      });
    }
    const session = new M.Session(), failing = o.commands.filter(line => session.run(line).error);
    same(failing, FAILING[where] || [], where + ', commands that fail when they run from left to right');
  },
  Calls(o, where) {
    o.programs.forEach(p => {
      const made = Calls.steps(p), here = where + ', ' + p.title;
      same([made.run.screen, made.run.vars], [p.expect.screen, p.expect.vars], here);
      question(p.ask, here);
      checks += 2;
      assert(Calls.find(made.steps, p.ask.before) > 0, here + ' has no step ' + p.ask.before);
      assert((p.file + '\n' + p.commands).split('\n').every(l => l.length <= 32), here + ' has a line that is too long for a phone');
    });
  },
  Printer(o, where) {
    o.examples.forEach(e => {
      const out = Printer.run(e.command);
      same(out.printed && out.printed.text, e.expect, where + ', ' + e.title);
      if (e.ask) {
        question(e.ask, where);
        same(e.ask.answers[e.ask.right].replace(/`/g, ''), e.expect.trim(), where + ', ' + e.title);
      }
      Object.keys(e.traps || {}).forEach(t => { checks++; assert(Printer.compare(t, e.expect), where + ' calls the right answer wrong'); });
    });
    o.goals.forEach(name => { checks++; assert(M.has(Printer.GOALS, name), where + ' has no goal ' + name); });
  },
  NumberLine(o, where) {
    const xs = NumberLine.list(o.from, o.to);
    o.steps.forEach((s, i) => {
      const text = s.mark || s.write, tree = NumberLine.read(text), here = where + ', step ' + (i + 1);
      same(NumberLine.solve(tree, xs), s.cells, here);
      xs.forEach(x => { checks++; assert(NumberLine.why(text, tree, x).length, here); });
      checks++;
      assert(s.name && NumberLine.parts(tree).length <= 7, here);
    });
  },
  Paths(o, where) {
    o.steps.forEach((s, i) => {
      const made = Paths.walk(s.code, o.name), here = where + ', step ' + (i + 1);
      same([Paths.answer(made).map(k => k + 1), made.run.screen], [s.runs, s.screen], here);
      Paths.choices(made).forEach(k => { checks++; assert(Paths.why(made, k).length, here); });
      checks++;
      assert(s.name && s.code.split('\n').length <= 16 && s.code.split('\n').every(l => l.length <= 34), here + ' is too long for a phone');
    });
  },
  Names() {},
  Display(o, where) {
    o.numbers.forEach(text => { checks++; assert(isFinite(value(text)), text); });
    Object.entries(o.ask || {}).forEach(([text, q]) => {
      const session = new M.Session(), next = /Then you type `([^`]+)`/.exec(q.question)[1];
      checks++;
      assert(o.numbers.includes(text), where + ' has no number ' + text);
      session.run(text);
      session.run(next);
      same(M.formatNumber(session.vars.ans, 'short'), q.answers[q.right], where + ', ' + text);
    });
  }
};
function question(q, where) {
  checks++;
  assert(q.because.length === q.answers.length && q.answers[q.right], where + ', the question does not fit its answers');
  q.because.forEach((text, i) => { checks++; assert.strictEqual(/^Right\b/.test(text), i === q.right, where + ', the reply to answer ' + (i + 1) + ' does not fit `right`'); });
}
// the prepared commands that are meant to fail
const FAILING = {};
let found = 0;
sources(path.join(root, 'source')).forEach(file => {
  const text = fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  for (const [, xml] of text.matchAll(/(<interactive\b[\s\S]*?<\/interactive>)/g)) {
    const files = (/source="([^"]+)"/.exec(xml) || [])[1];
    if (!files || !files.includes('interactives/')) { continue; }
    found++;
    const slate = /<slate[^>]*xml:id="([^"]+)"/.exec(xml)[1];
    files.split(/\s+/).concat(/css="([^"]+)"/.exec(xml)[1]).forEach(f => { checks++; assert(fs.existsSync(path.join(root, 'assets', f)), f); });
    checks++;
    assert(!/\/(calls|printer|paths)\.js/.test(files) && !/\bedit:/.test(xml) || /mini-matlab\.js interactives\/machine\.js interactives\/viz\.js/.test(files), slate + ' needs machine.js before viz.js');
    const mount = name => ({ mount(id, options) { same(id, slate, file); TESTS[name](options, slate); } });
    const kinds = Object.keys(TESTS);
    new Function(...kinds, plain(/<script>([\s\S]*?)<\/script>/.exec(xml)[1]))(...kinds.map(mount));
  }
});
assert(found > 0, 'no interactives found in the source');

/* ---------- 4. the answers that readers type ---------- */

// Runestone looks for  ^\s* pattern \s*$  without parentheses around the pattern
const grading = {};
sources(path.join(root, 'source')).forEach(file => {
  const xml = fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  for (const m of xml.matchAll(/<(exercise|task)\b[^>]*label="([^"]+)"[^>]*>((?:(?!<(?:exercise|task)\b)[\s\S])*?)<\/\1>/g)) {
    const tests = [...m[3].matchAll(/<test( correct="yes")?>\s*<strcmp>([\s\S]*?)<\/strcmp>/g)].map(t => [Boolean(t[1]), plain(t[2])]);
    tests.forEach(([, pattern]) => {
      let depth = 0;
      checks++;
      assert(![...pattern.replace(/\\./g, '__').replace(/\[[^\]]*\]/g, '_')].some(c => { depth += c === '(' ? 1 : c === ')' ? -1 : 0; return c === '|' && !depth; }), m[2] + ' needs parentheses around its choices: ' + pattern);
    });
    if (tests.length) { grading[m[2]] = tests.map(([ok, pattern]) => [ok, new RegExp('^\\s*' + pattern + '\\s*$')]); }
  }
});
const accepts = (label, text) => { const hit = grading[label].find(([, re]) => re.test(text)); return Boolean(hit && hit[0]); };

// Spell a condition in many ways.  The book has to accept a spelling exactly
// when MATLAB gives the same answers for it as for the condition asked for.
const FLIP = { '>': '<', '<': '>', '>=': '<=', '<=': '>=', '==': '==', '~=': '~=' }, NOT = { '>': '<=', '<': '>=', '>=': '<', '<=': '>', '==': '~=', '~=': '==' };
[['logical-expressions-ckpt-number-line-c', 'x', ['>=', 0], '&', ['~=', 5]],
  ['logical-expressions-cp-translate-a', 'n', ['>=', 10], '&', ['<=', 20]],
  ['logical-expressions-cp-translate-b', 'n', ['<', 0], '|', ['>', 100]]].forEach(([label, name, first, join, second]) => {
  const points = [-7, -1, -0.5, 0, 0.5, 4, 5, 6, 9, 9.5, 10, 11, 15, 20, 20.5, 21, 99, 100, 100.5, 101];
  const solve = text => { try { const tree = M.parse(M.tokenize(text)); return points.map(v => M.truth(M.evaluate(tree, { [name]: v }))).join(); } catch (err) { return 'error'; } };
  const wanted = `${name} ${first[0]} ${first[1]} ${join} ${name} ${second[0]} ${second[1]}`, want = solve(wanted);
  const spell = ([op, value]) => {
    const yes = [`${name} ${op} ${value}`, `${value}${FLIP[op]}${name}`], no = [`${name} ${NOT[op]} ${value}`, `${value} ${FLIP[NOT[op]]} ${name}`];
    return yes.concat(no).flatMap(t => [t, `(${t})`, `~(${t})`, `(~(${t}))`]);
  };
  let good = 0, bad = 0;
  const judge = text => {
    const right = solve(text) === want;
    checks++;
    if (right) { good++; } else { bad++; }
    assert.strictEqual(accepts(label, text), right, label + ' gets this wrong: ' + text);
  };
  assert(want !== 'error' && accepts(label, wanted), label);
  spell(first).forEach(a => spell(second).forEach(b => ['&', '|', '&&', '||'].forEach(op => [[a, b], [b, a]].forEach(([l, r]) => {
    const text = `${l} ${op} ${r}`;
    [text, `(${text})`, `~(${text})`, `(~(${text}))`].forEach(judge);
  }))));
  // one parenthesis or ~ too many or too few
  [wanted, `(${wanted})`, `(${name} ${first[0]} ${first[1]}) ${join} (${name} ${second[0]} ${second[1]})`, `~(${name} ${NOT[first[0]]} ${first[1]}) ${join} (${name} ${second[0]} ${second[1]})`,
    `~(${name} ${NOT[first[0]]} ${first[1]} ${join === '&' ? '|' : '&'} ${name} ${NOT[second[0]]} ${second[1]})`].forEach(text => {
    for (let i = 0; i <= text.length; i++) {
      if (/[()~]/.test(text[i] || '') && text[i + 1] !== '=') { const t = text.slice(0, i) + text.slice(i + 1); if (solve(t) !== want) { judge(t); } }
      ['(', ')', '~'].forEach(c => { const t = text.slice(0, i) + c + text.slice(i); if (solve(t) !== want) { judge(t); } });
    }
  });
  checks++;
  assert(good > 50 && bad > 500, label + ': ' + good + ' right and ' + bad + ' wrong spellings');
});
const hint = (label, text) => grading[label].findIndex(([, re]) => re.test(text));
['n > 10 & n < 20', '(n > 10 & n < 20)', '(n >= 10 & n < 20)', '~(n <= 10 | n >= 20)', '(n > 10 && n <= 20)'].forEach(text => same(hint('logical-expressions-cp-translate-a', text), hint('logical-expressions-cp-translate-a', 'n > 10 & n < 20'), text));
['~(n < 10) | (n > 20)', '~(n < 10 | n > 20', '(n >= 10 & n <= 20', 'n >= 10 & n <= 20)'].forEach(text => same(accepts('logical-expressions-cp-translate-a', text), false, text));
[['mod(n, 2) == 0', true], ['(mod(n,2)==0)', true], ['~mod(n, 2)', true], ['~(mod(n, 2) == 1)', true], ['(mod(n, 2) == 0', false], ['mod(n, 2) == 0)', false], ['~mod(n, 2) == 0', false], ['mod(n, 2) ~= 1', true], ['mod(n, 2) = 0', false]].forEach(([text, want]) => same(accepts('logical-expressions-cp-translate-c', text), want, text));

console.log(`${checks} checks passed, ${found} interactives in the book`);
