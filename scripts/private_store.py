#!/usr/bin/env python3
"""Keep the private parts of this book out of its public source.

This repository is public: everything in it can be read by students.  Two
kinds of material are therefore kept in a private folder somewhere else (the
"store": a folder of a private repository, or of your own disk):

  * every <solution> that the public site does not show: the solutions of the
    end-of-chapter exercises, and worked solutions still in development;
  * the files and folders listed in WHOLE_PATHS below (quizzes with keys, a
    class demo).

Each solution taken out leaves a one-line comment in its place,

    <!-- private-solution: KEY -->

where KEY is the xml:id of the nearest element around the solution that has
one (usually its exercises division) and a counter.  A KEY keeps the xml:id of
the day it was made: do not change it when the element gets a new name, or the
store can no longer find the solution.  The text around it can
be edited freely; keep the comment, and keep it directly in front of its
solution while the solutions are restored.  In the store, the solutions of
source/x/y.ptx are in solutions/source/x/y.ptx.txt, each after a line
=====[ KEY ]=====.

Commands, run from the root of the book:

    python3 scripts/private_store.py guard            # is anything private in the source?
    python3 scripts/private_store.py restore STORE    # put the private parts back
    python3 scripts/private_store.py extract STORE    # take them out again
    python3 scripts/private_store.py check STORE      # do the book and the store agree?

To build the copy with solutions, or to edit a solution:

    python3 scripts/private_store.py restore STORE
    pretext build web-solns            (or edit the solutions)
    python3 scripts/private_store.py extract STORE
    python3 scripts/private_store.py guard

NEVER COMMIT BETWEEN restore AND extract.  `guard` needs no store; it exits 1
while a private part is in the source.  The checks on GitHub run it, and so
does the commit hook in .githooks/ once you have switched it on:

    git config core.hooksPath .githooks

A new solution is taken out by `extract` like the others, as long as it has
a component that the public site leaves out (component="exercise-solution").
Then commit the store in its own repository.

When you move an exercise to another file, move its entry (the header line
and the solution under it) to that file's .txt in the store; when you move
or rename a file, move or rename its .txt the same way; when you delete a
file for good, delete its .txt.  If the .txt you move an entry to already has
that KEY, change the number at the end of the KEY in both places (the comment
in the book and the header line in the store).  `check` tells you when the
two sides no longer agree.  `extract --init STORE` starts a new, empty store.

(PreTeXt has a mechanism of its own, source/@private-solutions in the
publication file.  It reaches the solutions of exercises and tasks only, not
those of examples or of unbuilt drafts, so this book uses this script.)
"""
from __future__ import annotations

import argparse
import re
import shutil
import sys
from pathlib import Path

# Paths, relative to the root of the book, that are kept in the store whole.
WHOLE_PATHS = [
    "source/drafts/quizzes",
    "source/drafts/chp-logical-indexing/demo_logical_arrays.mlx",
]

# The publication file of the public site.  A component that its
# <version include="..."/> does not list is not shown there.
PUBLIC_PUBLICATION = "publication/publication.ptx"

# Components that are private wherever they appear, whatever a publication
# file says (the answer half of a printed quiz).
PRIVATE_COMPONENTS = {"key"}

MARKER = "<!-- private-solution: {key} -->"
MARKER_RE = re.compile(r"<!-- private-solution: (\S+) -->")
# a marker and the white space an editor may have put after it
MARKER_BEFORE_RE = re.compile(r"<!-- private-solution: (\S+) -->\s*\Z")
COMMENT_RE = re.compile(r"(<!--.*?-->)", re.S)
# One piece of markup: a comment, a CDATA section, a processing instruction,
# or a tag (group 1: "/" for an end tag; 2: its name; 3: its attributes, in
# which a quoted value may hold ">").
TOKEN_RE = re.compile(
    r"<!--.*?-->|<!\[CDATA\[.*?\]\]>|<\?.*?\?>"
    r"""|<(/?)([A-Za-z_][\w.:-]*)((?:[^<>"']|"[^"]*"|'[^']*')*)>""", re.S)
