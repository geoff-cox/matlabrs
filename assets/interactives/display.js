/* display.js: the number in memory and the number on the screen.
 *
 *   Display.mount('viz-id', {
 *     numbers: ['pi', '2/3', '1234.5678'],
 *     ask: { '2/3': { question: '...', answers: ['2', '2.0001'], right: 0, because: ['...', '...'] } }
 *   });
 *
 * `ask` stops at a number with a question about it.  With `formats: false`
 * the reader compares only memory and screen, and `format` is not mentioned.
 */
var Display = (function () {
  'use strict';
  var M = MiniMatlab, el = Viz.el;

  // about 16 digits, without trailing zeros and without e-notation
  function memory(x) {
    if (x === 0 || !isFinite(x)) { return M.formatNumber(x, 'short'); }
    var digits = Math.min(20, Math.max(0, 15 - Math.floor(Math.log10(Math.abs(x)))));
    var text = Math.abs(x) >= 1e21 ? x.toPrecision(16) : Number(x.toPrecision(16)).toFixed(digits);
    return text.indexOf('.') >= 0 ? text.replace(/\.?0+$/, '') : text;
  }

  // 1.2346e+03 -> 1234.6
  function unpack(text) {
    var m = /^(-?)(\d)\.(\d+)e([+-])(\d+)$/.exec(text);
    if (!m) { return null; }
    var power = parseInt(m[5], 10), digits = m[2] + m[3], plain;
    if (m[4] === '+') {
      while (digits.length < power + 1) { digits += '0'; }
      plain = digits.slice(0, power + 1) + (digits.length > power + 1 ? '.' + digits.slice(power + 1) : '');
    } else {
      plain = '0.' + new Array(power).join('0') + digits;
    }
    if (plain.indexOf('.') >= 0) { plain = plain.replace(/\.?0+$/, ''); }
    return { tail: 'e' + m[4] + m[5], power: power, right: m[4] === '+', plain: m[1] + plain };
  }

  function mount(id, options) {
    var expression, value, format = 'short', before = {}, asked = {};
    var stored = el('span.mono'), shown = el('span.mono');
    var storedCard = el('div.ds-card', null, el('p.viz-label', null, 'In memory'), stored, el('small', null, 'about 16 digits, always'));
    var command = el('small');
    var shownCard = el('div.ds-card', null, el('p.viz-label', null, 'MATLAB shows'), shown, command);
    var say = el('p.viz-say', { role: 'status', 'aria-live': 'polite' }), ask = el('div');
    var numbers = Viz.choices('Number:', options.numbers, function (i) {
      expression = options.numbers[i];
      value = M.evaluate(M.parse(M.tokenize(expression)), {});
      draw(false);
    });
    var formats = Viz.choices('Format:', ['format short', 'format long'], function (i) {
      format = i ? 'long' : 'short';
      draw(true);
    });

    function draw(formatOnly) {
      var screen = M.formatNumber(value, format), mem = memory(value), e = unpack(screen), text, same = before.screen === screen;
      stored.textContent = mem;
      shown.textContent = screen;
      command.textContent = options.formats === false ? (Number(screen) === value ? 'the same number' : 'rounded for the screen') : 'after format ' + format;
      storedCard.className = 'ds-card' + (formatOnly || before.mem === mem ? '' : ' changed');
      shownCard.className = 'ds-card' + (same ? '' : ' changed');
      if (formatOnly) {
        text = same ? 'Nothing changed. ' + (Number.isInteger(value) ? 'A whole number looks the same in both formats.' : '') : 'Only the screen changed. The number in memory is the same.';
      } else if (Number.isInteger(value)) {
        text = 'A whole number is shown without a decimal point.';
      } else if (format === 'short' && /\.0000$/.test(screen)) {
        text = 'The zeros after the point tell you that the number in memory is not exactly ' + screen.replace('.0000', '') + '. A whole number has no decimal point.';
      } else if (format === 'short') {
        text = 'MATLAB shows a few digits and calculates with the number in memory.';
      } else {
        text = '`format long` shows nearly every digit in memory.';
      }
      if (e) {
        text += ' Read `' + e.tail + '` as “times 10 to the power ' + (e.right ? '' : 'minus ') + e.power + '”. Move the point ' + e.power +
          (e.power === 1 ? ' place' : ' places') + ' to the ' + (e.right ? 'right' : 'left') + ', and you get ' + e.plain + '.';
      }
      // the note would answer the question below it
      var waiting = !formatOnly && options.ask && options.ask[expression] && !asked[expression];
      tell('', waiting ? '' : text);
      before = { mem: mem, screen: screen };
      question();
    }

    function tell(mark, text) {
      say.className = 'viz-say ' + mark;
      Viz.fill(say, Viz.rich(text));
    }

    function question() {
      var q = options.ask && options.ask[expression];
      Viz.fill(ask, q && !asked[expression] ? Viz.quiz(q.question, q.answers, q.right, q.because, function (right, text) {
        asked[expression] = true;
        Viz.fill(ask);
        tell(right ? 'good' : 'bad', text);
        numbers.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
      }) : null);
    }

    Viz.mount(id, function (root) {
      Viz.add(root, [numbers, options.formats === false ? null : formats, el('div.ds-rows', null, storedCard, shownCard), say, ask]);
      formats.mark(0);
      numbers.pick(0);
    });
  }

  return { mount: mount, memory: memory, unpack: unpack };
})();

if (typeof module !== 'undefined') { module.exports = Display; }
