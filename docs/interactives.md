# Interactives

The book's interactives are small programs in `assets/interactives/`. They run in the reader's browser and need no server. There is no build step and no outside library.

| File | What the reader does | Used in |
|---|---|---|
| `tracer.js` | Steps through a program line by line and predicts what changes | Changing a Variable |
| `precedence.js` | Chooses which operation goes first, in arithmetic and in logical expressions | Using the Command Window, Logical Expressions |
| `display.js` | Compares the stored number with the displayed one | What the Screen Shows, The format command (appendix) |
| `desktop.js` | Runs commands, or a script that can be changed, and predicts what the Workspace and the screen do | MATLAB Desktop, What the Screen Shows, Order, Clear, and Errors |
| `names.js` | Decides whether a variable name is valid | Creating and Using Variables |
| `printer.js` | Predicts the exact text that an `fprintf` command prints | Reporting with fprintf |
| `calls.js` | Steps through a function call and watches two workspaces | What Happens During a Call, Returning and Printing, More Than One Output |
| `numberline.js` | Marks the numbers from 0 to 10 that make a condition true, or writes a condition for marked numbers | Logical Expressions |
| `paths.js` | Clicks the lines of an `if` or a `switch` that will run, then sees the way MATLAB takes | If Statements, Switch Statement |

All of them use `mini-matlab.js`, a small interpreter, and `viz.js` and `viz.css`, which hold the shared parts. The interpreter knows numbers, logical values, text in quotes, variables, arithmetic, comparisons, `~`, `&`, `|`, a few functions of numbers, `lower`, `upper`, `strcmp`, `clear`, `clc`, and `format`. `machine.js` adds what Chapter 2 needs: script files, functions with their own workspaces, `fprintf`, and `disp`. It also runs `if` and `switch` for Chapter 3. There are no arrays or loops yet. Later chapters need the interpreter to grow first.

## Putting one in a page

```xml
<interactive xml:id="variables-viz-assignment" label="variables-viz-assignment" platform="javascript"
             source="interactives/mini-matlab.js interactives/viz.js interactives/tracer.js"
             css="interactives/viz.css" resize-behavior="responsive"
             design-width="600" aspect="6:5" dark-mode-enabled="yes">
  <shortdescription>Steps through a short program one line at a time.</shortdescription>
  <slate xml:id="variables-viz-assignment-slate" surface="div"/>
  <script>
    Tracer.mount('variables-viz-assignment-slate', {
      programs: [{ title: 'Copy', code: 'a = 3;\nb = a;\na = 8;', ask: { 3: { changes: true, value: 'b' } } }]
    });
  </script>
</interactive>
```

- The first argument of `mount` is the `xml:id` of the `<slate>`.
- Keep the order of the files in `source`: `mini-matlab.js`, then `machine.js` if it is needed, then `viz.js`, then the one you want.
- `printer.js`, `calls.js`, and `paths.js` always need `machine.js`. `desktop.js` needs it when the reader can change the file.
- Write `&lt;` and `&amp;` inside `<script>`.
- `viz.js` moves PreTeXt's "Open in new tab" link from below the frame to the top right corner of the box.
- The comment at the top of each file lists its settings.
- Put the interactive in a `<paragraphs>` block, tell the reader what to look for before it, and ask one or two questions after it. It then takes no number.
- Or make it an `<exercise>`, with each question as a `<task>` that the book can check. The interactive goes in the `<introduction>` of the exercise, above the tasks: PreTeXt does not allow a `<statement>` and `<task>`s in one exercise. "Which Panel Changes?" in `sec-matlab-desktop.ptx` is the model.

## A practice desktop with fixed steps

With `steps`, `desktop.js` leads the reader through a fixed sequence. A progress tracker shows the steps. A box and a number mark the place to press or type, and what belongs to a later step does not work yet. After the last step everything works.

```js
steps: [
  { name: 'Run x = 8', say: 'Press `x = 8`. Then predict what it will change.', press: 'x = 8' },
  { name: 'Open a file', say: 'In the Files panel, press `triangle.m`.', open: 'triangle.m' },
  { name: 'Run the file', say: 'In the Editor, press Run triangle.m.', run: 'triangle.m' },
  { name: 'Type area', say: 'After `>>`, type `area` and press Enter.', type: 'area' }
],
finish: 'Now answer the questions below, or try commands of your own.'
```

`name` is the short text in the tracker, so keep it to three words, and `say` is the instruction. Without `steps`, the reader works freely, and `goals` can list things to try.

A step of a script desktop can also ask for a change in the file, with `change`. The comment at the top of `desktop.js` lists every kind of step. In `calls.js`, the tracker shows the parts of a call by itself.

`Viz.tracker` draws the row of steps, and `Viz.point` puts the box and the number around a widget. Use both in a new interactive, so that every one with fixed steps looks the same.

## Which lines run?

`paths.js` takes a short program for each step. The reader clicks the lines that will run and presses Check. The lines above the first `if` or `switch` always run, so the reader is not asked about them.

```js
Paths.mount('if-statement-viz-paths-slate', {
  name: 'badge',
  steps: [
    { name: '250 m', say: 'Click every line that will run.', code: 'meters = 250;\nif meters >= 200\n    disp(\'Silver\')\nend',
      after: 'A sentence that explains the result.', runs: [3], screen: 'Silver\n' }
  ],
  finish: 'Change the numbers, or write a program of your own.'
});
```

`runs` lists the numbers of the clickable lines that run, and `screen` is the printed text. The reader never sees these two. The tests compare them with what the interpreter does, so work them out by hand, or in MATLAB. Keep a program to 16 lines, and a line to about 24 characters: on a phone, longer ones wrap. Put each command on a line of its own.

## A condition on the number line

`numberline.js` has two kinds of steps. With `mark`, the reader marks the numbers that make a given condition true. With `write`, the numbers are marked, and the reader types a condition that fits. In both, `cells` lists the numbers for which the condition is true, for the tests.

## Do not solve an end-of-chapter exercise

This repository is public. A ready-made program, expression, or file must not compute the answer of an end-of-chapter exercise. Use other numbers and another formula.

## Tests

```bash
node scripts/test_interactives.js
```

The tests cover the interpreter, the order of operations, and the settings of every interactive in the source. In `calls.js`, `printer.js`, and an editable `desktop.js`, each ready-made program carries `expect`, the text that MATLAB prints, and the tests compare it with what the interpreter does. Their questions follow one rule: the reply to the right answer begins with `Right`, and no other reply does. The tests use it to check `right`. Run them after a change to `assets/interactives/` or to a `<script>` in the book.
