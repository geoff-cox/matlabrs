/* names.js: is this a valid variable name, and if not, why not?
 *
 *   Names.mount('viz-id', { names: ['2ndScore', 'tank_capacity', 'end'] });
 *
 * The reader decides first.  Then each rule gets its mark.
 */
var Names = (function () {
  'use strict';
  var M = MiniMatlab, el = Viz.el;

  // legal names that would hide something a beginner needs
  var BUILT_IN = Object.keys(M.FUNCTIONS).concat('pi', 'ans', 'eps', 'Inf', 'NaN', 'i', 'j', 'true', 'false', 'sum', 'prod', 'max', 'min',
    'mean', 'length', 'size', 'disp', 'input', 'plot', 'zeros', 'ones', 'clear', 'clc', 'format', 'whos', 'help', 'doc', 'iskeyword');

  function check(name) {
    var odd = name.replace(/[A-Za-z0-9_]/g, '').split('').filter(function (c, i, all) { return all.indexOf(c) === i; });
    return {
      start: /^[A-Za-z]/.test(name),
      characters: !odd.length,
      keyword: M.KEYWORDS.indexOf(name) < 0,
      odd: odd,
      builtIn: BUILT_IN.indexOf(name) >= 0
    };
  }
  function legal(c) { return c.start && c.characters && c.keyword; }

  // a legal name close to the one typed
  function repair(name) {
    if (M.KEYWORDS.indexOf(name) >= 0) { return name + 'Value'; }
    var digits = (/^\d+/.exec(name) || [''])[0];
    var rest = name.replace(/^\d+(st|nd|rd|th)?(?=[A-Z_])/, '').replace(/^[^A-Za-z]+/, '');
    var words = rest.split(/[^A-Za-z0-9_]+/).filter(Boolean);
    var joined = words.map(function (w, i) { return i ? w[0].toUpperCase() + w.slice(1) : w; }).join('');
    if (digits && /^[A-Z][a-z]/.test(joined)) { joined = joined[0].toLowerCase() + joined.slice(1); }
    joined = (joined || 'x') + digits;
    return legal(check(joined)) ? joined : joined + '1';
  }

  function reason(name, c) {
    var parts = [], odd = c.odd[0];
    if (!c.start) { parts.push(/^\d/.test(name) ? 'It starts with a digit.' : /^_/.test(name) ? 'It starts with an underscore.' : 'It does not start with a letter.'); }
    if (!c.characters) {
      parts.push(odd === ' ' ? 'A name cannot contain a space.' :
        odd === '-' ? 'MATLAB reads the hyphen as subtraction.' :
          '`' + c.odd.join(' ') + '` is not allowed in a name.');
    }
    if (!c.keyword) { parts.push('`' + name + '` is a keyword.'); }
    return parts.join(' ');
  }

  function mount(id, options) {
    var input = el('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'A variable name', oninput: function () { chooser.mark(-1); wait(); } });
    var rules = {}, marks = {};
    [['start', 'It starts with a letter.'], ['characters', 'It uses only letters, digits, and underscores.'], ['keyword', 'It is not a MATLAB keyword.']].forEach(function (r) {
      marks[r[0]] = el('span.viz-hidden');
      rules[r[0]] = el('li', null, r[1], marks[r[0]]);
    });
    var verdict = el('p.nm-verdict', { tabindex: '-1', role: 'status', 'aria-live': 'polite' });
    var fix = Viz.button('Show one repair', function () {
      Viz.add(verdict, Viz.rich(' One repair is `' + repair(input.value) + '`.'));
      verdict.focus({ preventScroll: true });
      fix.hidden = true;
    });
    var chooser = Viz.choices('Name:', options.names, function (i) {
      input.value = options.names[i];
      wait();
    });

    function wait() {
      Object.keys(rules).forEach(function (k) { rules[k].className = ''; marks[k].textContent = ''; });
      Viz.fill(verdict, input.value ? 'Check the three rules. Is this name valid?' : 'Pick a name above, or type one.');
      fix.hidden = true;
    }

    function decide(said) {
      var name = input.value, c = check(name), is = legal(c), text;
      if (!name) { input.focus(); return; }
      Object.keys(rules).forEach(function (k) {
        rules[k].className = c[k] ? 'pass' : 'fail';
        marks[k].textContent = c[k] ? ' (yes)' : ' (no)';
      });
      text = is ? 'It is valid' + (c.builtIn ? ', but MATLAB already uses `' + name + '`. Your variable would hide the built-in one until you run `clear ' + name + '`.' : '.') :
        'It is not valid. ' + reason(name, c);
      Viz.fill(verdict, el('b', null, said === is ? '✓ You are right. ' : '✗ Look again. '), Viz.rich(text));
      fix.hidden = is || options.names.indexOf(name) < 0;   // only for the prepared names
    }

    Viz.mount(id, function (root) {
      Viz.add(root, [
        chooser,
        el('div.nm-row', null, input,
          Viz.button('Valid', function () { decide(true); }, { 'class': 'main' }),
          Viz.button('Not valid', function () { decide(false); }, { 'class': 'main' })),
        el('ul.nm-rules', null, rules.start, rules.characters, rules.keyword),
        verdict, el('div.viz-bar', null, fix)
      ]);
      chooser.pick(0);
    });
  }

  return { mount: mount, check: check, legal: legal, repair: repair, reason: reason };
})();

if (typeof module !== 'undefined') { module.exports = Names; }