NEXT_SOLUTION_RE = re.compile(r"""\s*<solution\b((?:[^<>"']|"[^"]*"|'[^']*')*)>""")
# Components that the public site leaves out and that are NOT private
# (unfinished text, say).  `guard` reports every other one, and `extract`
# takes out every other <solution>.
HIDDEN_BUT_PUBLIC: set = set()
# What `guard` reads: every file with one of these endings, anywhere in the
# book, and every copy of one that an editor or a merge left beside it
# (x.ptx~, x.ptx.bak, x.ptx.orig, .x.ptx.swp).
GUARD_SUFFIXES = (".ptx", ".xml")
GUARD_NAME_RE = re.compile(r"\.(?:ptx|xml)(?![a-z0-9])", re.I)
GUARD_SKIP_DIRS = {".git", "output", "generated-assets", "published", "logs", "node_modules", ".venv", "venv"}
COMPONENT_RE = re.compile(r"""\bcomponent\s*=\s*(?:"([^"]*)"|'([^']*)')""")
INCLUDE_RE = re.compile(r"""<version\b[^>]*\binclude\s*=\s*(?:"([^"]*)"|'([^']*)')""")
XML_ID = "{http://www.w3.org/XML/1998/namespace}id"
HEADER = "=====[ {key} ]====="
HEADER_RE = re.compile(r"^=====\[ (\S+) \]=====$")


def component_of(m) -> str | None:
    """The value a COMPONENT_RE match found, in either kind of quotes."""
    if not m:
        return None
    return m.group(1) if m.group(1) is not None else m.group(2)


def read(p: Path) -> str:
    with open(p, encoding="utf-8", newline="") as f:  # keep CRLF files as they are
        return f.read()


def read_book(p: Path) -> str:
    try:
        return read(p)
    except UnicodeDecodeError:
        sys.exit(f"{p}: is not UTF-8, so it cannot be read. Save it as UTF-8 and run the command again.")


def write(p: Path, s: str) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(p, "w", encoding="utf-8", newline="") as f:
        f.write(s)


def shown_components(book: Path) -> set[str]:
    text = COMMENT_RE.sub("", read(book / PUBLIC_PUBLICATION))
    m = INCLUDE_RE.search(text)
    if not m:
        sys.exit(f"{PUBLIC_PUBLICATION}: no <version include=...>, so there is no telling what the public site shows")
    return set((m.group(1) or m.group(2) or "").split()) | HIDDEN_BUT_PUBLIC


def is_whole(book: Path, p: Path) -> bool:
    return any(book / w == p or book / w in p.parents for w in WHOLE_PATHS)


def book_files(book: Path) -> list[Path]:
    return [p for p in sorted((book / "source").rglob("*.ptx")) if not is_whole(book, p)]


def line_of(text: str, pos: int) -> int:
    return text.count("\n", 0, pos) + 1


def solution_spans(text: str, name: str = "the file"):
    """(start, end, component) of every <solution> outside comments, in order.

    Comments and CDATA sections inside a solution belong to it.  Stops,
    before anything is written, on a <solution> that is not closed.
    """
    spans, opened = [], None
    for m in TOKEN_RE.finditer(text):
        if m.group(2) != "solution":  # also: a comment, CDATA, <?...?>
            continue
        if m.group(1):  # </solution>
            if opened is not None:
                spans.append((opened[0], m.end(), opened[1]))
                opened = None
        elif opened is not None:
            sys.exit(f"{name}:{line_of(text, opened[0])}: this <solution> is not closed before the next one starts "
                     f"(line {line_of(text, m.start())}); nothing was changed in this file")
        else:
            comp = component_of(COMPONENT_RE.search(m.group(3)))
            if m.group(3).rstrip().endswith("/"):  # <solution/>
                spans.append((m.start(), m.end(), comp))
            else:
                opened = (m.start(), comp)
    if opened is not None:
        sys.exit(f"{name}:{line_of(text, opened[0])}: this <solution> is never closed; nothing was changed in this file")
    return spans


def owners_of(text: str, spans) -> list[str | None]:
    """For each span, the xml:id of the nearest element around it that has one.

    Needs lxml (PreTeXt installs it).  A file that does not parse, as some
    drafts are fragments, gives None for every span.
    """
    try:
        from lxml import etree
    except ImportError:
        sys.exit("this command needs lxml: python -m pip install -r requirements.txt")
    try:
        root = etree.fromstring(text.encode("utf-8"))
    except etree.XMLSyntaxError:
        return [None] * len(spans)
    els = list(root.iter("solution"))
    if len(els) != len(spans) or any(el.get("component") != c for el, (_, _, c) in zip(els, spans)):
        return [None] * len(spans)  # a CDATA section or the like: fall back
    out = []
    for el in els:
        anc = el.getparent()
        while anc is not None and anc.get(XML_ID) is None:
            anc = anc.getparent()
        out.append(anc.get(XML_ID) if anc is not None else None)
    return out


def guard_files(book: Path) -> list[Path]:
    out = []
    for p in sorted(book.rglob("*")):
        rel = p.relative_to(book).parts
        if p.is_file() and GUARD_NAME_RE.search(p.name) and not is_whole(book, p) \
                and not GUARD_SKIP_DIRS.intersection(rel[:-1]):
            out.append(p)
    return out


