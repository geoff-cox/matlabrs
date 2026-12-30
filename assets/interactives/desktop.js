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
 * the panels says what changed.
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
    var files = options.files || null, open = null;
    var goals = (options.goals || []).map(function (name) { return { text: GOALS[name][0], test: GOALS[name][1], item: el('li', null, GOALS[name][0]) }; });

    function panel(title, body) {
      var look = 'dt-panel dt-' + title.toLowerCase().replace(' ', '-') + (title === 'Files' ? '-panel' : '');
      var box = el('div', { 'class': look, role: 'group', 'aria-label': title + ' panel' },
        el('div.dt-head', null, el('span', null, title), el('span.flag', { 'aria-hidden': 'true' }, 'changed')), body);
      box.flag = function (on) { box.className = look + (on ? ' changed' : ''); };
      return box;
    }

    var log = el('div.dt-body.dt-log', { tabindex: '0', role: 'group', 'aria-label': 'Command Window text' });
    var input = el('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Type a command, then press Enter' });
    var form = el('form.dt-line', { onsubmit: function (e) { e.preventDefault(); guess = null; enter(input.value); } },
      el('span.mono', { 'aria-hidden': 'true' }, '>>'), input, el('button', { type: 'submit' }, 'Enter'));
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

    function flag(changed) { panels.forEach(function (p) { p.flag(changed.indexOf(p) >= 0); }); }

    function print(text, kind) { log.appendChild(el('div' + (kind ? '.' + kind : ''), null, text || '\u00a0')); }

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
      Viz.fill(what, el('p', null, el('b', null, 'Predict. '), ran ? 'You are about to run ' : 'At the prompt: ', el('code', null, ran || line)),
        pair('print', 'Will MATLAB print a result?'),
        pair('store', 'Will the Workspace change?'));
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
          if (e.type === 'clc') { log.textContent = ''; }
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
        [mark('print', printed) + '**Command Window:** ' + cw.join(' '),
          mark('store', moved) + '**Workspace:** ' + (ws.length ? ws.join(' ') : 'no change.' + (of(events, 'clc').length ? ' `clc` wipes the screen, not the memory.' : ''))];
      guess = null;
      tell(line, lines);
      drawWorkspace(stored.filter(function (e) { return e.old !== e.value; }).map(function (e) { return e.name; }));
      flag(changed);
      goals.forEach(function (g) {
        if (!g.done && g.test(events, session.vars, line, ran, out.error)) {
          g.done = true;
          g.item.className = 'done';
          Viz.add(g.item, [el('span.viz-hidden', null, ' (done)')]);
        }
      });
      log.scrollTop = log.scrollHeight;
    }

    // was the prediction right?
    function mark(key, happened) {
      return !guess ? '' : guess[key] === happened ? '✓ You predicted this. ' : '✗ You predicted ' + (guess[key] ? 'yes' : 'no') + '. ';
    }

    function tell(line, lines) {
      Viz.fill(what, line ? el('p', null, 'After ', el('code', null, line)) : null, el('ul', null, lines.map(function (text) {
        var m = /^(.*?)\*\*(.+?)\*\*(.*)$/.exec(text);
        return el('li', null, m ? [m[1] ? el('span.' + (m[1][0] === '✓' ? 'yes' : 'no'), null, m[1]) : null, el('b', null, m[2]), Viz.rich(m[3])] : Viz.rich(text));
      })));
    }

    function drawWorkspace(fresh) {
      var names = Object.keys(session.vars).sort(M.byName);
      Viz.fill(table, names.length ? el('table', null,
        el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'Name'), el('th', { scope: 'col' }, 'Value'))),
        el('tbody', null, names.map(function (n) {
          return el('tr' + (fresh.indexOf(n) >= 0 ? '.new' : ''), null, el('td', null, n), el('td', null, M.formatNumber(session.vars[n], 'short')));
        }))) : el('span.ws-empty', null, 'Empty'));
    }

    function openFile(name) {
      open = name;
      drawEditor();
      flag([editor]);
      tell('', ['**Editor:** it now shows the commands saved in `' + name + '`.', '**Command Window** and **Workspace:** no change. Opening a file does not run it.'.replace(/\*\* and \*\*/, ' and ')]);
    }

    function drawEditor() {
      Viz.fill(editorBody, open ? [el('pre', null, files[open]), el('div.viz-bar', null, Viz.button('Run ' + open, function () { predict(open.replace(/\.m$/, ''), open); }, { 'class': 'main' }))] :
        el('span.ws-empty', null, 'No file is open. Choose one in the Files panel.'));
    }

    function reset() {
      session = new M.Session();
      log.textContent = '';
      input.value = '';
      open = null;
      drawWorkspace([]);
      if (files) { drawEditor(); }
      flag([]);
      tell('', ['Press one of the buttons, or type a command after `>>` and press Enter.', 'This box then tells you what changed.']);
    }

    Viz.mount(id, function (root) {
      var typed = el('div.viz-choices', { role: 'group', 'aria-label': 'Commands to try' }, el('span.viz-choices-label', null, 'Commands:'),
        options.commands.map(function (c) { return el('button.mono', { type: 'button', onclick: function () { predict(c); } }, c); }));
      if (files) {
        Viz.fill(fileList, Object.keys(files).map(function (name) { return el('button.mono', { type: 'button', onclick: function () { openFile(name); } }, name); }));
      }
      Viz.add(root, [
        typed,
        what,
        el('div.dt', null,
          el('div.dt-side', null, files ? filePanel : null, workspace),
          el('div.dt-main', null, files ? editor : null, commandWindow)),
        goals.length ? [el('p.viz-label', { style: 'margin-top:12px' }, 'Can you do these?'), el('ul.goals', null, goals.map(function (g) { return g.item; }))] : null,
        el('div.viz-bar', null, Viz.button('Start over', reset))
      ]);
      reset();
    });
  }

  return { mount: mount, GOALS: GOALS };
})();

if (typeof module !== 'undefined') { module.exports = Desktop; }
