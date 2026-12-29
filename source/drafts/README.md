# Drafts

Nothing in this folder is built: `source/main.ptx` does not include it. To use a file, finish it, move it into its chapter's folder, and include it from that chapter.

Files marked † hold more than one top-level element, so they need a wrapper before PreTeXt can read them.

Solutions in these drafts that are marked to stay off the public site (for example `component="exercise-solution"`) are kept privately, like those of the built chapters: a `<!-- private-solution: … -->` comment marks the place of each (see `scripts/private_store.py`).

| Folder | File | What it is for |
|---|---|---|
| `chp-logical-indexing/` | `sec-indexing.ptx` | Array indexing; its "Logical Indexing" subsection is the start of a new chapter |
| | `sec-array-functions.ptx` | `find`, `sort`, counting with `sum`, `reshape`, and statistics functions |
| | `from-conditional-gates.ptx` † | Scalar `&&` and `\|\|` compared with elementwise `&` and `\|`, `any`, and the `isempty` guard |
| | `demo_logical_arrays.mlx` (kept privately) | Class demo; an outline for the chapter. Not in this repository; `restore` copies it here |
| `chp-structures/` | `demo-struct-part1.ptx`, `demo-struct-part2.ptx` | Structure variables and structure arrays |
| | `struct_tree_03.png` | Figure for part 2; move it to `assets/figures/` when the chapter is built |
| `arrays/` | `sec-creating-arrays.ptx` | `linspace`, `eye`, and joining arrays, which the built chapters do not teach |
| | `sec-loops-nested.ptx` | More nested-loop examples and the `digitalRoot` exercise |
| | `appdx-preallocating.ptx` | A fuller explanation of preallocation |
| | `from-looping-structures.ptx` † | Leftover loop examples: `keep_smallest`, `pos_neg_product`, `compute_total`, Fibonacci in a vector |
| `exercises/` | `extra-problems.ptx` † | Password strength, traffic light, food safety, grade with advice, and a convergence example |
| | `list_nearest_pair.ptx`, `list_sort.ptx` †, `list_unique.ptx` † | Vector exercises: `nearestPair`, `sortAscending`, `uniqueFirsts`, `valueCounter` |
| `projects/` | `appdx-coding-projects.ptx` | A coding projects appendix: Root Hunter, Bisection, Newton's Method, Half-Life, Escape Room |
| `quizzes/` | (kept privately) | Two printable `for`-loop quizzes with their keys are not in this repository; `python3 scripts/private_store.py restore STORE` copies them here. The `quiz` and `quiz-key` targets do not include them yet |
