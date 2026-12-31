/* printer.js: predict what one fprintf command prints, character by character.
 *
 *   Printer.mount('viz-id', {
 *     examples: [{
 *       title: 'Two values',
 *       command: "fprintf('Row %i, seat %i\\n', 7, 12)",
 *       traps: { 'Row 12, seat 7': 'What to say to this answer.' },
 *       after: 'What to say with the result.',
 *       expect: 'Row 7, seat 12\n'                                       // for the tests
 *     }, {
 *       title: 'Wrong kind', command: "...",
 *       ask: { question: '...', answers: ['...'], right: 2, because: ['...'] }   // instead of typing
 *     }],
 *     goals: ['percent', 'lines']                                       // names from GOALS below
 *   });
 *
 * The reader types the prediction and says where the next >> will stand.  The
 * result shows the text cut into pieces, with each value in its placeholder.
 * The command can be changed.
 */
var Printer = (function () {
  'use strict';
  var M = MiniMatlab, el = Viz.el;

  // each test gets what the command printed
  var GOALS = {
    percent: ['Print `Battery: 80%` on a line of its own. The 80 comes after the text, as a value.', function (p) {
      return p.text === 'Battery: 80%\n' && p.pieces.some(function (x) { return x.value !== null; });
    }],
    lines: ['Print two lines with one command.', function (p) { return /\n[^\n]/.test(p.text); }]
  };

  // Run one command.  Gives { printed } or { problem, matlab, message }.
  function run(command) {
    if (/^\s*fprintf\s*\(\s*[^\s'"\u2018\u201c]/.test(command)) { return { problem: 'Put the text in single quotes: `fprintf(\'text\\n\', value)`.' }; }
    var out = Machine.run({ code: command }), prints = out.moments.filter(function (m) { return m.phase === 'print'; });
    if (out.error) { return { problem: out.error.message, matlab: out.error instanceof M.MatlabError, message: out.message.trim() }; }
    if (prints.length !== 1 || out.moments.length !== 3 || !prints[0].printed.pieces) { return { problem: 'Type one `fprintf` command here.' }; }
    return { printed: prints[0].printed };
  }

  function trim(text) { return text.replace(/[ \t]+(?=\n|$)/g, '').replace(/\n+$/, ''); }
  function name(c) { return c === ' ' ? 'a space' : c === '\n' ? 'a new line' : '`' + c + '`'; }

  // Where does the prediction leave the printed text?
  function compare(guess, text) {
    var a = trim(guess), b = trim(text), k = 0;
    if (a === b) { return null; }
    while (k < a.length && a[k] === b[k]) { k++; }
    var lines = b.slice(0, k).split('\n'), start = lines.pop();
    if (k && !start) { return (lines.length > 1 ? 'Lines 1 to ' + lines.length + ' are' : 'Line 1 is') + ' right. Line ' + (lines.length + 1) + ' starts with ' + name(b[k]) + ', not ' + name(a[k]) + '.'; }
    var same = k ? 'The same up to `' + start + '`. ' : '';
    if (k === a.length) { return same + 'After that, MATLAB prints more.'; }
    if (k === b.length) { return same + 'There MATLAB stops.'; }
    return (same ? same + 'The next character is ' : 'The first character is ') + name(b[k]) + ', not ' + name(a[k]) + '.';
  }

  // what the pieces cannot show by themselves
  function note(p) {
    if (/\/n$/.test(p.text)) { return 'The code for a new line is `\\n`, with a backslash.'; }
    var values = p.pieces.filter(function (x) { return x.value !== null; }).length, slots = p.items.filter(function (i) { return i.kind === 'slot'; }).length;
    if (p.short) { return 'There is no value left for the next placeholder, so MATLAB stops there.'; }
    if (values > slots) { return 'There are more values than placeholders, so MATLAB goes through the text again.'; }
    if (!/\n$/.test(p.text)) { return 'Nothing starts a new line, so the next `>>` comes right after the text.'; }
    return '';
  }

  function words(p) {
    var lines = p.text.split('\n'), ends = lines[lines.length - 1] === '';
    if (ends) { lines.pop(); }
    return (lines.length === 1 ? 'Prints one line: ' : 'Prints ' + lines.length + ' lines: ') + lines.join(', then ') + '. ' +
      (ends ? 'The next prompt is on a new line.' : 'The next prompt follows on the same line.');
  }

  function mount(id, options) {
    var example, spaces = false, last = null, where = null;
    var goals = (options.goals || []).map(function (g) { return { test: GOALS[g][1], item: el('li', null, Viz.rich(GOALS[g][0])) }; });

    var command = Viz.code(el('textarea', { rows: 1, 'aria-label': 'The command' }));     // it wraps on a phone
    var guess = Viz.code(el('textarea', { rows: 2, 'aria-label': 'What the command prints' }));
    var next = Viz.choices('The next >> is', ['on a new line', 'right after the text'], function (i) { where = i; });
    var missing = el('span', { role: 'status' });
    var form = el('form.viz-ask', { onsubmit: function (e) { e.preventDefault(); check(); } },
      el('p', null, el('b', null, 'Predict. '), 'Type exactly what it prints. Spaces count.'), guess, next,
      el('div.viz-bar', null, el('button.main', { type: 'submit' }, 'Check'), Viz.button('Show me', function () { reveal(null, ''); }), missing));
    var ask = el('div'), say = el('p.viz-say', { role: 'status', 'aria-live': 'polite', tabindex: '-1' }), result = el('div.pr-result');
    var chooser = Viz.choices('Example:', options.examples.map(function (e) { return e.title; }), function (i) {
      example = options.examples[i];
      command.value = example.command;
      grow();
      question(example.ask);
    });
    function grow() {
      command.style.height = 'auto';
      if (command.scrollHeight) { command.style.height = command.scrollHeight + 2 + 'px'; }
    }
    window.addEventListener('resize', grow);
    command.addEventListener('input', function () {
      grow();
      if (example) { chooser.mark(-1); }
      example = null;
      question(null);
    });
    command.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') { return; }
      e.preventDefault();
      guess.focus();
    });

    function question(choices) {
      last = null;
      where = null;
      guess.value = '';
      next.mark(-1);
      Viz.fill(missing);
      Viz.fill(result);
      say.className = 'viz-say';
      Viz.fill(say);
      Viz.fill(ask, choices ? Viz.quiz(choices.question, choices.answers, choices.right, choices.because, function (right, text) { reveal(right, text); }) : form);
    }

    function check() {
      var out = run(command.value), wrong, place;
      if (out.printed) {
        if (!guess.value.trim() || where === null) {
          Viz.fill(missing, guess.value.trim() ? 'Say where the next >> stands.' : 'Type what it prints first.');
          return;
        }
        wrong = compare(guess.value, out.printed.text);
        place = (where === 0) === /\n$/.test(out.printed.text);
        if (wrong && example && M.has(example.traps || {}, trim(guess.value))) { wrong = example.traps[trim(guess.value)]; }
        reveal(!wrong && place, (wrong || (place ? 'Right.' : 'The text is right.')) + (place || !where ? '' : ' The next `>>` is on a new line, because the text ends with `\\n`.'));
      } else {
        reveal(null, '');
      }
    }

    function reveal(right, text) {
      last = run(command.value);
      Viz.fill(ask);
      if (last.printed) {
        text = [text, note(last.printed), example && example.after].filter(Boolean).join(' ') || 'Here is what it prints.';
        goals.forEach(function (g) {
          if (!g.done && !example && g.test(last.printed)) {
            g.done = true;
            g.item.className = 'done';
            Viz.add(g.item, [el('span.viz-hidden', null, ' (done)')]);
          }
        });
      } else {
        text = last.matlab ? 'MATLAB cannot run this line.' : last.problem;
        right = null;
      }
      say.className = 'viz-say' + (right === null ? '' : right ? ' good' : ' bad');
      Viz.fill(say, Viz.rich(text));
      draw();
      say.focus({ preventScroll: true });
    }

    function again() {
      question(example && example.ask);
      (example && example.ask ? ask.querySelector('button') : guess).focus({ preventScroll: true });
    }

    function draw() {
      if (!last.printed) {
        Viz.fill(result, last.matlab ? el('pre.pr-out', null, el('span.error', null, last.message)) : null,
          el('div.viz-bar', null, Viz.button('Try again', again)));
        return;
      }
      var p = last.printed;
      function mark(text) { return spaces ? text.replace(/ /g, '·').replace(/\n/g, '↵\n') : text; }
      var row = [], rows = [row], unfilled = null;
      p.pieces.forEach(function (x, i) {
        if (i && x.item === p.items[0]) { row = []; rows.push(row); }
        row.push(x.item.kind === 'line' ? el('span.pr-piece.line', null, el('small', null, '\\n'), 'new line') :
          x.item.kind === 'slot' ? el('span.pr-piece.slot', null, el('small', null, x.item.src), mark(x.text)) :
            el('span.pr-piece', null, el('small', null, 'text'), mark(x.text)));
      });
      if (p.short) { unfilled = p.items[p.items.indexOf(p.pieces[p.pieces.length - 1].item) + 1] || p.items[0]; }
      if (p.short) { p.items.slice(p.items.indexOf(unfilled)).some(function (i) { if (i.kind === 'slot') { row.push(el('span.pr-piece.none', null, el('small', null, i.src), 'no value')); return true; } return false; }); }
      Viz.fill(result,
        el('p.viz-label', null, 'Command Window'),
        el('span.viz-hidden', null, words(p)),
        el('pre.pr-out', { 'aria-hidden': 'true' }, el('span.typed', null, '>> ' + command.value + '\n'), el('b', null, mark(p.text)), '>> '),
        el('p.viz-label', null, 'Piece by piece'),
        rows.map(function (r) { return el('div.pr-row', null, r); }),
        el('div.viz-bar', null, Viz.button('Try again', again), Viz.button('Show spaces', function () {
          spaces = !spaces;
          draw();
          result.querySelector('[aria-pressed]').focus({ preventScroll: true });
        }, { 'aria-pressed': String(spaces) })));
    }

    Viz.mount(id, function (root) {
      Viz.add(root, [
        chooser,
        el('div.dt-line.pr-line', null, el('span.mono', { 'aria-hidden': 'true' }, '>>'), command),
        say, ask, result,
        goals.length ? [el('p.viz-label', { style: 'margin-top:12px' }, 'Change the command to do these:'), el('ul.goals', null, goals.map(function (g) { return g.item; }))] : null
      ]);
      chooser.pick(0);
      window.addEventListener('load', grow);
    });
  }

  return { mount: mount, run: run, compare: compare, GOALS: GOALS };
})();

if (typeof module !== 'undefined') { module.exports = Printer; }
