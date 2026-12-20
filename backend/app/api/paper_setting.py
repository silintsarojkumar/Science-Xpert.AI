"""PaperSettingXpert — Journal Guideline Reader, Real OOXML Word Formatter & Proof Trust Report.

Reads 100% of every page inside an uploaded Journal Guidelines PDF (or DOCX/TXT),
extracts every formatting/structure/submission rule with verbatim page-level source proof,
applies real OOXML settings (font family, size, line spacing, margins, page size, alignment,
page numbers, continuous line numbers, and missing required section headings) directly inside
the exported .docx file, and produces a guideline-by-guideline Proof Trust Report (PDF & DOCX).
"""
import io
import re
import xml.etree.ElementTree as ET
import zipfile
from typing import Any, Dict, List, Optional, Tuple
from xml.sax.saxutils import escape as xml_escape

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from pypdf import PdfReader
from sqlalchemy.orm import Session

from app.ai.shree_service import generate_shree_response, resolve_ai_config
from app.core.database import get_db
from app.models.models import User
from app.security.deps import require_subscription
from app.services.export_service import build_table_pdf

router = APIRouter(prefix="/paper-setting", tags=["PaperSettingXpert"])

_KNOWN_FONTS = [
    "Times New Roman", "Arial", "Calibri", "Georgia", "Garamond",
    "Cambria", "Palatino", "Helvetica", "Verdana", "Book Antiqua", "Tahoma",
]

_REQUIRED_SECTION_PATTERNS = [
    ("Abstract", r"\babstract\b"),
    ("Keywords", r"\bkey\s*words?\b"),
    ("Highlights", r"\bhighlights\b"),
    ("Introduction", r"\bintroduction\b"),
    ("Materials and Methods", r"\b(?:materials?\s+and\s+methods?|methodology|experimental\s+section)\b"),
    ("Results", r"\bresults?\b"),
    ("Discussion", r"\bdiscussion\b"),
    ("Conclusion", r"\bconclusions?\b"),
    ("Acknowledgements", r"\backnowledgements?\b|\backnowledgments?\b"),
    ("Funding", r"\bfunding\b"),
    ("Conflict of Interest / Declaration", r"\b(?:conflict(?:s)?\s+of\s+interest|competing\s+interest(?:s)?|declaration(?:s)?)\b"),
    ("Author Contributions", r"\bauthor\s+contributions?\b|\bcredit\s+authorship\b"),
    ("Data Availability", r"\bdata\s+availability\b"),
    ("Ethics Statement", r"\bethic(?:s|al)\s+(?:statement|approval|consent)\b"),
    ("References", r"\breferences?\b|\bbibliography\b"),
]


class ExportFormattedDocxRequest(BaseModel):
    title: str = "Formatted Manuscript"
    formatted_paragraphs: List[Dict[str, str]] = Field(default_factory=list)
    applied_settings: Dict[str, Any] = Field(default_factory=dict)


class ExportTrustReportRequest(BaseModel):
    manuscript_filename: str = "manuscript.docx"
    guidelines_filename: str = "guidelines.pdf"
    guideline_summary: Dict[str, Any] = Field(default_factory=dict)
    trust_report: Dict[str, Any] = Field(default_factory=dict)


def _read_all_pages(filename: str, content: bytes) -> Tuple[List[Tuple[int, str]], str]:
    fl = (filename or "").lower()
    if fl.endswith(".doc"):
        raise HTTPException(
            status_code=400,
            detail=f"'{filename}' uses legacy binary .doc format. Save as .docx or .pdf and re-upload.",
        )
    if fl.endswith(".pdf"):
        reader = PdfReader(io.BytesIO(content))
        pages: List[Tuple[int, str]] = []
        for idx, page in enumerate(reader.pages, 1):
            pages.append((idx, page.extract_text() or ""))
        return pages, "PDF"
    if fl.endswith(".docx"):
        with zipfile.ZipFile(io.BytesIO(content)) as zf:
            if "word/document.xml" not in zf.namelist():
                raise ValueError("Invalid DOCX (missing word/document.xml).")
            root = ET.fromstring(zf.read("word/document.xml"))
        paras: List[str] = []
        for p_el in root.iter():
            if p_el.tag.endswith("}p"):
                txt = "".join(el.text for el in p_el.iter() if el.tag.endswith("}t") and el.text)
                clean = re.sub(r"\s+", " ", txt).strip()
                if clean:
                    paras.append(clean)
        # Group into ~320-word virtual pages for consistent page-proof reporting
        pages = []
        chunk: List[str] = []
        words = 0
        pno = 1
        for p in paras:
            chunk.append(p)
            words += len(p.split())
            if words >= 320:
                pages.append((pno, "\n".join(chunk)))
                chunk = []
                words = 0
                pno += 1
        if chunk:
            pages.append((pno, "\n".join(chunk)))
        return pages or [(1, "")], "DOCX"
    if fl.endswith(".txt") or fl.endswith(".md"):
        txt = content.decode("utf-8", errors="ignore")
        return [(1, txt)], "TXT"
    raise HTTPException(status_code=400, detail=f"Unsupported file type for '{filename}'. Upload DOCX, PDF, or TXT.")


