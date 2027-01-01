/* desktop.js: a small practice desktop with a working Command Window.
 *
 *   Desktop.mount('viz-id', {
 *     commands: ['x = 10', 'y = 3;', 'clc'],      // buttons that type for the reader
 *     files: { 'triangle.m': 'base = 4;\n...' }, // leave out for only the Command Window and Workspace
 *     goals: ['quiet', 'screen']                  // names from GOALS below
 *   });
 *
 * A prepared command, and a file, wait for two predictions: will a result be
 * printed, and will the Workspace change?  After every command the box above
 * the panels says what changed.  For `clc` and `clear` there is one question
 * instead: which panel will change?
 *
 * With `steps` the reader follows a fixed sequence.  A progress tracker shows
 * the steps, and the number of the current step marks the place to press or
 * type.  What belongs to a later step waits until then.  After the last step
 * everything is free to use.
 *
 *   steps: [{ name: 'Run x = 8', say: 'Press `x = 8`.', press: 'x = 8' },       // a button of `commands`
 *           { name: 'Open the file', say: '...', open: 'triangle.m' },          // a file in the Files panel
 *           { name: 'Run the file', say: '...', run: 'triangle.m' },            // the Run button in the Editor
 *           { name: 'Type a command', say: '...', type: 'area' }],              // exactly this, at the prompt
 *   finish: 'Now try commands of your own.'
 *
 * With `edit` the Editor holds one file that the reader can change, and there
 * is no Files panel.  This needs machine.js.  Its steps are other ones:
 *
 *   steps: [{ name: 'Run it', say: '...', run: 'party.m' },
 *           { name: 'Rename packs', say: '...', change: 'Rename packs' },       // a button of `edits`
 *           { name: 'Repair it', say: '...', fix: { rolls: 80 } }],             // a run of the reader's own version, without leftovers, that ends with these and shows them
 *
 *   Desktop.mount('viz-id', {
 *     files: { 'party.m': '...' }, edit: 'party.m',
 *     edits: [{ label: 'Rename packs', code: '...',       // a button that changes the file
 *               needs: { packs: 6 },                      // only while the Workspace holds this
 *               question: '...', answers: ['...'], right: 1, because: ['...'],
 *               expect: 'rolls =\n    48\n' }],            // what the run prints, for the tests
 *     goals: [{ text: '...', vars: { rolls: 80 } }]       // a run without leftovers that ends with these and shows them
 *   });
 */
