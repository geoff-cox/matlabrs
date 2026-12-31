#!/usr/bin/env python3
"""Do the names (xml:id and label) in the built chapters follow the book's pattern?

    python3 scripts/check_ids.py

A division starts with its kind:

    chp-<chapter>   sec-<section>   subsec-<topic>
    <section>-reading-quiz   <section>-sec-exercises   <chapter>-chp-exercises

Everything inside starts with its place (the <section> or <chapter> above),
then its kind, then a name of its own:

    <section>-ckpt-<name>    question in the text        <section>-ex-<name>     example
    <section>-rq             the exercise that holds the reading quiz questions
                             (a second one: <section>-rq-<name>)
    <section>-rq-<number>    reading quiz question       <section>-tab-<name>    table
    <section>-cp-<name>      exercise of the section     <section>-box-<name>    assemblage
    <chapter>-ce-<name>      exercise of the chapter     <section>-viz-<name>    interactive
    <chapter>-takeaways      Key Takeaways               <section>-video-<name>  video
    <section>-<name>         anything else, such as <paragraphs>

The parts of one exercise add a letter: scripts-cp-piggy-bank-a.  An element
with both an xml:id and a label has the same name in both.

Runestone saves a student's answers under these names, and the live site takes
its page names from those of the sections and exercise pages.  So after
students have used the book, do not change a name, and give a new reading quiz
question the next free number, wherever it stands.
"""
import re
import sys
from pathlib import Path

from lxml import etree

XML_ID = "{http://www.w3.org/XML/1998/namespace}id"
KINDS = {"example": "ex", "table": "tab", "assemblage": "box", "interactive": "viz", "video": "video"}
NEEDS_LABEL = {"exercise", "task", "interactive", "video"}
NEEDS_ID = {"chapter", "section", "subsection", "reading-questions", "exercises", "slate"}


def zone(element):
    """Which kind of exercise is this?  It depends on the division around it."""
    for a in element.iterancestors():
        if a.tag == "reading-questions":
            return "rq"
        if a.tag == "exercises":
            return "ce" if a.getparent() is None else "cp"
    return "ckpt"


def pattern(element, chapter, section):
    tag, place = element.tag, section or chapter
    if tag in ("chapter", "section"):
        return ("chp-" + chapter) if tag == "chapter" else ("sec-" + section)
    if tag == "subsection":
        return r"subsec-[a-z0-9-]+"
    if tag == "reading-questions":
        return place + "-reading-quiz"
    if tag == "exercises":
        return place + ("-sec-exercises" if section else "-chp-exercises")
    if tag == "assemblage" and not section:
        return place + "-takeaways"
    if tag in ("exercise", "task", "exercisegroup"):
        kind = zone(element)
        if kind == "rq":
            return place + ("-rq(-[a-z][a-z0-9-]*)?" if element.find("task") is not None else "-rq-[0-9]+")
        return place + f"-{kind}-[a-z0-9-]+"
    if tag == "slate":
        return re.escape(element.getparent().get(XML_ID) or "") + "-slate"
    kind = KINDS.get(tag)
    return place + (f"-{kind}" if kind else "") + r"-[a-z0-9-]+"


def main():
    book, wrong, seen, ids, refs = Path(__file__).resolve().parent.parent, [], {}, set(), []
    files = sorted((book / "source").glob("chp-*/*.ptx")) + sorted((book / "source/bookends").rglob("*.ptx"))
    for path in files:
        root, name = etree.parse(str(path)).getroot(), path.relative_to(book).as_posix()
        chapter = re.match(r"source/chp-([^/]+)/", name)
        section = re.search(r"/(?:sec-|builtin-functions/)([^/]+)\.ptx$", name)
        for e in root.iter(etree.Element):
            xml_id, label, where = e.get(XML_ID), e.get("label"), f"{name}:{e.sourceline}: <{e.tag}>"
            refs += [(r, where) for a in ("ref", "first", "last") if e.tag == "xref" for r in (e.get(a) or "").replace(",", " ").split()]
            if xml_id:
                ids.add(xml_id)
            if e.tag in NEEDS_LABEL and not label:
                wrong.append(f"{where} has no label")
            if e.tag in NEEDS_ID and not xml_id and (chapter or section):
                wrong.append(f"{where} has no xml:id")
            if xml_id and label and xml_id != label:
                wrong.append(f'{where} has two names, "{xml_id}" and "{label}"')
            value = label or xml_id
            if not value:
                continue
            if value in seen:
                wrong.append(f'{where} "{value}" is also the name at {seen[value]}')
            seen[value] = where
            if chapter or section:
                want = pattern(e, chapter and chapter[1], section and section[1])
                if not re.fullmatch(want, value):
                    wrong.append(f'{where} "{value}" does not fit {want}')
    wrong += [f'{where} points to "{r}", which is not there' for r, where in refs if r not in ids]
    print("\n".join(wrong + [f"{len(seen)} names checked, {len(wrong)} problem(s)"]))
    return 1 if wrong else 0


if __name__ == "__main__":
    sys.exit(main())
