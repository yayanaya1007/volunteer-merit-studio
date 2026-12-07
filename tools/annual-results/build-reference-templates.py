"""Build private-content-free HWPX templates from user-supplied reference HWPX.

Run locally with the two converted references as arguments. The output keeps
their page, paragraph, table, and picture formatting but replaces example
content and images with tokens. Never commit the reference inputs.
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


def write_zip(path, source, section, manifest, preview):
    placeholder = (HERE / "templates" / "placeholder.png").read_bytes()
    with zipfile.ZipFile(source) as original, zipfile.ZipFile(
        path, "w", compression=zipfile.ZIP_DEFLATED
    ) as output:
        for entry in original.infolist():
            name = entry.filename
            if name.startswith("BinData/") or name in {
                "Contents/section0.xml",
                "Contents/content.hpf",
                "Preview/PrvText.txt",
                "Preview/PrvImage.png",
            }:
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


def report(source, target):
    with zipfile.ZipFile(source) as z:
        section = etree.fromstring(z.read("Contents/section0.xml"))
        manifest = etree.fromstring(z.read("Contents/content.hpf"))
    original = list(section)
    keep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 30, 31, 36, 37, 41, 42, 43, 44, 45]
    for node in original:
        section.remove(node)
    for index in keep:
        section.append(original[index])
    set_text(original[0], "{{YEAR}} {{PROGRAM}} 운영 사업 추진 결과")
    set_text(original[4], "  ○ 사업기간: {{PERIOD}}")
    set_text(original[5], "  ○ 참여봉사단체: {{GROUPS}}")
    set_text(original[6], "  ○ 사업비: {{BUDGET}}")
    set_text(original[8], "    - {{GOAL}}")
    set_text(original[14], "  ◯ {{YEAR}}년 {{PROGRAM}} 사업 진행 현황(총괄)")
    set_text(original[17], "  ○ 전년대비 실적({{PRIOR_YEAR}}년)")
    set_text(original[19], "   * 전년대비 증가율 계산: 현재-과거/과거×100")
    set_text(original[21], "  ○ {{ACHIEVEMENT}}")
    set_text(original[31], "  ○ {{CHALLENGE}}")
    set_text(original[37], "  ○ {{FUTURE}}")
    set_text(original[44], "□ {{PHOTO_TITLE}}")

    table_para = original[15]
    clear_outer_paragraph(table_para)
    table = found(table_para, "tbl")[0]
    rows = found(table, "tr")
    total = rows[2]
    for col, value in {
        0: "계", 1: "", 3: "{{TOTAL_COUNT}}", 4: "{{TOTAL_VOL}}",
        5: "{{TOTAL_TARGET}}", 6: "{{TOTAL_SPENT}}", 7: "",
    }.items():
        set_text(cell_by_col(total, col), value)
    master = copy.deepcopy(rows[3])
    for addr in found(master, "cellAddr"):
        addr.set("rowAddr", "3")
    for span in found(master, "cellSpan"):
        span.set("rowSpan", "1")
    for size in found(master, "cellSz"):
        size.set("height", "3551")
    for cache in found(master, "linesegarray"):
        cache.getparent().remove(cache)
    for col, value in {
        0: "{{ROW_NO}}", 1: "{{ROW_GROUP}}", 2: "{{ROW_NAME}}", 3: "{{ROW_COUNT}}",
        4: "{{ROW_VOL}}", 5: "{{ROW_TARGET}}",
        6: "{{ROW_SPENT}}", 7: "{{ROW_NOTE}}",
    }.items():
        set_text(cell_by_col(master, col), value)
    for row in rows[3:]:
        row.getparent().remove(row)
    table.append(master)
    table.set("rowCnt", "4")
    found(table, "sz")[0].set("height", "10227")

    prior_para = original[18]
    clear_outer_paragraph(prior_para)
    prior_rows = found(found(prior_para, "tbl")[0], "tr")
    tokens = [
        ["PRIOR_YEAR", "PRIOR_GROUPS", "PRIOR_COUNT", "PRIOR_VOL", "PRIOR_TARGET", "PRIOR_SPENT"],
        ["YEAR", "CURRENT_GROUPS", "CURRENT_COUNT", "CURRENT_VOL", "CURRENT_TARGET", "CURRENT_SPENT"],
    ]
    for row, names in zip(prior_rows[1:], tokens):
        for col, key in enumerate(names):
            set_text(cell_by_col(row, col), "{{" + key + "}}")

    photo_para = original[45]
    clear_outer_paragraph(photo_para)
    photo_table = found(photo_para, "tbl")[0]
    date_cell = cell_by_col(found(photo_table, "tr")[0], 0)
    paragraphs = found(date_cell, "p")
    set_text(paragraphs[0], "  ▶ 활동일: {{PHOTO_DATES}}")
    set_text(paragraphs[1], "  ▶ 내용: {{PHOTO_DESC}}")
    for picture in found(photo_table, "pic"):
        found(picture, "img")[0].set("binaryItemIDRef", "placeholder")
    for cache in found(section, "linesegarray"):
        cache.getparent().remove(cache)
    strip_manifest_images(manifest, True)
    write_zip(target, source, section, manifest, "{{YEAR}} {{PROGRAM}} 운영 사업 추진 결과")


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


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: build-reference-templates.py REPORT_REFERENCE.hwpx DETAIL_REFERENCE.hwpx")
    target_dir = HERE / "templates"
    report(Path(sys.argv[1]), target_dir / "report-base.hwpx")
    detail(Path(sys.argv[2]), target_dir / "detail-base.hwpx")
