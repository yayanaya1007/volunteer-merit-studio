"""Build private-content-free HWPX templates from user-supplied reference HWPX.

Run locally with the two converted references as arguments. The output keeps
their page, paragraph, table, and picture formatting but replaces example
content and images with tokens. Never commit the reference inputs.

REPORT_REFERENCE and FAMILY_REPORT_REFERENCE are finished reports in the 2025
layout; their paragraph order must match the index maps in report() and
family_report().
"""

from __future__ import annotations

import copy
import sys
import zipfile
from pathlib import Path

from lxml import etree


HERE = Path(__file__).parent
HP = "http://www.hancom.co.kr/hwpml/2011/paragraph"
OPF = "http://www.idpf.org/2007/opf/"


def found(node, name):
    return node.xpath(f'.//*[local-name()="{name}"]')


def text_nodes(node):
    return found(node, "t")


def set_text(node, text):
    nodes = text_nodes(node)
    if not nodes:
        paragraph = found(node, "p")[0] if found(node, "p") else node
        runs = found(paragraph, "run")
        run = runs[0] if runs else etree.SubElement(paragraph, f"{{{HP}}}run", charPrIDRef="0")
        nodes = [etree.SubElement(run, f"{{{HP}}}t")]
    target = next((part for part in nodes if part.text), nodes[0])
    for part in nodes:
        part.text = text if part is target else ""


def clear_outer_paragraph(paragraph):
    for run in paragraph.xpath('./*[local-name()="run"]'):
        for part in run.xpath('./*[local-name()="t"]'):
            part.text = ""
    for cache in paragraph.xpath('./*[local-name()="linesegarray"]'):
        paragraph.remove(cache)


def cell_by_col(row, col):
    for cell in row.xpath('./*[local-name()="tc"]'):
        addr = found(cell, "cellAddr")[0]
        if int(addr.get("colAddr")) == col:
            return cell
    raise ValueError(f"Missing column {col}")


def write_zip(path, source, section, manifest, preview, header=None):
    placeholder = (HERE / "templates" / "placeholder.png").read_bytes()
    for item in found(manifest, "metadata")[0]:
        if etree.QName(item).localname == "title":
            item.text = preview
        elif item.get("name", "").lower() in {
            "creator", "lastsaveby", "createddate", "modifieddate", "date"
        }:
            item.text = ""
    with zipfile.ZipFile(source) as original, zipfile.ZipFile(
        path, "w", compression=zipfile.ZIP_DEFLATED
    ) as output:
        output.writestr("mimetype", original.read("mimetype"), compress_type=zipfile.ZIP_STORED)
        for entry in original.infolist():
            name = entry.filename
            if name == "mimetype" or name.startswith("BinData/") or name in {
                "Contents/section0.xml",
                "Contents/content.hpf",
                "Preview/PrvText.txt",
                "Preview/PrvImage.png",
            }:
                continue
            if name == "Contents/header.xml" and header is not None:
                output.writestr(name, etree.tostring(header, encoding="UTF-8", xml_declaration=True))
                continue
            output.writestr(name, original.read(name))
        output.writestr("Contents/section0.xml", etree.tostring(section, encoding="UTF-8", xml_declaration=True))
        output.writestr("Contents/content.hpf", etree.tostring(manifest, encoding="UTF-8", xml_declaration=True))
        output.writestr("Preview/PrvText.txt", preview.encode("utf-8"))
        output.writestr("Preview/PrvImage.png", placeholder)
        if "placeholder" in etree.tostring(manifest, encoding="unicode"):
            output.writestr("BinData/placeholder.png", placeholder)


def strip_manifest_images(manifest, keep_placeholder):
    for item in found(manifest, "item"):
        if (item.get("href") or "").startswith("BinData/"):
            item.getparent().remove(item)
    if keep_placeholder:
        items = found(manifest, "manifest")[0]
        etree.SubElement(
            items, f"{{{OPF}}}item",
            id="placeholder",
            href="BinData/placeholder.png",
            **{"media-type": "image/png", "isEmbeded": "1"},
        )