def private_findings(book: Path) -> list[str]:
    """Everything private that is in the source right now, one line each."""
    shown = shown_components(book)
    found = []
    for w in WHOLE_PATHS:
        if (book / w).exists():
            found.append(f"{w}: is kept in the store, not in the book")

    def tag(rel, text, pos, m, where):
        comp = COMPONENT_RE.search(m.group(3) or "")
        if not m.group(2) or m.group(1) or not comp:
            return
        c, name = component_of(comp), m.group(2)
        if c in PRIVATE_COMPONENTS:
            found.append(f'{rel}:{line_of(text, pos)}: <{name} component="{c}">{where}')
        elif c not in shown:
            hand = "" if name == "solution" or where else \
                " (not a <solution>: take it out by hand, or, if it is not private, add its component to HIDDEN_BUT_PUBLIC)"
            found.append(f'{rel}:{line_of(text, pos)}: <{name} component="{c}">, '
                         f"which the public site does not show{where}{hand}")

    for f in guard_files(book):
        rel = f.relative_to(book).as_posix()
        try:
            text = read(f)
        except UnicodeDecodeError:
            if f.suffix.lower() in GUARD_SUFFIXES:
                found.append(f"{rel}: is not UTF-8, so it cannot be checked")
                continue
            text = f.read_bytes().decode("utf-8", errors="replace")  # a swap file, say
        for m in TOKEN_RE.finditer(text):
            tok = m.group(0)
            if tok.startswith("<!--"):
                if not MARKER_RE.fullmatch(tok):
                    for n in TOKEN_RE.finditer(tok, 4):
                        tag(rel, text, m.start() + n.start(), n, " (inside a comment: take it out by hand)")
            else:
                tag(rel, text, m.start(), m, "")
    return found


def store_file(store: Path, book: Path, f: Path) -> Path:
    return store / "solutions" / (f.relative_to(book).as_posix() + ".txt")


def load_entries(p: Path) -> dict[str, str]:
    if not p.exists():
        return {}
    entries: dict[str, str] = {}
    key, buf = None, []
    text = read(p)
    if text.strip() and not HEADER_RE.match(text.split("\n", 1)[0]):
        sys.exit(f"{p}: does not start with a header line, =====[ KEY ]=====. Were its line ends changed "
                 "(git autocrlf)? Nothing was changed; put the file back as it was committed.")
    for line in text.split("\n"):
        m = HEADER_RE.match(line)
        if m:
            if key is not None:
                entries[key] = "\n".join(buf)
            key, buf = m.group(1), []
            if key in entries:
                sys.exit(f"{p}: the header =====[ {key} ]===== is there twice. Nothing was changed. Give one of the two "
                         "a new number at its end, here and in its <!-- private-solution: ... --> comment in the book.")
        elif key is not None:
            buf.append(line)
    if key is not None:
        entries[key] = "\n".join(buf)
    # every entry was written as its text and one "\n"
    return {k: v[:-1] if v.endswith("\n") else v for k, v in entries.items()}


def save_entries(p: Path, entries: dict[str, str]) -> None:
    if not entries:
        if p.exists():
            p.unlink()
        return
    for k, v in entries.items():
        if any(HEADER_RE.match(line) for line in v.split("\n")):
            sys.exit(f"{p}: the solution {k} has a line that looks like a header of the store")
    write(p, "".join(HEADER.format(key=k) + "\n" + v + "\n" for k, v in entries.items()))


def copy_tree(src: Path, dst: Path) -> int:
    n = 0
    for p in sorted(src.rglob("*")) if src.is_dir() else [src]:
        if p.is_file():
            t = dst / p.relative_to(src) if src.is_dir() else dst
            t.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(p, t)
            n += 1
    return n


def cmd_guard(book: Path) -> int:
    found = private_findings(book)
    if not found:
        print("guard: nothing private is in the source")
        return 0
    print(f"guard: {len(found)} private item(s) in the source. Do not commit or push.")
    for line in found[:40]:
        print("  " + line)
    if len(found) > 40:
        print(f"  ... and {len(found) - 40} more")
    print("Take the solutions and the whole files out with: python3 scripts/private_store.py extract STORE\n"
          "(a copy with another ending, such as x.ptx.bak, and anything marked `by hand`: delete or move it yourself)")
    return 1


