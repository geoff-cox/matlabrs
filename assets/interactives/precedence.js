/* precedence.js: work out an expression one operation at a time.
 *
 *   Precedence.mount('viz-id', {
 *     expressions: ['7 - 2 * 3', '12 / 2 * 3'],
 *     traps: { '7 - 2 * 3': 'Working from left to right would give 15.' },   // said at the end
 *     goal: { top: '8 + 4', bottom: '5 - 2', answer: 4, misses: [6.8] }      // a fraction to type
 *   });
 *
 * The reader clicks the operation to do next.  Any operation whose inputs
 * are already plain numbers is accepted, because it cannot change the answer.
 * Only `&&` and `||` are stricter: their left side comes first, and when it
 * settles the answer, the right side is never worked out.
 */
var Precedence = (function () {
  'use strict';
  var M = MiniMatlab, el = Viz.el;

  function show(x) { return M.formatNumber(x, 'short'); }

  // higher does first
  function rank(node) {
    return node.k === 'call' ? 9 : node.op === '^' ? 8 : node.k === 'sign' ? 7 : /[*\/]/.test(node.op) ? 6 : /[-+]/.test(node.op) ? 5 :
      /[<>=]/.test(node.op) ? 4 : { '&': 3, '|': 2, '&&': 1, '||': 0 }[node.op];
  }
  var WORK = { '^': 'the power', '*': 'multiplication', '/': 'division', '+': 'addition', '-': 'subtraction', '&': 'AND', '|': 'OR', '&&': 'AND', '||': 'OR' };
  var SPOKEN = { '^': 'to the power', '*': 'times', '/': 'divided by', '+': 'plus', '-': 'minus', '==': 'equal to', '~=': 'not equal to', '<': 'less than', '<=': 'less than or equal to', '>': 'greater than', '>=': 'greater than or equal to', '&': 'and', '|': 'or', '&&': 'and and', '||': 'or or', '~': 'not', '(': 'an opening parenthesis', ')': 'a closing parenthesis', ',': 'a comma' };

  function symbol(node) { return node.k === 'call' ? node.name : node.op; }
  function work(node) { return node.k === 'call' ? '`' + node.name + '`' : node.k === 'sign' ? (node.op === '~' ? 'NOT' : 'the ' + (node.op === '-' ? 'minus' : 'plus') + ' sign in front') : WORK[node.op] || 'the comparison'; }
  // the pieces that an operand can stand behind
  var OPERATOR = /^([-+*\/^(,~&|]|&&|\|\||[=~<>]=|[<>])$/;

  // Turn text into tokens and settle what needs no choice: pi, a signed
  // number such as the -2 in 5 * -2, and parentheses around a plain number.
  // Token fields: fresh, just computed; negated, a minus sign was taken in;
  // literal, typed that way, so shown that way.
  function start(text) {
    var tokens = M.tokenize(text).map(function (t, i, all) {
      var constant = t.t === 'name' && M.has(M.CONSTANTS, t.text) && !(all[i + 1] && all[i + 1].t === '(');
      return constant ? { t: 'num', v: M.CONSTANTS[t.text], text: t.text } : { t: t.t, v: t.v, text: t.text };
    });
    tokens = settle(tokens);
    tokens.forEach(function (t) { t.fresh = t.negated = false; });
    return tokens;
  }

  // token positions stand in for text positions, so that the tree can be
  // mapped back to the tokens it came from
  function tree(tokens) {
    return M.parse(tokens.map(function (t, i) { return { t: t.t, v: t.v, text: t.text, s: i, e: i + 1 }; }));
  }

  // `after` is the `&&` or `||` whose left side has to be worked out before this
  // operation, or whose left side has already settled the answer without it
  function operations(node, depth, found, after) {
    if (node.k === 'bin' || node.k === 'sign' || node.k === 'call') { found.push({ node: node, depth: depth, after: after || null }); }
    var deeper = node.k === 'paren' || node.k === 'call' ? depth + 1 : depth;
    [node.l, node.r, node.x].concat(node.args || []).forEach(function (child) {
      if (child) { operations(child, deeper, found, after || (child === node.r && isShort(node) && (node.l.k !== 'num' || settled(node)) ? node : null)); }
    });
    return found;
  }
  function isShort(node) { return node.op === '&&' || node.op === '||'; }
  function settled(node) { return isShort(node) && node.l.k === 'num' && M.decides(node.op, node.l.v); }

  function inputs(node) {
    return node.k === 'bin' ? [node.l, node.r] : node.k === 'sign' ? [node.x] : node.args;
  }
  function ready(node) { return settled(node) || inputs(node).every(function (x) { return x.k === 'num'; }); }
  // the operations that can be done now
  function open(tokens) { return operations(tree(tokens), 0, []).filter(function (o) { return !o.after && ready(o.node); }); }
  function result(node) {
    if (settled(node)) { return M.truth(node.l.v); }
    var v = inputs(node).map(function (x) { return x.v; });
    return node.k === 'bin' ? M.apply(node.op, v[0], v[1]) : node.k === 'sign' ? M.before(node.op, v[0]) : M.call(node.name, v);
  }

  function replace(tokens, node, value) {
    return tokens.slice(0, node.s).concat({ t: 'num', v: value, text: show(value), fresh: true }, tokens.slice(node.e));
  }

  // Drop parentheses around a plain number, and let a minus sign in front of a
  // plain number become part of it, unless a power still has to be done first.
  function settle(tokens) {
    var changed = true;
    while (changed) {
      changed = false;
      for (var i = 0; i < tokens.length && !changed; i++) {
        var a = tokens[i], b = tokens[i + 1], c = tokens[i + 2], before = tokens[i - 1];
        if (a.t === '(' && b && b.t === 'num' && c && c.t === ')' && !(before && before.t === 'name')) {
          tokens = tokens.slice(0, i).concat(b, tokens.slice(i + 3));
          changed = true;
        } else if (a.t === '-' && b && b.t === 'num' && !(c && c.t === '^') && (!before || OPERATOR.test(before.t)) && typeof b.v === 'number') {
          tokens = tokens.slice(0, i).concat({ t: 'num', v: -b.v, text: b.text[0] === '-' ? b.text.slice(1) : '-' + b.text, fresh: b.fresh, negated: true, literal: !b.fresh }, tokens.slice(i + 2));
          changed = true;
        }
      }
    }
    return tokens;
  }

  // the operation to do next: innermost parentheses, then rank, then left
  function best(tokens) {
    return open(tokens).sort(function (a, b) {
      return b.depth - a.depth || rank(b.node) - rank(a.node) || a.node.opS - b.node.opS;
    })[0].node;
  }

  // a negative number next to an operator needs parentheses to be read right
  function text(tokens, i) {
    var t = tokens[i], before = tokens[i - 1], after = tokens[i + 1];
    var wrap = t.t === 'num' && typeof t.v === 'number' && t.v < 0 && ((after && after.t === '^') || (!t.literal && before && /^[-+*\/^]$/.test(before.t)));
    return wrap ? '(' + t.text + ')' : t.text;
  }
  function gap(tokens, i) {      // is there a space before token i?
    var t = tokens[i].t, before = tokens[i - 1];
    if (!before || t === ')' || t === ',' || t === '^' || before.t === '(' || before.t === '^' || before.t === 'name') { return false; }
    if (t === '(' && before.t === 'name') { return false; }
    var sign = before.t === '~' || /^[-+]$/.test(before.t) && (!tokens[i - 2] || OPERATOR.test(tokens[i - 2].t));
    return !sign;
  }

  function write(tokens, from, to) {
    return tokens.slice(from, to).map(function (t, i) {
      return (i && gap(tokens, from + i) ? ' ' : '') + text(tokens, from + i);
    }).join('');
  }

  // why a clicked operation has to wait
  function whyNot(node, after) {
    if (after) {
      return settled(after) ? 'MATLAB never does that one. The left side of `' + after.op + '` is ' + (after.op === '&&' ? 'false' : 'true') + ', and that settles the answer.' :
        'Not yet. MATLAB works out the left side of `' + after.op + '` first. It may not need the right side.';
    }
    var blocker = inputs(node).filter(function (x) { return x.k !== 'num'; })[0];
    if (node.k === 'call') { return 'Not yet. `' + node.name + '` needs ' + (M.FUNCTIONS[node.name][1] === 1 ? 'one number' : 'two numbers') + ', so the work inside its parentheses comes first.'; }
    if (blocker.k === 'paren') { return 'Not yet. The work inside the parentheses comes first.'; }
    if (blocker.k === 'sign' && node.k === 'sign') { return 'Not yet. The sign closest to the number comes first.'; }
    if (rank(blocker) === rank(node)) {
      if (rank(node) === 4) { return 'Not yet. Comparisons are on the same level, so MATLAB works from left to right.'; }
      return 'Not yet. ' + (blocker.op === node.op ? 'Both operations' : '`' + blocker.op + '` and `' + node.op + '`') + ' are on the same level, so MATLAB works from left to right.';
    }
    var first = cap(work(blocker)), then = work(node);
    if (first === then) { first = '`' + blocker.op + '`'; then = '`' + node.op + '`'; }      // & and && are both AND
    return 'Not yet. ' + first + ' comes before ' + then + '.';
  }
  function cap(text) { return text.charAt(0).toUpperCase() + text.slice(1); }

  // An operator button is named by its neighbors, not by what it works on:
  // finding that out is the reader's job.
  function spoken(tokens, i) {
    function say(t) { return t ? SPOKEN[t.text] || t.text : 'nothing'; }
    var t = tokens[i];
    if (t.t === 'name') { return t.text; }
    if (!tokens[i - 1] || OPERATOR.test(tokens[i - 1].t)) { return SPOKEN[t.text] + (t.t === '~' ? '' : ' sign') + ', in front of ' + say(tokens[i + 1]); }
    return SPOKEN[t.text] + ', between ' + say(tokens[i - 1]) + ' and ' + say(tokens[i + 1]);
  }

  // "2(3 + 4)" and "2x" are how it is written in algebra
  function missingTimes(typed) {
    var m = /(\d|\))\s*(\(|[A-DF-Za-df-z])/.exec(typed.replace(/[A-Za-z_]\w*/g, function (w) { return w.replace(/\d/g, 'q'); })) || /(\))\s*(\d)/.exec(typed);
    return m && 'There is no sign between `' + m[1] + '` and `' + m[2] + '`. In algebra that means multiply, but MATLAB needs the `*`.';
  }

  function mount(id, options) {
    var source, tokens, history, misses, done, goal = options.goal;
    var now = el('div.op-now', { role: 'group', 'aria-label': 'What is left of the expression' });
    var steps = el('ol.op-steps.viz-steps', { 'aria-label': 'Steps so far' });
    var say = el('p.viz-say', { role: 'status', 'aria-live': 'polite' });
    var hint = Viz.button('Do the next one for me', function () { take(best(tokens), true); });
    var over = Viz.button('Start over', function () { load(source); });
    var own = el('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Your own expression' });
    var chooser = Viz.choices('Expression:', options.expressions, function (i) { load(options.expressions[i]); });

    function load(expression) {
      source = expression;
      tokens = start(expression);
      history = [];
      misses = 0;
      hint.hidden = true;
      done = false;
      tell('', 'Which operation does MATLAB do first? Click its symbol.');
      draw();
    }

    function tell(mark, message) {
      say.className = 'viz-say ' + mark;
      Viz.fill(say, Viz.rich(message));
    }

    function click(node, after) {
      if (after || !ready(node)) {
        misses++;
        hint.hidden = false;
        tell('bad', whyNot(node, after));
        return;
      }
      take(node, false);
    }

    function take(node, helped) {
      var first = best(tokens), value, line, note = '';
      try {
        value = result(node);
      } catch (err) {
        tell('bad', err.message);
        return;
      }
      line = write(tokens, node.s, node.e);
      if (settled(node) && node.r.k !== 'num') { note = ' The left side settles it, so MATLAB skips the right side.'; }
      if (!helped && node.opS !== first.opS) {
        note += ' You could also do `' + write(tokens, first.s, first.e) + '` first. The answer is the same.';
      }
      history.push({ tokens: tokens, node: node });
      hint.hidden = true;
      if (M.rounded(value)) { note = ' MATLAB keeps more digits than it shows.' + note; }
      tokens = settle(replace(tokens.map(function (t) { return { t: t.t, v: t.v, text: t.text, literal: t.literal }; }), node, value));
      var signed = tokens.filter(function (t) { return t.fresh && t.negated; })[0];
      if (signed) { note = ' The minus sign in front then makes it ' + show(signed.v) + '.' + note; }
      done = tokens.length === 1;
      var missed = done && missedGoal(tokens[0].v);
      tell(missed ? '' : 'good', '`' + line + '` becomes ' + show(value) + (typeof value === 'boolean' ? value ? ', which means true' : ', which means false' : '') + '.' + note + (done ?
        ' MATLAB shows `ans = ' + (typeof tokens[0].v === 'boolean' ? 'logical ' : '') + show(tokens[0].v) + '`. ' + (missed || options.traps && options.traps[source] || '') : ' What is next?'));
      draw();
      var target = now.querySelector('button') || over;
      target.focus({ preventScroll: true });
    }

    // for a typed expression: did it lose the grouping of the fraction bar?
    function missedGoal(value) {
      if (!goal || chooser.querySelector('[aria-pressed=true]')) { return ''; }
      return goal.misses.some(function (x) { return Math.abs(value - x) < 1e-3; }) ?
        'The fraction bar groups everything above it and everything below it. In MATLAB, parentheses do that.' : '';
    }

    function draw() {
      var ops = {};
      if (!done) { operations(tree(tokens), 0, []).forEach(function (o) { ops[o.node.opS] = o; }); }
      Viz.fill(now, el('span.viz-hidden', null, write(tokens, 0, tokens.length)), tokens.map(function (t, i) {
        if (ops[i]) {
          return Viz.button(t.text, function () { click(ops[i].node, ops[i].after); }, { 'aria-label': spoken(tokens, i) });
        }
        return el('span.mono' + (t.fresh ? '.result' : ''), null, text(tokens, i));
      }));
      Viz.fill(steps, history.map(function (h) {
        var n = h.node, before = write(h.tokens, 0, n.s), part = write(h.tokens, n.s, n.e), after = write(h.tokens, n.e, h.tokens.length);
        return el('li.mono', null, el('span', null, before, n.s && gap(h.tokens, n.s) ? ' ' : '',
          el('span.part', null, part), h.tokens[n.e] && gap(h.tokens, n.e) ? ' ' : '', after));
      }), history.length ? el('li.mono', null, write(tokens, 0, tokens.length)) : null);
    }

    function useOwn(e) {
      e.preventDefault();
      var typed = own.value.replace(/[;\s]+$/, '').trim();
      if (!typed) { own.focus(); return; }
      if (missingTimes(typed)) { tell('bad', missingTimes(typed)); return; }
      try {
        var t = start(typed), name = t.filter(function (x, i) { return x.t === 'name' && !(M.has(M.FUNCTIONS, x.text) && t[i + 1] && t[i + 1].t === '('); })[0];
        if (name) { throw new M.Unsupported('Use numbers here instead of `' + name.text + '`.'); }
        M.evaluate(tree(t), {});
        if (t.length > 25) { throw new M.Unsupported('That one is too long to fit. Try a shorter expression.'); }
        if (t.length === 1) { throw new M.Unsupported('There is no operation in that one.'); }
      } catch (err) {
        if (!(err instanceof M.MatlabError) && !(err instanceof M.Unsupported)) { throw err; }
        tell('bad', err.message);
        return;
      }
      chooser.mark(-1);
      load(typed);
    }

    Viz.mount(id, function (root) {
      Viz.add(root, [
        chooser, now, say, steps,
        el('div.viz-bar', null, hint, over),
        el('form.op-own', { onsubmit: useOwn },
          el('p', null, goal ? ['Type this fraction so that MATLAB answers ' + goal.answer + ': ',
            el('span.op-frac', { role: 'img', 'aria-label': goal.top + ' over ' + goal.bottom }, el('span', null, goal.top), el('span', null, goal.bottom))] : 'Type an expression of your own:'),
          el('div.viz-choices', null, own, el('button', { type: 'submit' }, 'Use it')))
      ]);
      chooser.pick(0);
    });
  }

  return { mount: mount, start: start, best: best, tree: tree, write: write, operations: operations, open: open, ready: ready, result: result, replace: replace, settle: settle, whyNot: whyNot, spoken: spoken, missingTimes: missingTimes };
})();

if (typeof module !== 'undefined') { module.exports = Precedence; }