def direct(node, name):
    return [part for part in node if isinstance(part.tag, str) and etree.QName(part).localname == name]


def token(paragraph, text):
    """Leave one text run, in the style of the last run that held text."""
    runs = direct(paragraph, "run")
    styled = [run for run in runs if "".join("".join(t.itertext()) for t in direct(run, "t")).strip()]
    style = (styled or runs)[-1].get("charPrIDRef")
    for run in runs:
        for part in direct(run, "t"):
            run.remove(part)
        if not len(run):
            paragraph.remove(run)
    run = etree.SubElement(paragraph, f"{{{HP}}}run", charPrIDRef=style)
    etree.SubElement(run, f"{{{HP}}}t").text = text


def cell_paragraphs(cell):
    return direct(direct(cell, "subList")[0], "p")


def cell_token(cell, *texts, like=None):
    """Write one paragraph per text; `like` lends its paragraphs (styles) to the cell."""
    box = direct(cell, "subList")[0]
    samples = [copy.deepcopy(p) for p in cell_paragraphs(like if like is not None else cell)]
    for paragraph in cell_paragraphs(cell):
        box.remove(paragraph)
    for index, text in enumerate(texts):
        paragraph = copy.deepcopy(samples[min(index, len(samples) - 1)])
        token(paragraph, text)
        box.append(paragraph)


def prior_table(paragraph):
    rows = found(paragraph, "tr")
    for row, names in zip(rows[1:], [
        ["PRIOR_YEAR", "PRIOR_GROUPS", "PRIOR_COUNT", "PRIOR_VOL", "PRIOR_TARGET", "PRIOR_SPENT"],
        ["YEAR", "CURRENT_GROUPS", "CURRENT_COUNT", "CURRENT_VOL", "CURRENT_TARGET", "CURRENT_SPENT"],
    ]):
        for col, key in enumerate(names):
            cell_token(cell_by_col(row, col), "{{" + key + "}}" + ("년" if col == 0 else ""))


def open_report(source):
    with zipfile.ZipFile(source) as z:
        return [etree.fromstring(z.read(f"Contents/{name}")) for name in ("section0.xml", "content.hpf", "header.xml")]


def finish_report(target, source, section, manifest, header, kept, photo_cells, title):
    """Photos are cell backgrounds: keep one sample fill named `placeholder`, drop the rest."""
    for node in list(section):
        section.remove(node)
    section.extend(kept)
    sample = photo_cells[0].get("borderFillIDRef")
    for cell in photo_cells:
        cell.set("borderFillIDRef", sample)
    for fill in found(header, "borderFill"):
        for image in found(fill, "img"):
            if fill.get("id") == sample:
                image.set("binaryItemIDRef", "placeholder")
            else:
                brush = direct(fill, "fillBrush")[0]
                fill.remove(brush)
    # A "□" heading must not be left alone at the foot of a page.
    headings = {node.get("paraPrIDRef") for node in kept
                if not found(node, "tbl") and any((t.text or "").startswith("\U000f03c5") for t in text_nodes(node))}
    bodies = {node.get("paraPrIDRef") for node in kept if any((t.text or "").startswith("{{") for t in text_nodes(node))}
    for style in found(header, "paraPr"):
        if style.get("id") in headings - bodies:
            for setting in found(style, "breakSetting"):
                setting.set("keepWithNext", "1")
    for cache in found(section, "linesegarray"):
        cache.getparent().remove(cache)
    strip_manifest_images(manifest, False)
    write_zip(target, source, section, manifest, title, header)


