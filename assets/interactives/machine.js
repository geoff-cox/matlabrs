/* machine.js: runs scripts and functions for the interactives.
 *
 * It adds to mini-matlab.js what Chapters 2 and 3 teach: text in quotes,
 * fprintf and disp, scripts that share one workspace, functions that have
 * their own, and `if` and `switch` in a file.  There are still no arrays or
 * loops.
 *
 *   var run = Machine.run({
 *     code: 'h = to_hours(90)',             // the commands to run
 *     name: 'trip',                         // the script's name; leave out for the Command Window
 *     files: { 'to_hours.m': 'function ...' },
 *     vars: { x: 5 }                        // what earlier work left in the workspace
 *   });
 *
 * A script (`name` is given) is read as a whole before its first line runs, so
 * a typing mistake anywhere stops all of it.  Without a name each line is a
 * command at the prompt, and the ones above a mistake have already run.
 *
 * `run` holds vars, stored (the names that this code stored), screen (all
 * printed text), message (the error text at the end of the screen), error,
 * leftovers (variables that were read but come from earlier work: name, line,
 * value), and moments: every step of the run in order, each with a copy of all
 * the workspaces.
 *
 *   phase    what has just happened
 *   start    nothing yet
 *   call     the inputs of a call were worked out        fn, args
 *   enter    the function has its workspace, with inputs fn, args
 *   store    a line stored a value                       stores: [{ name, value, old }]
 *   show     a line showed a variable                    name
 *   print    fprintf or disp printed                     text
 *   command  clear, clc, ...                             event
 *   test     if or elseif looked at its condition         arm, truth, value
 *   switch   the value to compare was worked out         value
 *   case     a case compared its values with it          arm, truth, values
 *   else     no condition or case above was true         arm
 *   return   the function is done, its outputs are ready fn, outputs: [{ name, value }]
 *   error    MATLAB stopped                              error
 *   end      the last line is done
 */