def cmd_extract(book: Path, store: Path, prune: bool = False) -> int:
    shown = shown_components(book)
    taken = files = pruned = 0
    if prune:
        lost = []
        for g in book_files(book):
            keys, have = MARKER_RE.findall(read(g)), load_entries(store_file(store, book, g))
            lost += [f"{g.relative_to(book).as_posix()}: {k}" + (" (there twice)" if keys.count(k) > 1 else "")
                     for k in dict.fromkeys(keys) if k not in have or keys.count(k) > 1]
        if lost:
            sys.exit("--prune refused: these markers have no stored solution or are there twice, so an exercise may "
                     "have been moved here from another file. Move its entry between the .txt files of the store (or "
                     "rename the .txt of a renamed file) first; a marker that is there twice needs a new number at "
                     "its end, in the book and in the store:\n  " + "\n  ".join(lost))
    new, changed = [], []
    for f in book_files(book):
        text = read_book(f)
        rel = f.relative_to(book).as_posix()
        sp = store_file(store, book, f)
        entries = load_entries(sp)
        spans = solution_spans(text, rel)
        hidden = [i for i, (_, _, c) in enumerate(spans) if c is not None and c not in shown]
        if hidden:
            owners = None  # worked out (with lxml) only when a solution needs a new key
            used = set(MARKER_RE.findall(text)) | set(entries)
            out, last, given = [], 0, set()
            for i in hidden:
                a, b, _ = spans[i]
                before = MARKER_BEFORE_RE.search(text, max(last, a - 600), a)
                if before and before.group(1) not in given:  # put back by `restore`: it keeps its key
                    key, a = before.group(1), before.start()
                else:  # a new solution, or a copy of one that was pasted with its marker
                    if before:
                        a = before.start()
                    owners = owners or owners_of(text, spans)
                    base, n = (owners[i] or "solution").replace("--", "-"), 1
                    while f"{base}.{n}" in used:
                        n += 1
                    key = f"{base}.{n}"
                    used.add(key)
                given.add(key)
                body = text[spans[i][0]:b]
                if key not in entries:
                    new.append(f"{rel}: {key}")
                elif entries[key] != body:
                    changed.append(f"{rel}: {key}")
                entries[key] = body
                out += [text[last:a], MARKER.format(key=key)]
                last = b
            out.append(text[last:])
            text = "".join(out)
            taken += len(hidden)
            files += 1
        if prune:
            keep = set(MARKER_RE.findall(text))
            pruned += len([k for k in entries if k not in keep])
            entries = {k: v for k, v in entries.items() if k in keep}
        if hidden or prune:
            save_entries(sp, entries)  # the store first: if this fails, the book still has the solutions
        if hidden:
            write(f, text)
    moved = 0
    for w in WHOLE_PATHS:
        src = book / w
        if src.exists():
            moved += copy_tree(src, store / "whole" / w)
            kept = store / "whole" / w
            for p in sorted(kept.rglob("*")) if kept.is_dir() else []:
                if p.is_file() and not (src / p.relative_to(kept)).exists():
                    print(f"  NOTE: the store still has whole/{w}/{p.relative_to(kept).as_posix()}, "
                          "which is not in the book: delete it there by hand if it is gone for good")
            if src.is_dir():
                shutil.rmtree(src)
            else:
                src.unlink()
    print(f"extract: {taken} solution(s) taken out of {files} file(s) ({len(new)} new in the store, "
          f"{len(changed)} changed); {moved} whole file(s) moved to the store"
          + (f"; {pruned} stored solution(s) without a marker removed" if prune else ""))
    for line in [f"  new: {x}" for x in new[:30]] + [f"  changed: {x}" for x in changed[:30]]:
        print(line)
    return cmd_check(book, store)


def hidden_solution_follows(text: str, pos: int, shown: set[str]) -> bool:
    m = NEXT_SOLUTION_RE.match(text, pos)
    c = component_of(COMPONENT_RE.search(m.group(1))) if m else None
    return c is not None and c not in shown