def report(source, target):
    """source: a finished 전문봉사단 report in the 2025 layout (see the paragraph map below)."""
    section, manifest, header = open_report(source)
    p = list(section)
    for index, value in {
        0: "{{YEAR}} {{PROGRAM}} 운영 사업 추진 결과",
        4: "  ○ 사업기간: {{PERIOD}}", 5: "  ○ 참여봉사단체: {{GROUPS}}", 6: "  ○ 사업비: {{BUDGET}}",
        8: "{{GOAL}}", 14: "  ◯ {{YEAR}}년 {{PROGRAM}} 사업 진행 현황(총괄)",
        16: "  ○ 전년대비 실적({{PRIOR_YEAR}}년)",
        21: "{{ACHIEVEMENT}}", 32: "{{CHALLENGE}}", 38: "{{FUTURE}}",
        43: "󰏅 {{PHOTO_TITLE}}", 49: "󰏅 {{CAMP_TITLE}}", 50: "  ○ {{CAMP_GROUP}}",
    }.items():
        token(p[index], value)

    # Rows: 0-1 header, 2 total, 3 first row, 4 middle row, 5 last row.
    # First row carries the merged budget and note cells; column 1 is the merged group cell.
    table = found(p[15], "tbl")[0]
    rows = direct(table, "tr")
    for col, value in {3: "{{TOTAL_COUNT}}", 4: "{{TOTAL_VOL}}", 5: "{{TOTAL_TARGET}}", 6: "{{TOTAL_SPENT}}"}.items():
        cell_token(cell_by_col(rows[2], col), value)
    first, middle, last = rows[3], rows[5], rows[7]
    group_cell = cell_by_col(first, 1)
    if not any(found(cell, "cellAddr")[0].get("colAddr") == "1" for cell in direct(last, "tc")):
        last.insert(1, copy.deepcopy(group_cell))
        cell_by_col(last, 1).set("borderFillIDRef", cell_by_col(first, 6).get("borderFillIDRef"))
    names = {0: ("{{ROW_NO}}",), 1: ("{{ROW_GROUP}}", "{{ROW_GROUP_2}}"), 2: ("{{ROW_KIND}}", "{{ROW_NOTE}}"),
             3: ("{{ROW_COUNT}}",), 4: ("{{ROW_VOL}}",), 5: ("{{ROW_TARGET}}",)}
    samples = {col: copy.deepcopy(cell_by_col(first, col)) for col in names}
    for row in (first, middle, last):
        for col, values in names.items():
            cell_token(cell_by_col(row, col), *values, like=samples[col])
            found(cell_by_col(row, col), "cellSpan")[0].set("rowSpan", "1")
    cell_token(cell_by_col(first, 6), "{{TOTAL_SPENT}}")
    cell_token(cell_by_col(first, 7), "집행", "{{RATE}}")
    for row in rows[3:]:
        if row not in (first, middle, last):
            table.remove(row)
    prior_table(p[17])

    # Photo table: label, then (spacer, photo pair) x 4, then the bottom row.
    photo = found(p[44], "tbl")[0]
    photo_rows = direct(photo, "tr")
    cell_token(cell_by_col(photo_rows[0], 0), "{{PHOTO_LINES}}")
    cells = [cell_by_col(row, col) for row in photo_rows[2:9:2] for col in (1, 3)]
    kept = [p[i] for i in (*range(0, 9), *range(11, 21), 21, 30, 31, 32, 36, 37, 38, 42, 43, 44, 49, 50)]
    finish_report(target, source, section, manifest, header, kept, cells, "{{YEAR}} {{PROGRAM}} 운영 사업 추진 결과")


