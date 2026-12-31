/* Tests for the book's interactives.  Run with: node scripts/test_interactives.js
 *
 * 1. The small MATLAB interpreter: values, displays, and error messages, for
 *    single commands and for files with functions and fprintf.
 * 2. The order-of-operations stepper: every accepted order gives the same value.
 * 3. The settings in the book's source: every ready-made program, expression,
 *    and command does what the page around it says.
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
const Calls = load('calls'), Printer = load('printer');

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
    (o.goals || []).forEach(goal => { checks++; assert(goal.vars || M.has(Desktop.GOALS, goal), where + ' has no goal ' + goal); });
    if (o.edit) {                // press the buttons from left to right
      const name = o.edit.replace(/\.m$/, '');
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
const FAILING = { 'cmdwin-viz-screen-and-workspace-slate': ['x + 2'] };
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
    assert(!/\/(calls|printer)\.js/.test(files) && !/\bedit:/.test(xml) || /mini-matlab\.js interactives\/machine\.js interactives\/viz\.js/.test(files), slate + ' needs machine.js before viz.js');
    const mount = name => ({ mount(id, options) { same(id, slate, file); TESTS[name](options, slate); } });
    const kinds = Object.keys(TESTS);
    new Function(...kinds, plain(/<script>([\s\S]*?)<\/script>/.exec(xml)[1]))(...kinds.map(mount));
  }
});
assert(found > 0, 'no interactives found in the source');
console.log(`${checks} checks passed, ${found} interactives in the book`);
