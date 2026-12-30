# Interactives

The book's interactives are small programs in `assets/interactives/`. They run in the reader's browser and need no server. There is no build step and no outside library.

| File | What the reader does | Used in |
|---|---|---|
| `tracer.js` | Steps through a program line by line and predicts what changes | Changing a Variable |
| `precedence.js` | Chooses which operation goes first | Using the Command Window |
| `display.js` | Compares the stored number with the displayed one | What the Screen Shows |
| `desktop.js` | Runs commands and predicts what the Workspace and the screen do | MATLAB Desktop, What the Screen Shows |
| `names.js` | Decides whether a variable name is valid | Creating and Using Variables |

All of them use `mini-matlab.js`, a small interpreter, and `viz.js` and `viz.css`, which hold the shared parts. The interpreter knows what Chapter 1 teaches: numbers, variables, arithmetic, a few functions, `clear`, `clc`, and `format`. It has no arrays, strings, comparisons, or loops. Later chapters need it to grow first.

## Putting one in a page

```xml
<interactive xml:id="viz-assignment" label="viz-assignment" platform="javascript"
             source="interactives/mini-matlab.js interactives/viz.js interactives/tracer.js"
             css="interactives/viz.css" resize-behavior="responsive"
             design-width="600" aspect="6:5" dark-mode-enabled="yes">
  <shortdescription>Steps through a short program one line at a time.</shortdescription>
  <slate xml:id="viz-assignment-slate" surface="div"/>
  <script>
    Tracer.mount('viz-assignment-slate', {
      programs: [{ title: 'Copy', code: 'a = 3;\nb = a;\na = 8;', ask: { 3: { changes: true, value: 'b' } } }]
    });
  </script>
</interactive>
```

- The first argument of `mount` is the `xml:id` of the `<slate>`.
- Keep the order of the files in `source`: `mini-matlab.js`, then `viz.js`, then the one you want.
- Write `&lt;` and `&amp;` inside `<script>`.
- The comment at the top of each file lists its settings.
- Put the interactive in a `<paragraphs>` block. It then takes no number, so the numbers of figures and examples do not change.
- Tell the reader what to look for before the interactive, and ask one or two questions after it.

## Do not solve an end-of-chapter exercise

This repository is public. A ready-made program, expression, or file must not compute the answer of an end-of-chapter exercise. Use other numbers and another formula.

## Tests

```bash
node scripts/test_interactives.js
```

The tests cover the interpreter, the order of operations, and the settings of every interactive in the source. Run them after a change to `assets/interactives/` or to a `<script>` in the book.