def detail(source, target):
    with zipfile.ZipFile(source) as z:
        section = etree.fromstring(z.read("Contents/section0.xml"))
        manifest = etree.fromstring(z.read("Contents/content.hpf"))
    original = list(section)
    for node in original[3:]:
        section.remove(node)
    set_text(original[0], "{{YEAR}}년 {{PROGRAM}} 운영 추진 결과")
    set_text(original[1], "(단체명: {{GROUP_NAME}})")
    table_para = original[2]
    clear_outer_paragraph(table_para)
    table = found(table_para, "tbl")[0]
    rows = found(table, "tr")
    master = copy.deepcopy(rows[4])
    for addr in found(master, "cellAddr"):
        addr.set("rowAddr", "2")
    for cache in found(master, "linesegarray"):
        cache.getparent().remove(cache)
    month = cell_by_col(master, 0)
    found(month, "cellSpan")[0].set("rowSpan", "1")
    found(month, "cellSz")[0].set("height", "2842")
    for col, value in {
        0: "{{DETAIL_MONTH}}", 1: "{{DETAIL_DATE}}", 2: "{{DETAIL_PLACE}}",
        4: "{{DETAIL_PROGRAM}}", 5: "{{DETAIL_VOL}}", 6: "{{DETAIL_TARGET}}",
        7: "{{DETAIL_MATERIAL}}", 8: "{{DETAIL_AMOUNT}}",
    }.items():
        set_text(cell_by_col(master, col), value)
    for row in rows[2:]:
        row.getparent().remove(row)
    table.append(master)
    table.set("rowCnt", "3")
    found(table, "sz")[0].set("height", "7179")
    for cache in found(section, "linesegarray"):
        cache.getparent().remove(cache)
    strip_manifest_images(manifest, False)
    write_zip(target, source, section, manifest, "{{YEAR}} {{PROGRAM}} 운영 추진 결과")


def family_report(source, target):
    """source: a finished 가족봉사단 report in the 2025 layout."""
    section, manifest, header = open_report(source)
    p = list(section)
    for index, value in {
        0: "{{YEAR}} 가족봉사단 운영 사업 추진 결과",
        4: "  ○ 사업기간: {{PERIOD}}", 5: "  ○ 참여단체: {{GROUPS}}", 6: "  ○ 사업비: {{BUDGET}}",
        8: "{{GOAL}}", 14: "  ○ {{YEAR}}년 사업 진행 현황(총괄)", 17: "  ○ 전년대비 실적({{PRIOR_YEAR}}년)",
        28: "{{EVALUATION}}", 49: "{{OVERALL}}", 60: "󰏅 {{PHOTO_TITLE}}",
    }.items():
        token(p[index], value)

    summary = found(p[15], "tr")[2]
    for col, values in {0: ("{{F_PERIOD}}",), 1: ("{{F_GROUP_COUNT}}",), 2: ("{{F_VOL}}",), 3: ("{{F_TARGET}}",),
                        4: ("{{F_COUNT}}",), 5: ("{{F_PROGRAMS}}",), 6: ("{{F_SPENT}}",),
                        7: ("집행", "{{RATE}}")}.items():
        cell_token(cell_by_col(summary, col), *values)
    prior_table(p[18])

    # Rows: 0-1 header, 2 total, then first / middle / last sample rows.
    table = found(p[21], "tbl")[0]
    rows = direct(table, "tr")
    for col, values in {1: ("{{F_TOTAL_VOL}}", "{{F_TOTAL_HOUSEHOLDS}}"), 2: ("{{F_TOTAL_TARGET}}",),
                        3: ("{{F_TOTAL_COUNT}}",), 4: ("{{F_TOTAL_SPENT}}",)}.items():
        cell_token(cell_by_col(rows[2], col), *values)
    names = {0: ("{{G_NAME}}", "{{G_NAME_2}}"), 1: ("{{G_VOL}}", "{{G_HOUSEHOLDS}}"), 2: ("{{G_TARGET}}",),
             3: ("{{G_PROGRAMS}}",), 4: ("{{G_SPENT}}",)}
    samples = {col: copy.deepcopy(cell_by_col(rows[3], col)) for col in names}
    for row in (rows[3], rows[4], rows[-1]):
        for col, values in names.items():
            cell_token(cell_by_col(row, col), *values, like=samples[col])
    for row in rows[5:-1]:
        table.remove(row)

    activity = found(p[25], "tbl")[0]
    rows = direct(activity, "tr")
    sample = copy.deepcopy(cell_by_col(rows[1], 1))
    for row in rows[1:]:
        cell_token(cell_by_col(row, 0), "{{A_NAME}}", "{{A_NAME_2}}")
        cell_token(cell_by_col(row, 1), "{{A_MAIN}}", "{{A_HEAD}}", "{{A_LINE}}", like=sample)

    # Photo table: label + photo row samples (first pair, last pair).
    photo = found(p[61], "tbl")[0]
    rows = direct(photo, "tr")
    keep = [rows[0], rows[1], rows[2], rows[-1]]
    for row in rows:
        if row not in keep:
            photo.remove(row)
    for row in (rows[0], rows[2]):
        cell_token(cell_by_col(row, 0), "{{PHOTO_LINES}}")
    cells = [cell_by_col(row, col) for row in (rows[1], rows[-1]) for col in (1, 3)]
    kept = [p[i] for i in (*range(0, 9), *range(11, 24), *range(25, 29), 32, 48, 49, 52, 59, 60, 61)]
    finish_report(target, source, section, manifest, header, kept, cells, "{{YEAR}} 가족봉사단 운영 사업 추진 결과")