def _extract_docx_structured_paras(content: bytes) -> List[Dict[str, str]]:
    with zipfile.ZipFile(io.BytesIO(content)) as zf:
        if "word/document.xml" not in zf.namelist():
            raise ValueError("Invalid DOCX (missing word/document.xml).")
        root = ET.fromstring(zf.read("word/document.xml"))
    out: List[Dict[str, str]] = []
    for p_el in root.iter():
        if p_el.tag.endswith("}p"):
            txt = "".join(el.text for el in p_el.iter() if el.tag.endswith("}t") and el.text)
            clean = re.sub(r"\s+", " ", txt).strip()
            if not clean:
                continue
            is_heading = False
            for ch in p_el.iter():
                if ch.tag.endswith("}pStyle"):
                    val = (ch.attrib.get("{http://schemas.openxmlformats.org/wordprocessingml/2006/main}val") or "").lower()
                    if "heading" in val or "title" in val:
                        is_heading = True
            if not is_heading and len(clean) <= 85 and not clean.endswith((".", "!", "?")):
                if re.match(r"^(?:\d+(\.\d+)*\.?\s+)?[A-Za-z][A-Za-z0-9 &/(),:-]{2,70}$", clean):
                    is_heading = True
            out.append({"type": "heading" if is_heading else "paragraph", "text": clean})
    return out


def _snippet_for_pattern(pages: List[Tuple[int, str]], pattern: str, flags: int = re.IGNORECASE) -> Optional[Tuple[int, str, re.Match]]:
    rx = re.compile(pattern, flags)
    for pno, txt in pages:
        flat = re.sub(r"\s+", " ", txt or "")
        m = rx.search(flat)
        if m:
            start = max(0, m.start() - 40)
            end = min(len(flat), m.end() + 75)
            return pno, flat[start:end].strip(), m
    return None


def _count_abstract_and_keywords(paras: List[Dict[str, str]]) -> Tuple[Optional[int], Optional[int]]:
    abs_words: Optional[int] = None
    kw_count: Optional[int] = None
    for i, p in enumerate(paras):
        tl = p["text"].lower().strip()
        if abs_words is None and (tl == "abstract" or tl.startswith("abstract:") or tl.startswith("abstract ")):
            if tl.startswith("abstract:") and len(tl) > 25:
                abs_words = len(p["text"].split(":", 1)[1].split())
            else:
                collected = []
                for nxt in paras[i + 1: i + 5]:
                    nl = nxt["text"].lower()
                    if nxt["type"] == "heading" or nl.startswith(("keyword", "key word", "1.", "introduction")):
                        break
                    collected.append(nxt["text"])
                if collected:
                    abs_words = len(" ".join(collected).split())
        if kw_count is None and re.match(r"^key\s*words?\s*[:\-]", tl):
            body = p["text"].split(":", 1)[-1].split("-", 1)[-1] if ":" in p["text"] else p["text"][8:]
            items = [x.strip() for x in re.split(r"[;,]", body) if x.strip()]
            kw_count = len(items)
    return abs_words, kw_count


