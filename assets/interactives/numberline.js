/* numberline.js: for which x is a condition true?
 *
 *   NumberLine.mount('viz-id', {
 *     from: 0, to: 10,
 *     steps: [
 *       { name: 'x > 6', mark: 'x > 6', cells: [7, 8, 9, 10], after: 'What to say when it is right.' },
 *       { name: 'Write one', write: 'x < 2 | x > 7', cells: [0, 1, 8, 9, 10], after: '...' }
 *     ],
 *     finish: 'What to say after the last step.'
 *   });
 *
 * The reader follows the steps in order.  In a `mark` step the condition is
 * given, and the reader marks every whole number x for which it is true.  In a
 * `write` step the numbers are marked, and the reader types a condition that is
 * true for exactly these.  The answer then shows one row for each part of the
 * condition.  `cells` is for the tests.  After the last step the reader can
 * type any condition with x.
 */
var NumberLine = (function () {
  'use strict';
  var M = MiniMatlab, el = Viz.el;

  // Read a condition with x.  Throws what to tell the reader.
  function read(text) {
    var tokens = M.tokenize(text), tree;
    if (tokens.length && /^(~=|[<>=])/.test(tokens[0].t)) { throw new M.Unsupported('Put `x` in front of the `' + tokens[0].t + '`.'); }
    if (!tokens.length) { throw new M.Unsupported('Type a condition with `x` first.'); }
    tree = M.parse(tokens);
    if (tokens.some(function (t) { return t.t === 'name' && t.text !== 'x' && !M.has(M.CONSTANTS, t.text) && !M.has(M.FUNCTIONS, t.text); })) { throw new M.Unsupported('Use only `x` and numbers here.'); }
    if (!tokens.some(function (t) { return t.text === 'x'; })) { throw new M.Unsupported('Use `x` in the condition.'); }
    return tree;
  }

  // The parts that are true or false by themselves, inner ones first, and the
  // whole condition last.
  function parts(tree) {
    var found = [];
    (function walk(node) {
      [node.l, node.r, node.x].concat(node.args || []).forEach(function (child) { if (child) { walk(child); } });
      if (node.k === 'bin' && /[<>=&|]/.test(node.op) || node.k === 'sign' && node.op === '~') { found.push(node); }
    })(tree);
    return found[found.length - 1] === bare(tree) ? found : found.concat(tree);
  }

  function at(node, x) { return M.truth(M.evaluate(node, { x: x })); }
  function list(from, to) { var all = []; for (var x = from; x <= to; x++) { all.push(x); } return all; }
  // The parts that MATLAB works out for this x.  `&&` and `||` skip their right
  // side when the left side settles the answer.
  function reached(tree, x) {
    var all = [];
    (function walk(node) {
      all.push(node);
      if (node.l) { walk(node.l); }
      if (/^(&&|\|\|)$/.test(node.op) && M.decides(node.op, M.evaluate(node.l, { x: x }))) { return; }
      [node.r, node.x].concat(node.args || []).forEach(function (child) { if (child) { walk(child); } });
    })(tree);
    return all;
  }
  // one row for each part: for which x is it true, and for which is it skipped?
  function table(tree, xs) {
    var seen = xs.map(function (x) { return reached(tree, x); });
    return parts(tree).map(function (node) {
      var skipped = xs.filter(function (x, i) { return seen[i].indexOf(node) < 0; });
      return { node: node, skipped: skipped, on: xs.filter(function (x) { return skipped.indexOf(x) < 0 && at(node, x); }) };
    });
  }
  function solve(tree, xs) { return xs.filter(function (x) { return at(tree, x); }); }

  // the condition with a number in the place of x
  function put(text, x) { return text.replace(/\bx\b/g, x < 0 ? '(' + x + ')' : x); }

  function bare(node) { while (node.k === 'paren') { node = node.x; } return node; }
  function isLogic(node) { return node.k === 'bin' && /^[&|]/.test(node.op) || node.k === 'sign' && node.op === '~'; }
  function isCompare(node) { return node.k === 'bin' && /[<>=]/.test(node.op); }
  function isChain(node) { return isCompare(node) && (isCompare(bare(node.l)) || isLogic(bare(node.l))); }

  // why the answer for this x is what it is; `more` goes before the advice
  function why(text, tree, x, more) {
    var top = bare(tree), end = at(tree, x) ? 'true' : 'false', says = [], chain = '', odd = false, seen = reached(tree, x);
    function code(n) { return '`' + put(text.slice(n.s, n.e), x) + '`'; }
    function word(n) { return at(n, x) ? 'true' : 'false'; }
    function say(n) {
      n = bare(n);
      if (seen.indexOf(n) < 0) { says.push('That settles it, so MATLAB skips ' + code(n)); return; }
      if (isLogic(n)) {
        (n.k === 'sign' ? [n.x] : [n.l, n.r]).forEach(function (part) {
          say(part);
          if (seen.indexOf(part) < 0) { return; }
          if (!isLogic(bare(part)) && !isCompare(bare(part)) && bare(part).k !== 'name') { says.push(code(part) + ' is a number, not a comparison, and every number but 0 counts as true'); }
          if (bare(part).k === 'name') { says.push('`' + put(bare(part).name, x) + '` stands alone, and every number but 0 counts as true'); }
        });
        if (n !== top) { says.push('So ' + code(n) + ' is ' + word(n)); }
        return;
      }
      if (isChain(n)) {         // 4 < x < 9
        var left = at(n.l, x);
        say(n.l);
        says.push('That counts as ' + (left ? 1 : 0) + '. Then MATLAB asks `' + (left ? 1 : 0) + ' ' + n.op + ' ' + put(text.slice(n.r.s, n.r.e), x) + '`, and that is ' + word(n));
        chain = bare(n.l).op === '~' ? ' Put the comparison in parentheses, after the `~`.' : isCompare(bare(n.l)) ? ' For a range, write `x` in both comparisons and join them with `&`.' : '';
        return;
      }
      if (isCompare(n)) {
        if (/[<>=&|~]/.test(text.slice(n.l.s, n.l.e) + text.slice(n.r.s, n.r.e))) { odd = true; }
        says.push(code(n) + ' is ' + word(n));
      }
    }
    say(tree);
    if (isLogic(top)) { says.push('So the whole condition is ' + end); } else if (!says.length) { says.push(code(tree) + ' counts as ' + end); } else if (odd) { says.push('The whole condition is ' + end); }
    return 'Look at x = ' + x + '. ' + says.join('. ') + '.' + (more || '') + chain;
  }

  function mount(id, options) {
    var xs = list(options.from, options.to), steps = options.steps, now = 0, picked = {}, solved = false;
    var tracker = Viz.tracker(steps.map(function (s) { return s.name; }));
    var say = el('p.step-say', { 'aria-live': 'polite' }), task = el('div.nl-task', { tabindex: '-1' }), rows = el('div'), tell = el('p.viz-say', { role: 'status', 'aria-live': 'polite', tabindex: '-1' }), bar = el('div.viz-bar');
    var field = Viz.code(el('input', { type: 'text', 'aria-label': 'Your condition' }));

    function message(kind, text) {
      tell.className = 'viz-say ' + kind;
      Viz.fill(tell, Viz.rich(text));
    }

    // a row of cells, one for each x; `wrong` lists the x to mark as wrong
    function row(label, on, wrong, strong, skipped) {
      return el('div.nl-row' + (strong ? '.strong' : ''), { role: 'group', 'aria-label': label },
        el('div.nl-label', null, Viz.rich(label)),
        el('div.nl-cells', { style: 'grid-template-columns: repeat(' + xs.length + ', minmax(0, 1fr))' }, xs.map(function (x) {
          var yes = on.indexOf(x) >= 0, not = (skipped || []).indexOf(x) >= 0, bad = (wrong || []).indexOf(x) >= 0;
          return el('span.nl-cell' + (yes ? '.on' : '') + (bad ? '.bad' : ''), null, el('span.viz-hidden', null, 'x = ' + x + ': '), not ? [el('span', { 'aria-hidden': 'true' }, '–'), el('span.viz-hidden', null, 'skipped')] : yes ? '1' : '0', bad ? el('span.viz-hidden', null, ' (not as asked)') : null);
        })));
    }
    function heads() {
      return el('div.nl-row', { 'aria-hidden': 'true' }, el('div.nl-label', null, el('code', null, 'x')),
        el('div.nl-cells', { style: 'grid-template-columns: repeat(' + xs.length + ', minmax(0, 1fr))' }, xs.map(function (x) { return el('span.nl-head', null, x); })));
    }
    // what each part of a condition says about each x
    function rowsOf(text, tree, wrong) {
      var all = table(tree, xs);
      return all.map(function (part, i) {
        var last = i === all.length - 1;
        return row('`' + (last ? text : text.slice(part.node.s, part.node.e)) + '`', part.on, last ? wrong : null, last, part.skipped);
      }).concat(all.some(function (part) { return part.skipped.length; }) ? el('p.viz-note', null, Viz.rich('A dash means that MATLAB skips this part. With `&&` and `||`, it does that when the left side alone settles the answer.')) : []);
    }

    function draw() {
      var step = steps[now], over = now >= steps.length;
      picked = {};
      solved = false;
      tracker.at(now);
      message('', '');
      Viz.fill(rows);
      field.value = '';
      Viz.fill(say, el('b', null, over ? 'All steps done. ' : 'Step ' + (now + 1) + '. '), Viz.rich(over ? options.finish || '' : step.say || (step.mark ?
        'Mark every `x` for which this condition is true. Then press Check.' : 'Write a condition that is true for exactly the numbers with a 1.')));
      if (over) {
        Viz.fill(task, el('div.nl-type', null, field));
        Viz.fill(bar, Viz.button('Show it', free, { 'class': 'main' }));
      } else if (step.mark) {
        Viz.fill(task, el('div.nl-condition.mono', null, step.mark), heads(), el('div.nl-cells', { role: 'group', 'aria-label': 'Your answer', style: 'grid-template-columns: repeat(' + xs.length + ', minmax(0, 1fr))' }, xs.map(function (x) {
          var b = Viz.button('0', function () {
            picked[x] = !picked[x];
            b.setAttribute('aria-pressed', String(picked[x]));
            b.textContent = picked[x] ? '1' : '0';
          }, { 'aria-pressed': 'false', 'aria-label': 'x = ' + x, 'class': 'nl-pick' });
          return b;
        })));
        Viz.fill(bar, Viz.button('Check', check, { 'class': 'main' }), Viz.button('Show me', function () { done(''); }));
      } else {
        Viz.fill(task, heads(), row('true for', solve(read(step.write), xs)), el('div.nl-type', null, field));
        Viz.fill(bar, Viz.button('Check', check, { 'class': 'main' }), Viz.button('Show one answer', function () { done(''); }));
      }
      Viz.point(over ? null : step.mark ? task.lastChild : task.lastChild, [task.firstChild, task.lastChild], now + 1);
    }

    function check() {
      if (solved) { return; }
      var step = steps[now], tree = read(step.mark || step.write), want = solve(tree, xs), have, wrong, text;
      if (step.mark) {
        have = xs.filter(function (x) { return picked[x]; });
        wrong = xs.filter(function (x) { return (want.indexOf(x) >= 0) !== (have.indexOf(x) >= 0); });
        if (wrong.length) { message('bad', why(step.mark, tree, wrong[0])); return; }
        done('Right. ');
        return;
      }
      text = field.value.trim().replace(/;$/, '');
      tree = parsed(text);
      if (!tree) { return; }
      have = solve(tree, xs);
      wrong = xs.filter(function (x) { return (want.indexOf(x) >= 0) !== (have.indexOf(x) >= 0); });
      Viz.fill(rows, rowsOf(text, tree, wrong));
      if (wrong.length) { message('bad', why(text, tree, wrong[0], ' It should be ' + (want.indexOf(wrong[0]) >= 0 ? 'true' : 'false') + '.')); return; }
      done('Right. ', true);
    }

    // read what the reader typed, or say what is wrong with it
    function parsed(text) {
      try {
        var tree = read(text);
        solve(tree, xs);
        if (parts(tree).length > 7) { throw new M.Unsupported('That one is too long to show. Try a shorter condition.'); }
        return tree;
      } catch (err) {
        if (!(err instanceof M.MatlabError) && !(err instanceof M.Unsupported)) { throw err; }
        Viz.fill(rows);
        message('bad', err.message);
        return null;
      }
    }

    // show the parts, and go on
    function done(praise, own) {
      var step = steps[now], text = step.mark || step.write, last = now === steps.length - 1;
      solved = true;
      if (!own) { Viz.fill(rows, rowsOf(text, read(text))); }
      message(praise ? 'good' : '', praise + (step.after || ''));
      if (step.mark) { [].forEach.call(task.querySelectorAll('button'), function (b) { b.disabled = true; }); }
      Viz.point(null, [task.firstChild, task.lastChild], 0);
      var next = Viz.button(last ? 'Finish' : 'Next step', function () { now += 1; draw(); task.focus({ preventScroll: true }); }, { 'class': 'main' });
      Viz.fill(bar, next);
      next.focus({ preventScroll: true });
    }

    function free() {
      var text = field.value.trim().replace(/;$/, ''), tree = parsed(text), count;
      if (!tree) { return; }
      count = solve(tree, xs).length;
      Viz.fill(rows, heads(), rowsOf(text, tree));
      message('', count === xs.length ? 'It is true for every `x` here.' : count ? 'It is true for ' + count + ' of the ' + xs.length + ' numbers.' : 'It is true for no `x` here.');
    }

    field.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') { return; }
      e.preventDefault();
      if (now >= steps.length) { free(); } else { check(); }
    });

    Viz.mount(id, function (root) {
      Viz.add(root, [el('div.dt-top', null, say, Viz.button('Start over', function () { now = 0; draw(); })), tracker, task, tell, rows, bar]);
      draw();
    });
  }

  return { mount: mount, read: read, parts: parts, table: table, solve: solve, list: list, why: why };
})();

if (typeof module !== 'undefined') { module.exports = NumberLine; }
