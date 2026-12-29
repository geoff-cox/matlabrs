# Copilot Instructions — Getting Started with MATLAB Programming

This repository contains *Getting Started with MATLAB Programming*, an open-access, student-centered MATLAB programming textbook written in PreTeXt.

## Repository map

- `project.ptx` — PreTeXt project manifest and build targets.
- `source/main.ptx` — the book. It includes the six chapter folders `source/chp-*/` and the front and back matter in `source/bookends/`.
- `source/drafts/` — unfinished material that is not built; see its `README.md`.
- `publication/` — publication settings for each target.
- `assets/` — images and one stylesheet. Everything here is published with the site.
- `docs/` — author notes: computer setup and question templates.
- `.github/instructions/` — the guides for writing this book.

## Default behavior

- Preserve PreTeXt structure, IDs, labels, references, and build configuration unless a task explicitly requests changes. Page names on the live site come from the `xml:id`s, and other course sites link to them.
- Do not wholesale reformat XML. Make minimal, local, reviewable edits.
- Prefer complete replacement snippets or small patch plans over vague advice.
- When editing prose, write for college students in an introductory MATLAB/programming course.
- Keep the voice clear, student-facing, and conversational without becoming chatty.
- Do not edit generated output (`output/`, `generated-assets/`, `logs/`).

## Build and validation

```bash
python -m pip install -r requirements.txt
pretext build web         # the student version
pretext build web-solns   # with the exercise solutions, after `scripts/private_store.py restore`
pretext validate web      # check the markup; should end with "passed validation"
```

## Task guidance

Read the guide that fits the task:

- `project-core.instructions.md` — every task: editing rules, chapter order, writing style.
- `drafting.instructions.md` — voice, section structure, and exercise design.
- `chapter-tasks.instructions.md` — steps for drafting, revising, and writing questions.
- `pretext-reference.instructions.md` — PreTeXt syntax, file names, and templates.