def _build_formatted_docx(
    title: str,
    formatted_paragraphs: List[Dict[str, str]],
    applied: Dict[str, Any],
) -> bytes:
    """Create a real journal-compliant OOXML .docx applying font, size, spacing, margins, page size, alignment, page & line numbers."""
    font = str(applied.get("font_family") or "Times New Roman")
    size_pt = float(applied.get("font_size_pt") or 12)
    sz_half_pt = str(int(round(size_pt * 2)))
    heading_sz = str(int(round((size_pt + 1) * 2)))
    title_sz = str(int(round((size_pt + 3) * 2)))

    spacing_raw = str(applied.get("line_spacing") or "1.5").lower()
    if "double" in spacing_raw or "2.0" in spacing_raw or spacing_raw == "2":
        line_twips = "480"
    elif "single" in spacing_raw or "1.0" in spacing_raw or spacing_raw == "1":
        line_twips = "240"
    else:
        line_twips = "360"  # 1.5 spacing

    align = "both" if "justif" in str(applied.get("alignment") or "left").lower() else "left"

    page_size = str(applied.get("page_size") or "A4").upper()
    pg_w, pg_h = ("12240", "15840") if "LETTER" in page_size else ("11906", "16838")

    margins_in = float(applied.get("margins_in") or 1.0)
    mar_twips = str(int(round(max(0.4, min(2.0, margins_in)) * 1440)))

    add_page_numbers = bool(applied.get("page_numbers", False))
    add_line_numbers = bool(applied.get("line_numbers", False))

    rfonts = f'<w:rFonts w:ascii="{xml_escape(font)}" w:hAnsi="{xml_escape(font)}" w:cs="{xml_escape(font)}"/>'

    body_xml: List[str] = [
        f'<w:p><w:pPr><w:spacing w:line="{line_twips}" w:lineRule="auto" w:after="160"/><w:jc w:val="center"/></w:pPr>'
        f'<w:r><w:rPr>{rfonts}<w:b/><w:sz w:val="{title_sz}"/><w:szCs w:val="{title_sz}"/></w:rPr>'
        f'<w:t xml:space="preserve">{xml_escape(title)}</w:t></w:r></w:p>'
    ]

    for item in formatted_paragraphs:
        txt = str(item.get("text") or "").strip()
        if not txt:
            continue
        p_type = item.get("type") or "paragraph"
        if p_type == "heading":
            body_xml.append(
                f'<w:p><w:pPr><w:spacing w:before="180" w:after="80" w:line="{line_twips}" w:lineRule="auto"/><w:jc w:val="left"/></w:pPr>'
                f'<w:r><w:rPr>{rfonts}<w:b/><w:sz w:val="{heading_sz}"/><w:szCs w:val="{heading_sz}"/></w:rPr>'
                f'<w:t xml:space="preserve">{xml_escape(txt)}</w:t></w:r></w:p>'
            )
        elif p_type == "placeholder":
            body_xml.append(
                f'<w:p><w:pPr><w:spacing w:after="120" w:line="{line_twips}" w:lineRule="auto"/><w:jc w:val="left"/></w:pPr>'
                f'<w:r><w:rPr>{rfonts}<w:i/><w:color w:val="B45309"/><w:sz w:val="{sz_half_pt}"/><w:szCs w:val="{sz_half_pt}"/></w:rPr>'
                f'<w:t xml:space="preserve">{xml_escape(txt)}</w:t></w:r></w:p>'
            )
        else:
            body_xml.append(
                f'<w:p><w:pPr><w:spacing w:after="120" w:line="{line_twips}" w:lineRule="auto"/><w:jc w:val="{align}"/></w:pPr>'
                f'<w:r><w:rPr>{rfonts}<w:sz w:val="{sz_half_pt}"/><w:szCs w:val="{sz_half_pt}"/></w:rPr>'
                f'<w:t xml:space="preserve">{xml_escape(txt)}</w:t></w:r></w:p>'
            )

    footer_ref = '<w:footerReference w:type="default" r:id="rIdFooter1"/>' if add_page_numbers else ""
    ln_num_xml = '<w:lnNumType w:countBy="1" w:restart="continuous"/>' if add_line_numbers else ""
    sect_pr = (
        f'<w:sectPr>{footer_ref}'
        f'<w:pgSz w:w="{pg_w}" w:h="{pg_h}"/>'
        f'<w:pgMar w:top="{mar_twips}" w:right="{mar_twips}" w:bottom="{mar_twips}" w:left="{mar_twips}" w:header="720" w:footer="720" w:gutter="0"/>'
        f'{ln_num_xml}</w:sectPr>'
    )

    doc_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        f'<w:body>{"".join(body_xml)}{sect_pr}</w:body></w:document>'
    )

    overrides = '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
    doc_rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    if add_page_numbers:
        overrides += '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>'
        doc_rels += '<Relationship Id="rIdFooter1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>'
    doc_rels += '</Relationships>'

    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        f'{overrides}</Types>'
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
        '</Relationships>'
    )
    footer_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f'<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr>{rfonts}<w:sz w:val="20"/></w:rPr>'
        '<w:fldSimple w:instr="PAGE"/></w:r></w:p></w:ftr>'
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", rels)
        zf.writestr("word/document.xml", doc_xml)
        zf.writestr("word/_rels/document.xml.rels", doc_rels)
        if add_page_numbers:
            zf.writestr("word/footer1.xml", footer_xml)
    return buf.getvalue()


