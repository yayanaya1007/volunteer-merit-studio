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


def family_report(source, target):
    with zipfile.ZipFile(source) as z:
        section = etree.fromstring(z.read("Contents/section0.xml"))
        manifest = etree.fromstring(z.read("Contents/content.hpf"))
    original = list(section)
    keep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19,
            20, 21, 22, 23, 24, 26, 27, 28, 29, 51, 52, 67, 68, 80]
    for node in original:
        section.remove(node)
    for index in keep:
        section.append(original[index])
    for index, value in {
        0: "{{YEAR}} 가족봉사단 운영 사업 추진 결과",
        4: "  ○ 사업기간: {{PERIOD}}",
        5: "  ○ 참여단체: {{GROUPS}}",
        6: "  ○ 사업비: {{BUDGET}}",
        8: "    - {{GOAL_1}}", 9: "    - {{GOAL_2}}", 10: "    - {{GOAL_3}}",
        14: "  ○ {{YEAR}}년 사업 진행 현황(총괄)",
        17: "  ○ 전년대비 실적({{PRIOR_YEAR}}년)",
        19: "   * 전년대비 증가율 계산: 현재-과거/과거×100",
        21: "  ○ 가족봉사단 세부 프로그램 운영 현황",
        24: "  ○ 주요 활동 내용",
        29: "  ○ {{F_EVAL}}",
        52: "  ○ {{F_OVERALL}}",
        68: "󰏅 {{PHOTO_GROUP}}",
    }.items():
        set_text(original[index], value)

    summary = found(original[15], "tbl")[0]
    summary_row = found(summary, "tr")[2]
    for col, value in {0: "{{F_PERIOD}}", 1: "{{F_GROUP_COUNT}}", 2: "{{F_VOL}}",
                       3: "{{F_TARGET}}", 4: "{{F_COUNT}}", 5: "{{F_SUMMARY_PROGRAMS}}",
                       6: "{{F_SPENT}}", 7: "{{F_RATE}}"}.items():
        set_text(cell_by_col(summary_row, col), value)

    previous = found(original[18], "tbl")[0]
    for row, names in zip(found(previous, "tr")[1:], [
        ["PRIOR_YEAR", "PRIOR_GROUPS", "PRIOR_COUNT", "PRIOR_VOL", "PRIOR_TARGET", "PRIOR_SPENT"],
        ["YEAR", "CURRENT_GROUPS", "CURRENT_COUNT", "CURRENT_VOL", "CURRENT_TARGET", "CURRENT_SPENT"],
    ]):
        for col, key in enumerate(names):
            set_text(cell_by_col(row, col), "{{" + key + "}}")

    group_table = found(original[22], "tbl")[0]
    group_rows = found(group_table, "tr")
    for col, value in {0: "", 1: "{{F_TOTAL_VOL}}", 2: "{{F_TOTAL_TARGET}}",
                       3: "{{F_TOTAL_COUNT}}", 4: "{{F_TOTAL_SPENT}}", 5: ""}.items():
        set_text(cell_by_col(group_rows[2], col), value)
    group_master = copy.deepcopy(group_rows[3])
    for row in group_rows[3:]:
        row.getparent().remove(row)
    for addr in found(group_master, "cellAddr"):
        addr.set("rowAddr", "3")
    for col, value in {0: "{{F_GROUP_NAME}}", 1: "{{F_GROUP_VOL}}", 2: "{{F_GROUP_TARGET}}",
                       3: "{{F_GROUP_PROGRAMS}}", 4: "{{F_GROUP_SPENT}}", 5: "{{F_GROUP_NOTE}}"}.items():
        set_text(cell_by_col(group_master, col), value)
    group_table.append(group_master)
    group_table.set("rowCnt", "4")
    found(group_table, "sz")[0].set("height", str(sum(int(found(row, "cellSz")[0].get("height")) for row in found(group_table, "tr"))))

    activity_table = found(original[26], "tbl")[0]
    activity_rows = found(activity_table, "tr")
    activity_master = copy.deepcopy(activity_rows[1])
    for row in activity_rows[1:]:
        row.getparent().remove(row)
    for addr in found(activity_master, "cellAddr"):
        addr.set("rowAddr", "1")
    set_text(cell_by_col(activity_master, 0), "{{F_ACTIVITY_GROUP}}")
    set_text(cell_by_col(activity_master, 1), "{{F_ACTIVITY_TEXT}}")
    activity_table.append(activity_master)
    activity_table.set("rowCnt", "2")
    found(activity_table, "sz")[0].set("height", str(sum(int(found(cell_by_col(row, 0), "cellSz")[0].get("height")) for row in found(activity_table, "tr"))))

    photo_table = found(original[80], "tbl")[0]
    photo_rows = found(photo_table, "tr")
    set_text(cell_by_col(photo_rows[0], 0), "  ▶ 내용: {{F_PHOTO_DESC_1}}")
    set_text(cell_by_col(photo_rows[4], 0), "  ▶ 내용: {{F_PHOTO_DESC_2}}")
    for picture in found(photo_table, "pic"):
        found(picture, "img")[0].set("binaryItemIDRef", "placeholder")
    for cache in found(section, "linesegarray"):
        cache.getparent().remove(cache)
    strip_manifest_images(manifest, True)
    write_zip(target, source, section, manifest, "{{YEAR}} 가족봉사단 운영 사업 추진 결과")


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
