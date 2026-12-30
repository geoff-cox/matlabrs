/* Tests for the book's interactives.  Run with: node scripts/test_interactives.js
 *
 * 1. The small MATLAB interpreter: values, displays, and error messages.
 * 2. The order-of-operations stepper: every accepted order gives the same value.
 * 3. The settings in the book's source: every ready-made program, expression,
 *    and command does what the page around it says.
 */
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), folder = path.join(root, 'assets/interactives');

global.document = { getElementById() {}, createElement() { return {}; } };
global.window = {};
global.Viz = { el() {} };
const load = name => require(path.join(folder, name + '.js'));
const M = global.MiniMatlab = load('mini-matlab');
const Precedence = load('precedence'), Tracer = load('tracer'), Names = load('names'), Display = load('display'), Desktop = load('desktop');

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
  const ready = Precedence.operations(Precedence.tree(tokens), 0, []).filter(o => Precedence.ready(o.node));
  return ready[pick(ready.length)].node;
};
const close = (a, b) => a === b || (isNaN(a) && isNaN(b)) || Math.abs(a - b) <= 1e-9 * Math.abs(b);
for (let i = 0; i < 1000; i++) {
  const text = random(4);
  checks += 2;
  assert(close(stepThrough(text, Precedence.best), value(text)), text);
  assert(close(stepThrough(text, anyReady), value(text)), text);
}

/* ---------- names and displays ---------- */

Object.entries({ x6: true, '6x': false, x_6: true, 'x.6': false, _lastValue: false, lastValue_: true, 'n!': false, end: false, pi: true, 'total cost': false })
  .forEach(([name, want]) => same(Names.legal(Names.check(name)), want, name));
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
    (o.goals || []).forEach(name => { checks++; assert(M.has(Desktop.GOALS, name), where + ' has no goal ' + name); });
    const session = new M.Session(), failing = o.commands.filter(line => session.run(line).error);
    same(failing, FAILING[where] || [], where + ', commands that fail when they run from left to right');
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
// the prepared commands that are meant to fail
const FAILING = { 'viz-screen-and-workspace-slate': ['x + 2'] };
let found = 0;
sources(path.join(root, 'source')).forEach(file => {
  const text = fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  for (const [, xml] of text.matchAll(/(<interactive\b[\s\S]*?<\/interactive>)/g)) {
    const files = (/source="([^"]+)"/.exec(xml) || [])[1];
    if (!files || !files.includes('interactives/')) { continue; }
    found++;
    const slate = /<slate[^>]*xml:id="([^"]+)"/.exec(xml)[1];
    files.split(/\s+/).concat(/css="([^"]+)"/.exec(xml)[1]).forEach(f => { checks++; assert(fs.existsSync(path.join(root, 'assets', f)), f); });
    const mount = name => ({ mount(id, options) { same(id, slate, file); TESTS[name](options, slate); } });
    const kinds = Object.keys(TESTS);
    new Function(...kinds, plain(/<script>([\s\S]*?)<\/script>/.exec(xml)[1]))(...kinds.map(mount));
  }
});
assert(found > 0, 'no interactives found in the source');
console.log(`${checks} checks passed, ${found} interactives in the book`);
