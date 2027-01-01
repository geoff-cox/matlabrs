/* mini-matlab.js
 *
 * A very small MATLAB-like interpreter for the book's interactives. It knows
 * numbers, variables, arithmetic, a few functions, a few commands, and the
 * comparisons and logical operators of Chapter 3. When it does not know
 * something it says so, instead of guessing. With `more` switched on it also
 * reads text in quotes, square brackets on the left of `=`, and the curly
 * braces of a `case`, which machine.js needs for scripts and functions.
 *
 * A logical value is a JavaScript boolean. Arithmetic turns it into a number,
 * as in MATLAB.
 *
 * Every piece of an expression remembers where it stands in the source text,
 * so that an interactive can highlight it.
 *
 * Tests: node scripts/test_interactives.js
 */
var MiniMatlab = (function () {
  'use strict';

  /* ---------- names ---------- */

  // the 20 words that `iskeyword` lists
  var KEYWORDS = ['break', 'case', 'catch', 'classdef', 'continue', 'else',
    'elseif', 'end', 'for', 'function', 'global', 'if', 'otherwise', 'parfor',
    'persistent', 'return', 'spmd', 'switch', 'try', 'while'];

  var CONSTANTS = { pi: Math.PI, Inf: Infinity, inf: Infinity, NaN: NaN, nan: NaN, eps: Math.pow(2, -52), 'true': true, 'false': false };

  function real(name, f) {
    // a function whose value is not real for some inputs
    return function (x) {
      var y = f(x);
      if (isNaN(y) && !isNaN(x)) {
        throw new Unsupported(name + ' of ' + formatNumber(x, 'short') +
          ' is a complex number. MATLAB can show it, but this practice window cannot.');
      }
      return y;
    };
  }
  function whole(name, f) {
    return function (n) {
      if (n < 0 || n !== Math.floor(n)) {
        throw new MatlabError('N must be an array of real non-negative integers.', 'Error using ' + name);
      }
      return f(n);
    };
  }

  // name -> [function, number of inputs]
  var FUNCTIONS = {
    sqrt: [real('sqrt', Math.sqrt), 1],
    abs: [Math.abs, 1],
    exp: [Math.exp, 1],
    log: [real('log', Math.log), 1],
    log10: [real('log10', Math.log10), 1],
    sin: [Math.sin, 1],
    cos: [Math.cos, 1],
    tan: [Math.tan, 1],
    floor: [Math.floor, 1],
    ceil: [Math.ceil, 1],
    fix: [Math.trunc, 1],
    round: [function (x) { return x < 0 ? -Math.round(-x) : Math.round(x); }, 1],
    sign: [Math.sign, 1],
    factorial: [whole('factorial', function (n) {
      var p = 1;
      for (var k = 2; k <= n && p < Infinity; k++) { p *= k; }
      return p;
    }), 1],
    mod: [function (a, b) { return b === 0 ? a : a - Math.floor(a / b) * b; }, 2],
    rem: [function (a, b) { return b === 0 ? NaN : a - Math.trunc(a / b) * b; }, 2]
  };

  // functions of text: name -> [function, number of inputs]
  function changed(f) { return function (x) { return x instanceof Quoted ? new Quoted(f(x.text)) : f(x); }; }
  var TEXT_FUNCTIONS = {
    lower: [changed(function (x) { return x.toLowerCase(); }), 1],
    upper: [changed(function (x) { return x.toUpperCase(); }), 1],
    strcmp: [function (a, b) { return isText(a) && isText(b) && textOf(a) === textOf(b); }, 2]
  };
  function isFunction(name) { return has(FUNCTIONS, name) || has(TEXT_FUNCTIONS, name); }

  // MATLAB has these too, but this interpreter does not
  var LEFT_OUT = ('acos acosd acosh acot all and any area asin asind asinh atan atan2 atand atanh cd char class clearvars clf close cosd cosh ' +
    'cot csc cumsum date datetime deg2rad delete diary dir disp doc double echo edit error exit factor figure fprintf ' +
    'gamma gcd grid height help hold hypot i input ischar isempty iskeyword islogical isnan isnumeric isprime j lcm legend length linspace load log2 logical ' +
    'max mean median min mode more nchoosek not now nthroot num2str numel ones open or pause perms plot power primes print ' +
    'prod pwd quit rad2deg rand randi realmax realmin rng run save sec sind single sinh size sort std strcmpi string sum tand ' +
    'tanh tic title toc type var ver version warning which width xor zeros').split(' ');
  // MATLAB has these too, but they are good variable names, so names.js does not warn about them
  var UNITS = ['days', 'hours', 'milliseconds', 'minutes', 'seconds', 'years'];

  /* ---------- errors ---------- */

  // What MATLAB itself would report. `heading` is the line MATLAB prints first.
  function MatlabError(message, heading, at) {
    this.message = message;
    this.heading = heading || '';
    this.at = at === undefined ? -1 : at;
  }
  // Real MATLAB, but beyond this interpreter.
  function Unsupported(message) { this.message = message; }

  function unknown(name, asCommand) {
    return LEFT_OUT.concat(UNITS).indexOf(name) < 0 ? new MatlabError("Unrecognized function or variable '" + name + "'.") :
      new Unsupported('MATLAB has its own `' + name + '`, but this practice window does not. Try it in MATLAB.' +
        (asCommand ? '' : ' If you meant a variable, store a value in it first.'));
  }

  var MSG = {
    invalid: 'Invalid expression. Check for missing multiplication operator, missing or unbalanced delimiters, or other syntax error. To construct matrices, use brackets instead of parentheses.',
    delimiter: 'Invalid expression. When calling a function or indexing a variable, use parentheses. Otherwise, check for mismatched delimiters.',
    text: 'Character vector is not terminated properly.',
    string: 'String is not terminated properly.',
    equals: "Incorrect use of '=' operator. Assign a value to a variable using '=' and compare values for equality using '=='.",
    character: 'Invalid text character. Check for unsupported symbol, invisible character, or pasting of non-ASCII characters.'
  };

  /* ---------- text ---------- */

  // 'Ana' is a plain JavaScript string, and "Ana" is one of these.  MATLAB
  // shows each with its own quotes.
  function Quoted(text) { this.text = text; }
  function isText(x) { return typeof x === 'string' || x instanceof Quoted; }
  function textOf(x) { return x instanceof Quoted ? x.text : x; }

  // MATLAB takes any number but 0 as true
  function truth(x) {
    if (isText(x)) { throw new Unsupported('This practice window cannot use text as true or false. Compare it with `strcmp`, or use `switch`.'); }
    if (typeof x === 'number' && isNaN(x)) { throw new Unsupported('NaN is neither true nor false. MATLAB stops here with an error.'); }
    return Boolean(x);
  }

  /* ---------- tokens ---------- */

  function tokenize(src, more) {
    var out = [], i = 0, m;
    if (/^\s*>>/.test(src)) { throw new Unsupported('MATLAB prints the `>>` for you. Type only what comes after it.'); }
    while (i < src.length) {
      var rest = src.slice(i), c = src[i];
      if (/\s/.test(c)) { i++; continue; }
      if (c === '%') { break; }
      if ((m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(rest))) {
        out.push({ t: 'num', text: m[0], v: parseFloat(m[0]), s: i, e: i + m[0].length });
      } else if ((m = /^[A-Za-z][A-Za-z0-9_]*/.exec(rest))) {
        out.push({ t: 'name', text: m[0], s: i, e: i + m[0].length });
      } else if (/^!=/.test(rest)) {
        throw new Unsupported('MATLAB writes “not equal” as `~=`.');
      } else if (more && c === "'" && out.length && out[out.length - 1].e === i && /^(name|num|\)|\])$/.test(out[out.length - 1].t)) {
        throw new Unsupported("This practice window does not know `'` right after a name or a number. Text in quotes starts after `(`, `,`, or `=`.");
      } else if (more && c === "'") {
        m = /^'((?:[^']|'')*)'/.exec(rest);       // two quotes inside make one
        if (!m) { throw new MatlabError(MSG.text, 'Error:', i); }
        out.push({ t: 'text', text: m[0], v: m[1].replace(/''/g, "'"), s: i, e: i + m[0].length });
      } else if (more && c === '"') {
        m = /^"((?:[^"]|"")*)"/.exec(rest);
        if (!m) { throw new MatlabError(MSG.string, 'Error:', i); }
        out.push({ t: 'text', text: m[0], v: new Quoted(m[1].replace(/""/g, '"')), s: i, e: i + m[0].length });
      } else if ((m = /^(==|~=|<=|>=|&&|\|\||[<>&|~])/.exec(rest))) {
        out.push({ t: m[0], text: m[0], s: i, e: i + m[0].length });
      } else if (more && '[]{}'.indexOf(c) >= 0) {
        m = [c];
        out.push({ t: c, text: c, s: i, e: i + 1 });
      } else if ((m = /^(\.\*|\.\/|\.\^|\[|\]|\{|\}|:|'|"|!|@|\\|\.\.\.|\.)/.exec(rest))) {
        throw new Unsupported('This practice window does not know `' + m[0] + '`. Try that one in MATLAB.');
      } else if ('+-*/^(),;='.indexOf(c) >= 0) {
        m = [c];
        out.push({ t: c, text: c, s: i, e: i + 1 });
      } else {
        throw new MatlabError(MSG.character, 'Error:', i);
      }
      i += m[0].length;
    }
    return out;
  }

  /* ---------- expressions ----------
   * Lowest to highest: ||, &&, |, &, then the comparisons, then + -, then
   * * /, then + - ~ in front, then ^.
   * Operators of the same level go left to right, ^ included.
   */

  function parse(tokens) {
    var p = 0;
    function peek() { return tokens[p]; }
    function is(t) { return p < tokens.length && tokens[p].t === t; }

    var LEVELS = [['||'], ['&&'], ['|'], ['&'], ['==', '~=', '<', '<=', '>', '>=']];
    function logic(level) {
      if (level === LEVELS.length) { return sum(); }
      function next() { return logic(level + 1); }
      var left = next();
      while (peek() && LEVELS[level].indexOf(peek().t) >= 0) { left = binary(left, next); }
      return left;
    }
    function whole() { return logic(0); }
    function sum() {
      var left = product();
      while (is('+') || is('-')) { left = binary(left, product); }
      return left;
    }
    function product() {
      var left = signed();
      while (is('*') || is('/')) { left = binary(left, signed); }
      return left;
    }
    function binary(left, next) {
      var op = tokens[p++], right = next();
      return { k: 'bin', op: op.t, l: left, r: right, s: left.s, e: right.e, opS: op.s, opE: op.e };
    }
    function signed() {
      if (is('+') || is('-') || is('~')) {
        var op = tokens[p++], x = signed();
        return { k: 'sign', op: op.t, x: x, s: op.s, e: x.e, opS: op.s, opE: op.e };
      }
      return power();
    }
    function power() {
      var left = atom();
      while (is('^')) { left = binary(left, exponent); }
      return left;
    }
    function exponent() {          // 2^-1 needs no parentheses
      if (is('+') || is('-')) {
        var op = tokens[p++], x = exponent();
        return { k: 'sign', op: op.t, x: x, s: op.s, e: x.e, opS: op.s, opE: op.e };
      }
      return atom();
    }
    function atom() {
      var t = peek(), x;
      if (!t) {
        throw new MatlabError(MSG.invalid, 'Error:', tokens.length ? tokens[tokens.length - 1].e : 0);
      }
      if (t.t === 'num') {
        p++;
        return { k: 'num', v: t.v, text: t.text, s: t.s, e: t.e };
      }
      if (t.t === 'text') {
        p++;
        return { k: 'text', v: t.v, s: t.s, e: t.e };
      }
      if ('[]{}'.indexOf(t.t) >= 0) { throw new Unsupported('This practice window does not know `' + t.t + '` there. Try that one in MATLAB.'); }
      if (t.t === 'name') {
        p++;
        if (!is('(') || tokens[p].s < t.e) { return { k: 'name', name: t.text, s: t.s, e: t.e }; }
        var open = tokens[p++], args = [];
        if (!is(')')) {
          args.push(whole());
          while (is(',')) { p++; args.push(whole()); }
        }
        if (!is(')')) { throw new MatlabError(MSG.delimiter, 'Error:', open.s); }
        var close = tokens[p++];
        return { k: 'call', name: t.text, args: args, s: t.s, e: close.e, opS: t.s, opE: t.e };
      }
      if (t.t === '(') {
        p++;
        x = whole();
        if (!is(')')) { throw new MatlabError(MSG.delimiter, 'Error:', t.s); }
        var end = tokens[p++];
        return { k: 'paren', x: x, s: t.s, e: end.e };
      }
      if (t.t === '=') { throw new MatlabError(MSG.equals, 'Error:', t.s); }
      throw new MatlabError(MSG.invalid, 'Error:', t.s);
    }

    var tree = whole();
    if (p < tokens.length) {
      if (is('=')) { throw new MatlabError(MSG.equals, 'Error:', peek().s); }
      throw new MatlabError(is(')') ? MSG.delimiter : MSG.invalid, 'Error:', peek().s);
    }
    return tree;
  }

  function apply(op, a, b) {
    if (op === '&' || op === '&&') { return truth(a) && truth(b); }
    if (op === '|' || op === '||') { return truth(a) || truth(b); }
    if (/[<>=]/.test(op) && (isText(a) || isText(b))) { throw new Unsupported('This practice window compares numbers only. To compare text, use `strcmp` or `switch`.'); }
    if (isText(a) || isText(b)) { throw new Unsupported('This practice window does no arithmetic with text. In MATLAB the result would surprise you: it uses a number code for each letter.'); }
    a = Number(a);
    b = Number(b);
    switch (op) {
      case '==': return a === b;
      case '~=': return a !== b;
      case '<': return a < b;
      case '<=': return a <= b;
      case '>': return a > b;
      case '>=': return a >= b;
      case '+': return a + b;
      case '-': return a - b;
      case '*': return a * b;
      case '/': return a / b;
      case '^':
        if (a < 0 && isFinite(b) && b !== Math.floor(b)) {
          throw new Unsupported('A negative number to a fractional power is a complex number. MATLAB can show it, but this practice window cannot.');
        }
        return Math.pow(a, b);
    }
  }

  function call(name, args) {
    var texts = has(TEXT_FUNCTIONS, name), f = texts ? TEXT_FUNCTIONS[name] : FUNCTIONS[name];
    if (args.length < f[1]) { throw new MatlabError('Not enough input arguments.', 'Error using ' + name); }
    if (name === 'round' && args.length === 2) { throw new Unsupported('This practice window knows `round` with one input only. Try that one in MATLAB.'); }
    if (args.length > f[1]) { throw new MatlabError('Too many input arguments.', 'Error using ' + name); }
    if (texts) {
      if (name !== 'strcmp' && !isText(args[0])) { throw new Unsupported('`' + name + '` works on text, and this input is a number.'); }
      return f[0].apply(null, args);
    }
    if (args.some(isText)) { throw new Unsupported('`' + name + '` works on numbers, and this input is text.'); }
    return f[0].apply(null, args.map(Number));
  }
  function before(op, x) {          // the signs that stand in front
    if (op === '~') { return !truth(x); }
    if (isText(x)) { apply('-', x, 0); }
    return op === '-' ? -Number(x) : Number(x);
  }

  function has(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }

  // `env` is for machine.js: env.read(name, node) hears of every variable that
  // is read, and env.call(node) may run a function that the reader wrote.
  // `test` is for the condition of an `if`: there MATLAB does not look at the
  // right side of `&` and `|` either when the left side settles the answer.
  // does the left side alone settle an AND or an OR?
  function decides(op, left) { return /^[&|]/.test(op) && truth(left) === (op.charAt(0) === '|'); }

  function evaluate(node, vars, env, test) {
    switch (node.k) {
      case 'num': case 'text': return node.v;
      case 'paren': return evaluate(node.x, vars, env, test);
      case 'words':
        if (has(vars, node.name) || has(CONSTANTS, node.name)) { throw new MatlabError(MSG.invalid, 'Error:', node.s); }
        if (isFunction(node.name)) { throw new Unsupported('Put the input of `' + node.name + '` in parentheses. Without them, MATLAB reads it as text, not as a number.'); }
        var error = unknown(node.name, true);
        error.words = true;
        throw error;
      case 'sign':
        return before(node.op, evaluate(node.x, vars, env));
      case 'bin':
        var logical = /^[&|]/.test(node.op), a = evaluate(node.l, vars, env, test && logical), short = test || node.op.length === 2;
        if (short && decides(node.op, a)) { return truth(a); }       // the right side is not looked at
        return apply(node.op, a, evaluate(node.r, vars, env, test && logical));
      case 'name':
        if (has(vars, node.name)) {
          if (env) { env.read(node.name, node); }
          return vars[node.name];
        }
        if (env && env.knows(node.name)) { return env.call(node); }
        if (has(CONSTANTS, node.name)) { return CONSTANTS[node.name]; }
        if (isFunction(node.name)) { return call(node.name, []); }
        throw unknown(node.name);
      case 'call':
        if (env && !has(vars, node.name) && env.knows(node.name)) { return env.call(node); }
        if (has(vars, node.name) || has(CONSTANTS, node.name)) {
          throw new Unsupported(isFunction(node.name) || LEFT_OUT.indexOf(node.name) >= 0 || (env && env.knows(node.name)) ?
            '`' + node.name + '` is a variable now, and it hides the function. Type `clear ' + node.name + '` to get the function back.' :
            'There is no sign between `' + node.name + '` and the parenthesis. In algebra that means multiply, but MATLAB needs the `*`.');
        }
        if (!isFunction(node.name)) { throw unknown(node.name); }
        return call(node.name, node.args.map(function (arg) { return evaluate(arg, vars, env); }));
    }
  }

  /* ---------- how MATLAB displays one number ---------- */

  function exponential(x, digits) {
    return x.toExponential(digits).replace(/e([+-])(\d)$/, 'e$10$2');
  }

  function formatNumber(x, format) {
    if (isText(x)) { return typeof x === 'string' ? "'" + x + "'" : '"' + x.text + '"'; }
    if (typeof x === 'boolean') { return x ? '1' : '0'; }
    if (isNaN(x)) { return 'NaN'; }
    if (!isFinite(x)) { return x > 0 ? 'Inf' : '-Inf'; }
    if (x === 0) { return '0'; }
    var size = Math.abs(x), long = format === 'long';
    if (x === Math.floor(x) && size < 1e9) { return String(x); }
    if (long) {
      return size > 0.001 && size < 100 ? x.toFixed(15) : exponential(x, 15);
    }
    return size > 0.001 && parseFloat(size.toFixed(4)) < 1000 ? x.toFixed(4) : exponential(x, 4);
  }

  // does the display leave digits out?
  function rounded(x) {
    return isFinite(x) && Math.abs(Number(formatNumber(x, 'short')) - x) > 1e-9 * Math.abs(x);
  }

  // the lines MATLAB prints for a result (`format compact`: without the
  // blank lines), with numbers indented the way MATLAB does it
  function displayLines(name, x, format) {
    var text = formatNumber(x, format);
    if (isText(x)) { return [name + ' =', '    ' + text]; }
    if (typeof x === 'boolean') { return [name + ' =', '  logical', '   ' + text]; }
    var width = /[.e]/.test(text) ? (text.length >= 10 ? text.length + (x < 0 ? 2 : 3) : 10) : Math.max(6, text.length + 3);
    while (text.length < width) { text = ' ' + text; }
    return [name + ' =', text];
  }

  /* ---------- lines and statements ---------- */

  // cut "a = 1; b = 2" into its statements; a comment is dropped
  function statements(line, more) {
    var tokens = tokenize(line, more), out = [], from = 0, depth = 0;
    function add(to, quiet) {
      if (to > from) {
        var part = tokens.slice(from, to);
        out.push({ tokens: part, quiet: quiet, s: part[0].s, e: part[part.length - 1].e });
      }
      from = to + 1;
    }
    tokens.forEach(function (t, i) {
      if ('([{'.indexOf(t.t) >= 0) { depth++; }
      if (')]}'.indexOf(t.t) >= 0) { depth--; }
      if (t.t === ';' || (t.t === ',' && depth <= 0)) { add(i, t.t === ';'); }
    });
    add(tokens.length, false);
    return out;
  }

  var COMMANDS = ['clear', 'clc', 'format', 'who', 'whos'];

  // what a statement is: a command, an assignment, or an expression
  function classify(st) {
    var t = st.tokens, first = t[0];
    if (first.t === 'name' && (t.length === 1 || (t[1].t === 'name' && t[1].s > first.e))) {
      if (COMMANDS.indexOf(first.text) >= 0) {
        return { kind: 'command', name: first.text, args: t.slice(1).map(function (a) { return a.text; }), quiet: st.quiet, s: st.s, e: st.e };
      }
      if (t.length > 1 && LEFT_OUT.indexOf(first.text) >= 0) { throw unknown(first.text, true); }
    }
    if (first.t === 'name' && COMMANDS.indexOf(first.text) >= 0 && t[1] && t[1].t === '(') {
      if (t.length === 3 && t[2].t === ')') { return { kind: 'command', name: first.text, args: [], quiet: st.quiet, s: st.s, e: st.e }; }
      throw new Unsupported('Type `' + first.text + '` without parentheses.');
    }
    // "total cost = 5" and "sqrt 16": MATLAB takes the first word as a command and the rest as text
    if (first.t === 'name' && KEYWORDS.concat(COMMANDS).indexOf(first.text) < 0 && t[1] && /^(name|num)$/.test(t[1].t) && t[1].s > first.e) {
      return { kind: 'expression', tree: { k: 'words', name: first.text, s: first.s, e: st.e }, quiet: st.quiet, s: st.s, e: st.e };
    }
    if (first.t === 'name' && KEYWORDS.indexOf(first.text) >= 0) {
      if (['end', 'else', 'elseif'].indexOf(first.text) >= 0) { throw new MatlabError('Illegal use of reserved keyword "' + first.text + '".', 'Error:', first.s); }
      if (t[1] && t[1].t === '=') { throw new Unsupported('`' + first.text + '` is a keyword, so it cannot be a variable name. MATLAB shows an error.'); }
      throw new Unsupported(/^(if|switch|case|otherwise)$/.test(first.text) ? 'This practice window knows `' + first.text + '` only in a file.' : '`' + first.text + '` is a MATLAB keyword that comes later in the book.');
    }
    if (t.length > 1 && t[1].t === '=') {
      if (first.t !== 'name') { throw new MatlabError(MSG.equals, 'Error:', t[1].s); }
      return { kind: 'assign', target: first.text, tree: parse(t.slice(2)), quiet: st.quiet, s: st.s, e: st.e, eqS: t[1].s };
    }
    // f(x) = 2 is allowed in MATLAB, but it does not define a function
    if (/^name\([^()=]*\)=/.test(t.map(function (x) { return x.t; }).join(''))) {
      throw new Unsupported('This practice window needs one name and nothing else to the left of `=`.');
    }
    return { kind: 'expression', tree: parse(t), quiet: st.quiet, s: st.s, e: st.e };
  }

  /* ---------- a session: a workspace, a format, and lines to run ---------- */

  function Session() {
    this.vars = {};
    this.format = 'short';
  }

  // Runs one line. Returns { events, error }. An event is one of
  //   { type: 'store', name, value, old, print }   old is undefined for a new name
  //   { type: 'show', name, value }                a variable's name typed alone
  //   { type: 'clear', names }   { type: 'clc' }   { type: 'format', value }
  //   { type: 'text', lines }
  // with `lines`, what is printed, on every event that prints.
  Session.prototype.run = function (line) {
    var events = [], self = this;
    try {
      statements(line).map(classify).forEach(function (st) { self.step(st, events); });
    } catch (err) {
      if (!(err instanceof MatlabError) && !(err instanceof Unsupported)) { throw err; }
      return { events: events, error: err };
    }
    return { events: events, error: null };
  };

  Session.prototype.step = function (st, events) {
    var vars = this.vars, names = Object.keys(vars).sort(byName), value, name;
    if (st.kind === 'command') {
      if (st.name === 'clear') {
        var gone = st.args.length && st.args[0] !== 'all' ?
          st.args.filter(function (n) { return has(vars, n); }) : names;
        gone.forEach(function (n) { delete vars[n]; });
        events.push({ type: 'clear', names: gone });
      } else if (st.name === 'clc') {
        events.push({ type: 'clc' });
      } else if (st.name === 'format') {
        value = st.args[0] || 'short';
        if (value !== 'short' && value !== 'long') {
          throw new Unsupported('This practice window knows format short and format long.');
        }
        this.format = value;
        events.push({ type: 'format', value: value });
      } else if (names.length) {
        events.push({ type: 'text', lines: st.name === 'who' ? who(names) : whos(names, vars) });
      } else {
        events.push({ type: 'text', lines: [] });
      }
      return;
    }
    value = evaluate(st.tree, vars);
    if (st.kind === 'expression' && st.tree.k === 'name' && has(vars, st.tree.name)) {
      name = st.tree.name;      // a variable alone is shown; ans does not change
      events.push({ type: 'show', name: name, value: value, lines: st.quiet ? [] : displayLines(name, value, this.format) });
      return;
    }
    name = st.kind === 'assign' ? st.target : 'ans';
    events.push({
      type: 'store', name: name, value: value, old: has(vars, name) ? vars[name] : undefined,
      lines: st.quiet ? [] : displayLines(name, value, this.format)
    });
    vars[name] = value;
  };

  // The Workspace panel sorts A to Z without regard to case
  function byName(a, b) {
    var x = a.toLowerCase(), y = b.toLowerCase();
    return x < y ? -1 : x > y ? 1 : a < b ? -1 : 1;
  }
  function pad(text, width) { while (text.length < width) { text += ' '; } return text; }
  function who(names) { return ['Your variables are:', names.join('  ')]; }
  function whos(names, vars) {
    var w = Math.max.apply(null, names.map(function (n) { return n.length; }).concat(4)) + 6;
    return ['  ' + pad('Name', w) + 'Size    Bytes  Class'].concat(names.map(function (n) {
      return '  ' + pad(n, w) + (typeof vars[n] === 'boolean' ? '1x1         1  logical' : '1x1         8  double');
    }));
  }

  return {
    KEYWORDS: KEYWORDS, COMMANDS: COMMANDS, LEFT_OUT: LEFT_OUT, CONSTANTS: CONSTANTS, FUNCTIONS: FUNCTIONS, TEXT_FUNCTIONS: TEXT_FUNCTIONS,
    MatlabError: MatlabError, Unsupported: Unsupported,
    tokenize: tokenize, parse: parse, evaluate: evaluate, apply: apply, call: call, before: before, truth: truth, decides: decides,
    statements: statements, classify: classify, has: has, byName: byName,
    isText: isText, textOf: textOf,
    formatNumber: formatNumber, rounded: rounded, displayLines: displayLines, Session: Session
  };
})();

if (typeof module !== 'undefined') { module.exports = MiniMatlab; }
