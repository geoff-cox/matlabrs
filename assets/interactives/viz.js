/* viz.js: what all of the book's interactives share.
 *
 * Each interactive runs in its own frame. In the book's source it looks like
 * this (see docs/interactives.md):
 *
 *   <interactive ... source="interactives/mini-matlab.js interactives/viz.js interactives/tracer.js">
 *     <slate xml:id="viz-something" surface="div"/>
 *     <script>Tracer.mount('viz-something', { ... });</script>
 *   </interactive>
 */
var Viz = (function () {
  'use strict';

  // el('p.note', {title: 'x', onclick: f}, 'text', child, ...)
  function el(spec, props) {
    var parts = spec.split('.'), node = document.createElement(parts[0]);
    if (parts.length > 1) { node.className = parts.slice(1).join(' '); }
    Object.keys(props || {}).forEach(function (key) {
      var value = props[key];
      if (value === undefined || value === null || value === false) { return; }
      if (key.slice(0, 2) === 'on') {
        node.addEventListener(key.slice(2), value);
      } else {
        node.setAttribute(key, value === true ? '' : value);
      }
    });
    add(node, Array.prototype.slice.call(arguments, 2));
    return node;
  }

  function add(node, children) {
    children.forEach(function (child) {
      if (Array.isArray(child)) {
        add(node, child);
      } else if (child !== undefined && child !== null && child !== false) {
        node.appendChild(typeof child === 'object' ? child : document.createTextNode(String(child)));
      }
    });
  }

  function fill(node) {
    node.textContent = '';
    add(node, Array.prototype.slice.call(arguments, 1));
    return node;
  }

  function button(label, onclick, props) {
    var all = { type: 'button', onclick: onclick };
    Object.keys(props || {}).forEach(function (key) { all[key] = props[key]; });
    return el('button', all, label);
  }

  // Text with `code` in backticks, for messages.
  function rich(text) {
    return text.split('`').map(function (part, i) {
      return i % 2 ? el('code', null, part) : part;
    });
  }

  // A row of choices of which one is on.  onpick(index) is also the way to
  // set it from outside: row.pick(2).
  function choices(label, names, onpick) {
    var row = el('div.viz-choices', { role: 'group', 'aria-label': label }, el('span.viz-choices-label', null, label));
    var buttons = names.map(function (name, i) {
      return button(name, function () { row.pick(i); }, { 'aria-pressed': 'false' });
    });
    row.mark = function (i) {
      buttons.forEach(function (b, k) { b.setAttribute('aria-pressed', String(k === i)); });
    };
    row.pick = function (i) { row.mark(i); onpick(i); };
    add(row, buttons);
    return row;
  }

  // One question with a few answers, as a row of buttons.  `because[i]` is
  // what to say about answer i.  ondone(right, text) is called once.
  function quiz(question, answers, right, because, ondone) {
    return el('div.viz-ask', { role: 'group', 'aria-label': 'Predict' },
      el('p', null, rich(question)),
      el('div.viz-bar', null, answers.map(function (answer, i) {
        return button(rich(answer), function () { ondone(i === right, because[i]); });
      })));
  }

  // A row of numbered steps.  tracker.at(i) marks step i as the current one and
  // the steps before it as done.
  function tracker(names) {
    var items = names.map(function (name, i) {
      return el('li', null, el('span.step-dot', { 'aria-hidden': 'true' }, i + 1), el('span.step-name', null, name), el('span.viz-hidden', null, ''));
    });
    var row = el('ol.steps' + (names.length > 7 ? '.many' : ''), { 'aria-label': 'Steps' }, items);
    row.at = function (now) {
      items.forEach(function (item, i) {
        item.className = i < now ? 'done' : i === now ? 'now' : '';
        item.firstChild.textContent = i < now ? '✓' : i + 1;
        item.lastChild.textContent = i < now ? ' (done)' : '';
        if (i === now) { item.setAttribute('aria-current', 'step'); } else { item.removeAttribute('aria-current'); }
      });
    };
    return row;
  }
  // The number of the current step, for the place on the page where it happens.
  // point(null, all) takes it away.
  function point(here, all, number) {
    all.forEach(function (node) {
      if (!node) { return; }
      node.classList.remove('step-here');
      [].slice.call(node.children).forEach(function (child) { if (child.className === 'step-tag') { node.removeChild(child); } });
    });
    if (here) {
      here.classList.add('step-here');
      here.appendChild(el('span.step-tag', { 'aria-hidden': 'true' }, number));
    }
  }

  // A field for code.  Phones type curly quotes, and MATLAB needs straight ones.
  function code(input) {
    ['autocomplete', 'autocorrect', 'autocapitalize'].forEach(function (key) { input.setAttribute(key, 'off'); });
    input.setAttribute('spellcheck', 'false');
    input.addEventListener('input', function () {
      var at = input.selectionStart, text = input.value.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"');
      if (text !== input.value) {
        input.value = text;
        input.setSelectionRange(at, at);
      }
    });
    return input;
  }

  // The frame does not hear about the reader's choice of dark mode and text
  // size, so copy both from the page around it.
  function followPage() {
    var page, own = document.documentElement, size = '--ptx-content-font-size';
    try {
      page = window.parent.document.documentElement;
    } catch (err) {
      return;                    // a page from another site: keep the defaults
    }
    if (!page || page === own) { return; }
    function copy() {
      own.classList.toggle('dark-mode', page.classList.contains('dark-mode'));
      own.style.setProperty(size, page.style.getPropertyValue(size));
    }
    copy();
    new MutationObserver(copy).observe(page, { attributes: true, attributeFilter: ['class', 'style'] });
  }

  // PreTeXt puts a small "Open in new tab" link below the frame.  Show the
  // same link in the top right corner of the box, and hide PreTeXt's own.
  // Where there is none (the page it opens), or if anything here fails,
  // nothing changes.
  function moveOpener(root) {
    function move() {
      try {
        var box = window.frameElement.closest('.interactive-iframe-container').nextElementSibling;
        var link = box && box.matches('.interactive-iframe-container__opener') && box.querySelector('a[href]');
        if (!link || root.querySelector('.viz-open')) { return; }
        var ours = el('a.viz-open', { href: link.href, target: '_blank', title: link.title, 'aria-label': link.getAttribute('aria-label') });
        ours.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 4h7v7M20 4l-9 9M9 5H4v15h15v-5"/></svg>';
        root.insertBefore(ours, root.firstChild);
        box.style.display = 'none';
      } catch (e) { /* PreTeXt's link stays */ }
    }
    move();
    window.addEventListener('load', move);
    try { window.parent.document.addEventListener('DOMContentLoaded', move); } catch (e) { /* another site's page */ }
  }

  // Build an interactive in its slate, and keep the frame as tall as needed.
  function mount(id, build) {
    var slate = document.getElementById(id), root = el('div.viz');
    slate.appendChild(root);
    followPage();
    build(root);
    moveOpener(root);
    var last = 0;
    function fit() {
      var height = Math.ceil(root.getBoundingClientRect().height) + 4;
      if (root.offsetWidth > 0 && height !== last) {
        last = height;
        // PreTeXt pages listen for this message and resize the frame
        window.parent.postMessage({ subject: 'lti.frameResize', height: height }, '*');
      }
    }
    if (window.ResizeObserver) { new ResizeObserver(fit).observe(root); }
    window.addEventListener('load', function () { last = 0; fit(); });
    fit();
    return root;
  }

  return { el: el, add: add, fill: fill, button: button, rich: rich, choices: choices, quiz: quiz, tracker: tracker, point: point, code: code, mount: mount };
})();