var Desktop = (function () {
  'use strict';
  var M = MiniMatlab, el = Viz.el;

  function of(events, type) { return events.filter(function (e) { return e.type === type; }); }
  function stores(events) { return of(events, 'store').filter(function (e) { return e.name !== 'ans'; }); }

  // each test gets the events of one command and the variables afterwards
  var GOALS = {
    make: ['Make a new variable, and find it in the Workspace.', function (ev) { return stores(ev).some(function (e) { return e.old === undefined; }); }],
    quiet: ['Make a variable without printing anything.', function (ev) { return stores(ev).some(function (e) { return e.old === undefined && !e.lines.length; }); }],
    change: ['Give a variable you already have a new value.', function (ev) { return stores(ev).some(function (e) { return e.old !== undefined && e.old !== e.value; }); }],
    ans: ['Get a result into ans, then use ans in the next command.', function (ev, vars, line) { return /\bans\b/.test(line) && of(ev, 'store').length > 0; }],
    screen: ['Clear the screen, but keep your variables.', function (ev, vars) { return of(ev, 'clc').length > 0 && Object.keys(vars).length > 0; }],
    one: ['Remove one variable, and keep another.', function (ev, vars) { return of(ev, 'clear').some(function (e) { return e.names.length === 1; }) && Object.keys(vars).length > 0; }],
    all: ['Empty the Workspace.', function (ev, vars) { return of(ev, 'clear').some(function (e) { return e.names.length > 0; }) && !Object.keys(vars).length; }],
    run: ['Open a file and run it.', function (ev, vars, line, ran) { return ran; }],
    error: ['Cause an error on purpose, and read what it says.', function (ev, vars, line, ran, error) { return error instanceof M.MatlabError; }]
  };

  // does the screen show every one of these, as MATLAB or as `fprintf` writes it?
  function shows(screen, vars) {
    var lines = screen.replace(/ =\s+/g, ' = ').split('\n').map(function (line) { return line.trim(); });
    return Object.keys(vars).every(function (n) { return lines.indexOf(n + ' = ' + M.formatNumber(vars[n], 'short')) >= 0; });
  }

  // plain-language help for MATLAB's messages
  function explain(error) {
    var name = /^Unrecognized function or variable '(.+)'/.exec(error.message);
    if (name) {
      return 'MATLAB found nothing named `' + name[1] + '`. ' + (error.words ? 'A name cannot contain a space.' :
        'Check the spelling and the capital letters, or run the line that creates it first.');
    }
    if (/reserved keyword/.test(error.message)) { return 'That word is a keyword. MATLAB keeps it for its own use, so it cannot be a variable name.'; }
    if (/^Incorrect use of '='/.test(error.message)) { return 'The left side of `=` must be one variable name and nothing else.'; }
    if (/^Invalid text character/.test(error.message)) { return 'That line holds a symbol that MATLAB does not use there.'; }
    if (/mismatched delimiters/.test(error.message)) { return 'Count the parentheses: each `(` needs its own `)`. If the count is right, look for a missing comma or a missing sign inside them.'; }
    if (/^Invalid expression/.test(error.message)) { return 'Something is missing or in the wrong place. A common cause is a missing `*`: type `2*x`, not `2x`.'; }
    return 'Read the last line of the message first. It says what went wrong.';
  }

  function mount(id, options) {
    var session = new M.Session(), history = [], recall = 0, guess = null;
    var files = options.files || null, open = null, original = options.edit ? files[options.edit] : '';
    var goals = (options.goals || []).map(function (goal) {
      return typeof goal === 'string' ? { test: GOALS[goal][1], item: el('li', null, GOALS[goal][0]) } : { vars: goal.vars, item: el('li', null, Viz.rich(goal.text)) };
    });
    var steps = options.steps || [], at = 0, asking = false;       // the current step; is the reader predicting?
    var tracker = Viz.tracker(steps.map(function (s) { return s.name; }));
    var stepSay = el('p.step-say', { 'aria-live': 'polite' });
    var commandButtons = {}, fileButtons = {}, editButtons = {}, runButton = null, restartButton = null;

    function reached(goal) {
      if (goal.done) { return; }
      goal.done = true;
      goal.item.className = 'done';
      Viz.add(goal.item, [el('span.viz-hidden', null, ' (done)')]);
    }

    function panel(title, body) {
      var look = 'dt-panel dt-' + title.toLowerCase().replace(' ', '-') + (title === 'Files' ? '-panel' : '');
      var box = el('div', { 'class': look, role: 'group', 'aria-label': title + ' panel' },
        el('div.dt-head', null, el('span', null, title), el('span.flag', { 'aria-hidden': 'true' }, 'changed')), body);
      box.flag = function (on) { box.className = look + (on ? ' changed' : ''); };
      return box;
    }

    var log = el('div.dt-body.dt-log' + (options.steps ? '.tall' : ''), { tabindex: '0', role: 'group', 'aria-label': 'Command Window text' });
    var input = el('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Type a command, then press Enter' });
    var enterButton = el('button', { type: 'submit' }, 'Enter');
    var form = el('form.dt-line', { onsubmit: function (e) { e.preventDefault(); guess = null; enter(input.value); } },
      el('span.mono', { 'aria-hidden': 'true' }, '>>'), input, enterButton);
    var commandWindow = panel('Command Window', el('div', null, log, form));
    var table = el('div.dt-body');
    var workspace = panel('Workspace', table);
    var editorBody = el('div.dt-body.dt-edit');
    var editor = panel('Editor', editorBody);
    var fileList = el('div.dt-body.dt-files');
    var filePanel = panel('Files', fileList);
    var what = el('div.dt-what', { role: 'status', 'aria-live': 'polite', tabindex: '-1' });
    var panels = [commandWindow, workspace, editor, filePanel];

    input.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') { return; }
      e.preventDefault();
      recall = Math.max(0, Math.min(history.length, recall + (e.key === 'ArrowUp' ? -1 : 1)));
      input.value = history[recall] || '';
    });

    /* ---------- the fixed sequence ---------- */

    // the part of the desktop that a step uses
    function place(step) {
      return step.fix ? editorBody : step.change ? editButtons[step.change] : step.press ? commandButtons[step.press] : step.open ? fileButtons[step.open] : step.run ? runButton : form;
    }

    // Show where the reader is: in the tracker, and on the desktop itself.
    function showStep() {
      if (!steps.length) { return; }
      var over = at >= steps.length;
      tracker.at(at);
      if (stepSay.step !== at) {           // a screen reader reads it again whenever it is filled
        stepSay.step = at;
        Viz.fill(stepSay, el('b', null, over ? 'All steps done. ' : 'Step ' + (at + 1) + '. '), Viz.rich(over ? options.finish || '' : steps[at].say));
      }

      function ready(node, test) {         // open for use once its own step has come
        if (node) { node.disabled = !over && !steps.some(function (s, i) { return i <= at && test(s); }); }
      }
      Object.keys(commandButtons).forEach(function (c) { ready(commandButtons[c], function (s) { return s.press === c; }); });
      Object.keys(fileButtons).forEach(function (f) { ready(fileButtons[f], function (s) { return s.open === f; }); });
      Object.keys(editButtons).forEach(function (e) { ready(editButtons[e], function (s) { return s.change === e; }); });
      ready(runButton, function (s) { return s.run === (options.edit || open) || s.fix; });
      ready(restartButton, function (s) { return s.fix; });
      if (field) { field.readOnly = !over && !steps[at].fix; }
      [input, enterButton].forEach(function (n) { ready(n, function (s) { return s.type; }); });

      var all = [].concat(panels, what, form, runButton, editorBody);
      [commandButtons, fileButtons, editButtons].forEach(function (group) { Object.keys(group).forEach(function (k) { all.push(group[k]); }); });
      Viz.point(over ? null : asking ? what : place(steps[at]), all, at + 1);
    }

    // Something was done: is it the current step?
    function did(kind, name) {
      asking = false;
      if (at < steps.length && steps[at][kind] === name) { at += 1; }
      showStep();
    }

    function flag(changed) { panels.forEach(function (p) { p.flag(changed.indexOf(p) >= 0); }); }

    var tail = null;             // a line that fprintf has not finished
    function print(text, kind, unfinished) {
      var line = el((tail ? 'span' : 'div') + (kind ? '.' + kind : ''), null, text || '\u00a0');
      (tail || log).appendChild(line);
      tail = unfinished ? tail || line : null;
    }
    function wipe() {
      log.textContent = '';
      tail = null;
    }

    // Put a command at the prompt and ask for two predictions.  The second
    // answer runs it.
    function predict(line, ran) {
      var said = {};
      input.value = ran ? '' : line;
      flag([]);
      function pair(key, question) {
        var row = Viz.choices(question, ['Yes', 'No'], function (i) {
          said[key] = i === 0;
          if ('print' in said && 'store' in said) {
            guess = said;
            enter(line, ran);
            what.focus({ preventScroll: true });
          }
        });
        return row;
      }
      var clears = !ran && /^(clc|clear)\b/.test(line);
      Viz.fill(what, el('p', null, el('b', null, 'Predict. '), ran ? 'You are about to run ' : 'At the prompt: ', el('code', null, ran || line)),
        clears ? el('div.dt-one', null, Viz.choices('What will change?', ['Only the Command Window', 'Only the Workspace', 'Both', 'Neither'], function (i) {
          guess = { print: i === 0 || i === 2, store: i === 1 || i === 2, change: true };
          enter(line);
          what.focus({ preventScroll: true });
        })) : [pair('print', 'Will MATLAB print a result?'), pair('store', 'Will the Workspace change?')]);
      var step = steps[at] || {};
      asking = ran ? step.run === ran : step.press === line;       // not when the reader repeats an earlier step
      showStep();
      what.querySelector('button').focus({ preventScroll: true });
    }

    function enter(line, ran) {
      if (!ran) {
        input.value = '';
        if (!line.trim()) { input.focus(); return; }
        history.push(line);
        recall = history.length;
      }
      print('>> ' + line, 'typed');
      if (options.edit) {
        var file = line.trim().replace(/;$/, ''), isFile = M.has(files, file + '.m') && !M.has(session.vars, file);
        run(isFile ? files[file + '.m'] : line, isFile ? file : '', line);
        return;
      }
      if (ran) {
        report(line, runLines(files[ran]), true);
        return;
      }
      if (files) {                 // typing a file's name runs it
        var name = line.trim().replace(/;$/, '') + '.m';
        if (M.has(files, name) && !M.has(session.vars, line.trim())) { report(line, runLines(files[name]), true); return; }
      }
      report(line, runLines(line), false);
    }

    function runLines(text) {
      var all = { events: [], error: null };
      text.split('\n').some(function (line) {
        var out = session.run(line);
        out.events.forEach(function (e) {
          if (e.type === 'clc') { wipe(); }
          (e.lines || []).forEach(function (l) { print(l); });
        });
        all.events = all.events.concat(out.events);
        all.error = out.error;
        return out.error;
      });
      if (all.error instanceof M.MatlabError) {
        if (all.error.heading === 'Error:') { print('Error: ' + all.error.message, 'error'); } else {
          if (all.error.heading) { print(all.error.heading, 'error'); }
          print(all.error.message, 'error');
        }
      }
      return all;
    }

    function report(line, out, ran) {
      var events = out.events, printed = events.some(function (e) { return (e.lines || []).length; });
      var stored = of(events, 'store'), gone = [].concat.apply([], of(events, 'clear').map(function (e) { return e.names; }));
      var cw = [], ws = [], changed = [];
      var moved = gone.length > 0 || stored.some(function (e) { return e.old !== e.value; });

      if (of(events, 'clc').length) { cw.push('the text is gone.'); }
      if (out.error instanceof M.MatlabError) { cw.push('an error message. ' + explain(out.error)); }
      if (printed) {
        cw.push(events.filter(function (e) { return (e.lines || []).length; }).map(function (e) {
          return '`' + e.lines.join(' ').trim().replace(/\s+/g, ' ') + '`';
        }).join(', ') + ' was printed.');
      }
      if (of(events, 'format').length) { cw.push('from now on, numbers are shown with ' + (session.format === 'long' ? 'about 15 decimals' : '4 decimals') + '.'); }
      if (!cw.length) { cw.push(stored.length ? 'nothing was printed, because of the semicolon.' : 'nothing was printed.'); }

      stored.forEach(function (e) {
        var now = M.formatNumber(e.value, 'short');
        if (stored.some(function (o) { return o !== e && o.name === e.name && stored.indexOf(o) > stored.indexOf(e); })) { return; }
        ws.push(e.old === undefined ? '`' + e.name + '` is new, with the value ' + now + '.' :
          e.old === e.value ? '`' + e.name + '` was stored again with the same value, ' + now + '.' :
            '`' + e.name + '` changed from ' + M.formatNumber(e.old, 'short') + ' to ' + now + '.');
      });
      if (of(events, 'clear').length && !of(events, 'clc').length && !out.error) { cw.push('The earlier text stays.'); }
      if (gone.length) { ws.push(gone.map(function (n) { return '`' + n + '`'; }).join(', ') + (gone.length > 1 ? ' are' : ' is') + ' gone.'); }

      if (printed || out.error instanceof M.MatlabError || of(events, 'clc').length) { changed.push(commandWindow); }
      if (moved) { changed.push(workspace); }

      var lines = out.error instanceof M.Unsupported ? [out.error.message] :
        [mark('print', printed || of(events, 'clc').length > 0) + '**Command Window:** ' + cw.join(' '),
          mark('store', moved) + '**Workspace:** ' + (ws.length ? ws.join(' ') : 'no change.' + (of(events, 'clc').length ? ' `clc` wipes the screen, not the memory.' : ''))];
      guess = null;
      tell(line, lines);
      drawWorkspace(stored.filter(function (e) { return e.old !== e.value; }).map(function (e) { return e.name; }));
      flag(changed);
      goals.forEach(function (g) {
        if (g.test && g.test(events, session.vars, line, ran, out.error)) { reached(g); }
      });
      if (steps.length) {
        var step = steps[at] || {}, typed = line.trim();
        did(ran ? 'run' : step.type ? 'type' : 'press', ran ? typed + '.m' : out.error ? '' : typed);
      }
      log.scrollTop = log.scrollHeight;
    }

    // was the prediction right?
    function mark(key, happened) {
      if (!guess) { return ''; }
      return guess[key] === happened ? '✓ You predicted this. ' : '✗ You predicted ' + (guess.change ? (guess[key] ? 'a change' : 'no change') : guess[key] ? 'yes' : 'no') + '. ';
    }

    function tell(line, lines) {
      Viz.fill(what, line ? el('p', null, 'After ', el('code', null, line)) : null, el('ul', null, lines.map(function (text) {
        var m = /^(.*?)\*\*(.+?)\*\*(.*)$/.exec(text);
        return el('li', null, m ? [m[1] ? el('span.' + (m[1][0] === '✓' ? 'yes' : 'no'), null, m[1]) : null, el('b', null, m[2]), Viz.rich(m[3])] : Viz.rich(text));
      })));
    }

    /* ---------- one file that the reader can change ---------- */

    // The text of a run.  It may end in the middle of a line.
    function write(text, kind) {
      text.split('\n').forEach(function (line, i, all) {
        var end = i === all.length - 1;
        if (line || !end) { print(line, kind, end); }
      });
    }

    // Run a file, or without a name one command.  `answer` is what to say about
    // the reader's prediction.
    function run(text, name, heading, answer) {
      var before = session.vars, out = Machine.run({ code: text, name: name, vars: before });
      var bad = out.error instanceof M.MatlabError;
      text = out.screen.slice(0, out.screen.length - out.message.length);
      var wiped = out.moments.some(function (m) { return m.event && m.event.type === 'clc'; });
      if (wiped) { wipe(); }
      write(text);
      write(out.message, 'error');
      log.scrollTop = log.scrollHeight;
      session.vars = out.vars;

      function names(all) { return all.map(function (n) { return '`' + n + '`'; }).join(', '); }
      var now = Object.keys(out.vars).sort(M.byName), made = now.filter(function (n) { return !M.has(before, n); });
      var moved = now.filter(function (n) { return M.has(before, n) && before[n] !== out.vars[n]; });
      var gone = Object.keys(before).filter(function (n) { return !M.has(out.vars, n); });
      var old = now.filter(function (n) { return name && out.stored.indexOf(n) < 0; });
      var cw = [], ws = [], lines;
      if (wiped && !text) { cw.push('the text is gone.'); }
      if (text) { cw.push('it shows `' + text.trim().replace(/ =\n\s*/g, ' = ').split('\n').join('`, `') + '`.'); }
      if (bad) { cw.push((cw.length ? 'Then comes ' : '') + (name && out.error.reading ? 'an error message. MATLAB reads the whole file before it runs line 1, so no line has run.' : 'an error message. ' + explain(out.error))); }
      if (!cw.length) { cw.push('nothing was printed.'); }
      if (made.length) { ws.push(names(made) + (made.length > 1 ? ' are' : ' is') + ' new.'); }
      if (moved.length) { ws.push(names(moved) + ' changed.'); }
      if (gone.length) { ws.push(names(gone) + (gone.length > 1 ? ' are' : ' is') + ' gone.'); }
      if (!ws.length) { ws.push('no change.'); }
      out.leftovers.forEach(function (l) {
        if (name) { ws.push('Line ' + (l.line + 1) + ' used `' + l.name + '`, but no line above it creates `' + l.name + '`. The value ' + M.formatNumber(l.value, 'short') + ' was there before this run.'); }
      });
      lines = out.error && !bad ? [Viz.rich(out.error.message)] : [[el('b', null, 'Command Window: '), Viz.rich(cw.join(' '))], [el('b', null, 'Workspace: '), Viz.rich(ws.join(' '))]];
      Viz.fill(what, answer ? el('p.viz-say.' + (answer.right ? 'good' : 'bad'), null, Viz.rich(answer.text)) : el('p', null, 'After ', el('code', null, heading)),
        el('ul', null, lines.map(function (l) { return el('li', null, l); })));
      drawWorkspace(out.stored.filter(function (n) { return M.has(out.vars, n) && before[n] !== out.vars[n]; }), old);
      flag([text || bad ? commandWindow : null, made.length || moved.length || gone.length ? workspace : null]);
      goals.forEach(function (g) {
        if (g.vars && fits(g.vars)) { reached(g); }
      });
      function holds(vars) { return name && !out.error && !out.leftovers.length && Object.keys(vars).every(function (n) { return out.vars[n] === vars[n]; }); }
      function fits(vars) { return holds(vars) && shows(text, vars); }
      if (!steps.length) { return; }
      var step = steps[at] || {};
      if (step.fix && holds(step.fix) && !fits(step.fix)) { Viz.add(what, [el('p', null, Viz.rich('The value is right, but this run did not show ' + Object.keys(step.fix).map(function (n) { return '`' + n + ' = ' + M.formatNumber(step.fix[n], 'short') + '`'; }).join(', ') + '. Leave off the semicolon on the line that stores the value.'))]); }
      if (step.fix) { did('fix', fits(step.fix) ? step.fix : null); } else if (step.run && name) { did('run', options.edit); } else { showStep(); }
    }

    function runFile(answer) {
      var name = options.edit.replace(/\.m$/, '');
      print('>> ' + name, 'typed');
      run(files[options.edit], name, name, answer);
    }

    // a button that changes the file, and asks before it runs
    function change(edit) {
      if (Object.keys(edit.needs || {}).some(function (n) { return session.vars[n] !== edit.needs[n]; })) {
        files[options.edit] = field.value = original;
        tell('', ['This needs the values from a run of the first version. The file is that version again.', 'Press Run ' + options.edit + ', and then this button.']);
        return;
      }
      files[options.edit] = field.value = edit.code;
      flag([editor]);
      Viz.fill(what, Viz.quiz(edit.question, edit.answers, edit.right, edit.because, function (right, text) {
        runFile(files[options.edit] === edit.code ? { right: right, text: text } : null);      // the reader may have changed the file
        did('change', edit.label);
        what.focus({ preventScroll: true });
      }));
      asking = (steps[at] || {}).change === edit.label;
      showStep();
      what.querySelector('button').focus({ preventScroll: true });
    }

    function restart() {
      session = new M.Session();
      wipe();
      drawWorkspace([]);
      flag([workspace, commandWindow]);
      tell('', ['MATLAB has started again. The Workspace is empty.', 'Your file `' + options.edit + '` is still there, because it is saved on the disk.']);
    }

    function drawWorkspace(fresh, old) {
      var names = Object.keys(session.vars).sort(M.byName);
      Viz.fill(table, names.length ? el('table', null,
        el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'Name'), el('th', { scope: 'col' }, 'Value'))),
        el('tbody', null, names.map(function (n) {
          return el('tr' + (fresh.indexOf(n) >= 0 ? '.new' : ''), null, el('td', null, n), el('td', null, M.formatNumber(session.vars[n], 'short'),
            old && old.indexOf(n) >= 0 ? el('span.ws-tag', null, 'from before this run') : null));
        }))) : el('span.ws-empty', null, 'Empty'));
    }

    function openFile(name) {
      open = name;
      input.value = '';
      drawEditor();
      flag([editor]);
      tell('', ['**Editor:** it now shows the commands saved in `' + name + '`.', '**Command Window** and **Workspace:** no change. Opening a file does not run it.'.replace(/\*\* and \*\*/, ' and ')]);
      did('open', name);
    }

    var field = options.edit ? Viz.code(el('textarea', { rows: 6, 'aria-label': 'The file ' + options.edit, oninput: function () { files[options.edit] = field.value; } })) : null;
    if (field) { Viz.code(input); }

    function drawEditor() {
      if (field) {
        field.value = files[options.edit] = original;
        runButton = Viz.button('Run ' + options.edit, function () { runFile(null); }, { 'class': 'main' });
        restartButton = Viz.button('Restart MATLAB', restart);
        Viz.fill(editorBody, field, el('div.viz-bar', null, runButton, restartButton));
        return;
      }
      runButton = open ? Viz.button('Run ' + open, function () { predict(open.replace(/\.m$/, ''), open); }, { 'class': 'main' }) : null;
      Viz.fill(editorBody, open ? [el('pre', null, files[open]), el('div.viz-bar', null, runButton)] :
        el('span.ws-empty', null, 'No file is open. Choose one in the Files panel.'));
    }

    function reset() {
      session = new M.Session();
      wipe();
      input.value = '';
      open = null;
      drawWorkspace([]);
      if (files) { drawEditor(); }
      flag([]);
      tell('', field && !steps.length ? ['Press Run ' + options.edit + '. This box then tells you what changed.', 'You can change the file, and you can type commands after `>>`.'] :
        steps.length ? ['After each step, this box tells you what changed.'] :
          ['Press one of the buttons, or type a command after `>>` and press Enter.', 'This box then tells you what changed.']);
      at = 0;
      stepSay.step = null;
      asking = false;
      showStep();
    }

    Viz.mount(id, function (root) {
      var typed = options.commands ? el('div.viz-choices', { role: 'group', 'aria-label': 'Commands to try' }, el('span.viz-choices-label', null, 'Commands:'),
        options.commands.map(function (c) { return (commandButtons[c] = el('button.mono', { type: 'button', onclick: function () { predict(c); } }, c)); })) :
        el('div.viz-choices', { role: 'group', 'aria-label': 'Change the file' }, el('span.viz-choices-label', null, 'Change the file:'),
          options.edits.map(function (e) { return (editButtons[e.label] = Viz.button(e.label, function () { change(e); })); }));
      if (files) {
        Viz.fill(fileList, Object.keys(files).map(function (name) { return (fileButtons[name] = el('button.mono', { type: 'button', onclick: function () { openFile(name); } }, name)); }));
      }
      Viz.add(root, [
        el('div.dt-top', null, typed, Viz.button('Start over', reset)),
        steps.length ? [tracker, stepSay] : null,
        what,
        el('div.dt', null,
          el('div.dt-side', null, files && !field ? filePanel : null, workspace),
          el('div.dt-main', null, files ? editor : null, commandWindow)),
        goals.length ? [el('p.viz-label', { style: 'margin-top:12px' }, 'Can you do these?'), el('ul.goals', null, goals.map(function (g) { return g.item; }))] : null
      ]);
      reset();
    });
  }

  return { mount: mount, shows: shows, GOALS: GOALS };
})();

if (typeof module !== 'undefined') { module.exports = Desktop; }
