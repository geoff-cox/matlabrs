/* calls.js: step through a function call and watch two workspaces.
 *
 *   Calls.mount('viz-id', {
 *     programs: [{
 *       title: 'One call',
 *       file: 'function fee = entry(people)\n    tickets = 12 * people;\n    fee = tickets + 3;\nend',
 *       commands: 'total = entry(4)',
 *       ask: { before: 'back', question: '...', answers: ['...'], right: 1, because: ['...'] },
 *       after: 'What to say at the end.',
 *       expect: { screen: 'total =\n    51\n', vars: { total: 51 } }      // for the tests
 *     }]
 *   });
 *
 * A tracker above the program shows the steps of the run, and the number of the
 * current one also marks the workspace that MATLAB is working in.
 *
 * `ask` stops the reader in front of one step until there is an answer.
 * `before` says which: 'command 2' (the second command), 'line 2' (line 2 of
 * the function file), or 'back' (the value goes back to the command).
 * The reader can also type a function and commands.  Then the question is
 * which variables are left at the end.
 *
 * Keep ready-made programs small enough for a phone: lines of at most 32
 * characters, names of at most 8, values of at most 4.
 */
var Calls = (function () {
  'use strict';
  var M = MiniMatlab, el = Viz.el, MOST = { file: 10, commands: 5 };

  function show(x) { return M.formatNumber(x, 'short'); }
  function code(text) { return '`' + text + '`'; }
  function list(parts) { return parts.length < 3 ? parts.join(' and ') : parts.slice(0, -1).join(', ') + ', and ' + parts[parts.length - 1]; }
  function yours(m) { return m.frames.length < 2; }
  function place(m) { return yours(m) ? 'in your Workspace' : 'in the workspace of ' + code(m.frames[m.frames.length - 1].name); }

  /* ---------- the run, as a list of steps ---------- */

  // One step is one click.  Making the workspace and filling the inputs is one
  // step; so is every line of the body; so is the end of a command.
  function steps(program) {
    var name = (/^\s*function\s+(?:.*=\s*)?([A-Za-z]\w*)/.exec(program.file) || [])[1] || 'function', files = {};
    files[name + '.m'] = program.file;
    var run = Machine.run({ code: program.commands, files: files }), lines = program.commands.split('\n'), out = [];
    var before = null, command = 0, from = 0;

    run.moments.forEach(function (m, i) {
      var base = m.frames[0], here = m.phase === 'start' ? -1 : m.phase === 'end' ? lines.length : base.line;
      if (m.phase !== 'start' && m.phase !== 'end' && here !== command) { from = before.screen.length; command = here; }
      if (m.screen.length < from) { from = 0; }       // clc
      if (m.phase === 'call' || m.phase === 'end') { before = m; return; }
      out.push({ m: m, command: here, prints: m.screen.slice(from), text: describe(m, before, run, files), name: short(m) });
      before = m;
    });
    var last = out[out.length - 1];
    if (program.after) { last.text += ' ' + program.after; }
    return { name: name, run: run, steps: out };
  }

  // the name of a step in the tracker
  function short(m) {
    var frame = m.frames[m.frames.length - 1];
    return m.phase === 'start' ? '' : m.phase === 'enter' ? 'Call' : m.phase === 'return' ? 'Return' : m.phase === 'error' ? 'Error' :
      !yours(m) ? 'Line ' + (frame.line + 1) : m.phase === 'store' ? 'Store' : m.phase === 'back' ? 'Back' : m.phase === 'print' ? 'Print' : m.phase === 'show' ? 'Show' : 'Command';
  }

  function describe(m, before, run) {
    var fn = m.fn, caller = m.frames.length > 2 ? code(m.frames[m.frames.length - 2].name) : 'your command', frame = m.frames[m.frames.length - 1];
    var line = yours(m) ? '' : 'Line ' + (frame.line + 1) + ' ', text;
    switch (m.phase) {
      case 'start': return 'Your Workspace is empty, and no function is running.';
      case 'enter':
        if (!m.args.length) { return 'MATLAB makes a new, empty workspace for ' + code(fn.name) + '.'; }
        var typed = m.node.args.every(function (a) { return a.k === 'num' || a.k === 'text'; });
        text = typed ? '' : m.args.length > 1 ? 'The values in the parentheses are ' + list(m.args.map(show)) + '. ' : 'The value in the parentheses is ' + show(m.args[0]) + '. ';
        text += 'MATLAB makes a new workspace for ' + code(fn.name);
        return m.args.length === 1 ? text + ' and stores ' + show(m.args[0]) + ' in its input ' + code(fn.inputs[0].text) + '.' :
          text + '. ' + m.args.map(function (a, i) { return (i < 3 ? 'The ' + ['first', 'second', 'third'][i] : 'The next') + ' value, ' + show(a) + ', goes into ' + code(fn.inputs[i].text) + '.'; }).join(' ');
      case 'store':
        var gone = before && before.phase === 'return' ? ' The workspace of ' + code(before.fn.name) + ' is gone.' : '', one = m.stores[0];
        text = m.stores.length === 1 && one.old !== undefined && one.old !== one.value ?
          'changes ' + code(one.name) + ' from ' + show(one.old) + ' to ' + show(one.value) :
          'stores ' + list(m.stores.map(function (s) { return show(s.value) + ' in ' + code(s.name); }));
        if (m.st.targets && m.st.targets.indexOf(null) >= 0) { line = 'The tilde throws one output away. ' + (line || 'MATLAB '); }
        return (line || 'MATLAB ') + text + ', ' + place(m) + '.' + gone + (yours(m) ? '' : m.stores.map(function (s) {
          var twin = m.frames[0].vars;
          return M.has(twin, s.name) ? ' The ' + code(s.name) + ' in your Workspace still holds ' + show(twin[s.name]) + '.' : '';
        }).join(''));
      case 'test': return line + 'asks ' + code(lineOf(m, frame).replace(/^\s*(else)?if\s*/, '').replace(/[\s,;]+$/, '')) + '. The answer is ' + (m.truth ? 'true, so MATLAB runs the lines below it.' : 'false, so MATLAB skips the lines below it.');
      case 'else': return 'Nothing above was true, so MATLAB runs the lines below ' + code(m.st.arms[m.arm].word) + '.';
      case 'switch': return line + 'looks for a case that equals ' + show(m.value) + '.';
      case 'case': return line + (m.truth ? 'fits, so MATLAB runs the lines below it.' : 'does not fit.');
      case 'show': return (line || 'MATLAB ') + 'shows ' + code(m.name) + '. Nothing is stored.';
      case 'print': return (line || 'MATLAB ') + 'prints ' + code(m.text.replace(/\s+$/, '')) + '. Printing stores nothing.';
      case 'command': return m.event.type === 'clear' ? 'MATLAB removes ' + (m.event.names.length ? list(m.event.names.map(code)) : 'nothing') + ' from ' + place(m).slice(3) + '.' :
        m.event.type === 'clc' ? 'In MATLAB, `clc` empties the Command Window now. Here the text stays, so that you can read it.' : 'This command changes no variable.';
      case 'return':
        text = code(fn.name) + ' has reached its `end`. ';
        if (!fn.outputs.length) { return text + 'Its header names no output, so nothing goes back to ' + caller + '.'; }
        if (m.wanted > 1) { return text + 'The values of its outputs, ' + list(m.outputs.map(function (o) { return show(o.value); })) + ', go back to ' + caller + ', in that order.'; }
        if (m.outputs[0].value === undefined) { return text + 'Its output ' + code(m.outputs[0].name) + ' never got a value, so nothing goes back.'; }
        return text + (fn.outputs.length > 1 ? 'The command asks for one value, so only the first output goes back: ' + show(m.outputs[0].value) + '.' :
          'The value of its output ' + code(m.outputs[0].name) + ', ' + show(m.outputs[0].value) + ', goes back to ' + caller + '.');
      case 'back': return 'The workspace of ' + code(m.fn.name) + ' is gone. Your Workspace has not changed.';
      case 'error':
        if (!(m.error instanceof M.MatlabError)) { return 'This cannot run here. ' + m.error.message; }
        text = m.error.message.split('. ')[0].replace(/\.?$/, '.');      // the rest is in the Command Window
        return m.error.reading && m.error.file ? 'MATLAB cannot read line ' + (m.error.line + 1) + ' of ' + code(m.error.file + '.m') + ', so no command can use this function. The message says ' + code(text) : 'MATLAB stops with an error: ' + code(text);
    }
    return '';
  }

  function lineOf(m, frame) { return (frame.fn ? frame.fn.file.lines[frame.line] : '').replace(/%.*$/, ''); }

  // The first step that `before` names, or -1.
  function find(all, where) {
    var number = +String(where).replace(/\D/g, '') - 1, at = -1;
    all.some(function (s, i) {
      var m = s.m, top = m.frames[m.frames.length - 1];
      var hit = /^command/.test(where) ? i > 0 && s.command === number : /^line/.test(where) ? !yours(m) && m.phase !== 'enter' && top.line === number :
        i > 0 && all[i - 1].m.phase === 'return' && all[i - 1].m.frames.length === 2;
      if (hit) { at = i; }
      return hit;
    });
    return at;
  }

  // The question for a program that the reader typed: what is left at the end?
  function question(all, run) {
    var inside = [], left = Object.keys(run.vars).sort(M.byName);
    if (run.error) { return null; }
    all.forEach(function (s) {
      if (!yours(s.m)) { Object.keys(s.m.frames[1].vars).forEach(function (n) { if (inside.indexOf(n) < 0 && left.indexOf(n) < 0) { inside.push(n); } }); }
    });
    if (!inside.length || find(all, 'back') < 0) { return null; }
    var answers = [left.concat(inside).sort(M.byName), left];
    return { before: 'back', question: 'Which variables will be in your Workspace when all the commands are done?',
      answers: answers.map(function (a) { return a.length ? a.map(code).join(', ') : 'none' }), right: 1,
      because: [list(inside.map(code)) + (inside.length > 1 ? ' are' : ' is') + ' in the workspace of the function, and that workspace goes away.',
        'Right. What the function stores stays in its own workspace.'] };
  }

  /* ---------- on the page ---------- */

  function mount(id, options) {
    var program, made, at = 0, answered = false, editing = false;

    function panel(name, head, body, label) { return el('div.cl-panel' + (name ? '.cl-' + name : ''), { role: 'group', 'aria-label': label || head.textContent }, el('div.dt-head', null, head), body); }
    var log = el('ol.cl-log.mono', { 'aria-label': 'Command Window' });
    var fileName = el('span'), file = el('ol.tr-code.mono', { 'aria-label': 'The function file' });
    var fileBox = el('div', null, file), logBox = el('div', null, log);
    var typedFile = Viz.code(el('textarea', { rows: 6, 'aria-label': 'Your function file' }));
    var typedCommands = Viz.code(el('textarea', { rows: 3, 'aria-label': 'Your commands, one per line' }));
    var own = el('div.dt-body'), otherName = el('span'), other = el('div.dt-body');
    var theirs = panel('theirs', otherName, other, 'Workspace of the function'), mine = panel('', el('span', null, 'Your Workspace'), own);
    var say = el('p.viz-say', { role: 'status', 'aria-live': 'polite' }), ask = el('div', { tabindex: '-1' });
    var next = Viz.button('Next step', function () { go(at + 1); }, { 'class': 'main' });
    var back = Viz.button('Back', function () { go(at - 1); });
    var over = Viz.button('Start over', function () { answered = false; go(0); }), tracker = null, trackerBox = el('div');
    var edit = Viz.button('Write your own', toggle, { 'class': 'far' });
    var chooser = Viz.choices('Program:', options.programs.map(function (p) { return p.title; }), function (i) {
      if (editing) { stop(); }
      load(options.programs[i]);
    });

    function load(p) {
      program = p;
      made = steps(p);
      answered = false;
      fileName.textContent = made.name + '.m';
      tracker = made.steps.length > 1 && made.steps.length < 14 ? Viz.tracker(made.steps.slice(1).map(function (s) { return s.name; })) : null;
      Viz.fill(trackerBox, tracker);
      go(0);
    }

    function go(i) {
      at = Math.max(0, Math.min(i, made.steps.length - 1));
      draw();
    }

    function pending() {
      var q = program.ask;
      return q && !answered && find(made.steps, q.before) === at + 1 ? q : null;
    }

    function draw() {
      var step = made.steps[at], m = step.m, top = m.frames[m.frames.length - 1], running = !yours(m), q = pending();

      drawLog(step, running);
      var now = running ? top.line : m.phase === 'error' && m.error.reading && m.error.file ? m.error.line : -1;
      Viz.fill(file, program.file.split('\n').map(function (text, i) { return el('li' + (i === now ? '.now' : ''), { 'aria-current': i === now ? 'step' : null }, text); }));

      drawSpace(own, 'Your Workspace', m.frames[0].vars, yours(m) ? m.stores : null, 'Empty');
      var called = made.steps.slice(0, at + 1).filter(function (s) { return !yours(s.m); }).pop();
      theirs.classList.toggle('on', running);
      otherName.textContent = 'Workspace of ' + (running ? top.name : made.name);
      drawSpace(other, otherName.textContent, running ? top.vars : {}, !running ? null : m.phase === 'enter' ? Object.keys(top.vars).map(function (n) { return { name: n }; }) : m.stores,
        running ? 'Empty' : called ? code(called.m.frames[1].name) + ' is done. Its workspace is gone.' : 'No function is running.');

      if (tracker) { tracker.at(at - 1); }
      Viz.point(tracker && at ? (running ? theirs : mine) : null, [theirs, mine], at);

      say.className = 'viz-say' + (m.phase === 'error' ? ' stop' : '');
      Viz.fill(say, Viz.rich(step.text));
      Viz.fill(ask, q ? Viz.quiz(q.question, q.answers, q.right, q.because, done) : null);

      var focused = document.activeElement;
      next.disabled = at === made.steps.length - 1 || !!q;
      back.disabled = at === 0;
      if (focused === next && next.disabled) { (q ? ask : over).focus({ preventScroll: true }); }
      if (focused === back && back.disabled) { next.focus({ preventScroll: true }); }
      next.textContent = at === 0 ? 'Run the first command' : 'Next step';
    }

    function done(right, text) {
      answered = true;
      draw();
      say.className = 'viz-say ' + (right ? 'good' : 'bad');
      Viz.fill(say, Viz.rich(text + ' Press Next step to see it.'));
      next.focus({ preventScroll: true });
    }

    // the commands with what each one printed under it
    function drawLog(step, running) {
      var commands = program.commands.split('\n');
      Viz.fill(log, commands.map(function (text, i) {
        var ran = made.steps.filter(function (s, k) { return k <= at && s.command === i; }).pop();     // none for a comment
        var print = ran ? ran.prints : '';
        var message = step.m.phase === 'error' && i === step.command ? made.run.message : '';
        if (message) { print = print.slice(0, print.length - message.length); }
        var now = i === step.command;
        return el('li' + (now ? '.now' : i > step.command ? '.later' : ''), { 'aria-current': now ? 'step' : null },
          el('div', null, el('span', { 'aria-hidden': 'true' }, '>> '), text, now && running ? el('span.cl-wait', null, 'waiting') : null),
          print || message ? el('pre', null, print, message ? el('span.error', null, message) : null) : null);
      }));
    }

    function drawSpace(box, caption, vars, stores, empty) {
      var names = Object.keys(vars).sort(M.byName);
      Viz.fill(box, names.length ? el('table.ws', null, el('caption.viz-hidden', null, caption),
        el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'Name'), el('th', { scope: 'col' }, 'Value'))),
        el('tbody', null, names.map(function (n) {
          var fresh = (stores || []).some(function (s) { return s.name === n; });
          return el('tr' + (fresh ? '.stored' : ''), null, el('td', null, n), el('td', null, el('span.ws-value', null, show(vars[n])), fresh ? el('span.viz-hidden', null, ' (just stored)') : null));
        }))) : el('p.ws-empty', null, Viz.rich(empty)));
    }

    function toggle() {
      if (!editing) {
        editing = true;
        typedFile.value = program.file;
        typedCommands.value = program.commands;
        Viz.fill(fileBox, typedFile);
        Viz.fill(logBox, typedCommands);
        edit.textContent = 'Use this program';
        next.disabled = back.disabled = over.disabled = true;
        Viz.fill(ask);
        say.className = 'viz-say';
        Viz.fill(say, 'Change the function, the commands, or both. Then press Use this program.');
        typedFile.focus();
        return;
      }
      var text = { file: typedFile.value, commands: typedCommands.value }, problem = null;
      Object.keys(text).forEach(function (k) {
        text[k] = text[k].split('\n').filter(function (l) { return l.trim(); }).join('\n').replace(/\s+$/, '');
        var many = text[k] ? text[k].split('\n').length : 0;
        if (!problem && (!many || many > MOST[k])) { problem = 'The ' + (k === 'file' ? 'function file' : 'commands') + ' can have 1 to ' + MOST[k] + ' lines here.'; }
      });
      if (!problem && !/^\s*function\b/.test(text.file)) { problem = 'Start the function file with a header, such as `function fee = entry(people)`.'; }
      if (problem) {
        say.className = 'viz-say bad';
        Viz.fill(say, Viz.rich(problem));
        return;
      }
      stop();
      chooser.mark(-1);
      text.title = 'Yours';
      made = steps(text);
      text.ask = question(made.steps, made.run);
      load(text);
      next.focus({ preventScroll: true });
    }
    function stop() {
      editing = false;
      over.disabled = false;
      edit.textContent = 'Write your own';
      Viz.fill(fileBox, file);
      Viz.fill(logBox, log);
    }

    Viz.mount(id, function (root) {
      root.className += ' cl';
      Viz.add(root, [
        el('div.dt-top', null, chooser, over), trackerBox,
        el('div.cl-code', null, panel('', el('span', null, 'Command Window'), logBox), panel('', fileName, fileBox, 'Function file')),
        el('div.cl-spaces', null, mine, theirs),
        say, ask,
        el('div.viz-bar', null, next, back, edit)
      ]);
      chooser.pick(0);
    });
  }

  return { mount: mount, steps: steps, find: find, question: question };
})();

if (typeof module !== 'undefined') { module.exports = Calls; }
