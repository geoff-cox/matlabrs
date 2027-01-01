/* paths.js: which lines of an `if` or a `switch` run?
 *
 *   Paths.mount('viz-id', {
 *     name: 'door',                                   // the script is door.m
 *     steps: [
 *       { name: 'age = 16', code: 'age = 16;\nif age >= 21\n  ...', say: '...', after: '...',
 *         runs: [6], screen: '...' }                  // for the tests: the lines to click, and what is printed
 *     ],
 *     finish: 'What to say after the last step.'
 *   });
 *
 * The reader follows the steps in order.  In each one the reader clicks every
 * line that will run.  The answer then shows the way MATLAB takes: numbers for
 * the lines it looks at, in order, and next to each condition what it found.
 * The lines above the first `if` or `switch` always run, so they are not asked
 * about.  After the last step the reader can write a program.
 *
 * Keep lines to about 24 characters.  On a phone, longer ones wrap.
 */
var Paths = (function () {
  'use strict';
  var M = MiniMatlab, el = Viz.el, MOST = 16;

  // Everything about one program: what each line is, and what happened to it.
  //   line = { text, kind: 'first' | 'test' | 'body' | 'end' | '', arm, block, ran, order, truth, note }
  function walk(code, name) {
    var run = Machine.run({ code: code, name: name }), texts = code.split('\n'), order = 0, first = texts.length, crowded = false;
    var lines = texts.map(function (text) { return { text: text, kind: '', ran: false, order: 0, note: '' }; });
    if (run.error && run.error.reading || run.error instanceof M.Unsupported) { return { run: run, lines: lines, blocks: 0 }; }

    var blocks = 0;
    (function read(body, arm, block) {
      body.forEach(function (part) {
        if (part.st.kind !== 'if' && part.st.kind !== 'switch') {
          if (lines[part.line].kind && lines[part.line].kind !== 'body') { crowded = true; }
          if (!lines[part.line].kind) { lines[part.line].kind = 'body'; }
          lines[part.line].arm = arm;
          lines[part.line].block = block;
          return;
        }
        blocks++;
        first = Math.min(first, part.line);
        if (lines[part.line].kind && lines[part.line].kind !== 'else' || lines[part.st.end].kind || part.st.end === part.line) { crowded = true; }   // `else if` is fine
        lines[part.line].kind = part.st.kind === 'if' ? 'test' : 'switch';
        lines[part.st.end].kind = 'end';
        part.st.arms.forEach(function (a) {
          if (a.line !== part.line && lines[a.line].kind) { crowded = true; }
          if (!lines[a.line].kind || a.line === part.line) { lines[a.line].kind = a.word === 'else' || a.word === 'otherwise' ? 'else' : 'test'; }
          lines[a.line].arm = a;
          lines[a.line].outer = arm;
          read(a.body, a, part.st);
        });
      });
    })(run.script.body, null, null);
    lines.forEach(function (l, i) { if (l.kind === 'body' && i < first) { l.kind = 'first'; } });

    run.moments.forEach(function (m) {
      if (m.frames.length > 1 && m.phase !== 'error') { return; }       // inside a function that a line calls
      if (/^(start|end|call|enter|return)$/.test(m.phase) || m.phase === 'error' && !(m.frames[0].line < lines.length)) { return; }
      var l = lines[m.frames[0].line];
      if (!l.order) { l.order = ++order; }
      l.ran = true;
      if (m.phase === 'test') { l.truth = m.truth; l.test = put(m.st.arms[m.arm].test, l.text, m.frames[0].vars); l.note = l.test + ' is ' + (m.truth ? 'true' : 'false'); }
      if (m.phase === 'case') { l.truth = m.truth; l.note = m.truth ? 'fits ' + M.formatNumber(m.value) : 'does not fit'; }
      if (m.phase === 'switch') { l.note = 'look for ' + M.formatNumber(m.value); }
      if (m.phase === 'else') { l.truth = true; l.note = m.st.kind === 'if' ? 'nothing above was true' : 'no case fits'; }
      if (m.phase === 'error') { l.stopped = true; l.note = 'MATLAB stops here'; }
    });
    lines.forEach(function (l) {
      if (!l.ran && (l.kind === 'test' || l.kind === 'else')) { l.note = 'not looked at'; }
      if (!l.ran && l.kind === 'body') { l.note = 'skipped'; }
    });
    return { run: run, lines: lines, blocks: blocks, crowded: crowded };
  }

  // The condition as it stands in the line, with values for the variables.  A
  // negative value goes in parentheses where the sign could be misread.
  function put(node, text, vars) {
    var out = '', last = node.s;
    M.tokenize(text, true).forEach(function (t, i, all) {
      if (t.s < node.s || t.e > node.e) { return; }
      var next = all[i + 1], before = all[i - 1], value = t.text;
      if (t.t === 'name' && M.has(vars, t.text) && !(next && next.t === '(')) {
        value = M.formatNumber(vars[t.text]);
        if (typeof vars[t.text] === 'number' && isFinite(vars[t.text]) && Number(value) !== vars[t.text]) { value = t.text; }    // 0.3000 is not all of it
        if (/^-/.test(value) && (next && next.t === '^' || before && before.e > node.s && /^[-+*/^~]$/.test(before.t))) { value = '(' + value + ')'; }
      }
      out += text.slice(last, t.s) + value;
      last = t.e;
    });
    return out;
  }

  function choices(made) { return made.lines.map(function (l, i) { return l.kind === 'body' ? i : -1; }).filter(function (i) { return i >= 0; }); }
  function answer(made) { return choices(made).filter(function (i) { return made.lines[i].ran; }); }

  // why line i does, or does not, run
  function why(made, i) {
    var l = made.lines[i], n = 'Line ' + (i + 1), arm = l.arm, head = arm && made.lines[arm.line], isIf = l.block && l.block.kind === 'if';
    if (l.ran) {
      if (!arm) { return n + ' runs too. It stands below `end`, so it runs in every case.'; }
      if (head.kind === 'else') { return n + ' runs. ' + (isIf ? 'No condition above it was true.' : 'No case fits.'); }
      return n + ' runs. ' + (isIf ? '`' + head.test + '` is true.' : 'Its case fits.');
    }
    n += ' does not run. ';
    var stop = made.lines.map(function (x) { return Boolean(x.stopped); }).indexOf(true);
    if (arm && head.ran && head.truth === false) { return n + (isIf ? '`' + head.test + '` is false.' : 'Its case does not fit.'); }
    if (!arm || head.ran || !l.block.arms.some(function (a) { return made.lines[a.line].truth; })) {
      if (arm && !head.ran && head.outer && made.lines[head.outer.line].truth !== true && !made.lines[head.outer.line].stopped && !(stop >= 0 && stop < head.outer.line)) { return n + 'It stands inside lines that MATLAB skips.'; }
      return n + 'MATLAB stops with an error at line ' + (stop + 1) + '.';
    }
    return n + (isIf ? 'A condition above it was true, so MATLAB goes to `end`.' : 'A case above it fits, so MATLAB goes to `end`.');
  }

  function mount(id, options) {
    var steps = options.steps, now = 0, made, picked = {}, own = null, name = options.name || 'demo';
    var tracker = Viz.tracker(steps.map(function (s) { return s.name; }));
    var say = el('p.step-say', { 'aria-live': 'polite' }), code = el('div.pt-code', { tabindex: '-1' }), tell = el('p.viz-say', { role: 'status', 'aria-live': 'polite' }), out = el('div'), bar = el('div.viz-bar');
    var field = Viz.code(el('textarea', { rows: 9, 'aria-label': 'Your program' }));

    function message(kind, text) {
      tell.className = 'viz-say ' + kind;
      Viz.fill(tell, Viz.rich(text));
    }

    function show(step) {
      made = walk(step.code, name);
      picked = {};
      message('', '');
      Viz.fill(out);
      drawCode(null);
      Viz.fill(bar, Viz.button('Check', function () { check(step); }, { 'class': 'main' }));
      Viz.point(now < steps.length ? code : null, [code], now + 1);
    }

    function draw() {
      var over = now >= steps.length;
      own = null;
      tracker.at(now);
      Viz.fill(say, el('b', null, over ? 'All steps done. ' : 'Step ' + (now + 1) + '. '), Viz.rich(over ? options.finish || '' : steps[now].say || 'Click every line that will run. Then press Check.'));
      if (over) { write(steps[steps.length - 1].code); } else { show(steps[now]); }
    }

    // the button that was pressed is gone, so the keyboard goes on from here
    function reach() { code.focus({ preventScroll: true }); }

    // before the check the lines are buttons, afterwards they have notes
    function drawCode(wrong) {
      Viz.fill(code, el('div.dt-head', null, name + '.m'), el('ol.pt-lines', { 'aria-label': 'The program' }, made.lines.map(function (l, i) {
        var number = el('span.pt-number', { 'aria-hidden': 'true' }, i + 1);
        if (!wrong) {
          if (l.kind !== 'body') { return el('li', null, el('span.pt-line', null, el('span.pt-mark'), number, el('span.mono.pt-text', null, l.text))); }
          var b = el('button.pt-pick', { type: 'button', 'aria-pressed': 'false', 'aria-label': 'Line ' + (i + 1) + ': ' + l.text.trim(), onclick: function () {
            picked[i] = !picked[i];
            b.setAttribute('aria-pressed', String(picked[i]));
            b.firstChild.textContent = picked[i] ? '☑' : '☐';
          } }, el('span.pt-mark', { 'aria-hidden': 'true' }, '☐'), number, el('span.mono.pt-text', null, l.text));
          return el('li', null, b);
        }
        var bad = wrong.indexOf(i) >= 0;
        return el('li' + (l.ran ? '.ran' : l.kind === 'end' || !l.kind ? '' : '.idle') + (bad ? '.wrong' : ''), null, el('span.pt-line', null,
          el('span.pt-mark', null, l.ran ? el('span.pt-order', null, el('span.viz-hidden', null, 'Stop '), l.order) : null), number, el('span.mono.pt-text', null, l.text)),
          l.note || bad ? el('span.pt-note' + (l.truth === true ? '.yes' : l.truth === false ? '.no' : ''), null, l.note, bad ? el('b', null, picked[i] ? ' ✗ you clicked it' : ' ✗ you missed it') : null) : null);
      })));
    }

    function check(step) {
      var right = answer(made), wrong = choices(made).filter(function (i) { return Boolean(picked[i]) !== (right.indexOf(i) >= 0); });
      drawCode(wrong);
      Viz.point(null, [code], 0);
      message(wrong.length ? 'bad' : 'good', wrong.length ? why(made, wrong[0]) : 'Right. ' + (step.after || ''));
      if (wrong.length && step.after) { Viz.add(tell, [' ', Viz.rich(step.after)]); }
      Viz.fill(out, el('p.viz-label', { style: 'margin-top:10px' }, 'Command Window'), el('pre.pr-out', null, made.run.screen || el('i', null, 'nothing is printed')));
      var again = Viz.button('Try again', function () { show(step); reach(); }), next;
      if (own) {
        next = Viz.button('Change the program', function () { write(own.code); field.focus({ preventScroll: true }); }, { 'class': 'main' });
      } else {
        next = Viz.button(now === steps.length - 1 ? 'Finish' : 'Next step', function () { now += 1; draw(); reach(); }, { 'class': 'main' });
      }
      Viz.fill(bar, next, again);
      next.focus({ preventScroll: true });
    }

    // the reader's own program
    function write(text) {
      own = null;
      field.value = text;
      message('', '');
      Viz.fill(out);
      Viz.fill(code, el('div.dt-head', null, name + '.m'), field);
      Viz.point(null, [code], 0);
      Viz.fill(bar, Viz.button('Use this program', use, { 'class': 'main' }));
    }
    function use() {
      var text = field.value.replace(/\s+$/, ''), test;
      if (!text || text.split('\n').length > MOST) { message('bad', 'The program can have 1 to ' + MOST + ' lines here.'); return; }
      test = walk(text, name);
      if (test.run.error && (test.run.error.reading || test.run.error instanceof M.Unsupported)) {
        message('bad', test.run.error instanceof M.Unsupported ? test.run.error.message : 'MATLAB cannot read line ' + (test.run.error.line + 1) + '. ' + test.run.error.message);
        return;
      }
      if (test.crowded) { message('bad', 'Put each command on a line of its own, below the `if`, `else`, or `case`, and above the `end`.'); return; }
      if (!choices(test).length) { message('bad', 'This program has no line that depends on an `if` or a `switch`.'); return; }
      own = { code: text };
      show(own);
      reach();
    }

    Viz.mount(id, function (root) {
      Viz.add(root, [el('div.dt-top', null, say, Viz.button('Start over', function () { now = 0; draw(); reach(); })), tracker, code, tell, out, bar]);
      draw();
    });
  }

  return { mount: mount, walk: walk, choices: choices, answer: answer, why: why };
})();

if (typeof module !== 'undefined') { module.exports = Paths; }
