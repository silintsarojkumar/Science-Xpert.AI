import io
from datetime import datetime, timezone
from typing import Any, Dict, List, Sequence

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


NAVY_HEX = colors.HexColor("#0e1b3d")
NAVY_DARK = colors.HexColor("#070e20")
CYAN_ACCENT = colors.HexColor("#06b6d4")
ROW_ALT = colors.HexColor("#eef3fe")


def build_table_pdf(
    title: str,
    subtitle: str,
    headers: Sequence[str],
    rows: Sequence[Sequence[Any]],
    landscape_mode: bool = True,
    extra_sections: List[Dict[str, Any]] | None = None,
) -> bytes:
    buf = io.BytesIO()
    page_size = landscape(A4) if landscape_mode else A4
    doc = SimpleDocTemplate(
        buf,
        pagesize=page_size,
        leftMargin=0.45 * inch,
        rightMargin=0.45 * inch,
        topMargin=0.5 * inch,
        bottomMargin=0.5 * inch,
        title=title,
    )
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "SXTitle",
        parent=styles["Heading1"],
        fontSize=16,
        textColor=NAVY_HEX,
        spaceAfter=4,
    )
    sub_style = ParagraphStyle(
        "SXSub",
        parent=styles["Normal"],
        fontSize=9,
        textColor=colors.HexColor("#334155"),
        spaceAfter=12,
    )
    sec_style = ParagraphStyle(
        "SXSec",
        parent=styles["Heading2"],
        fontSize=11,
        textColor=NAVY_HEX,
        spaceBefore=12,
        spaceAfter=4,
    )
    cell_style = ParagraphStyle("SXCell", parent=styles["Normal"], fontSize=8, leading=10)
    hdr_style = ParagraphStyle("SXHdr", parent=styles["Normal"], fontSize=8, leading=10, textColor=colors.white)

    story = [
        Paragraph(f"Science Xpert.AI — {title}", title_style),
        Paragraph(f"{subtitle} | Generated: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}", sub_style),
    ]

    if headers and rows:
        data = [[Paragraph(f"<b>{str(h)}</b>", hdr_style) for h in headers]]
        for r in rows:
            data.append([Paragraph(str(c if c is not None else "-"), cell_style) for c in r])

        usable_w = page_size[0] - 0.9 * inch
        col_w = usable_w / max(len(headers), 1)
        tbl = Table(data, colWidths=[col_w] * len(headers), repeatRows=1)
        tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), NAVY_HEX),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, ROW_ALT]),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 5),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 5),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.append(tbl)
    elif headers:
        story.append(Paragraph("No records found for this report.", styles["Normal"]))

    if extra_sections:
        for sec in extra_sections:
            story.append(Paragraph(str(sec.get("heading", "")), sec_style))
            if sec.get("text"):
                story.append(Paragraph(str(sec["text"]).replace("\n", "<br/>"), styles["Normal"]))
            if sec.get("rows") and sec.get("headers"):
                sh = sec["headers"]
                sr = sec["rows"]
                sdata = [[Paragraph(f"<b>{str(h)}</b>", hdr_style) for h in sh]]
                for row in sr:
                    sdata.append([Paragraph(str(c if c is not None else "-"), cell_style) for c in row])
                usable_w = page_size[0] - 0.9 * inch
                stbl = Table(sdata, colWidths=[usable_w / max(len(sh), 1)] * len(sh), repeatRows=1)
                stbl.setStyle(
                    TableStyle(
                        [
                            ("BACKGROUND", (0, 0), (-1, 0), NAVY_HEX),
                            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, ROW_ALT]),
                            ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
                            ("VALIGN", (0, 0), (-1, -1), "TOP"),
                            ("PADDING", (0, 0), (-1, -1), 4),
                        ]
                    )
                )
                story.append(stbl)
            story.append(Spacer(1, 6))

    doc.build(story)
    return buf.getvalue()


def build_excel_report(
    sheet_title: str,
    headers: Sequence[str],
    rows: Sequence[Sequence[Any]],
    metadata: List[tuple] | None = None,
) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = sheet_title[:31]

    hdr_fill = PatternFill(start_color="0E1B3D", end_color="0E1B3D", fill_type="solid")
    hdr_font = Font(color="FFFFFF", bold=True)
    title_font = Font(color="0E1B3D", bold=True, size=14)

    ws.append([f"Science Xpert.AI — {sheet_title}"])
    ws["A1"].font = title_font
    ws.append([f"Generated: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}"])
    if metadata:
        ws.append([])
        for k, v in metadata:
            ws.append([str(k), str(v)])
    ws.append([])

    header_row_idx = ws.max_row + 1
    ws.append(list(headers))
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=header_row_idx, column=col_idx)
        cell.fill = hdr_fill
        cell.font = hdr_font
        cell.alignment = Alignment(horizontal="center", vertical="center")

    for r in rows:
        ws.append([c if c is not None else "" for c in r])

    for col in ws.columns:
        max_len = 12
        col_letter = col[0].column_letter
        for cell in col:
            try:
                max_len = max(max_len, min(len(str(cell.value or "")) + 3, 45))
            except Exception:
                pass
        ws.column_dimensions[col_letter].width = max_len

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def build_document_pdf(title: str, subtitle: str, sections: List[Dict[str, str]]) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=0.7 * inch,
        rightMargin=0.7 * inch,
        topMargin=0.7 * inch,
        bottomMargin=0.7 * inch,
        title=title,
    )
    styles = getSampleStyleSheet()
    t_style = ParagraphStyle("DocTitle", parent=styles["Heading1"], fontSize=18, textColor=NAVY_HEX, spaceAfter=6)
    s_style = ParagraphStyle("DocSub", parent=styles["Normal"], fontSize=9, textColor=colors.HexColor("#475569"), spaceAfter=14)
    h_style = ParagraphStyle("DocH2", parent=styles["Heading2"], fontSize=12, textColor=NAVY_HEX, spaceBefore=12, spaceAfter=5)
    b_style = ParagraphStyle("DocBody", parent=styles["Normal"], fontSize=10, leading=14, spaceAfter=6)

    story = [Paragraph(title, t_style), Paragraph(subtitle, s_style)]
    for sec in sections:
        heading = sec.get("heading", "").strip()
        content = sec.get("content", "").strip()
        if heading:
            story.append(Paragraph(heading, h_style))
        if content:
            safe = (
                content.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\n", "<br/>")
            )
            story.append(Paragraph(safe, b_style))
    doc.build(story)
    return buf.getvalue()