def cmd_restore(book: Path, store: Path) -> int:
    put, problems = 0, []
    shown = shown_components(book)
    for f in book_files(book):
        text = read_book(f)
        if not MARKER_RE.search(text):
            continue
        entries = load_entries(store_file(store, book, f))
        out, last = [], 0
        for m in MARKER_RE.finditer(text):
            k = m.group(1)
            out.append(text[last:m.end()])
            last = m.end()
            if k not in entries:
                problems.append(f"{f.relative_to(book).as_posix()}: the store has no solution for {k}")
            elif text.startswith(entries[k], m.end()):
                pass  # already put back
            elif hidden_solution_follows(text, m.end(), shown):
                problems.append(f"{f.relative_to(book).as_posix()}: a solution is already after the marker {k} "
                                "and is not the stored one (edited?); it was left alone: run extract first")
            else:
                out.append(entries[k])
                put += 1
        out.append(text[last:])
        write(f, "".join(out))
    copied = 0
    for w in WHOLE_PATHS:
        src = store / "whole" / w
        pairs = [(p, book / w / p.relative_to(src)) for p in sorted(src.rglob("*")) if p.is_file()] \
            if src.is_dir() else [(src, book / w)] if src.is_file() else []
        differs = [t for p, t in pairs if t.exists() and t.read_bytes() != p.read_bytes()]
        if differs:
            problems.append(f"{differs[0].relative_to(book).as_posix()}: the book's copy differs from the store's "
                            f"(edited?); nothing of {w} was copied: run extract first")
        elif pairs:
            copied += copy_tree(src, book / w)
        else:
            print(f"  NOTE: the store has no whole/{w}, so it was not put back")
    print(f"restore: {put} solution(s) put back, each after its marker; {copied} whole file(s) copied into the book")
    for p in problems:
        print("  PROBLEM: " + p)
    print("DO NOT COMMIT the book now. When you are done: python3 scripts/private_store.py extract STORE")
    return 1 if problems else 0


def cmd_check(book: Path, store: Path) -> int:
    problems = private_findings(book)
    markers, with_markers = 0, set()
    for f in book_files(book):
        text = read_book(f)
        rel = f.relative_to(book).as_posix()
        keys = MARKER_RE.findall(COMMENT_RE.sub(lambda m: m.group(0) if MARKER_RE.fullmatch(m.group(0)) else "", text))
        sp = store_file(store, book, f)
        entries = load_entries(sp)
        if keys or entries:
            with_markers.add(sp)
        markers += len(keys)
        for k in dict.fromkeys(keys):
            if k not in entries:
                problems.append(f"{rel}: the store has no solution for the marker {k}")
            if keys.count(k) > 1:
                problems.append(f"{rel}: the marker {k} is there {keys.count(k)} times")
        for k in entries:
            if k not in keys:
                problems.append(f"{rel}: the store holds {k}, which has no marker in the book "
                                "(removed or renamed? `extract --prune` drops it from the store)")
    sol_dir = store / "solutions"
    for sp in sorted(sol_dir.rglob("*.txt")) if sol_dir.exists() else []:
        if sp not in with_markers:
            problems.append(f"{sp.relative_to(store).as_posix()}: the book has no such file, or the .txt is empty "
                            "(file moved or renamed? move or rename this .txt the same way; "
                            "gone for good, or empty? delete this .txt by hand)")
    print(f"check: {markers} marker(s) in the book; {len(problems)} problem(s)")
    for p in problems[:60]:
        print("  PROBLEM: " + p)
    if len(problems) > 60:
        print(f"  ... and {len(problems) - 60} more")
    return 1 if problems else 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Keep the private parts of this book out of its public source.",
                                 epilog="Read the top of this file for the whole story.")
    ap.add_argument("command", choices=["guard", "extract", "restore", "check"])
    ap.add_argument("store", nargs="?", type=Path, help="the private folder (not needed by guard)")
    ap.add_argument("--book", type=Path, default=Path(__file__).resolve().parent.parent,
                    help="the root of the book (default: the checkout this script is in)")
    ap.add_argument("--prune", action="store_true",
                    help="with extract: drop stored solutions that no longer have a marker in the book")
    ap.add_argument("--init", action="store_true", help="with extract: STORE is a new, empty store")
    a = ap.parse_args()
    book = a.book.resolve()
    if not (book / "source" / "main.ptx").exists() or not (book / PUBLIC_PUBLICATION).exists():
        sys.exit(f"{book} does not look like the book: no source/main.ptx or {PUBLIC_PUBLICATION}")
    if (a.prune or a.init) and a.command != "extract":
        sys.exit("--prune and --init go with extract")
    if a.command == "guard":
        return cmd_guard(book)
    if a.store is None:
        sys.exit(f"{a.command} needs the store: python3 scripts/private_store.py {a.command} STORE")
    store = a.store.resolve()
    if store == book or book in store.parents:
        sys.exit("the store must be outside the book: this repository is public")
    if not ((store / "solutions").is_dir() or (store / "whole").is_dir()) and not (a.init and a.command == "extract"):
        sys.exit(f"{store} is not a store: it has no solutions/ or whole/ folder "
                 "(a typing slip? `extract --init STORE` starts a new one)")
    if a.command == "extract":
        return cmd_extract(book, store, a.prune)
    if a.command == "restore":
        return cmd_restore(book, store)
    return cmd_check(book, store)


if __name__ == "__main__":
    sys.exit(main())
