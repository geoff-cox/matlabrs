/* tracer.js: step through a short program one line at a time.
 *
 *   Tracer.mount('viz-id', {
 *     programs: [{
 *       title: 'Triangle',
 *       code: 'base = 4;\nheight = 10;\narea = 0.5 * base * height\nbase = height;',
 *       ask: { 4: { changes: true, value: 'base' } },     // before line 4 runs
 *       traps: { base: { 4: 'What to say to the answer 4.' } },
 *       after: 'What to say at the end.'
 *     }]
 *   });
 *
 * Each line goes through three phases: read the right side, compute, store.
 * A line that stores a plain number goes straight to the last one.
 *
 * `ask` stops in front of a line until the reader has answered.  It asks which
 * variables will change (`changes`), what one will hold (`value`), or a
 * question with ready answers (`question`, `answers`, `right`, `because`).
 * The reader can also type a program.  Then the last line that gives an old
 * name a new value is asked about.
 */
var Tracer = (function () {
  'use strict';
  var M = MiniMatlab, el = Viz.el, MAX_LINES = 12;

  function show(x) { return M.formatNumber(x, 'short'); }
  function copy(vars) {
    var c = {};
    Object.keys(vars).forEach(function (k) { c[k] = vars[k]; });
    return c;
  }

  // names read in an expression, with their places
  function names(node, found) {
    if (node.k === 'name') { found.push(node); }
    [node.l, node.r, node.x].concat(node.args || []).forEach(function (child) {
      if (child) { names(child, found); }
    });
    return found;
  }

  // the expression with each variable replaced by its value
  function substitute(line, tree, vars) {
    var out = '', at = tree.s;
    names(tree, []).forEach(function (n) {
      if (!M.has(vars, n.name)) { return; }
      var value = show(vars[n.name]);
      out += line.slice(at, n.s) + (value[0] === '-' ? '(' + value + ')' : value);
      at = n.e;
    });
    return out + line.slice(at, tree.e);
  }

  // Every moment of the run, in order, so that Back is only a step back.
  function record(lines) {
    var session = new M.Session(), moments = [], output = [], stopped = null;
    function moment(m) {
      m.vars = copy(session.vars);
      m.output = output.slice();
      moments.push(m);
      return m;
    }
    moment({ line: -1, phase: 'start' });
    lines.some(function (line, i) {
      var parts;
      try {
        parts = M.statements(line).map(M.classify);
        return parts.some(function (st) {
          var events = [], before = copy(session.vars), sub, value, event;
          if (st.kind === 'command') {
            session.step(st, events);
            if (events[0].type === 'clc') { output = []; }
            output = output.concat(events[0].lines || []);
            moment({ line: i, phase: 'command', st: st, event: events[0] });
            return false;
          }
          sub = substitute(line, st.tree, before);
          var reads = names(st.tree, []).map(function (n) { return n.name; });
          var plain = st.tree.k === 'num' || st.tree.k === 'words';
          if (!plain) { moment({ line: i, phase: 'read', st: st, sub: sub, reads: reads }); }
          value = M.evaluate(st.tree, session.vars);
          if (!plain) { moment({ line: i, phase: 'compute', st: st, sub: sub, reads: [], value: value }); }
          session.step(st, events);
          event = events[0];
          output = output.concat(event.lines);
          moment({ line: i, phase: 'store', st: st, sub: sub, value: value, event: event, plain: plain, reads: reads, before: before });
          return false;
        });
      } catch (err) {
        if (!(err instanceof M.MatlabError) && !(err instanceof M.Unsupported)) { throw err; }
        if (err instanceof M.MatlabError) {
          output = output.concat(err.heading === 'Error:' ? 'Error: ' + err.message : [err.heading, err.message].filter(Boolean));
        }
        stopped = moment({ line: i, phase: 'error', error: err });
        return true;
      }
    });
    if (!stopped) { moment({ line: lines.length, phase: 'end' }); }
    return moments;
  }

  // the question for a typed program: its last line that changes an old name
  function lastChange(moments) {
    var ask = {}, parts = {};      // a line with two commands is not asked about
    moments.forEach(function (m) {
      if (/store|command|error/.test(m.phase)) { parts[m.line] = (parts[m.line] || 0) + 1; }
    });
    moments.forEach(function (m) {
      if (m.phase === 'store' && m.st.kind === 'assign' && m.event.old !== undefined && m.event.old !== m.event.value && parts[m.line] === 1) {
        ask = {};
        ask[m.line + 1] = { changes: true, value: m.event.name };
      }
    });
    return ask;
  }

  // what a wrong answer to "which variables will change?" shows
  function changesNote(m, ticked) {
    var target = m.event.name, extra = ticked.filter(function (n) { return n !== target; })[0];
    if (extra && m.reads.indexOf(extra) >= 0) { return '`' + extra + '` is on the right of `=`, so MATLAB only reads it.'; }
    if (extra) { return '`' + extra + '` is not on the left of `=`. It holds a number from an earlier line, and MATLAB does not compute it again.'; }
    return '`' + target + '` is on the left of `=`, so MATLAB stores a value in it.';
  }

  function mount(id, options) {
    var programs = options.programs, program, lines, moments, at, answered, editing = false;

    var codeList = el('ol.tr-code.mono', { 'aria-label': 'The program' });
    var editor = el('textarea', { rows: 7, spellcheck: 'false', autocapitalize: 'off', 'aria-label': 'Your program, one command per line' });
    var codeSide = el('div', null, codeList);
    var workspace = el('div.tr-ws');
    var screen = el('pre.tr-out', { tabindex: '0', 'aria-label': 'Command Window text' });
    var phases = ['Read the right side', 'Compute one value', 'Store it under the name'].map(function (title, i) {
      return { box: null, title: (i + 1) + '. ' + title, text: el('span.mono') };
    });
    phases.forEach(function (p) { p.box = el('div.tr-phase', null, el('b', null, p.title), p.text); });
    var say = el('p.viz-say', { role: 'status', 'aria-live': 'polite' });
    var ask = el('div', { tabindex: '-1' });
    var next = Viz.button('Next step', function () { go(at + 1); }, { 'class': 'main' });
    var back = Viz.button('Back', function () { go(at - 1); });
    var over = Viz.button('Start over', function () { answered = {}; go(0); });
    var edit = Viz.button('Write your own', toggleEdit, { 'class': 'far' });
    var chooser = Viz.choices('Program:', programs.map(function (p) { return p.title; }), function (i) {
      if (editing) { stopEditing(); }
      load(programs[i]);
    });

    function load(p) {
      program = p;
      lines = p.code.split('\n');
      moments = record(lines);
      if (!p.ask) { p.ask = lastChange(moments); }
      answered = {};
      Viz.fill(codeList, lines.map(function (line) { return el('li', null, line); }));
      go(0);
    }

    // is there a question to answer before this moment can be left?
    function question(i) {
      var m = moments[i], coming = moments[i + 1];
      if (!coming || coming.line === m.line || answered[coming.line]) { return null; }
      var q = program.ask[coming.line + 1];
      return q ? { line: coming.line, ask: q, result: moments.filter(function (x) { return x.line === coming.line; }).pop() } : null;
    }

    function go(i) {
      at = Math.max(0, Math.min(i, moments.length - 1));
      draw();
    }

    function draw() {
      var m = moments[at], st = m.st, q = question(at), line = lines[m.line] || '';
      Array.prototype.forEach.call(codeList.children, function (li, i) {
        li.className = i === m.line ? 'now' : '';
        if (i === m.line) { li.setAttribute('aria-current', 'step'); } else { li.removeAttribute('aria-current'); }
        // mark the part of the line that MATLAB is working on
        var part = null;
        if (i === m.line && st && st.tree && m.phase !== 'store') { part = st.tree; }
        if (i === m.line && st && st.kind === 'assign' && m.phase === 'store') { part = { s: st.s, e: st.s + st.target.length }; }
        if (part) {
          Viz.fill(li, el('span', null, lines[i].slice(0, part.s), el('span.part', null, lines[i].slice(part.s, part.e)), lines[i].slice(part.e)));
        } else {
          Viz.fill(li, lines[i]);
        }
      });

      drawWorkspace(m);

      var step = m.phase === 'store' && m.event.type === 'show' ? 1 : { read: 0, compute: 1, store: 2 }[m.phase];
      phases.forEach(function (p, i) {
        p.box.className = 'tr-phase' + (i === step ? ' on' : i < step && !m.plain ? ' done' : '');
        p.text.textContent = '\u00a0';
      });
      if (step >= 0 && !m.plain) {
        var right = line.slice(st.tree.s, st.tree.e);
        Viz.fill(phases[0].text, right, m.sub !== right ? el('span.tr-sub', null, m.sub) : null);
      }
      if (step >= 1 && !m.plain) { phases[1].text.textContent = show(m.value); }
      if (step >= 2) { phases[2].text.textContent = show(m.value) + '  →  ' + m.event.name; }
      phases[0].box.firstChild.textContent = '1. ' + (st && st.kind === 'expression' ? 'Read the line' : 'Read the right side');

      say.className = 'viz-say' + (m.phase === 'error' ? ' stop' : '');
      Viz.fill(say, Viz.rich(describe(m)));
      drawQuestion(q);
      var focused = document.activeElement;
      next.disabled = at === moments.length - 1 || !!q;
      back.disabled = at === 0;
      // a button that is switched off would drop the keyboard reader's place
      if (focused === next && next.disabled) { (q ? ask : over).focus({ preventScroll: true }); }
      if (focused === back && back.disabled) { next.focus({ preventScroll: true }); }
      next.textContent = at === 0 ? 'Run the first line' : m.phase === 'store' || m.phase === 'command' ? 'Next line' : 'Next step';
    }

    // The workspace is drawn like MATLAB's Workspace panel: one row for each
    // name, one value in each row.
    function drawWorkspace(m) {
      var keys = Object.keys(m.vars).sort(M.byName);
      Viz.fill(workspace, keys.length ? el('table.ws', null,
        el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'Name'), el('th', { scope: 'col' }, 'Value'))),
        el('tbody', null, keys.map(function (name) {
          var stored = m.phase === 'store' && m.event.type === 'store' && m.event.name === name;
          var read = m.phase === 'read' && m.reads.indexOf(name) >= 0;
          var old = stored && m.event.old !== undefined;
          return el('tr' + (stored ? '.stored' : read ? '.read' : ''), null, el('td', null, name), el('td', null,
            old ? [el('span.ws-old', null, el('span.viz-hidden', null, 'was '), show(m.event.old)), ' '] : null,
            el('span.ws-value', null, show(m.vars[name])),
            stored || read ? el('span.ws-tag', null, stored ? (old ? 'replaced' : 'new') : 'being read') : null));
        }))) : el('p.ws-empty', null, 'Empty: no variables yet.'));
      Viz.fill(screen, m.output.length ? m.output.join('\n') : el('span.ws-empty', null, 'nothing yet'));
      screen.scrollTop = screen.scrollHeight;
    }

    function digits(x) {
      return M.rounded(x) ? ' MATLAB keeps more digits than it shows.' : '';
    }

    function describe(m) {
      var st = m.st, e = m.event, text;
      switch (m.phase) {
        case 'start': return 'The workspace is empty. MATLAB runs the lines in order, from the top.';
        case 'end': return 'The program is done. ' + (program.after || 'The workspace keeps these values until you clear them.');
        case 'command':
          return e.type === 'clear' ? (e.names.length ? 'MATLAB removed ' + e.names.map(function (n) { return '`' + n + '`'; }).join(', ') + ' from the workspace.' : 'There was nothing to remove.') :
            'This command does not change any variable.';
        case 'error':
          if (m.error instanceof M.Unsupported) { return 'Line ' + (m.line + 1) + ' cannot run here. ' + m.error.message; }
          return 'MATLAB stops at line ' + (m.line + 1) + ': ' + m.error.message + ' The lines below it do not run.';
        case 'read':
          return (st.kind === 'assign' ? 'MATLAB starts on the right of `=`.' : 'This line has no `=`, so MATLAB works out all of it.') +
            (m.reads.length ? ' It looks up the value that each name has right now.' : ' There is no name to look up here.');
        case 'compute': return (st.kind === 'assign' ? 'The right side' : 'The line') + ' becomes one number. Nothing in the workspace has changed yet.' + digits(m.value);
        case 'store':
          if (e.type === 'show') { return 'The line only shows `' + e.name + '`. Nothing is stored.'; }
          text = (m.plain ? (st.kind === 'assign' ? 'The right side' : 'The line') + ' is already one number. ' : '') + (e.old === undefined ? 'MATLAB makes a new variable `' + e.name + '` and stores ' + show(e.value) + ' in it.' :
            e.old === e.value ? '`' + e.name + '` already held ' + show(e.value) + ', so nothing looks different.' :
              '`' + e.name + '` now holds ' + show(e.value) + '. The old value, ' + show(e.old) + ', is gone.');
          return text + (st.kind === 'assign' && Object.keys(m.vars).length > 1 ? ' No other variable changes.' : '') + digits(e.value);
      }
    }

    function drawQuestion(q) {
      if (!q) { Viz.fill(ask); return; }
      var m = q.result, number = q.line + 1, lead = [el('b', null, 'Predict. '), 'Line ' + number + ' is next: ', el('code', null, lines[q.line])];

      // The answers are kept only until the line has run.
      function done(right, text) {
        answered[q.line] = true;
        draw();
        say.className = 'viz-say ' + (right ? 'good' : right === false ? 'bad' : '');
        Viz.fill(say, Viz.rich(text + ' Run line ' + number + ' to see it happen.'));
        next.focus({ preventScroll: true });
      }

      if (q.ask.question) {
        var box = Viz.quiz(q.ask.question, q.ask.answers, q.ask.right, q.ask.because, done);
        box.insertBefore(el('p', null, lead), box.firstChild);
        Viz.fill(ask, box);
        return;
      }

      var ticks = q.ask.changes ? Object.keys(m.before).sort(M.byName).concat('') : [];
      ticks = ticks.map(function (name) {
        var tick = el('input', { type: 'checkbox', value: name, onchange: function () {
          ticks.forEach(function (t) { if (tick.checked && !t.value !== !name) { t.checked = false; } });   // "none" goes alone
        } });
        return tick;
      });
      var input = q.ask.value ? el('input', { type: 'text', autocomplete: 'off', size: '8' }) : null;
      var missing = el('span', { role: 'status' });

      function check(e) {
        e.preventDefault();
        var chosen = ticks.filter(function (t) { return t.checked; }).map(function (t) { return t.value; });
        if ((ticks.length && !chosen.length) || (input && !input.value.trim())) {
          Viz.fill(missing, 'Answer ' + (ticks.length && input ? 'both questions' : 'the question') + ' first.');
          return;
        }
        var notes = [], fine = true;
        if (ticks.length && !(chosen.length === 1 && chosen[0] === m.event.name)) {
          fine = false;
          notes.push(changesNote(m, chosen.filter(Boolean)));
        }
        if (input) {
          var truth = m.vars[q.ask.value], typed = input.value.trim(), value = NaN;
          try { value = M.evaluate(M.parse(M.tokenize(typed)), {}); } catch (err) { /* not a number: wrong */ }
          if (!(Math.abs(value - truth) < 1e-9 || typed === show(truth))) {
            var trap = (program.traps && program.traps[q.ask.value] || {})[typed];
            fine = false;
            notes.push(trap || (notes.length ? '' : 'Watch what MATLAB reads and what it stores.'));
          }
        }
        done(fine, fine ? 'Right.' : 'Not this time. ' + notes.filter(Boolean).join(' '));
      }

      Viz.fill(ask, el('form.viz-ask', { onsubmit: check },
        el('p', null, lead),
        ticks.length ? el('fieldset', null, el('legend', null, 'Which variables will change?'),
          ticks.map(function (t) { return el('label', null, t, t.value ? el('code', null, t.value) : 'none of them'); })) : null,
        input ? el('p', null, el('label', null, 'After line ' + number + ', ', el('code', null, q.ask.value), ' holds ', input)) : null,
        el('div.viz-bar', null, el('button.main', { type: 'submit' }, 'Check'),
          Viz.button('Skip', function () { done(null, 'Skipped.'); }), missing)));
    }

    function toggleEdit() {
      if (!editing) {
        editing = true;
        editor.value = lines.join('\n');
        Viz.fill(codeSide, editor);
        edit.textContent = 'Use this program';
        next.disabled = back.disabled = over.disabled = true;
        Viz.fill(ask);
        say.className = 'viz-say';
        Viz.fill(say, 'Type up to ' + MAX_LINES + ' lines of arithmetic and assignments, one per line.');
        editor.focus();
        return;
      }
      var typed = editor.value.replace(/\s+$/, '').split('\n').filter(function (l) { return l.replace(/%.*/, '').trim(); });
      if (!typed.length || typed.length > MAX_LINES) {
        say.className = 'viz-say bad';
        Viz.fill(say, typed.length ? 'That is ' + typed.length + ' lines. Use at most ' + MAX_LINES + '.' : 'Type at least one line.');
        return;
      }
      stopEditing();
      chooser.mark(-1);
      load({ title: 'Yours', code: typed.join('\n') });
    }
    function stopEditing() {
      editing = false;
      over.disabled = false;
      edit.textContent = 'Write your own';
      Viz.fill(codeSide, codeList);
    }

    Viz.mount(id, function (root) {
      root.className += ' tr';
      Viz.add(root, [
        chooser,
        el('div.tr-cols', null,
          el('div.tr-left', null, el('p.viz-label', null, 'Program'), codeSide),
          el('div.tr-right', null, el('p.viz-label', null, 'Workspace'), workspace, el('p.viz-label', null, 'Command Window shows'), screen)),
        el('div.tr-phases', null, phases.map(function (p) { return p.box; })),
        say, ask,
        el('div.viz-bar.tr-bar', null, next, back, over, edit)
      ]);
      chooser.pick(0);
    });
  }

  return { mount: mount, record: record, lastChange: lastChange, changesNote: changesNote };
})();

if (typeof module !== 'undefined') { module.exports = Tracer; }