var Machine = (function () {
  'use strict';
  var M = MiniMatlab;

  function has(o, k) { return M.has(o, k); }
  function copy(o) { var c = {}; Object.keys(o).forEach(function (k) { c[k] = o[k]; }); return c; }

  /* ---------- fprintf ---------- */

  // Cut a format into { kind: 'text' }, { kind: 'line' } for \n, and
  // { kind: 'slot' } for a placeholder, each with its place in the format.
  function read(format) {
    var out = [], i = 0, m;
    function text(t, src) {
      var last = out[out.length - 1];
      if (last && last.kind === 'text') { last.text += t; last.src += src; } else { out.push({ kind: 'text', text: t, src: src, at: i }); }
    }
    while (i < format.length) {
      var rest = format.slice(i);
      if (rest[0] === '\\') {
        m = /^\\[nt\\]/.exec(rest);
        if (!m) { throw new M.Unsupported('This practice window knows `\\n`, `\\t`, and `\\\\` after a backslash, and nothing else.'); }
        if (m[0] === '\\n') { out.push({ kind: 'line', text: '\n', src: '\\n', at: i }); } else { text(m[0] === '\\t' ? '\t' : '\\', m[0]); }
      } else if (rest.slice(0, 2) === '%%') {
        m = ['%%'];
        text('%', '%%');
      } else if (rest[0] === '%') {
        m = /^%([-+0 ]*)(\d*)(?:\.(\d*))?([difgeEs])/.exec(rest);
        if (!m) { throw new M.Unsupported('`' + rest.slice(0, 3).trim() + '` is not a placeholder that this practice window knows. To print a percent sign, type `%%`.'); }
        if (+m[2] > 99 || +m[3] > 99) { throw new M.Unsupported('This practice window knows numbers up to 99 in a placeholder.'); }
        out.push({ kind: 'slot', src: m[0], at: i, flags: m[1], width: +m[2] || 0, digits: m[3] === undefined ? null : +m[3], type: m[4] === 'i' ? 'd' : m[4] });
      } else {
        m = [rest[0]];
        text(rest[0], rest[0]);
      }
      i += m[0].length;
    }
    return out;
  }

  // JavaScript rounds an exact half up, and MATLAB rounds it to the even
  // digit: %.0f prints 2.5 as 2.  `way` is toFixed or toExponential.
  function round(x, way, digits) {
    if (way === 'toFixed' && Math.abs(x) >= 1e21) { return BigInt(x) + (digits ? '.' + '0'.repeat(digits) : ''); }     // toFixed gives up here
    var size = Math.abs(x), all = size[way](Math.min(100, digits + 40)), m = /^(\d+)\.(\d*)(.*)$/.exec(all), cut;
    if (!m || !/^50*$/.test(m[2].slice(digits))) { return x[way](digits); }
    cut = m[1] + (digits ? '.' + m[2].slice(0, digits) : '');
    return (x < 0 ? '-' : '') + (/[02468]$/.test(cut) ? cut + m[3] : size[way](digits));
  }
  function exponential(x, digits) { return round(x, 'toExponential', digits).replace(/e([+-])(\d)$/, 'e$10$2'); }
  function compact(x, digits) {          // %g
    var p = digits === 0 ? 1 : digits, power = x === 0 ? 0 : +round(x, 'toExponential', p - 1).split('e')[1];
    if (power < -4 || power >= p) { return exponential(x, p - 1).replace(/\.?0+e/, 'e'); }
    return round(x, 'toFixed', p - 1 - power).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  }

  // one value in one placeholder, as MATLAB prints it
  function put(slot, value) {
    if (typeof value === 'boolean') { value = Number(value); }
    var text, digits = slot.digits === null ? 6 : slot.digits, type = slot.type;
    if (M.isText(value)) {
      if (type !== 's') { throw new M.Unsupported('`' + slot.src + '` prints a number, and `' + M.formatNumber(value) + '` is text. Use `%s` for text.'); }
      text = slot.digits === null ? M.textOf(value) : M.textOf(value).slice(0, slot.digits);
    } else if (type === 's') {
      throw new M.Unsupported('`' + slot.src + '` prints text, and ' + M.formatNumber(value, 'short') + ' is a number. Use `%i`, `%.2f`, or `%g`.');
    } else if (!isFinite(value)) {
      text = isNaN(value) ? 'NaN' : value > 0 ? 'Inf' : '-Inf';
    } else if (type === 'd' && value === Math.floor(value)) {
      text = Math.abs(value) < 1e21 ? BigInt(value).toString().replace(/\d+/, function (d) { return d.padStart(slot.digits || 0, '0'); }) : exponential(value, 6);
    } else {
      text = type === 'f' ? round(value, 'toFixed', digits) : type === 'g' ? compact(value, digits) : exponential(value, digits);   // %d of 2.5 is 2.500000e+00
    }
    if (type === 'E') { text = text.replace('e', 'E'); }
    if (typeof value === 'number' && value >= 0 && /[+ ]/.test(slot.flags)) { text = (slot.flags.indexOf('+') >= 0 ? '+' : ' ') + text; }
    while (text.length < slot.width) {
      text = slot.flags.indexOf('-') >= 0 ? text + ' ' : /0/.test(slot.flags) && isFinite(value) ? text.replace(/^([+-]?)/, '$10') : ' ' + text;
    }
    return text;
  }

  // Everything one fprintf prints, piece by piece.  A piece has the item of
  // the format it comes from, its text, and for a value which one it is.
  function print(format, values) {
    var items = read(format), slots = items.filter(function (i) { return i.kind === 'slot'; }).length, out = [], next = 0, short = false;
    if (slots && !values.length) { throw new M.Unsupported('The text has a placeholder, but no value comes after the text. Add a comma and a value.'); }
    if (!slots && values.length) { throw new M.Unsupported('The text has no placeholder for the value after it.'); }
    do {
      short = items.some(function (item) {
        if (item.kind === 'slot' && next >= values.length) { return true; }   // MATLAB stops printing here
        out.push({ item: item, text: item.kind === 'slot' ? put(item, values[next]) : item.text, value: item.kind === 'slot' ? next++ : null });
        return false;
      });
    } while (next < values.length && !short);
    return { items: items, pieces: out, short: short && next > 0, text: out.map(function (p) { return p.text; }).join('') };
  }

  /* ---------- reading a file ---------- */

  function helpful(what) { return new M.Unsupported(what); }

  // function [a, b] = name(x, y)
  function header(tokens) {
    var i = 1, f = { inputs: [], outputs: [] }, wrong = 'This is not a complete function header. It looks like `function output = name(input)`.';
    function is(t) { return tokens[i] && tokens[i].t === t; }
    function list(end, into) {
      while (!is(end)) {
        if (!is('name')) { throw helpful(wrong); }
        into.push(tokens[i++]);
        if (is(',')) { i++; if (!is('name')) { throw helpful(wrong); } } else if (!is(end) && !(end === ']' && is('name'))) { throw helpful(wrong); }
      }
      i++;
    }
    if (is('[')) {
      i++;
      list(']', f.outputs);
      if (!is('=')) { throw helpful(wrong); }
      i++;
    } else if (is('name') && tokens[i + 1] && tokens[i + 1].t === '=') {
      f.outputs.push(tokens[i]);
      i += 2;
    }
    if (!is('name')) { throw helpful(wrong); }
    f.at = tokens[i++];
    if (is('(')) { i++; list(')', f.inputs); }
    if (is(';')) { i++; }
    if (i < tokens.length) { throw helpful(wrong); }
    f.name = f.at.text;
    f.inputs.concat(f.outputs, f.at).forEach(function (t) {
      if (M.KEYWORDS.indexOf(t.text) >= 0) { throw helpful('`' + t.text + '` is a keyword, so it cannot be a name.'); }
    });
    return f;
  }

  // what one statement does; `targets` are the names left of `=`, null for ~
  function classify(st) {
    var t = st.tokens, i, targets = [], tree, one;
    if (t[0].t === '[') {
      for (i = 1; t[i] && t[i].t !== ']'; i++) {
        if (t[i].t === ',') { continue; }
        if (t[i].t !== 'name' && t[i].t !== '~') { throw helpful('Between the square brackets, this practice window needs variable names with commas between them.'); }
        targets.push(t[i].t === '~' ? null : t[i]);
      }
      if (!t[i] || !t[i + 1] || t[i + 1].t !== '=') { throw helpful('Square brackets can only stand on the left of `=` here.'); }
      return { kind: 'assign', targets: targets, tree: M.parse(t.slice(i + 2)), quiet: st.quiet, s: st.s, e: st.e };
    }
    if (t[0].t === 'name' && /^(fprintf|disp)$/.test(t[0].text)) {
      if (!t[1] || t[1].t !== '(') { throw helpful('Put the input of `' + t[0].text + '` in parentheses.'); }
      tree = M.parse(t);
      if (tree.k !== 'call') { throw helpful('`' + t[0].text + '` prints. It has no value to calculate with.'); }
      return { kind: 'print', name: tree.name, tree: tree, args: tree.args, quiet: st.quiet, s: st.s, e: st.e };
    }
    one = M.classify(st);
    if (one.kind === 'assign') { one.targets = [t[0]]; }
    return one;
  }

  /* An `if` or a `switch` is one statement with arms:
   *   { kind: 'if', arms: [{ word, line, test, body }] }       test is null for else
   *   { kind: 'switch', on, arms: [{ word, line, values, body }] }     values is null for otherwise
   * `end` is the line of its `end`.
   */
  var WORDS = ['if', 'elseif', 'else', 'switch', 'case', 'otherwise', 'end'];
  function illegal(first) { return new M.MatlabError('Illegal use of reserved keyword "' + first.text + '".', 'Error:', first.s); }

  // the values of a case: one, or several in curly braces
  function values(tokens) {
    var list = [], part = [], depth = 0, last = tokens[tokens.length - 1];
    if (!tokens.length || tokens[0].t !== '{') { return [M.parse(tokens)]; }
    if (last.t !== '}') { throw new M.MatlabError('Invalid expression. When calling a function or indexing a variable, use parentheses. Otherwise, check for mismatched delimiters.', 'Error:', tokens[0].s); }
    tokens.slice(1, -1).forEach(function (t, i, all) {
      var last = all[i - 1], next = all[i + 1];
      if (!depth && last && t.s > last.e && /^(num|name|text|\)|\])$/.test(last.t) && (/^(num|name|text|\()$/.test(t.t) || /^[-+~]$/.test(t.t) && next && next.s === t.e)) { throw helpful('Put commas between the values in the curly braces.'); }
      if (t.t === '(') { depth++; }
      if (t.t === ')') { depth--; }
      if (t.t === ',' && !depth) { list.push(M.parse(part)); part = []; } else { part.push(t); }
    });
    return list.concat(M.parse(part));
  }

  // Read a whole file before any of it runs, as MATLAB does.  `from` is for
  // the prompt, where the code is one command further down.
  function load(code, name, from) {
    var file = { name: name, lines: code.replace(/\s+$/, '').split('\n'), body: [], functions: {}, first: null }, inside = null, line = 0, open = [];

    // `if (x > 3) disp(1)` is MATLAB, but here every command has its own line
    function alone(tokens, word) {
      var depth = 0;
      tokens.forEach(function (t, i) {
        if (t.t === '(') { depth++; }
        if (t.t === ')') { depth--; }
        if (i && !depth && t.t === 'name' && /^(num|name|text|\))$/.test(tokens[i - 1].t)) { throw helpful('Put the command after the condition on a line of its own, below the `' + word + '`.'); }
      });
      return tokens;
    }

    // if, elseif, else, switch, case, otherwise, and the `end` of a block
    function block(st, i) {
      var word = st.tokens[0].text, rest = st.tokens.slice(1), top = open[open.length - 1], arm, made;
      if (word === 'if' || word === 'switch') {
        made = { kind: word, arms: [], s: st.s, e: st.e, at: st.s, from: i };
        if (word === 'if') {
          made.arms.push({ word: word, line: i, test: M.parse(alone(rest, word)), body: [] });
        } else {
          made.on = M.parse(rest);
        }
        body().push({ line: i, st: made });
        open.push(made);
        return;
      }
      if (word === 'end') {
        if (!top || rest.length) { throw illegal(st.tokens[0]); }
        top.end = i;
        open.pop();
        return;
      }
      if (!top || (top.kind === 'if') !== /^else/.test(word)) { throw illegal(st.tokens[0]); }
      if (top.arms.some(function (a) { return a.word === 'else' || a.word === 'otherwise'; })) { throw illegal(st.tokens[0]); }
      arm = { word: word, line: i, body: [] };
      if (word === 'elseif') { arm.test = M.parse(alone(rest, word)); }
      if (word === 'else') { arm.test = null; }
      if (word === 'case') { arm.values = values(rest); }
      if (word === 'otherwise') { arm.values = null; }
      top.arms.push(arm);
      if (rest.length && (word === 'else' || word === 'otherwise')) {      // `else if` is an else with a new if inside
        read({ tokens: rest, quiet: st.quiet, s: rest[0].s, e: st.e }, i);
      }
    }
    // where the next statement goes
    function body() {
      var top = open[open.length - 1];
      if (!top) { return (inside || file).body; }
      if (!top.arms.length) { throw helpful('Between `switch` and the first `case` stands no command.'); }
      return top.arms[top.arms.length - 1].body;
    }
    function closed() {
      if (!open.length) { return; }
      line = open[0].from;
      throw new M.MatlabError('At least one END is missing: the statement may begin here.', 'Error:', open[0].at);
    }
    function read(st, i) {
      var first = st.tokens[0], word = first.t === 'name' ? first.text : '';
      if (!name && first.text === 'function') { throw helpful('Write the function in its file, not at the prompt.'); }
      if (!name && /^(if|switch)$/.test(word)) { throw helpful('Write the `' + word + '` in a file here, not at the prompt.'); }
      if (word === 'function') {
        closed();
        inside = header(st.tokens);
        inside.line = i;
        inside.file = file;
        inside.body = [];
        inside.closed = false;
        file.functions[inside.name] = inside;
        file.first = file.first || inside;
      } else if (inside && !open.length && word === 'end' && st.tokens.length === 1) {
        inside.closed = true;
        inside.end = i;
        inside = null;
      } else if (WORDS.indexOf(word) >= 0 && !(st.tokens[1] && st.tokens[1].t === '=')) {
        block(st, i);
      } else {
        body().push({ line: line, st: classify(st) });
      }
    }

    try {
      file.lines.forEach(function (text, i) {
        line = i + (from || 0);
        M.statements(text, true).forEach(function (st) { read(st, i); });
      });
      closed();
    } catch (err) {
      if (!(err instanceof M.MatlabError) && !(err instanceof M.Unsupported)) { throw err; }
      err.line = line;
      err.file = name;
      err.reading = true;
      throw err;
    }
    return file;
  }

  /* ---------- running ---------- */

  function run(options) {
    var files = {}, frames = [], moments = [], screen = options.screen || '', message = '', leftovers = [], failed = null, script, base;

    function moment(m) {
      m.screen = screen;
      m.frames = frames.map(function (f) { return { name: f.name, fn: f.fn, vars: copy(f.vars), line: f.line, file: f.file.name }; });
      moments.push(m);
      return m;
    }
    function top() { return frames[frames.length - 1]; }
    function show(name, value) { screen += M.displayLines(name, value, 'short').join('\n') + '\n'; }

    // what M.evaluate asks about the workspace that is in use now
    function env(frame) {
      return {
        read: function (name, node) {
          if (frame === base && !has(frame.stored, name) && !leftovers.some(function (l) { return l.name === name; })) {
            leftovers.push({ name: name, line: frame.line, value: frame.vars[name] });
          }
          frame.reads.push(name);
        },
        knows: function (name) { return frame.missing.indexOf(name) >= 0 || Boolean(find(frame, name)); },
        call: function (node) { return call(frame, node, 1)[0]; }
      };
    }
    function find(frame, name) {
      return has(frame.file.functions, name) ? frame.file.functions[name] : has(files, name + '.m') && files[name + '.m'].first || null;
    }
    function value(frame, node, test) { return M.evaluate(node, frame.vars, env(frame), test); }

    function call(frame, node, wanted) {
      if (frame.missing.indexOf(node.name) >= 0) { throw new M.MatlabError('Not enough input arguments.'); }
      var fn = find(frame, node.name), given = (node.args || []), args = given.map(function (a) { return value(frame, a); });
      var using = 'Error using ' + node.name, inner;
      if (args.length > fn.inputs.length) { throw new M.MatlabError('Too many input arguments.', using); }
      if (wanted > fn.outputs.length) { throw new M.MatlabError('Too many output arguments.', using); }
      if (frames.length > 12) { throw helpful('`' + node.name + '` keeps calling itself, so this practice window stopped it.'); }
      moment({ phase: 'call', fn: fn, node: node, args: args });
      inner = { name: node.name, fn: fn, file: fn.file, vars: {}, stored: {}, reads: [], line: fn.line, missing: fn.inputs.slice(args.length).map(function (t) { return t.text; }) };
      args.forEach(function (a, i) { inner.vars[fn.inputs[i].text] = a; });
      frames.push(inner);
      moment({ phase: 'enter', fn: fn, node: node, args: args });
      fn.body.forEach(function (part) { step(inner, part); });
      var outputs = fn.outputs.slice(0, Math.max(wanted, 1)).map(function (t, i) {
        if (!has(inner.vars, t.text)) {
          if (i < wanted) {
            inner.line = fn.line;
            var unset = new M.MatlabError('Output argument "' + t.text + '" (and possibly others) not assigned a value in the execution with "' + node.name + '" function.');
            unset.alone = true;
            throw unset;
          }
          return undefined;
        }
        return inner.vars[t.text];
      });
      inner.line = fn.end === undefined ? fn.line : fn.end;
      moment({ phase: 'return', fn: fn, node: node, wanted: wanted, outputs: outputs.map(function (v, i) { return { name: fn.outputs[i].text, value: v }; }) });
      frames.pop();
      return outputs;
    }

    // run the first arm that fits, and no other
    function choose(frame, st) {
      var on, same = function (v) { return M.isText(v) === M.isText(on) && (M.isText(v) ? M.textOf(v) === M.textOf(on) : Number(v) === Number(on)); };
      if (st.kind === 'switch') {
        on = value(frame, st.on);
        moment({ phase: 'switch', st: st, value: on });
      }
      st.arms.some(function (arm, i) {
        var found, fits;
        frame.line = arm.line;
        frame.reads = [];
        if (arm.test) {
          found = value(frame, arm.test, true);
          fits = M.truth(found);
          moment({ phase: 'test', st: st, arm: i, truth: fits, value: found, reads: frame.reads });
        } else if (arm.values) {
          found = arm.values.map(function (v) { return value(frame, v); });
          fits = found.some(same);
          moment({ phase: 'case', st: st, arm: i, truth: fits, values: found, value: on });
        } else {
          fits = true;
          moment({ phase: 'else', st: st, arm: i });
        }
        if (fits) { arm.body.forEach(function (part) { step(frame, part); }); }
        return fits;
      });
      frame.line = st.end;
    }

    function step(frame, part) {
      var st = part.st, stores = [], values, events = [], session;
      frame.line = part.line;
      frame.reads = [];
      if (st.kind === 'if' || st.kind === 'switch') {
        choose(frame, st);
        return;
      }
      if (st.kind === 'command') {
        if (/^whos?$/.test(st.name) && Object.keys(frame.vars).some(function (n) { return M.isText(frame.vars[n]); })) { throw helpful('This practice window can list numbers with `' + st.name + '`, but not text. Look at the Workspace panel.'); }
        session = new M.Session();
        session.vars = frame.vars;
        session.step(st, events);
        if (events[0].type === 'clc') { screen = ''; }
        if (events[0].type === 'format') { throw helpful('This practice window always uses `format short`.'); }
        (events[0].lines || []).forEach(function (l) { screen += l + '\n'; });
        moment({ phase: 'command', st: st, event: events[0] });
        return;
      }
      if (st.kind === 'print') {
        values = st.args.map(function (a) { return value(frame, a); });
        var printed;
        if (st.name === 'disp') {
          if (values.length !== 1) { throw helpful('`disp` shows one value.'); }
          printed = { text: (M.isText(values[0]) ? M.textOf(values[0]) : M.displayLines('', values[0], 'short').pop()) + '\n' };
        } else {
          if (!M.isText(values[0])) { throw helpful('Start with the text to print, in quotes: `fprintf(\'text\', value)`.'); }
          printed = print(M.textOf(values[0]), values.slice(1));
        }
        screen += printed.text;
        moment({ phase: 'print', st: st, printed: printed, text: printed.text, values: values.slice(1) });
        return;
      }
      var tree = st.tree, userCall = (tree.k === 'call' || tree.k === 'name') && !has(frame.vars, tree.name) && find(frame, tree.name);
      if (st.kind === 'expression') {
        if (tree.k === 'name' && has(frame.vars, tree.name)) {
          values = value(frame, tree);
          if (!st.quiet) { show(tree.name, values); }
          moment({ phase: 'show', st: st, name: tree.name, quiet: st.quiet });
          return;
        }
        values = userCall ? call(frame, tree, 0) : [value(frame, tree)];
        frame.line = part.line;
        if (values[0] === undefined) { moment({ phase: 'back', st: st, fn: userCall }); return; }
        store('ans', values[0]);
      } else {
        if (st.targets.length > 1 && !userCall) { throw helpful('Only a function can fill two variables at once.'); }
        values = userCall ? call(frame, tree, st.targets.length) : [value(frame, tree)];
        frame.line = part.line;
        st.targets.forEach(function (t, i) { if (t) { store(t.text, values[i]); } });
      }
      moment({ phase: 'store', st: st, stores: stores, called: userCall || null, reads: frame.reads });

      function store(name, v) {
        stores.push({ name: name, value: v, old: has(frame.vars, name) ? frame.vars[name] : undefined });
        frame.vars[name] = v;
        frame.stored[name] = true;
        if (!st.quiet) { show(name, v); }
      }
    }

    function error(err) {
      if (!(err instanceof M.MatlabError) && !(err instanceof M.Unsupported)) { throw err; }
      failed = err;
      if (err instanceof M.MatlabError) {
        if (screen && !/\n$/.test(screen)) { screen += '\n'; }
        if (err.reading) {
          message = 'Error: ' + (err.file ? 'File: ' + err.file + '.m Line: ' + (err.line + 1) + ' Column: ' + (err.at + 1) + '\n' : '') + err.message + '\n';
        } else {
          message = [err.heading, err.message].filter(Boolean).join('\n') + '\n';
          frames.slice().reverse().forEach(function (f) {
            if (f.name && !err.alone) { message += '\nError in ' + f.name + ' (line ' + (f.line + 1) + ')\n' + f.file.lines[f.line] + '\n'; }
          });
        }
        screen += message;
      }
      moment({ phase: 'error', error: err });
    }

    base = { name: options.name || '', fn: null, file: null, vars: copy(options.vars || {}), stored: {}, reads: [], line: -1, missing: [] };
    try {
      script = base.file = { name: options.name, lines: options.code.replace(/\s+$/, '').split('\n'), functions: {} };
      frames.push(base);
      moment({ phase: 'start' });
      Object.keys(options.files || {}).forEach(function (f) { files[f] = load(options.files[f], f.replace(/\.m$/, '')); });
      if (options.name) {
        script = base.file = load(options.code, options.name);
        script.body.forEach(function (part) { step(base, part); });
      } else {
        script.lines.forEach(function (line, i) {
          base.line = i;
          load(line, '', i).body.forEach(function (part) { step(base, part); });
        });
      }
      base.line = script.lines.length;
      moment({ phase: 'end' });
    } catch (err) {
      error(err);
    }
    return { vars: base.vars, stored: Object.keys(base.stored), screen: screen, message: message, error: failed, leftovers: leftovers, moments: moments, files: files, script: script };
  }

  return { run: run, load: load, print: print, read: read, put: put };
})();

if (typeof module !== 'undefined') { module.exports = Machine; }