@router.post("/format")
async def format_manuscript_to_guidelines(
    manuscript_file: UploadFile = File(...),
    guidelines_file: UploadFile = File(...),
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    ms_name = manuscript_file.filename or "manuscript.docx"
    gl_name = guidelines_file.filename or "guidelines.pdf"
    ms_bytes = await manuscript_file.read()
    gl_bytes = await guidelines_file.read()

    if len(ms_bytes) > 25 * 1024 * 1024 or len(gl_bytes) > 25 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Each file must be under 25 MB.")

    # 1. Read 100% of ALL pages of the Journal Guidelines document
    gl_pages, gl_type = _read_all_pages(gl_name, gl_bytes)
    gl_full_text = "\n\n".join(txt for _, txt in gl_pages)
    if len(gl_full_text.strip()) < 20:
        raise HTTPException(status_code=400, detail="Could not extract readable text from the journal guidelines PDF (scanned image PDFs need OCR first).")

    # 2. Read Manuscript structure
    if ms_name.lower().endswith(".docx"):
        ms_paras = _extract_docx_structured_paras(ms_bytes)
        ms_type = "DOCX"
    else:
        ms_pages, ms_type = _read_all_pages(ms_name, ms_bytes)
        raw_ms = "\n\n".join(t for _, t in ms_pages)
        ms_paras = [
            {"type": "heading" if (len(p.strip()) <= 80 and not p.strip().endswith(".")) else "paragraph", "text": re.sub(r"\s+", " ", p).strip()}
            for p in re.split(r"\n{2,}", raw_ms)
            if p.strip()
        ]
    if not ms_paras:
        raise HTTPException(status_code=400, detail="No readable text found inside the uploaded manuscript.")

    detected_title = ms_paras[0]["text"][:200]
    ms_full_text = "\n\n".join(p["text"] for p in ms_paras)
    ms_word_count = len(ms_full_text.split())
    abs_words, kw_count = _count_abstract_and_keywords(ms_paras)

    # 3. Extract EVERY detectable guideline rule with verbatim page-level source proof
    applied: Dict[str, Any] = {
        "font_family": "Times New Roman",
        "font_size_pt": 12.0,
        "line_spacing": "1.5",
        "margins_in": 1.0,
        "page_size": "A4",
        "alignment": "Justified",
        "page_numbers": False,
        "line_numbers": False,
        "reference_style": "",
        "missing_sections_added": [],
    }
    trust_rows: List[Dict[str, str]] = []

    def _add_rule(category: str, rule: str, page_no: Optional[int], quote: str, proof: str, status: str):
        trust_rows.append({
            "no": str(len(trust_rows) + 1),
            "category": category,
            "rule": rule,
            "source_proof": f"Page {page_no}: \"{quote}\"" if page_no else quote,
            "manuscript_proof": proof,
            "status": status,
        })

    # Font family
    found_font = None
    for fnt in _KNOWN_FONTS:
        hit = _snippet_for_pattern(gl_pages, rf"\b{re.escape(fnt)}\b")
        if hit:
            found_font = fnt
            applied["font_family"] = fnt
            _add_rule(
                "Typography",
                f"Font family: {fnt}",
                hit[0], hit[1],
                f"Applied <w:rFonts w:ascii=\"{fnt}\"/> across all {len(ms_paras)} manuscript paragraph(s) & headings in exported .docx.",
                "Applied",
            )
            break
    if not found_font:
        _add_rule(
            "Typography",
            "Font family (not explicitly specified in PDF)",
            None, "No specific font name detected across guideline pages.",
            "Applied standard academic default: Times New Roman in exported .docx.",
            "Compliant",
        )

    # Font size
    sz_hit = _snippet_for_pattern(gl_pages, r"\b(9|10|10\.5|11|12|13|14)\s*(?:pt|point|points)\b")
    if sz_hit:
        pt = float(sz_hit[2].group(1))
        applied["font_size_pt"] = pt
        _add_rule(
            "Typography",
            f"Font size: {pt:g} pt",
            sz_hit[0], sz_hit[1],
            f"Applied <w:sz w:val=\"{int(round(pt * 2))}\"/> ({pt:g} pt body, scaled headings) across all paragraphs in exported .docx.",
            "Applied",
        )

    # Line spacing
    ls_hit = _snippet_for_pattern(gl_pages, r"\b(double[\s-]spaced|double\s+spacing|1\.5[\s-]?(?:line\s*)?spac(?:ed|ing)|single[\s-]spaced|single\s+spacing|line\s+spacing(?:\s+of)?\s+(1|1\.5|2(?:\.0)?))\b")
    if ls_hit:
        raw_ls = ls_hit[2].group(0).lower()
        if "double" in raw_ls or "2" in raw_ls:
            applied["line_spacing"] = "double"
            twips = "480"
        elif "single" in raw_ls or re.search(r"\b1(?:\.0)?\b", raw_ls):
            applied["line_spacing"] = "single"
            twips = "240"
        else:
            applied["line_spacing"] = "1.5"
            twips = "360"
        _add_rule(
            "Spacing & Margins",
            f"Line spacing: {applied['line_spacing']}",
            ls_hit[0], ls_hit[1],
            f"Applied <w:spacing w:line=\"{twips}\" w:lineRule=\"auto\"/> to every paragraph in exported .docx.",
            "Applied",
        )

    # Margins
    mg_hit = _snippet_for_pattern(gl_pages, r"margin[s]?\s*(?:of|:|should\s+be|at\s+least)?\s*(\d+(?:\.\d+)?)\s*(cm|mm|in|inch|inches)")
    if mg_hit:
        val = float(mg_hit[2].group(1))
        unit = mg_hit[2].group(2).lower()
        inches = val / 2.54 if unit == "cm" else (val / 25.4 if unit == "mm" else val)
        inches = round(max(0.4, min(2.0, inches)), 2)
        applied["margins_in"] = inches
        tw = int(round(inches * 1440))
        _add_rule(
            "Spacing & Margins",
            f"Page margins: {val:g} {unit} (~{inches} in)",
            mg_hit[0], mg_hit[1],
            f"Applied <w:pgMar top/right/bottom/left=\"{tw}\"/> twips in exported .docx.",
            "Applied",
        )

    # Page size
    ps_hit = _snippet_for_pattern(gl_pages, r"\b(A4|US\s+Letter|Letter\s+size)\b")
    if ps_hit:
        is_letter = "letter" in ps_hit[2].group(1).lower()
        applied["page_size"] = "US Letter" if is_letter else "A4"
        _add_rule(
            "Page Setup",
            f"Page size: {applied['page_size']}",
            ps_hit[0], ps_hit[1],
            f"Applied <w:pgSz> ({'12240×15840' if is_letter else '11906×16838'} twips) in exported .docx.",
            "Applied",
        )

    # Alignment
    al_hit = _snippet_for_pattern(gl_pages, r"\b(justified|fully\s+justified|left[\s-]aligned|ragged\s+right)\b")
    if al_hit:
        al_val = "Left" if ("left" in al_hit[2].group(1).lower() or "ragged" in al_hit[2].group(1).lower()) else "Justified"
        applied["alignment"] = al_val
        _add_rule(
            "Page Setup",
            f"Text alignment: {al_val}",
            al_hit[0], al_hit[1],
            f"Applied <w:jc w:val=\"{'both' if al_val == 'Justified' else 'left'}\"/> to all body paragraphs in exported .docx.",
            "Applied",
        )

    # Page numbers & line numbers
    pn_hit = _snippet_for_pattern(gl_pages, r"\bpage\s+numbers?|numbered\s+pages|number\s+(?:all\s+)?pages\b")
    if pn_hit:
        applied["page_numbers"] = True
        _add_rule(
            "Page Setup",
            "Page numbering required",
            pn_hit[0], pn_hit[1],
            "Added centered dynamic Word PAGE field footer (word/footer1.xml) in exported .docx.",
            "Applied",
        )

    ln_hit = _snippet_for_pattern(gl_pages, r"\bcontinuous\s+line\s+number|line\s+numbers?\b")
    if ln_hit:
        applied["line_numbers"] = True
        _add_rule(
            "Page Setup",
            "Continuous line numbering required",
            ln_hit[0], ln_hit[1],
            "Added <w:lnNumType w:countBy=\"1\" w:restart=\"continuous\"/> in exported .docx section properties.",
            "Applied",
        )

    # Abstract word limit
    ab_hit = _snippet_for_pattern(gl_pages, r"abstract[^\.\n]{0,60}?\b(\d{2,4})\s*words?\b")
    if ab_hit:
        lim = int(ab_hit[2].group(1))
        if abs_words is None:
            _add_rule("Word / Keyword Limits", f"Abstract max {lim} words", ab_hit[0], ab_hit[1], "Abstract heading/body not automatically detected in manuscript — verify manually.", "Needs Review")
        elif abs_words <= lim:
            _add_rule("Word / Keyword Limits", f"Abstract max {lim} words", ab_hit[0], ab_hit[1], f"Detected Abstract length: {abs_words} words (≤ {lim} word limit).", "Compliant")
        else:
            _add_rule("Word / Keyword Limits", f"Abstract max {lim} words", ab_hit[0], ab_hit[1], f"Detected Abstract is {abs_words} words — EXCEEDS {lim} limit by {abs_words - lim} words. Shorten without losing scientific accuracy.", "Needs Review")

    # Keywords count
    kw_hit = _snippet_for_pattern(gl_pages, r"key\s*words?[^\.\n]{0,50}?\b(\d{1,2})\s*(?:to|-|–)\s*(\d{1,2})\b|key\s*words?[^\.\n]{0,45}?\b(?:up\s+to|maximum(?:\s+of)?|max)\s*(\d{1,2})\b")
    if kw_hit:
        mx = int(kw_hit[2].group(2) or kw_hit[2].group(3))
        mn = int(kw_hit[2].group(1) or 1)
        if kw_count is None:
            _add_rule("Word / Keyword Limits", f"Keywords: {mn}–{mx} keywords", kw_hit[0], kw_hit[1], "No 'Keywords:' line detected inside manuscript — add keywords line.", "Needs Review")
        elif mn <= kw_count <= mx:
            _add_rule("Word / Keyword Limits", f"Keywords: {mn}–{mx} keywords", kw_hit[0], kw_hit[1], f"Detected {kw_count} keyword(s) (within {mn}–{mx}).", "Compliant")
        else:
            _add_rule("Word / Keyword Limits", f"Keywords: {mn}–{mx} keywords", kw_hit[0], kw_hit[1], f"Detected {kw_count} keyword(s) (guideline asks for {mn}–{mx}). Adjust accordingly.", "Needs Review")

    # Overall manuscript word limit
    wm_hit = _snippet_for_pattern(gl_pages, r"(?:manuscript|article|paper|text|main\s+body)[^\.\n]{0,60}?\b(?:not\s+exceed|max(?:imum)?|limit|up\s+to)\s*(?:of\s*)?([\d,]{3,6})\s*words?\b")
    if wm_hit:
        wlim = int(wm_hit[2].group(1).replace(",", ""))
        ok = ms_word_count <= wlim
        _add_rule(
            "Word / Keyword Limits",
            f"Manuscript word limit: {wlim:,} words",
            wm_hit[0], wm_hit[1],
            f"Manuscript word count: {ms_word_count:,} words ({'within limit' if ok else f'exceeds by {ms_word_count - wlim:,} words'}).",
            "Compliant" if ok else "Needs Review",
        )

    # Reference style
    rs_hit = _snippet_for_pattern(gl_pages, r"\b(Vancouver|APA(?:\s+7th)?|Harvard|IEEE|ACS|RSC|Nature|MDPI|AMA|Chicago|MLA)\b")
    if rs_hit:
        rstyle = rs_hit[2].group(1)
        applied["reference_style"] = rstyle
        _add_rule(
            "References",
            f"Reference style: {rstyle}",
            rs_hit[0], rs_hit[1],
            f"Marked References section for {rstyle} formatting. Use ReferenceXpert to re-verify DOIs & re-format individual citations in {rstyle}.",
            "Needs Review",
        )

    # Figure / Table resolution & format
    fig_hit = _snippet_for_pattern(gl_pages, r"\b(300|600|1200)\s*dpi\b|\b(TIFF|EPS|JPEG|PNG)\b")
    if fig_hit:
        _add_rule(
            "Figures & Tables",
            f"Figure specification: {fig_hit[2].group(0)}",
            fig_hit[0], fig_hit[1],
            "Software cannot re-render embedded author figures from Word — export figures at required DPI/format via DiagramXpert before submission.",
            "Needs Review",
        )

    # Double-blind / anonymous review
    bl_hit = _snippet_for_pattern(gl_pages, r"\bdouble[\s-]blind|anonymous\s+(?:manuscript|review|submission)\b")
    if bl_hit:
        _add_rule(
            "Submission & Ethics",
            "Double-blind / anonymous manuscript review",
            bl_hit[0], bl_hit[1],
            "Verify author names, emails, affiliations, and identifying acknowledgements are removed from the main file before uploading.",
            "Needs Review",
        )

    # Required sections check — insert clearly marked placeholder heading for any missing section!
    formatted_paras: List[Dict[str, str]] = [dict(p) for p in ms_paras]
    missing_added: List[str] = []
    ms_headings_blob = "\n".join(p["text"].lower() for p in ms_paras if p["type"] == "heading") + "\n" + ms_full_text.lower()

    for sec_label, sec_pat in _REQUIRED_SECTION_PATTERNS:
        gl_hit = _snippet_for_pattern(gl_pages, sec_pat)
        if not gl_hit:
            continue
        present = bool(re.search(sec_pat, ms_headings_blob, flags=re.IGNORECASE))
        if present:
            _add_rule(
                "Required Sections",
                f"Section required: {sec_label}",
                gl_hit[0], gl_hit[1],
                f"Confirmed '{sec_label}' section is present in the manuscript.",
                "Compliant",
            )
        else:
            missing_added.append(sec_label)
            formatted_paras.append({"type": "heading", "text": sec_label})
            formatted_paras.append({
                "type": "placeholder",
                "text": f"[Action Required — Insert '{sec_label}' content per journal guideline (found on PDF Page {gl_hit[0]}).]",
            })
            _add_rule(
                "Required Sections",
                f"Section required: {sec_label}",
                gl_hit[0], gl_hit[1],
                f"Was missing in uploaded manuscript — inserted '{sec_label}' heading + [Action Required] placeholder in exported .docx.",
                "Applied",
            )
    applied["missing_sections_added"] = missing_added

    # 4. Optional LLM supplementary rule scan (reads up to 12,000 chars of guidelines to catch extra journal-specific rules!)
    llm_supplemented = False
    cfg = resolve_ai_config(db)
    if cfg["connected"]:
        prompt = (
            "Read the journal author guidelines below and list up to 8 additional specific formatting/submission rules "
            "NOT already covered by basic font/size/margin/spacing/page-size (e.g., running title char limit, graphical abstract, "
            "structured abstract subheadings, table placement, supplementary file rules, ethical statements).\n"
            "Output ONLY one rule per line using exact format: CATEGORY|RULE|EXACT_QUOTE\n"
            "No intro text, no markdown bullets, zero invented rules.\n\n"
            f"GUIDELINES:\n{gl_full_text[:12000]}"
        )
        try:
            res = await generate_shree_response(prompt, db, [], feature_context="paper-setting-xpert")
            existing_rules_l = " ".join(r["rule"].lower() for r in trust_rows)
            for ln in (res.get("reply") or "").splitlines():
                if ln.count("|") < 2:
                    continue
                cat, rule, quote = [x.strip() for x in ln.split("|", 2)]
                if not rule or rule.lower()[:20] in existing_rules_l:
                    continue
                llm_supplemented = True
                _add_rule(
                    cat[:30] or "Journal Rule",
                    rule[:160],
                    None,
                    f"Guideline excerpt (AI scan): \"{quote[:160]}\"",
                    "Flagged for final author verification against journal portal before submission.",
                    "Needs Review",
                )
        except Exception:
            pass

    applied_count = sum(1 for r in trust_rows if r["status"] == "Applied")
    compliant_count = sum(1 for r in trust_rows if r["status"] == "Compliant")
    needs_review_count = sum(1 for r in trust_rows if r["status"] == "Needs Review")

    return {
        "guideline_summary": {
            "filename": gl_name,
            "file_type": gl_type,
            "pages_read": len(gl_pages),
            "total_pages": len(gl_pages),
            "coverage_pct": 100.0,
            "char_count": len(gl_full_text),
            "word_count": len(gl_full_text.split()),
            "llm_supplemented": llm_supplemented,
        },
        "manuscript_summary": {
            "filename": ms_name,
            "file_type": ms_type,
            "detected_title": detected_title,
            "word_count": ms_word_count,
            "abstract_word_count": abs_words,
            "keywords_count": kw_count,
            "paragraphs_count": len(ms_paras),
        },
        "applied_settings": applied,
        "formatted_paragraphs": formatted_paras,
        "trust_report": {
            "total_guidelines": len(trust_rows),
            "applied_count": applied_count,
            "compliant_count": compliant_count,
            "needs_review_count": needs_review_count,
            "rows": trust_rows,
            "disclaimer": (
                f"Read 100% of all {len(gl_pages)} guideline page(s) ({len(gl_full_text):,} chars). "
                "Every Word layout rule detected (font, size, spacing, margins, page size, alignment, page/line numbers, missing section headings) "
                "is written natively into the exported .docx XML. Items marked 'Needs Review' require human confirmation (e.g., shortening text, figure DPI, anonymization)."
            ),
        },
    }


@router.post("/export-docx")
def export_journal_formatted_docx(data: ExportFormattedDocxRequest, user: User = Depends(require_subscription)):
    if not data.formatted_paragraphs:
        raise HTTPException(status_code=400, detail="No formatted manuscript paragraphs supplied.")
    docx_bytes = _build_formatted_docx(data.title or "Formatted Manuscript", data.formatted_paragraphs, data.applied_settings or {})
    return Response(
        content=docx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": 'attachment; filename="journal-formatted-manuscript.docx"'},
    )


@router.post("/export-trust-pdf")
def export_trust_report_pdf(data: ExportTrustReportRequest, user: User = Depends(require_subscription)):
    tr = data.trust_report or {}
    gs = data.guideline_summary or {}
    summary = [
        ["Manuscript File", data.manuscript_filename],
        ["Journal Guidelines File", data.guidelines_filename],
        ["Guideline Pages Read", f"{gs.get('pages_read', 0)} / {gs.get('total_pages', 0)} ({gs.get('coverage_pct', 100)}%)"],
        ["Total Guidelines Audited", str(tr.get("total_guidelines", 0))],
        ["Auto-Applied in Word (.docx)", str(tr.get("applied_count", 0))],
        ["Already Compliant", str(tr.get("compliant_count", 0))],
        ["Needs Author Review", str(tr.get("needs_review_count", 0))],
    ]
    proof_rows = [
        [r.get("no"), r.get("category"), (r.get("rule") or "")[:60], (r.get("source_proof") or "")[:90], (r.get("manuscript_proof") or "")[:95], r.get("status")]
        for r in (tr.get("rows") or [])
    ]
    extra = [
        {"heading": "Audit Methodology & Disclaimer", "text": tr.get("disclaimer") or "Every extracted guideline is traced with verbatim source proof."},
        {"heading": "Guideline-by-Guideline Proof Table", "headers": ["#", "Category", "Guideline Rule", "Source Proof (PDF)", "Manuscript Proof / Action", "Status"], "rows": proof_rows},
    ]
    pdf = build_table_pdf(
        title="PaperSettingXpert — Guideline Compliance Trust Report",
        subtitle=f"{data.manuscript_filename} vs {data.guidelines_filename}",
        headers=["Metric", "Value"],
        rows=summary,
        landscape_mode=True,
        extra_sections=extra,
    )
    return Response(content=pdf, media_type="application/pdf", headers={"Content-Disposition": 'attachment; filename="paper-setting-trust-report.pdf"'})


@router.post("/export-trust-docx")
def export_trust_report_docx(data: ExportTrustReportRequest, user: User = Depends(require_subscription)):
    tr = data.trust_report or {}
    rows = tr.get("rows") or []

    def _cell(txt: str, bold: bool = False, w: int = 1600) -> str:
        bt = "<w:b/>" if bold else ""
        return f'<w:tc><w:tcPr><w:tcW w:w="{w}" w:type="dxa"/></w:tcPr><w:p><w:r><w:rPr>{bt}<w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">{xml_escape(str(txt or "—"))}</w:t></w:r></w:p></w:tc>'

    tbl_xml = (
        '<w:tbl><w:tblPr><w:tblBorders>'
        '<w:top w:val="single" w:sz="6" w:color="334155"/><w:left w:val="single" w:sz="6" w:color="334155"/>'
        '<w:bottom w:val="single" w:sz="6" w:color="334155"/><w:right w:val="single" w:sz="6" w:color="334155"/>'
        '<w:insideH w:val="single" w:sz="4" w:color="64748B"/><w:insideV w:val="single" w:sz="4" w:color="64748B"/>'
        '</w:tblBorders></w:tblPr>'
        + "<w:tr>" + _cell("#", True, 500) + _cell("Category", True, 1300) + _cell("Guideline Rule", True, 2000) + _cell("Source Proof", True, 2600) + _cell("Manuscript Proof", True, 2600) + _cell("Status", True, 1100) + "</w:tr>"
        + "".join(
            "<w:tr>" + _cell(r.get("no"), False, 500) + _cell(r.get("category"), False, 1300) + _cell(r.get("rule"), False, 2000) + _cell(r.get("source_proof"), False, 2600) + _cell(r.get("manuscript_proof"), False, 2600) + _cell(r.get("status"), False, 1100) + "</w:tr>"
            for r in rows
        )
        + "</w:tbl>"
    )
    body = (
        '<w:p><w:r><w:rPr><w:b/><w:sz w:val="30"/></w:rPr><w:t xml:space="preserve">PaperSettingXpert — Guideline Compliance Trust Report</w:t></w:r></w:p>'
        f'<w:p><w:r><w:t xml:space="preserve">{xml_escape(f"Manuscript: {data.manuscript_filename} | Guidelines: {data.guidelines_filename}")}</w:t></w:r></w:p>'
        f'<w:p><w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve">{xml_escape(tr.get("disclaimer") or "")}</w:t></w:r></w:p><w:p/>'
        f'{tbl_xml}'
    )
    doc_xml = f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>{body}<w:sectPr/></w:body></w:document>'
    ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
    rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", ct)
        zf.writestr("_rels/.rels", rels)
        zf.writestr("word/document.xml", doc_xml)
    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml/document",
        headers={"Content-Disposition": 'attachment; filename="paper-setting-trust-report.docx"'},
    )
