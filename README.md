# Getting Started with MATLAB Programming

**A Resource for Mathematicians, Engineers, and Scientists**

By Geoffrey W. Cox, Ph.D., Department of Applied Mathematics, Virginia Military Institute

Read it online: <https://geoff-cox.github.io/matlabrs/interactive/>

> **Work in progress.** This textbook is under active development.

## About

An interactive textbook, built with [PreTeXt](https://pretextbook.org/), for a first course in programming with MATLAB. It teaches core programming concepts through worked examples, interactive questions, and exercises.

## Chapters

1. **Welcome to MATLAB**: installing MATLAB, the desktop, the command window, and variables
2. **Top-Down Flow**: scripts and functions
3. **Conditional Flow**: logical expressions, `if` statements, and `switch` statements
4. **Looping Flow**: `for` loops, `while` loops, and early stopping and control
5. **Vectors**: creating vectors, vector arithmetic, and vectors with loops
6. **Matrices**: creating matrices, matrix arithmetic, and matrices with loops

The appendices are a quick reference to MATLAB functions and a guide to useful built-in functions.

## Repository layout

| Path | Contents |
|---|---|
| `source/main.ptx` | The book; every page it builds is included from here |
| `source/chp-*/` | One folder per chapter: the chapter file, its sections, and its exercises |
| `source/bookends/` | Book information, front matter, back matter, and appendices |
| `source/drafts/` | Unfinished material for future chapters; not part of the book |
| `assets/` | Images, styles, and interactives; published with the site |
| `publication/` | Publication settings for each build target |
| `project.ptx` | Build targets |
| `scripts/` | `private_store.py`, which keeps solutions and quizzes out of this public source, `check_ids.py`, which checks names and references, and `test_interactives.js` |
| `.githooks/` | A commit hook that runs its check |
| `LICENSE` | The Creative Commons license of the book |
| `docs/` | Notes for authors: computer setup, question templates, and interactives |
| `.github/` | Workflows and instructions for AI assistants |

## Building

```bash
python -m pip install -r requirements.txt   # installs the PreTeXt version this book is pinned to
pretext build web                           # the student version
pretext view web                            # preview it locally
```

The other targets are in `project.ptx`: `runestone` builds the book for [Runestone Academy](https://runestone.academy/), and `web-solns` builds a copy that also shows the exercise solutions (see the next section). See `docs/author-setup.md` to set up a new computer.

## Solutions and quizzes are not in this repository

This repository is public, so anything in it can be read by students. The solutions of the end-of-chapter exercises, the worked solutions still in development, and the quizzes with their keys are kept privately. In the source, a comment marks the place of each solution:

```xml
<!-- private-solution: vectors-coding-exercises.1 -->
```

Leave these comments where they are. The author puts the private parts back, builds or edits, and takes them out again with `scripts/private_store.py` (its first lines explain how). Without them, `pretext build web-solns` builds a copy with no exercise solutions.

```bash
python3 scripts/private_store.py guard   # exits 1 if anything private is in the source
```

GitHub runs that check on every push and pull request. To have git refuse a commit while something private is in the source, switch the commit hook on once in each clone:

```bash
git config core.hooksPath .githooks
```

## Reporting errors

Found a mistake, a broken example, or an unclear explanation? Please [open an issue](https://github.com/geoff-cox/matlabrs/issues), or use the feedback link on any page of the book.

## License

Copyright 2025–2026 Geoffrey W. Cox.

The text, figures, and code examples of this book are licensed under the [Creative Commons Attribution-ShareAlike 4.0 International License](https://creativecommons.org/licenses/by-sa/4.0/) (CC BY-SA 4.0); the full text is in [`LICENSE`](LICENSE). You may copy, share, and adapt the book, even commercially, as long as you give credit and license what you make from it under the same terms.

To give credit, write: “Getting Started with MATLAB Programming, by Geoffrey W. Cox, licensed CC BY-SA 4.0”, with a link to the book.

Not covered by this license: screenshots of the MATLAB desktop, which show software that belongs to MathWorks and appear here for instruction.

## Trademarks

MATLAB is a registered trademark of The MathWorks, Inc. This book is an independent work; it is not affiliated with, sponsored by, or endorsed by MathWorks. The code cells that run in the browser use [GNU Octave](https://octave.org/), a free language that runs most MATLAB code; a few results display differently than in MATLAB.