def family_detail(source, target, narrow=False):
    with zipfile.ZipFile(source) as z:
        section = etree.fromstring(z.read("Contents/section0.xml"))
        manifest = etree.fromstring(z.read("Contents/content.hpf"))
    paragraphs = list(section)
    set_text(paragraphs[0], "{{YEAR}}년 가족봉사단 운영 추진 결과")
    set_text(paragraphs[1], "(단체명: {{GROUP}})")
    table = found(paragraphs[2], "tbl")[0]
    rows = found(table, "tr")
    first_activity = next(row for row in rows[2:-1]
                          if any("." in (part.text or "") for part in text_nodes(cell_by_col(row, 1))))
    first_empty = next(row for row in rows[2:-1]
                       if not any((part.text or "").strip() for part in text_nodes(cell_by_col(row, 1))))
    empty_master = copy.deepcopy(first_empty)
    master = copy.deepcopy(first_activity)
    total = rows[-1]
    for row in rows[2:-1]:
        row.getparent().remove(row)
    cols = {"MONTH": 0, "DATE": 1, "PLACE": 2,
            "PROGRAM": 3 if narrow else 4, "VOL": 4 if narrow else 5,
            "TARGET": 5 if narrow else 6, "MATERIAL": 6 if narrow else 7,
            "AMOUNT": 7 if narrow else 8}
    for key, column in cols.items():
        set_text(cell_by_col(master, column), "{{D_" + key + "}}")
    for addr in found(master, "cellAddr"):
        addr.set("rowAddr", "3")
    set_text(cell_by_col(empty_master, 0), "{{D_EMPTY_MONTH}}")
    for addr in found(empty_master, "cellAddr"):
        addr.set("rowAddr", "2")
    table.insert(list(table).index(total), empty_master)
    table.insert(list(table).index(total), master)
    for addr in found(total, "cellAddr"):
        addr.set("rowAddr", "4")
    set_text(cell_by_col(total, 1), "{{D_TOTAL}}원")
    table.set("rowCnt", "5")
    found(table, "sz")[0].set("height", str(sum(int(found(row, "cellSz")[0].get("height")) for row in found(table, "tr"))))
    for cache in found(section, "linesegarray"):
        cache.getparent().remove(cache)
    strip_manifest_images(manifest, False)
    write_zip(target, source, section, manifest, "{{YEAR}}년 {{GROUP}} 운영 추진 결과")


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4, 8):
        raise SystemExit("Usage: build-reference-templates.py REPORT_REFERENCE.hwpx DETAIL_REFERENCE.hwpx [FAMILY_REPORT_REFERENCE.hwpx [WORLD.hwpx DALBODRE.hwpx NONSANI.hwpx TTUGI.hwpx]]")
    target_dir = HERE / "templates"
    report(Path(sys.argv[1]), target_dir / "report-base.hwpx")
    detail(Path(sys.argv[2]), target_dir / "detail-base.hwpx")
    if len(sys.argv) >= 4:
        family_report(Path(sys.argv[3]), target_dir / "family-report-base.hwpx")
    if len(sys.argv) == 8:
        for name, source, narrow in zip(("world", "dalbodre", "nonsani", "ttugi"), sys.argv[4:], (False, False, True, False)):
            family_detail(Path(source), target_dir / f"family-detail-{name}.hwpx", narrow)
