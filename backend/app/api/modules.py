import asyncio
import io
import re
import secrets
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field
from pypdf import PdfReader
from sqlalchemy.orm import Session

import xml.etree.ElementTree as ET
import zipfile
from xml.sax.saxutils import escape as xml_escape

from app.ai.shree_service import generate_shree_response, resolve_ai_config
from app.api.review_writing import (
    SUPPORTED_STYLES,
    _build_minimal_docx,
    _extract_text_from_docx_bytes,
    _fallback_keywords,
    _guess_title_from_pdf_text,
    _resolve_academic_search_keys,
    _search_crossref,
    _search_europepmc,
    _search_google_scholar_serpapi,
    _search_openalex,
    _search_pubmed,
    _search_sciencedirect,
    _search_scopus,
    _search_wos,
    _strip_html,
)
from app.config.settings import settings
from app.core.database import ensure_upload_dir, get_db
from app.models.models import ReferenceItem, ResearchDocument, User
from app.scientific.text_tools import (
    analyze_writing_and_similarity,
    answer_question_from_paper,
    extract_pdf_paper_structure,
    format_citation,
)
from app.security.auth import as_utc, utcnow
from app.security.deps import get_current_user, require_subscription
from app.services.export_service import build_document_pdf, build_table_pdf

router = APIRouter(prefix="/modules", tags=["Writing, Diagram, Reference, Plag, Reading & Setting"])


class DocumentSaveRequest(BaseModel):
    module_name: str = Field(..., max_length=80)
    title: str = Field(..., min_length=2, max_length=300)
    doc_type: str = Field("workspace", max_length=40)
    content_json: Dict[str, Any]


class DocumentPdfExportRequest(BaseModel):
    title: str
    subtitle: str = "Science Xpert.AI Export"
    sections: List[Dict[str, str]]


class ReferenceCreateRequest(BaseModel):
    title: str = Field(..., min_length=2, max_length=500)
    authors: List[str] = Field(default_factory=list)
    year: Optional[int] = None
    journal: Optional[str] = None
    volume: Optional[str] = None
    issue: Optional[str] = None
    pages: Optional[str] = None
    doi: Optional[str] = None
    url: Optional[str] = None
    publisher: Optional[str] = None
    collection_name: str = "General"
    verification_status: str = "manual"


class CitationFormatRequest(BaseModel):
    style: str = "APA"
    reference_ids: Optional[List[int]] = None


class DoiLookupRequest(BaseModel):
    doi: str


class ReferenceExportRequest(BaseModel):
    title: str = "ReferenceXpert Export"
    style: str = "APA 7th Edition"
    format: str = "docx"  # docx | pdf
    items: List[Dict[str, Any]] = Field(default_factory=list)


_STYLE_TO_INTERNAL = {
    "APA": "APA",
    "APA 7th Edition": "APA",
    "Vancouver": "VANCOUVER",
    "VANCOUVER": "VANCOUVER",
    "Harvard": "HARVARD",
    "HARVARD": "HARVARD",
    "IEEE": "IEEE",
    "ACS": "IEEE",
    "RSC": "VANCOUVER",
    "Nature": "VANCOUVER",
    "MDPI": "VANCOUVER",
    "Custom Style": "APA",
}


def _format_ref_entry(item: Dict[str, Any], style: str, idx: int) -> str:
    internal = _STYLE_TO_INTERNAL.get(style, "APA")
    cit = format_citation(item, internal)
    if style in {"Vancouver", "IEEE", "Nature", "MDPI", "ACS", "RSC"}:
        return f"[{idx}] {cit}"
    return cit


def _parse_bibliography_lines(text: str) -> List[str]:
    """Extract raw reference lines from a References/Bibliography section if present."""
    m = re.search(r"\n\s*(?:\d+\.?\s*)?(?:references|bibliography|literature\s+cited)\s*\n", text or "", flags=re.IGNORECASE)
    if not m:
        return []
    tail = (text or "")[m.end(): m.end() + 25000]
    raw_lines = [re.sub(r"\s+", " ", ln).strip() for ln in tail.splitlines()]
    entries: List[str] = []
    cur = ""
    for ln in raw_lines:
        if not ln:
            if len(cur) >= 35:
                entries.append(cur[:450])
            cur = ""
            continue
        if re.match(r"^(?:\[\d+\]|\d+[\.\)])\s+", ln):
            if len(cur) >= 35:
                entries.append(cur[:450])
            cur = ln
        else:
            cur = (cur + " " + ln).strip() if cur else ln
        if len(entries) >= 40:
            break
    if len(cur) >= 35 and len(entries) < 40:
        entries.append(cur[:450])
    return entries


async def _fetch_crossref_full(client: httpx.AsyncClient, doi: str, sem: asyncio.Semaphore) -> Optional[dict]:
    async with sem:
        try:
            r = await client.get(
                f"https://api.crossref.org/works/{doi}",
                headers={"User-Agent": "ScienceXpertAI/1.0 (mailto:anmolthakur85011@gmail.com)"},
            )
            if r.status_code != 200:
                return None
            msg = r.json().get("message") or {}
            if not msg:
                return None
            authors = [f"{a.get('family', '')}, {a.get('given', '')}".strip(", ") for a in msg.get("author", [])[:12]]
            year = None
            for dk in ("published-print", "published-online", "issued", "created"):
                parts = (msg.get(dk) or {}).get("date-parts", [[]])
                if parts and parts[0]:
                    year = parts[0][0]
                    break
            return {
                "title": _strip_html((msg.get("title") or ["Untitled"])[0]),
                "authors": authors,
                "year": year,
                "journal": (msg.get("container-title") or [""])[0],
                "volume": msg.get("volume") or "",
                "issue": msg.get("issue") or "",
                "pages": msg.get("page") or "",
                "doi": doi,
                "publisher": msg.get("publisher") or "",
                "url": f"https://doi.org/{doi}",
                "verification_status": "verified_crossref",
                "source_type": "DOI from file (Crossref)",
            }
        except Exception:
            return None


@router.post("/references/analyze-file")
async def analyze_reference_file(
    file: UploadFile = File(...),
    style: str = Form("APA 7th Edition"),
    collect_related: bool = Form(True),
    user: User = Depends(require_subscription),
):
    fname = file.filename or "document"
    fl = fname.lower()
    if fl.endswith(".doc"):
        raise HTTPException(
            status_code=400,
            detail="Legacy binary .doc format cannot be parsed directly. Save as .docx or .pdf and upload again.",
        )
    content = await file.read()
    if len(content) > 20 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File exceeds 20 MB limit.")

    try:
        if fl.endswith(".pdf"):
            reader = PdfReader(io.BytesIO(content))
            text = "\n".join((p.extract_text() or "") for p in reader.pages[:60])
            meta_title = str((reader.metadata or {}).get("/Title") or "").strip()
            detected_title = (
                meta_title
                if (meta_title and len(meta_title) >= 8 and "untitled" not in meta_title.lower())
                else _guess_title_from_pdf_text(text, fname)
            )
            file_type = "PDF"
            unit_count = len(reader.pages)
        elif fl.endswith(".docx"):
            text = _extract_text_from_docx_bytes(content)
            detected_title = _guess_title_from_pdf_text(text, fname)
            file_type = "DOCX"
            unit_count = max(1, round(len(text.split()) / 320))
        elif fl.endswith(".txt") or fl.endswith(".md"):
            text = content.decode("utf-8", errors="ignore")
            detected_title = _guess_title_from_pdf_text(text, fname)
            file_type = "TXT"
            unit_count = max(1, round(len(text.split()) / 320))
        else:
            raise HTTPException(status_code=400, detail="Upload a PDF, DOCX, or TXT file.")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not read file: {type(exc).__name__}")

    if style not in SUPPORTED_STYLES and style not in _STYLE_TO_INTERNAL:
        style = "APA 7th Edition"

    dois_found = list(dict.fromkeys(m.group(0).rstrip(".,;)") for m in re.finditer(r"10\.\d{4,9}/[-._;()/:A-Za-z0-9]+", text)))
    in_text_numeric = re.findall(r"\[\d+(?:[,\s–-]+\d+)*\]", text)
    in_text_author = re.findall(r"\([A-Z][a-z]+(?:\s+et\s+al\.?)?,\s*(?:19|20)\d{2}\)", text)
    raw_bib_lines = _parse_bibliography_lines(text)

    extracted_refs: List[dict] = []
    related_papers: List[dict] = []
    sem = asyncio.Semaphore(5)

    async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
        # 1. Enrich up to 20 extracted DOIs via live Crossref lookup
        if dois_found:
            results = await asyncio.gather(*[_fetch_crossref_full(client, d, sem) for d in dois_found[:20]])
            for doi, meta in zip(dois_found[:20], results):
                if meta:
                    extracted_refs.append(meta)
                else:
                    extracted_refs.append({
                        "title": f"Unverified DOI reference ({doi})",
                        "authors": [],
                        "year": None,
                        "journal": "",
                        "volume": "",
                        "issue": "",
                        "pages": "",
                        "doi": doi,
                        "publisher": "",
                        "url": f"https://doi.org/{doi}",
                        "verification_status": "unverified",
                        "source_type": "DOI from file (lookup failed)",
                    })

        # 2. Include raw bibliography entries that don't already contain a captured DOI
        seen_dois_l = {d.lower() for d in dois_found[:20]}
        for ln in raw_bib_lines:
            if any(d in ln.lower() for d in seen_dois_l):
                continue
            m_yr = re.search(r"\b(19|20)\d{2}\b", ln)
            clean_ln = re.sub(r"^(?:\[\d+\]|\d+[\.\)])\s*", "", ln).strip()
            extracted_refs.append({
                "title": clean_ln[:180],
                "authors": [],
                "year": int(m_yr.group(0)) if m_yr else None,
                "journal": "",
                "volume": "",
                "issue": "",
                "pages": "",
                "doi": "",
                "publisher": "",
                "url": "",
                "verification_status": "unverified",
                "source_type": "Parsed from References section",
            })

        # 3. Collect related papers online based on uploaded file's detected title/keywords
        if collect_related and detected_title:
            search_q = _fallback_keywords(detected_title) or detected_title[:120]
            oa, p_cr, p_epmc = await asyncio.gather(
                _search_openalex(client, search_q, 5),
                _search_crossref(client, search_q, 5),
                _search_europepmc(client, search_q, 5),
            )
            seen_keys = set(seen_dois_l)
            for batch in (oa[0], p_epmc[0], p_cr[0]):
                for p in batch:
                    d_norm = (p.get("doi") or "").strip().lower()
                    t_norm = re.sub(r"\W+", "", (p.get("title") or "").lower())[:70]
                    k = d_norm or t_norm
                    if not k or k in seen_keys:
                        continue
                    seen_keys.add(k)
                    related_papers.append({
                        "title": p.get("title") or "Untitled",
                        "authors": p.get("authors") or [],
                        "year": p.get("year"),
                        "journal": p.get("journal") or "",
                        "volume": "",
                        "issue": "",
                        "pages": "",
                        "doi": p.get("doi") or "",
                        "publisher": p.get("publisher") or "",
                        "url": p.get("url") or "",
                        "verification_status": "verified_crossref" if p.get("source") == "Crossref" else "live_index",
                        "source_type": p.get("source") or "Live Index",
                    })

    # Attach formatted citation strings in chosen style
    for i, item in enumerate(extracted_refs, 1):
        item["formatted_citation"] = _format_ref_entry(item, style, i)
    for i, item in enumerate(related_papers, 1):
        item["formatted_citation"] = _format_ref_entry(item, style, i)

    return {
        "filename": fname,
        "file_type": file_type,
        "unit_count": unit_count,
        "detected_title": detected_title,
        "style": style,
        "word_count": len(text.split()),
        "doi_count": len(dois_found),
        "verified_count": sum(1 for r in extracted_refs if r["verification_status"] == "verified_crossref"),
        "in_text_numeric_citations": len(in_text_numeric),
        "in_text_author_year_citations": len(in_text_author),
        "extracted_references": extracted_refs,
        "related_papers": related_papers[:15],
        "disclaimer": "DOIs matched via Crossref are verified against metadata API. Entries parsed only from document text are flagged as unverified until confirmed.",
    }


@router.post("/references/export")
def export_reference_table(data: ReferenceExportRequest, user: User = Depends(require_subscription)):
    if not data.items:
        raise HTTPException(status_code=400, detail="No references provided to export.")
    style = data.style if data.style in _STYLE_TO_INTERNAL else "APA 7th Edition"
    fmt = (data.format or "docx").lower().strip()

    formatted_lines = []
    table_rows = []
    for i, item in enumerate(data.items, 1):
        cit = item.get("formatted_citation") or _format_ref_entry(item, style, i)
        formatted_lines.append(cit)
        authors_str = ", ".join((item.get("authors") or [])[:4]) if isinstance(item.get("authors"), list) else str(item.get("authors") or "")
        status_raw = item.get("verification_status") or "manual"
        status_lbl = (
            "Crossref Verified"
            if status_raw == "verified_crossref"
            else ("Live Index" if status_raw == "live_index" else ("Unverified" if status_raw == "unverified" else "Manual"))
        )
        table_rows.append([
            str(i),
            str(item.get("title") or "")[:90],
            authors_str[:50] or "—",
            str(item.get("year") or "—"),
            str(item.get("journal") or "—")[:45],
            str(item.get("doi") or "—")[:40],
            status_lbl,
        ])

    if fmt == "pdf":
        # Build clean PDF with summary table + formatted bibliography
        pdf = build_table_pdf(
            title=data.title or "ReferenceXpert Table",
            subtitle=f"Style: {style} | Total references: {len(data.items)}",
            headers=["#", "Paper Title", "Authors", "Year", "Journal", "DOI", "Status"],
            rows=table_rows,
        )
        return Response(
            content=pdf,
            media_type="application/pdf",
            headers={"Content-Disposition": 'attachment; filename="referencexpert-table.pdf"'},
        )

    # Real OOXML Word (.docx) export containing summary rows + formatted bibliography
    lines: List[str] = [
        f"Citation Style: {style} | Total References: {len(data.items)}",
        "",
        "## Reference Table Summary",
    ]
    for r in table_rows:
        lines.append(f"{r[0]}. {r[1]} | Authors: {r[2]} | Year: {r[3]} | Journal: {r[4]} | DOI: {r[5]} | Status: {r[6]}")
    lines.append("")
    lines.append(f"## Formatted Bibliography ({style})")
    lines.extend(formatted_lines)

    docx_bytes = _build_minimal_docx(data.title or "ReferenceXpert Export", lines)
    return Response(
        content=docx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": 'attachment; filename="referencexpert-export.docx"'},
    )


class CitedManuscriptExportRequest(BaseModel):
    title: str = "Cited Manuscript"
    style: str = "Vancouver"
    cited_manuscript: str = ""
    cited_table: List[Dict[str, Any]] = Field(default_factory=list)


_NUMERIC_STYLES = {"Vancouver", "IEEE", "Nature", "MDPI", "ACS", "RSC"}

_CITE_STOPWORDS = {
    "that", "this", "with", "from", "have", "were", "been", "which", "their", "these",
    "those", "into", "also", "such", "more", "most", "using", "used", "about", "between",
    "based", "study", "studies", "results", "showed", "however", "within", "through",
    "different", "various", "important", "potential", "analysis", "method", "methods",
    "present", "review", "article", "paper", "could", "would", "should", "there", "where",
    "while", "after", "before", "under", "during", "among", "other", "than", "both",
    "high", "well", "many", "some", "very", "only", "first", "second", "third", "data",
    "effect", "effects", "properties", "system", "systems", "approach", "approaches",
}


def _extract_docx_paragraphs(content: bytes) -> List[str]:
    with zipfile.ZipFile(io.BytesIO(content)) as zf:
        if "word/document.xml" not in zf.namelist():
            raise ValueError("Invalid DOCX archive (missing word/document.xml).")
        root = ET.fromstring(zf.read("word/document.xml"))
    paras: List[str] = []
    for p_el in root.iter():
        if p_el.tag.endswith("}p"):
            txt = "".join(el.text for el in p_el.iter() if el.tag.endswith("}t") and el.text)
            clean = re.sub(r"\s+", " ", txt).strip()
            if clean:
                paras.append(clean)
    return paras


def _extract_pdf_paragraphs(content: bytes) -> tuple[List[str], int, str]:
    reader = PdfReader(io.BytesIO(content))
    raw_pages = [(p.extract_text() or "") for p in reader.pages[:60]]
    full_text = "\n\n".join(raw_pages)
    meta_title = str((reader.metadata or {}).get("/Title") or "").strip()
    detected_title = (
        meta_title
        if (meta_title and len(meta_title) >= 8 and "untitled" not in meta_title.lower())
        else _guess_title_from_pdf_text(full_text, "Manuscript.pdf")
    )
    paras: List[str] = []
    for chunk in re.split(r"\n{2,}", full_text):
        # Merge single line breaks inside paragraphs while keeping short headings separate
        lines = [ln.strip() for ln in chunk.splitlines() if ln.strip()]
        if not lines:
            continue
        buf = ""
        for ln in lines:
            if not buf:
                buf = ln
            elif len(ln) < 60 and (re.match(r"^\d+(\.\d+)*\s+[A-Z]", ln) or ln.lower() in {"abstract", "introduction", "methods", "methodology", "results", "discussion", "conclusion", "references"}):
                if buf:
                    paras.append(re.sub(r"\s+", " ", buf).strip())
                paras.append(ln)
                buf = ""
            else:
                buf += " " + ln
                if len(buf) >= 550 and buf.endswith("."):
                    paras.append(re.sub(r"\s+", " ", buf).strip())
                    buf = ""
        if buf:
            paras.append(re.sub(r"\s+", " ", buf).strip())
    return paras, len(reader.pages), detected_title


def _author_year_label(paper: Dict[str, Any]) -> str:
    authors = paper.get("authors") or []
    yr = str(paper.get("year") or "n.d.")
    if not authors:
        first = (paper.get("journal") or paper.get("source") or "Source").split()[0]
        return f"{first}, {yr}"

    def _surname(a: str) -> str:
        if "," in a:
            return a.split(",", 1)[0].strip()
        parts = a.strip().split()
        return parts[-1] if parts else a.strip()

    s1 = _surname(authors[0])
    if len(authors) == 1:
        return f"{s1}, {yr}"
    if len(authors) == 2:
        return f"{s1} & {_surname(authors[1])}, {yr}"
    return f"{s1} et al., {yr}"


def _insert_citation_into_paragraph(para: str, marker: str) -> str:
    p = para.strip()
    if p.endswith((".", "!", "?")):
        return f"{p[:-1]} {marker}{p[-1]}"
    return f"{p} {marker}"


def _build_docx_with_table(title: str, manuscript_text: str, style: str, cited_table: List[Dict[str, Any]]) -> bytes:
    """Create a real OOXML .docx with the cited manuscript AND a bordered Word table of cited references."""
    body_xml: List[str] = [
        f'<w:p><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t xml:space="preserve">{xml_escape(title)}</w:t></w:r></w:p>',
        f'<w:p><w:r><w:rPr><w:i/><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">{xml_escape(f"Citation Style: {style} | Cited References: {len(cited_table)} | Generated by Science Xpert.AI ReferenceXpert")}</w:t></w:r></w:p>',
        '<w:p/>',
    ]

    for line in (manuscript_text or "").splitlines():
        s = line.strip()
        if not s:
            body_xml.append("<w:p/>")
        elif s.startswith("## "):
            body_xml.append(
                f'<w:p><w:r><w:rPr><w:b/><w:sz w:val="26"/></w:rPr><w:t xml:space="preserve">{xml_escape(s[3:].strip())}</w:t></w:r></w:p>'
            )
        elif s.startswith("# "):
            body_xml.append(
                f'<w:p><w:r><w:rPr><w:b/><w:sz w:val="30"/></w:rPr><w:t xml:space="preserve">{xml_escape(s[2:].strip())}</w:t></w:r></w:p>'
            )
        else:
            body_xml.append(f'<w:p><w:r><w:t xml:space="preserve">{xml_escape(s)}</w:t></w:r></w:p>')

    if cited_table:
        body_xml.append("<w:p/>")
        body_xml.append(
            '<w:p><w:r><w:rPr><w:b/><w:sz w:val="26"/></w:rPr>'
            '<w:t xml:space="preserve">Table: Cited References Details</w:t></w:r></w:p>'
        )

        def _cell(text: str, bold: bool = False, width_dxa: int = 1600) -> str:
            b_tag = "<w:b/>" if bold else ""
            return (
                f'<w:tc><w:tcPr><w:tcW w:w="{width_dxa}" w:type="dxa"/></w:tcPr>'
                f'<w:p><w:r><w:rPr>{b_tag}<w:sz w:val="18"/></w:rPr>'
                f'<w:t xml:space="preserve">{xml_escape(str(text or "—"))}</w:t></w:r></w:p></w:tc>'
            )

        tbl_borders = (
            "<w:tblBorders>"
            '<w:top w:val="single" w:sz="6" w:space="0" w:color="334155"/>'
            '<w:left w:val="single" w:sz="6" w:space="0" w:color="334155"/>'
            '<w:bottom w:val="single" w:sz="6" w:space="0" w:color="334155"/>'
            '<w:right w:val="single" w:sz="6" w:space="0" w:color="334155"/>'
            '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="64748B"/>'
            '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="64748B"/>'
            "</w:tblBorders>"
        )
        rows_xml = [
            "<w:tr>"
            + _cell("#", True, 550)
            + _cell("Paper Title", True, 2900)
            + _cell("DOI", True, 1800)
            + _cell("Journal / Publisher", True, 2000)
            + _cell("Year", True, 750)
            + _cell("Download Link", True, 2200)
            + "</w:tr>"
        ]
        for row in cited_table:
            jp = row.get("journal_publisher") or " / ".join(x for x in (row.get("journal"), row.get("publisher")) if x) or "—"
            rows_xml.append(
                "<w:tr>"
                + _cell(str(row.get("number") or ""), False, 550)
                + _cell(str(row.get("title") or ""), False, 2900)
                + _cell(str(row.get("doi") or "—"), False, 1800)
                + _cell(jp, False, 2000)
                + _cell(str(row.get("year") or "—"), False, 750)
                + _cell(str(row.get("download_link") or "—"), False, 2200)
                + "</w:tr>"
            )
        body_xml.append(f'<w:tbl><w:tblPr>{tbl_borders}</w:tblPr>{"".join(rows_xml)}</w:tbl>')

    doc_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f'<w:body>{"".join(body_xml)}<w:sectPr/></w:body></w:document>'
    )
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        '</Types>'
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
        '</Relationships>'
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", rels)
        zf.writestr("word/document.xml", doc_xml)
    return buf.getvalue()


@router.post("/references/auto-cite-manuscript")
async def auto_cite_manuscript(
    file: UploadFile = File(...),
    style: str = Form("Vancouver"),
    max_papers: int = Form(20),
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    fname = file.filename or "manuscript"
    fl = fname.lower()
    if fl.endswith(".doc"):
        raise HTTPException(
            status_code=400,
            detail="Legacy binary .doc format cannot be parsed directly. Save as .docx or .pdf and upload again.",
        )
    content = await file.read()
    if len(content) > 25 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File exceeds 25 MB limit.")

    if style not in SUPPORTED_STYLES and style not in _STYLE_TO_INTERNAL:
        style = "Vancouver"
    max_papers = max(5, min(40, int(max_papers or 20)))

    try:
        if fl.endswith(".docx"):
            paragraphs = _extract_docx_paragraphs(content)
            detected_title = paragraphs[0][:180] if paragraphs else Path(fname).stem
            file_type = "DOCX"
        elif fl.endswith(".pdf"):
            paragraphs, _, detected_title = _extract_pdf_paragraphs(content)
            file_type = "PDF"
        elif fl.endswith(".txt") or fl.endswith(".md"):
            raw = content.decode("utf-8", errors="ignore")
            paragraphs = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n{2,}", raw) if p.strip()]
            detected_title = paragraphs[0][:180] if paragraphs else Path(fname).stem
            file_type = "TXT"
        else:
            raise HTTPException(status_code=400, detail="Upload a Word (.docx), PDF, or TXT manuscript.")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not read manuscript: {type(exc).__name__}")

    if not paragraphs:
        raise HTTPException(status_code=400, detail="No readable text was found inside the uploaded manuscript.")

    # Separate body paragraphs before any existing References/Bibliography section
    body_paragraphs: List[str] = []
    for p in paragraphs:
        if re.match(r"^(?:\d+\.?\s*)?(?:references|bibliography|literature\s+cited)\s*$", p.strip(), flags=re.IGNORECASE):
            break
        body_paragraphs.append(p)
    if not body_paragraphs:
        body_paragraphs = paragraphs

    # Derive targeted search queries from title + recurring manuscript scientific terms
    full_body = " ".join(body_paragraphs)
    q1 = _fallback_keywords(detected_title) or detected_title[:100]
    freq: Dict[str, int] = {}
    for w in re.findall(r"[A-Za-z][A-Za-z0-9-]{4,}", full_body):
        wl = w.lower()
        if wl not in _CITE_STOPWORDS:
            freq[wl] = freq.get(wl, 0) + 1
    top_body_terms = [w for w, _ in sorted(freq.items(), key=lambda kv: kv[1], reverse=True)[:5]]
    q2 = " ".join(top_body_terms)
    queries = [q for q in dict.fromkeys([q1.strip(), q2.strip()]) if len(q) >= 4][:2] or [detected_title[:80]]

    # Fetch REAL valid papers from live scholarly indexes (+ licensed connectors if configured in Admin)
    keys = _resolve_academic_search_keys(db)
    per_q = max(5, min(10, (max_papers + 3) // 2))
    collected: List[Dict[str, Any]] = []
    seen_keys = set()

    async def _bounded_call(coro):
        try:
            return await asyncio.wait_for(coro, timeout=8.0)
        except Exception as exc:
            return [], type(exc).__name__

    async with httpx.AsyncClient(timeout=7.0, follow_redirects=True) as client:
        tasks = []
        for q in queries:
            tasks.extend([
                _bounded_call(_search_openalex(client, q, per_q, keys["openalex_api_key"])),
                _bounded_call(_search_europepmc(client, q, per_q)),
                _bounded_call(_search_pubmed(client, q, per_q)),
                _bounded_call(_search_crossref(client, q, per_q)),
                _bounded_call(_search_scopus(client, q, 5, keys["elsevier_api_key"], keys["elsevier_inst_token"])),
                _bounded_call(_search_sciencedirect(client, q, 5, keys["elsevier_api_key"], keys["elsevier_inst_token"])),
                _bounded_call(_search_wos(client, q, 5, keys["clarivate_api_key"])),
                _bounded_call(_search_google_scholar_serpapi(client, q, 5, keys["serpapi_key"])),
            ])
        all_batches = await asyncio.gather(*tasks)
        for rows, _err in all_batches:
            for p in rows:
                title_txt = (p.get("title") or "").strip()
                doi_txt = (p.get("doi") or "").strip()
                url_txt = (p.get("url") or "").strip() or (f"https://doi.org/{doi_txt}" if doi_txt else "")
                if not title_txt or (not doi_txt and not url_txt):
                    continue
                dedup_key = doi_txt.lower() or re.sub(r"\W+", "", title_txt.lower())[:70]
                if dedup_key in seen_keys:
                    continue
                seen_keys.add(dedup_key)
                collected.append({
                    "title": title_txt,
                    "authors": p.get("authors") or [],
                    "year": p.get("year"),
                    "journal": p.get("journal") or "",
                    "publisher": p.get("publisher") or "",
                    "doi": doi_txt,
                    "download_link": url_txt,
                    "url": url_txt,
                    "source": p.get("source") or "Live Index",
                    "abstract": p.get("abstract") or "",
                    "_tokens": {
                        w for w in re.findall(r"[a-z]{4,}", f"{title_txt} {p.get('abstract') or ''}".lower())
                        if w not in _CITE_STOPWORDS
                    },
                })

    # Prioritize papers with real DOI + journal + year
    collected.sort(key=lambda x: (1 if x["doi"] else 0, 1 if x["journal"] else 0, 1 if x["year"] else 0, len(x["abstract"])), reverse=True)
    pool = collected[:max_papers]

    # Cite real matching papers inside body paragraphs (in order of first appearance)
    cited_order: List[Dict[str, Any]] = []
    cited_num_by_key: Dict[str, int] = {}
    cite_counts: Dict[str, int] = {}
    is_numeric = style in _NUMERIC_STYLES

    cited_paras: List[str] = []
    paragraphs_cited = 0

    for para in body_paragraphs:
        is_heading = len(para) < 95 and not para.endswith(".") and not para.endswith("!")
        if is_heading or len(para) < 80 or not pool:
            cited_paras.append(para)
            continue

        p_toks = {w for w in re.findall(r"[a-z]{4,}", para.lower()) if w not in _CITE_STOPWORDS}
        scored = []
        for cand in pool:
            overlap = len(p_toks.intersection(cand["_tokens"]))
            if overlap >= 2:
                scored.append((overlap, cand))
        scored.sort(key=lambda t: (t[0], 1 if t[1]["doi"] else 0), reverse=True)

        # Fallback: if a long scientific paragraph scored only 1 hit against title/abstract, attach top 1 hit only when pool has valid DOI match
        picked = [c for _, c in scored[:2]]
        if not picked and pool:
            # Skip forcing irrelevant citations — only cite if at least 1 strong word (>6 chars) matches
            strong_matches = []
            for cand in pool:
                hits = [w for w in p_toks.intersection(cand["_tokens"]) if len(w) >= 7]
                if hits:
                    strong_matches.append((len(hits), cand))
            strong_matches.sort(key=lambda t: t[0], reverse=True)
            if strong_matches:
                picked = [strong_matches[0][1]]

        if not picked:
            cited_paras.append(para)
            continue

        markers: List[str] = []
        for cand in picked:
            ck = cand["doi"].lower() or re.sub(r"\W+", "", cand["title"].lower())[:70]
            if ck not in cited_num_by_key:
                num = len(cited_order) + 1
                cited_num_by_key[ck] = num
                cited_order.append(cand)
            else:
                num = cited_num_by_key[ck]
            cite_counts[ck] = cite_counts.get(ck, 0) + 1
            markers.append(str(num) if is_numeric else _author_year_label(cand))

        marker_str = f"[{', '.join(dict.fromkeys(markers))}]" if is_numeric else f"({'; '.join(dict.fromkeys(markers))})"
        cited_paras.append(_insert_citation_into_paragraph(para, marker_str))
        paragraphs_cited += 1

    # Format final bibliography & separate cited references table
    cited_table: List[Dict[str, Any]] = []
    ref_lines: List[str] = []
    for idx, p in enumerate(cited_order, 1):
        ck = p["doi"].lower() or re.sub(r"\W+", "", p["title"].lower())[:70]
        jp = " / ".join(x for x in (p["journal"], p["publisher"]) if x) or p["source"]
        formatted = _format_ref_entry(p, style, idx)
        ref_lines.append(formatted)
        cited_table.append({
            "number": idx,
            "title": p["title"],
            "authors": p["authors"],
            "doi": p["doi"],
            "journal": p["journal"],
            "publisher": p["publisher"],
            "journal_publisher": jp,
            "year": p["year"],
            "download_link": p["download_link"],
            "url": p["download_link"],
            "source": p["source"],
            "verification_status": "verified_crossref" if p["source"] == "Crossref" else "live_index",
            "times_cited_in_text": cite_counts.get(ck, 1),
            "formatted_citation": formatted,
        })

    cited_manuscript = "\n\n".join(cited_paras)
    if ref_lines:
        cited_manuscript += f"\n\n## References ({style})\n\n" + "\n\n".join(ref_lines)

    return {
        "filename": fname,
        "file_type": file_type,
        "detected_title": detected_title,
        "style": style,
        "queries_used": queries,
        "total_collected_valid": len(collected),
        "cited_count": len(cited_table),
        "paragraphs_total": len(body_paragraphs),
        "paragraphs_cited": paragraphs_cited,
        "cited_manuscript": cited_manuscript,
        "cited_references_table": cited_table,
        "disclaimer": (
            "All cited papers were retrieved live from OpenAlex / Crossref / Europe PMC / PubMed (plus any admin-configured connectors). "
            "In-text citations are placed by keyword relevance to titles & abstracts — please verify every scientific claim against the linked full text before submission."
        ),
    }


@router.post("/references/export-cited-docx")
def export_cited_manuscript_docx(data: CitedManuscriptExportRequest, user: User = Depends(require_subscription)):
    if not data.cited_manuscript.strip():
        raise HTTPException(status_code=400, detail="No cited manuscript content to export.")
    docx_bytes = _build_docx_with_table(
        data.title or "Cited Manuscript",
        data.cited_manuscript,
        data.style or "Vancouver",
        data.cited_table or [],
    )
    return Response(
        content=docx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": 'attachment; filename="cited-manuscript-with-references.docx"'},
    )


class PlagCheckRequest(BaseModel):
    text: str
    sources: Optional[List[Dict[str, str]]] = None
    ngram_size: int = Field(5, ge=3, le=10)


class PaperQuestionRequest(BaseModel):
    question: str = Field(..., min_length=3, max_length=1000)


# ===== Shared Document Persistence (Review, Research, Book Chapter, Thesis, Diagram, PaperSetting) =====
@router.get("/documents/{module_name}")
def list_user_documents(module_name: str, user: User = Depends(require_subscription), db: Session = Depends(get_db)):
    rows = (
        db.query(ResearchDocument)
        .filter(ResearchDocument.user_id == user.id, ResearchDocument.module_name == module_name)
        .order_by(ResearchDocument.updated_at.desc())
        .all()
    )
    return [
        {
            "id": d.id,
            "module_name": d.module_name,
            "title": d.title,
            "doc_type": d.doc_type,
            "content_json": d.content_json,
            "original_filename": d.original_filename,
            "file_size": d.file_size,
            "created_at": as_utc(d.created_at).isoformat(),
            "updated_at": as_utc(d.updated_at).isoformat(),
        }
        for d in rows
    ]


@router.post("/documents", status_code=201)
def save_user_document(data: DocumentSaveRequest, user: User = Depends(require_subscription), db: Session = Depends(get_db)):
    doc = ResearchDocument(
        user_id=user.id,
        module_name=data.module_name,
        title=data.title.strip(),
        doc_type=data.doc_type,
        content_json=data.content_json,
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return {"id": doc.id, "title": doc.title, "message": "Document saved to database."}


@router.put("/documents/{doc_id}")
def update_user_document(doc_id: int, data: DocumentSaveRequest, user: User = Depends(require_subscription), db: Session = Depends(get_db)):
    doc = db.query(ResearchDocument).filter(ResearchDocument.id == doc_id, ResearchDocument.user_id == user.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    doc.title = data.title.strip()
    doc.content_json = data.content_json
    db.commit()
    return {"id": doc.id, "message": "Document updated."}


@router.delete("/documents/{doc_id}")
def delete_user_document(doc_id: int, user: User = Depends(require_subscription), db: Session = Depends(get_db)):
    doc = db.query(ResearchDocument).filter(ResearchDocument.id == doc_id, ResearchDocument.user_id == user.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    if doc.file_path:
        try:
            Path(doc.file_path).unlink(missing_ok=True)
        except Exception:
            pass
    db.delete(doc)
    db.commit()
    return {"message": "Document deleted."}


@router.post("/documents/export/pdf")
def export_document_pdf(data: DocumentPdfExportRequest, user: User = Depends(require_subscription)):
    pdf = build_document_pdf(data.title, data.subtitle, data.sections)
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="science-xpert-document.pdf"'},
    )


# ===== ReferenceXpert =====
@router.get("/references")
def list_references(user: User = Depends(require_subscription), db: Session = Depends(get_db)):
    rows = (
        db.query(ReferenceItem)
        .filter(ReferenceItem.user_id == user.id)
        .order_by(ReferenceItem.created_at.desc())
        .all()
    )
    return [
        {
            "id": r.id, "title": r.title, "authors": r.authors_json or [], "year": r.year,
            "journal": r.journal, "volume": r.volume, "issue": r.issue, "pages": r.pages,
            "doi": r.doi, "url": r.url, "publisher": r.publisher,
            "verification_status": r.verification_status, "collection_name": r.collection_name,
        }
        for r in rows
    ]


@router.post("/references", status_code=201)
def add_reference(data: ReferenceCreateRequest, user: User = Depends(require_subscription), db: Session = Depends(get_db)):
    status_val = data.verification_status if data.verification_status in {"verified_crossref", "manual", "unverified"} else "manual"
    r = ReferenceItem(
        user_id=user.id,
        title=data.title.strip(),
        authors_json=data.authors,
        year=data.year,
        journal=data.journal,
        volume=data.volume,
        issue=data.issue,
        pages=data.pages,
        doi=data.doi.strip() if data.doi else None,
        url=data.url,
        publisher=data.publisher,
        collection_name=data.collection_name,
        verification_status=status_val,
    )
    db.add(r)
    db.commit()
    db.refresh(r)
    return {"id": r.id, "message": "Reference saved."}


@router.delete("/references/{ref_id}")
def delete_reference(ref_id: int, user: User = Depends(require_subscription), db: Session = Depends(get_db)):
    r = db.query(ReferenceItem).filter(ReferenceItem.id == ref_id, ReferenceItem.user_id == user.id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Reference not found.")
    db.delete(r)
    db.commit()
    return {"message": "Reference deleted."}


@router.post("/references/lookup-doi")
async def lookup_doi(data: DoiLookupRequest, user: User = Depends(require_subscription)):
    doi = data.doi.strip().replace("https://doi.org/", "").replace("http://dx.doi.org/", "")
    if not doi or "/" not in doi:
        raise HTTPException(status_code=400, detail="Enter a valid DOI (e.g. 10.1016/j.ejpb.2020.01.001).")
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            resp = await client.get(f"https://api.crossref.org/works/{doi}")
            if resp.status_code == 404:
                return {"verified": False, "message": "DOI not found in Crossref. Verification incomplete; verify manually before citing."}
            resp.raise_for_status()
            item = resp.json().get("message", {})
            authors = [f"{a.get('family', '')}, {a.get('given', '')}".strip(", ") for a in item.get("author", [])]
            year = None
            for date_key in ("published-print", "published-online", "issued", "created"):
                parts = item.get(date_key, {}).get("date-parts", [[]])
                if parts and parts[0]:
                    year = parts[0][0]
                    break
            return {
                "verified": True,
                "verification_status": "verified_crossref",
                "metadata": {
                    "title": (item.get("title") or [""])[0],
                    "authors": authors,
                    "year": year,
                    "journal": (item.get("container-title") or [""])[0],
                    "volume": item.get("volume"),
                    "issue": item.get("issue"),
                    "pages": item.get("page"),
                    "doi": doi,
                    "publisher": item.get("publisher"),
                    "url": item.get("URL"),
                },
            }
    except Exception as exc:
        return {
            "verified": False,
            "verification_status": "unverified",
            "message": f"Crossref lookup unavailable ({type(exc).__name__}). Verification incomplete — enter metadata manually and mark as unverified.",
        }


@router.post("/references/format")
def format_bibliography(data: CitationFormatRequest, user: User = Depends(require_subscription), db: Session = Depends(get_db)):
    q = db.query(ReferenceItem).filter(ReferenceItem.user_id == user.id)
    if data.reference_ids:
        q = q.filter(ReferenceItem.id.in_(data.reference_ids))
    rows = q.order_by(ReferenceItem.created_at.asc()).all()
    try:
        formatted = [
            {
                "id": r.id,
                "verification_status": r.verification_status,
                "citation": format_citation(
                    {
                        "authors": r.authors_json, "title": r.title, "year": r.year,
                        "journal": r.journal, "volume": r.volume, "issue": r.issue,
                        "pages": r.pages, "doi": r.doi,
                    },
                    style=data.style,
                ),
            }
            for r in rows
        ]
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"style": data.style.upper(), "count": len(formatted), "citations": formatted}


# ===== AI & Plag Xpert =====
@router.post("/ai-plag/analyze")
def ai_plag_analyze(data: PlagCheckRequest, user: User = Depends(require_subscription)):
    try:
        return analyze_writing_and_similarity(data.text, data.sources, ngram_size=data.ngram_size)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/ai-plag/export-pdf")
def ai_plag_export_pdf(data: PlagCheckRequest, user: User = Depends(require_subscription)):
    try:
        res = analyze_writing_and_similarity(data.text, data.sources, ngram_size=data.ngram_size)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    m = res["metrics"]
    rows = [
        ["Word Count", m["word_count"]],
        ["Unique Words", m["unique_words"]],
        ["Sentence Count", m["sentence_count"]],
        ["Avg Sentence Length", m["avg_sentence_length"]],
        ["Sentence Burstiness (CV)", m["sentence_burstiness_cv"]],
        ["Lexical Diversity (TTR)", m["lexical_diversity_ttr"]],
        ["Stylistic Uniformity Index (Heuristic)", f"{m['style_uniformity_index']}/100"],
        ["Uniformity Assessment", res["ai_writing_pattern_analysis"]["uniformity_band"]],
        ["Max n-gram Similarity", f"{res['similarity_analysis']['max_ngram_overlap_pct']}%" if res["similarity_analysis"]["max_ngram_overlap_pct"] is not None else "No source texts supplied"],
    ]
    extra = [{"heading": "Methodology & Important Disclaimer", "text": res["disclaimer"]}]
    if res["similarity_analysis"]["source_results"]:
        extra.append({
            "heading": "Source Comparison Results",
            "headers": ["Source", "Words", "Shared n-grams", "Overlap %", "Cosine %"],
            "rows": [[s["label"], s["source_word_count"], s["shared_ngrams"], s["ngram_overlap_pct"], s["cosine_similarity_pct"]] for s in res["similarity_analysis"]["source_results"]],
        })
    pdf = build_table_pdf("AI & Plag Xpert Report", "Heuristic Style & Local Similarity Analysis", ["Metric", "Value"], rows, landscape_mode=False, extra_sections=extra)
    return Response(content=pdf, media_type="application/pdf", headers={"Content-Disposition": 'attachment; filename="ai-plag-report.pdf"'})


_AI_CLICHE_PATTERNS = [
    r"\bdelve(?:s|d|ing)?\s+into\b",
    r"\bplays?\s+a\s+(?:crucial|pivotal|vital|key)\s+role\b",
    r"\bit\s+is\s+worth\s+noting\b",
    r"\bin\s+the\s+realm\s+of\b",
    r"\bmultifaceted\b",
    r"\bcomprehensive\s+overview\b",
    r"\btapestry\b",
    r"\bunderscore(?:s|d)?\s+the\s+importance\b",
    r"\bshed(?:s|ding)?\s+light\s+on\b",
    r"\bin\s+conclusion,\s+this\b",
    r"\bnot\s+only\b.{3,55}\bbut\s+also\b",
    r"\bseamlessly\b",
    r"\brobust\s+framework\b",
    r"\bfostering\b",
    r"\bever-evolving\b",
    r"\bgroundbreaking\b",
    r"\btransformative\b",
    r"\bparamount\b",
    r"\bintricate\s+interplay\b",
    r"\bleveraging\b",
    r"\bcutting-edge\b",
    r"\bholistic\s+approach\b",
    r"\bnavigating\s+the\s+complexities\b",
    r"\bserves?\s+as\s+a\s+testament\b",
    r"\bstands?\s+as\s+a\b",
    r"\bremarkable\s+potential\b",
]

_AI_TRANSITION_OPENERS = (
    "furthermore,", "moreover,", "additionally,", "consequently,", "importantly,",
    "notably,", "overall,", "in summary,", "thus,", "therefore,", "collectively,",
)

_PLAG_STOPWORDS = _CITE_STOPWORDS | {
    "such", "when", "then", "also", "have", "from", "that", "this", "with", "were", "been",
    "definition", "historical", "subheadings", "lines", "chapter", "section", "table",
    "figure", "heading", "headings", "overview", "notes", "draft", "outline", "summary",
}


def _split_sentences(para: str) -> List[str]:
    clean = re.sub(r"\s+", " ", (para or "")).strip()
    if not clean:
        return []
    parts = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9\"'(\[])", clean)
    out = [p.strip() for p in parts if len(p.strip()) >= 12]
    return out if out else [clean]


def _word_tokens(text: str) -> List[str]:
    return re.findall(r"[a-z0-9]+", (text or "").lower())


def _ngrams(tokens: List[str], n: int = 4) -> set:
    if len(tokens) < n:
        return set()
    return {tuple(tokens[i:i + n]) for i in range(len(tokens) - n + 1)}


def _cosine_overlap_pct(toks_a: List[str], toks_b: List[str]) -> float:
    fa: Dict[str, int] = {}
    fb: Dict[str, int] = {}
    for w in toks_a:
        if len(w) >= 3 and w not in _PLAG_STOPWORDS:
            fa[w] = fa.get(w, 0) + 1
    for w in toks_b:
        if len(w) >= 3 and w not in _PLAG_STOPWORDS:
            fb[w] = fb.get(w, 0) + 1
    if not fa or not fb:
        return 0.0
    common = set(fa.keys()).intersection(fb.keys())
    if not common:
        return 0.0
    num = sum(fa[k] * fb[k] for k in common)
    den_a = sum(v * v for v in fa.values()) ** 0.5
    den_b = sum(v * v for v in fb.values()) ** 0.5
    return round(100.0 * num / (den_a * den_b), 1) if (den_a and den_b) else 0.0


def _score_band(score: float) -> str:
    if score >= 65:
        return "Elevated"
    if score >= 35:
        return "Moderate"
    return "Low"


def _compute_dual_ai_plag_reports(
    filename: str,
    file_type: str,
    paragraphs: List[str],
    sources_corpus: List[Dict[str, Any]],
    exclude_quotes: bool,
    exclude_bibliography: bool,
) -> Dict[str, Any]:
    # Optionally strip bibliography section from end
    body_paras: List[str] = []
    excluded_bib_paras = 0
    for p in paragraphs:
        if exclude_bibliography and re.match(r"^(?:\d+\.?\s*)?(?:references|bibliography|literature\s+cited)\s*$", p.strip(), flags=re.IGNORECASE):
            excluded_bib_paras = max(1, len(paragraphs) - len(body_paras))
            break
        body_paras.append(p)
    if not body_paras:
        body_paras = paragraphs

    # Precompute source tokens & 4-grams
    prepared_sources = []
    for idx, src in enumerate(sources_corpus, 1):
        stoks = _word_tokens(src.get("text") or "")
        if len(stoks) < 6:
            continue
        prepared_sources.append({
            "source_id": f"S{idx}",
            "label": src.get("label") or src.get("title") or f"Source {idx}",
            "title": src.get("title") or src.get("label") or f"Source {idx}",
            "doi": src.get("doi") or "",
            "url": src.get("url") or "",
            "origin": src.get("origin") or "Comparison source",
            "tokens": stoks,
            "ngrams4": _ngrams(stoks, 4),
        })

    ai_paragraphs = []
    ai_sentences = []
    plag_paragraphs = []
    plag_sentences = []

    line_no = 0
    total_words_checked = 0
    total_ai_weighted = 0.0
    total_ai_phrases = 0
    all_doc_sent_lengths: List[int] = []
    all_doc_tokens: List[str] = []

    # Internal duplicate tracking (normalized sentences >= 8 words)
    seen_sent_first: Dict[str, int] = {}
    internal_dup_count = 0

    # Source match tallies
    src_matched_words: Dict[str, int] = {}
    src_matched_sents: Dict[str, int] = {}
    exact_words = 0
    paraphrase_words = 0
    total_matched_words = 0

    for p_idx, raw_para in enumerate(body_paras, 1):
        cleaned_para = re.sub(r'"[^"]{6,}"', " ", raw_para) if exclude_quotes else raw_para
        cleaned_para = re.sub(r"\s+", " ", cleaned_para).strip()
        if not cleaned_para:
            continue

        sents = _split_sentences(cleaned_para)
        p_sent_lens = [len(_word_tokens(s)) for s in sents]
        p_toks = _word_tokens(cleaned_para)
        p_wc = len(p_toks)
        if p_wc == 0:
            continue

        all_doc_sent_lengths.extend(p_sent_lens)
        all_doc_tokens.extend(p_toks)
        total_words_checked += p_wc

        mean_len = sum(p_sent_lens) / max(1, len(p_sent_lens))
        if len(p_sent_lens) >= 2 and mean_len > 0:
            var = sum((x - mean_len) ** 2 for x in p_sent_lens) / len(p_sent_lens)
            p_cv = round((var ** 0.5) / mean_len, 2)
        else:
            p_cv = 0.45
        p_ttr = round(len(set(p_toks)) / max(1, p_wc), 2)

        p_ai_scores = []
        p_ai_reasons = set()
        p_plag_matched_words = 0
        p_matched_src_ids = set()

        for s in sents:
            line_no += 1
            stoks = _word_tokens(s)
            swc = len(stoks)
            if swc == 0:
                continue

            # ---- AI heuristic per sentence/line ----
            sl = s.lower().strip()
            triggers = []
            score = 10.0  # neutral baseline

            cliche_hits = 0
            for pat in _AI_CLICHE_PATTERNS:
                m = re.search(pat, sl)
                if m:
                    cliche_hits += 1
                    triggers.append(f"AI-typical phrase: '{m.group(0)}'")
            if cliche_hits:
                score += min(48.0, cliche_hits * 26.0)
                total_ai_phrases += cliche_hits

            if sl.startswith(_AI_TRANSITION_OPENERS):
                score += 14.0
                triggers.append("Formulaic transition opener")

            # Rhythm / length uniformity inside paragraph
            if len(p_sent_lens) >= 3 and p_cv < 0.25:
                score += 16.0
                triggers.append(f"Uniform paragraph rhythm (CV={p_cv})")
            elif len(p_sent_lens) >= 3 and p_cv < 0.35:
                score += 8.0

            # Passive formal density
            passive_hits = len(re.findall(r"\b(?:is|are|was|were|been|be)\s+[a-z]+ed\b", sl))
            if passive_hits >= 2:
                score += 10.0
                triggers.append("High passive-voice symmetry")

            # Low lexical diversity inside long sentence
            sttr = len(set(stoks)) / max(1, swc)
            if swc >= 18 and sttr < 0.62:
                score += 10.0
                triggers.append(f"Low lexical variety (TTR={sttr:.2f})")

            # Mid-length polished academic cadence (18-32 words with no numbers/citations)
            if 18 <= swc <= 34 and not re.search(r"\d", s):
                score += 6.0

            s_ai_score = round(min(98.0, max(2.0, score)), 1)
            s_ai_band = _score_band(s_ai_score)
            if not triggers:
                triggers.append("Natural variation / no strong cliché markers")

            p_ai_scores.append(s_ai_score)
            if s_ai_score >= 35:
                p_ai_reasons.update(t for t in triggers if "Natural variation" not in t)

            ai_sentences.append({
                "line_no": line_no,
                "paragraph_no": p_idx,
                "text": s,
                "word_count": swc,
                "score": s_ai_score,
                "band": s_ai_band,
                "triggers": triggers[:4],
            })

            # ---- Plagiarism / Similarity per sentence/line ----
            best_sim = 0.0
            best_type = "Original"
            best_src = None
            shared_phrase = ""

            s_ng4 = _ngrams(stoks, 4)

            # Internal self-duplication check
            norm_s = " ".join(stoks)
            if swc >= 8:
                if norm_s in seen_sent_first:
                    best_sim = 100.0
                    best_type = "Internal duplicate"
                    shared_phrase = f"Repeats line {seen_sent_first[norm_s]}"
                    internal_dup_count += 1
                else:
                    seen_sent_first[norm_s] = line_no

            # Compare against every source in open scholarly corpus + user sources
            if best_type != "Internal duplicate" and swc >= 5:
                for src in prepared_sources:
                    ov4 = (100.0 * len(s_ng4.intersection(src["ngrams4"])) / len(s_ng4)) if s_ng4 else 0.0
                    cos = _cosine_overlap_pct(stoks, src["tokens"])
                    if ov4 >= 28.0:
                        sim_val = round(min(100.0, max(ov4, cos)), 1)
                        if sim_val > best_sim:
                            best_sim = sim_val
                            best_type = "Exact phrase match"
                            best_src = src
                            hit_ng = next(iter(s_ng4.intersection(src["ngrams4"])), None)
                            shared_phrase = " ".join(hit_ng) if hit_ng else ""
                    elif cos >= 45.0:
                        sim_val = round(cos, 1)
                        if sim_val > best_sim:
                            best_sim = sim_val
                            best_type = "Close paraphrase"
                            best_src = src
                            shared_phrase = "High scientific term overlap"

            is_flagged = best_type != "Original"
            if is_flagged:
                total_matched_words += swc
                p_plag_matched_words += swc
                if best_type == "Exact phrase match" or best_type == "Internal duplicate":
                    exact_words += swc
                else:
                    paraphrase_words += swc
                if best_src:
                    sid = best_src["source_id"]
                    p_matched_src_ids.add(sid)
                    src_matched_words[sid] = src_matched_words.get(sid, 0) + swc
                    src_matched_sents[sid] = src_matched_sents.get(sid, 0) + 1

            plag_sentences.append({
                "line_no": line_no,
                "paragraph_no": p_idx,
                "text": s,
                "word_count": swc,
                "similarity_pct": round(best_sim, 1),
                "match_type": best_type,
                "matched_source_id": best_src["source_id"] if best_src else ("DUP" if best_type == "Internal duplicate" else None),
                "matched_source_label": best_src["label"] if best_src else (shared_phrase if best_type == "Internal duplicate" else None),
                "matched_doi": best_src["doi"] if best_src else "",
                "matched_url": best_src["url"] if best_src else "",
                "shared_phrase": shared_phrase,
            })

        p_ai_score = round(sum(p_ai_scores) / max(1, len(p_ai_scores)), 1)
        total_ai_weighted += p_ai_score * p_wc
        ai_paragraphs.append({
            "paragraph_no": p_idx,
            "excerpt": cleaned_para[:220] + ("…" if len(cleaned_para) > 220 else ""),
            "word_count": p_wc,
            "sentence_count": len(sents),
            "score": p_ai_score,
            "band": _score_band(p_ai_score),
            "burstiness_cv": p_cv,
            "ttr": p_ttr,
            "reasons": sorted(p_ai_reasons)[:3] or ["No strong AI-pattern markers"],
        })

        p_sim_pct = round(100.0 * p_plag_matched_words / max(1, p_wc), 1)
        plag_paragraphs.append({
            "paragraph_no": p_idx,
            "excerpt": cleaned_para[:220] + ("…" if len(cleaned_para) > 220 else ""),
            "word_count": p_wc,
            "sentence_count": len(sents),
            "similarity_pct": p_sim_pct,
            "matched_source_ids": sorted(p_matched_src_ids),
            "status": "Matched" if p_sim_pct > 0 else "Clear in checked corpus",
        })

    overall_ai = round(total_ai_weighted / max(1, total_words_checked), 1)
    overall_mean_len = sum(all_doc_sent_lengths) / max(1, len(all_doc_sent_lengths))
    if len(all_doc_sent_lengths) >= 2 and overall_mean_len > 0:
        dvar = sum((x - overall_mean_len) ** 2 for x in all_doc_sent_lengths) / len(all_doc_sent_lengths)
        overall_cv = round((dvar ** 0.5) / overall_mean_len, 2)
    else:
        overall_cv = 0.0
    overall_ttr = round(len(set(all_doc_tokens)) / max(1, len(all_doc_tokens)), 2)

    matched_sources_out = []
    for src in prepared_sources:
        sid = src["source_id"]
        if sid in src_matched_words:
            matched_sources_out.append({
                "source_id": sid,
                "label": src["label"],
                "title": src["title"],
                "doi": src["doi"],
                "url": src["url"],
                "origin": src["origin"],
                "matched_sentences": src_matched_sents[sid],
                "matched_words": src_matched_words[sid],
                "similarity_pct": round(100.0 * src_matched_words[sid] / max(1, total_words_checked), 1),
            })
    matched_sources_out.sort(key=lambda x: x["similarity_pct"], reverse=True)

    overall_sim = round(100.0 * total_matched_words / max(1, total_words_checked), 1)
    exact_pct = round(100.0 * exact_words / max(1, total_words_checked), 1)
    para_pct = round(100.0 * paraphrase_words / max(1, total_words_checked), 1)

    return {
        "filename": filename,
        "file_type": file_type,
        "exclude_quotes": exclude_quotes,
        "exclude_bibliography": exclude_bibliography,
        "excluded_bibliography_paragraphs": excluded_bib_paras,
        "ai_report": {
            "overall_score": overall_ai,
            "band": _score_band(overall_ai),
            "flagged_sentences_count": sum(1 for s in ai_sentences if s["score"] >= 35),
            "elevated_sentences_count": sum(1 for s in ai_sentences if s["score"] >= 65),
            "total_sentences": len(ai_sentences),
            "metrics": {
                "word_count": total_words_checked,
                "sentence_count": len(ai_sentences),
                "paragraph_count": len(ai_paragraphs),
                "avg_sentence_length": round(overall_mean_len, 1),
                "sentence_burstiness_cv": overall_cv,
                "lexical_diversity_ttr": overall_ttr,
                "ai_phrase_hits": total_ai_phrases,
            },
            "paragraphs": ai_paragraphs,
            "sentences": ai_sentences,
            "methodology_note": (
                "Heuristic stylometric pattern report (sentence burstiness, lexical diversity, passive symmetry & cliché phrases). "
                "Probabilistic indicator only — NOT proof of AI authorship and NOT Turnitin's proprietary AI classifier."
            ),
        },
        "plag_report": {
            "overall_similarity_pct": overall_sim,
            "exact_match_pct": exact_pct,
            "paraphrase_pct": para_pct,
            "internal_duplicate_count": internal_dup_count,
            "corpus_sources_checked": len(prepared_sources),
            "matched_sources": matched_sources_out,
            "paragraphs": plag_paragraphs,
            "sentences": plag_sentences,
            "scope_note": (
                f"Checked against {len(prepared_sources)} real source document(s) (live OpenAlex / Crossref / Europe PMC abstracts + any supplied comparison text) "
                "plus internal duplicate detection. Does NOT query Turnitin's private paywalled institutional/student-paper archive."
            ),
        },
    }


@router.post("/ai-plag/analyze-file")
async def ai_plag_analyze_file(
    file: UploadFile = File(...),
    check_open_web: bool = Form(True),
    exclude_quotes: bool = Form(True),
    exclude_bibliography: bool = Form(True),
    comparison_source_label: str = Form("Supplied Comparison Source"),
    comparison_source_text: str = Form(""),
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    fname = file.filename or "manuscript"
    fl = fname.lower()
    if fl.endswith(".doc"):
        raise HTTPException(
            status_code=400,
            detail="Legacy binary .doc format cannot be parsed directly. Save as .docx (Word) or .pdf and upload again.",
        )
    content = await file.read()
    if len(content) > 25 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File exceeds 25 MB limit.")

    try:
        if fl.endswith(".docx"):
            paragraphs = _extract_docx_paragraphs(content)
            detected_title = paragraphs[0][:160] if paragraphs else Path(fname).stem
            file_type = "DOCX"
        elif fl.endswith(".pdf"):
            paragraphs, _, detected_title = _extract_pdf_paragraphs(content)
            file_type = "PDF"
        elif fl.endswith(".txt") or fl.endswith(".md"):
            raw = content.decode("utf-8", errors="ignore")
            paragraphs = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n{2,}", raw) if p.strip()]
            detected_title = paragraphs[0][:160] if paragraphs else Path(fname).stem
            file_type = "TXT"
        else:
            raise HTTPException(status_code=400, detail="Upload a Word (.docx), PDF, or TXT manuscript.")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not read file: {type(exc).__name__}")

    if not paragraphs:
        raise HTTPException(status_code=400, detail="No readable text was found inside the uploaded manuscript.")

    corpus: List[Dict[str, Any]] = []
    if comparison_source_text and comparison_source_text.strip():
        corpus.append({
            "label": comparison_source_label.strip() or "Supplied Source",
            "title": comparison_source_label.strip() or "Supplied Source",
            "doi": "",
            "url": "",
            "origin": "User Supplied",
            "text": comparison_source_text.strip(),
        })

    if check_open_web:
        full_body = " ".join(paragraphs[:12])
        q1 = _fallback_keywords(detected_title) or detected_title[:100]
        freq: Dict[str, int] = {}
        for w in re.findall(r"[A-Za-z][A-Za-z0-9-]{4,}", full_body):
            wl = w.lower()
            if wl not in _PLAG_STOPWORDS:
                freq[wl] = freq.get(wl, 0) + 1
        q2 = " ".join([w for w, _ in sorted(freq.items(), key=lambda kv: kv[1], reverse=True)[:5]])
        queries = [q for q in dict.fromkeys([q1.strip(), q2.strip()]) if len(q) >= 4][:2]
        keys = _resolve_academic_search_keys(db)
        seen = set()
        async def _bounded_plag_call(coro):
            try:
                return await asyncio.wait_for(coro, timeout=8.0)
            except Exception as exc:
                return [], type(exc).__name__

        async with httpx.AsyncClient(timeout=7.0, follow_redirects=True) as client:
            tasks = []
            for q in queries:
                tasks.extend([
                    _bounded_plag_call(_search_openalex(client, q, 6, keys["openalex_api_key"])),
                    _bounded_plag_call(_search_europepmc(client, q, 6)),
                    _bounded_plag_call(_search_crossref(client, q, 6)),
                ])
            all_batches = await asyncio.gather(*tasks)
            for rows, _err in all_batches:
                for p in rows:
                    ab = (p.get("abstract") or "").strip()
                    title_p = (p.get("title") or "").strip()
                    combined_txt = f"{title_p}. {ab}".strip()
                    if len(combined_txt) < 40:
                        continue
                    dk = (p.get("doi") or "").lower() or re.sub(r"\W+", "", title_p.lower())[:60]
                    if dk in seen:
                        continue
                    seen.add(dk)
                    corpus.append({
                        "label": title_p[:65],
                        "title": title_p,
                        "doi": p.get("doi") or "",
                        "url": p.get("url") or (f"https://doi.org/{p['doi']}" if p.get("doi") else ""),
                        "origin": p.get("source") or "Open Scholarly Index",
                        "text": combined_txt,
                    })

    return _compute_dual_ai_plag_reports(
        filename=fname,
        file_type=file_type,
        paragraphs=paragraphs,
        sources_corpus=corpus[:30],
        exclude_quotes=exclude_quotes,
        exclude_bibliography=exclude_bibliography,
    )


class DualReportPdfRequest(BaseModel):
    filename: str = "manuscript.docx"
    report: Dict[str, Any]


@router.post("/ai-plag/export-ai-pdf")
def export_ai_report_pdf(data: DualReportPdfRequest, user: User = Depends(require_subscription)):
    rep = data.report or {}
    m = rep.get("metrics") or {}
    summary_rows = [
        ["Document", data.filename],
        ["Overall AI-Pattern Index (Heuristic)", f"{rep.get('overall_score', 0)}% ({rep.get('band', 'Low')})"],
        ["Flagged Sentences (>=35%)", f"{rep.get('flagged_sentences_count', 0)} / {rep.get('total_sentences', 0)}"],
        ["Elevated Sentences (>=65%)", str(rep.get("elevated_sentences_count", 0))],
        ["Word Count / Paragraphs", f"{m.get('word_count', 0)} words / {m.get('paragraph_count', 0)} paragraphs"],
        ["Avg Sentence Length", str(m.get("avg_sentence_length", 0))],
        ["Sentence Burstiness (CV)", str(m.get("sentence_burstiness_cv", 0))],
        ["Lexical Diversity (TTR)", str(m.get("lexical_diversity_ttr", 0))],
        ["AI-Typical Cliché Phrase Hits", str(m.get("ai_phrase_hits", 0))],
    ]
    para_rows = [
        [f"P{p.get('paragraph_no')}", f"{p.get('score')}%", p.get("band"), str(p.get("burstiness_cv")), str(p.get("ttr")), (p.get("excerpt") or "")[:95]]
        for p in (rep.get("paragraphs") or [])[:50]
    ]
    sent_rows = [
        [f"L{s.get('line_no')}/P{s.get('paragraph_no')}", f"{s.get('score')}%", s.get("band"), (s.get("text") or "")[:105], "; ".join(s.get("triggers") or [])[:70]]
        for s in (rep.get("sentences") or [])[:120]
    ]
    extra = [
        {"heading": "Methodology & Disclaimer", "text": rep.get("methodology_note") or "Heuristic stylometric analysis only — not proof of AI authorship."},
        {"heading": "Paragraph-by-Paragraph AI Pattern Breakdown", "headers": ["Para", "Score", "Band", "CV", "TTR", "Excerpt"], "rows": para_rows},
        {"heading": "Sentence / Line-by-Line AI Audit", "headers": ["Line/Para", "Score", "Band", "Sentence", "Triggers"], "rows": sent_rows},
    ]
    pdf = build_table_pdf(
        title="AI Writing Pattern Report (Separate)",
        subtitle=f"File: {data.filename} | Heuristic Stylometry — Not Proof of Authorship",
        headers=["Metric", "Value"],
        rows=summary_rows,
        landscape_mode=True,
        extra_sections=extra,
    )
    return Response(content=pdf, media_type="application/pdf", headers={"Content-Disposition": 'attachment; filename="ai-content-report.pdf"'})


@router.post("/ai-plag/export-plag-pdf")
def export_plag_report_pdf(data: DualReportPdfRequest, user: User = Depends(require_subscription)):
    rep = data.report or {}
    summary_rows = [
        ["Document", data.filename],
        ["Overall Similarity % (Checked Corpus)", f"{rep.get('overall_similarity_pct', 0)}%"],
        ["Exact Phrase / Internal Duplicate %", f"{rep.get('exact_match_pct', 0)}%"],
        ["Close Paraphrase %", f"{rep.get('paraphrase_pct', 0)}%"],
        ["Internal Duplicate Sentences", str(rep.get("internal_duplicate_count", 0))],
        ["Sources Checked", str(rep.get("corpus_sources_checked", 0))],
        ["Matched Unique Sources", str(len(rep.get("matched_sources") or []))],
    ]
    src_rows = [
        [s.get("source_id"), (s.get("title") or "")[:75], s.get("origin"), s.get("doi") or "—", f"{s.get('similarity_pct')}%", str(s.get("matched_sentences"))]
        for s in (rep.get("matched_sources") or [])[:40]
    ]
    para_rows = [
        [f"P{p.get('paragraph_no')}", f"{p.get('similarity_pct')}%", ", ".join(p.get("matched_source_ids") or []) or "—", p.get("status"), (p.get("excerpt") or "")[:95]]
        for p in (rep.get("paragraphs") or [])[:50]
    ]
    sent_rows = [
        [f"L{s.get('line_no')}/P{s.get('paragraph_no')}", f"{s.get('similarity_pct')}%", s.get("match_type"), s.get("matched_source_id") or "—", (s.get("text") or "")[:95], (s.get("shared_phrase") or "")[:50]]
        for s in (rep.get("sentences") or [])[:120]
    ]
    extra = [
        {"heading": "Scope & Transparency Disclaimer", "text": rep.get("scope_note") or "Checked against open scholarly indexes and supplied sources only."},
    ]
    if src_rows:
        extra.append({"heading": "Matched Sources Summary", "headers": ["ID", "Source Title", "Origin", "DOI", "Match %", "Lines"], "rows": src_rows})
    extra.append({"heading": "Paragraph-by-Paragraph Similarity Breakdown", "headers": ["Para", "Match %", "Sources", "Status", "Excerpt"], "rows": para_rows})
    extra.append({"heading": "Sentence / Line-by-Line Similarity Audit", "headers": ["Line/Para", "Match %", "Type", "Src", "Sentence", "Shared / Note"], "rows": sent_rows})
    pdf = build_table_pdf(
        title="Plagiarism & Similarity Report (Separate)",
        subtitle=f"File: {data.filename} | Open Scholarly Corpus + Supplied Sources + Self-Check",
        headers=["Metric", "Value"],
        rows=summary_rows,
        landscape_mode=True,
        extra_sections=extra,
    )
    return Response(content=pdf, media_type="application/pdf", headers={"Content-Disposition": 'attachment; filename="similarity-plagiarism-report.pdf"'})


# ===== PaperReadingXpert (Split-Screen RAG Studio: PDF + DOCX + TXT) =====
def _chunk_pages_for_rag(pages: List[Dict[str, Any]], max_words: int = 160) -> List[Dict[str, Any]]:
    chunks: List[Dict[str, Any]] = []
    cid = 1
    for pg in pages:
        pno = int(pg.get("page_no") or 1)
        txt = re.sub(r"\s+", " ", str(pg.get("text") or "")).strip()
        if not txt:
            continue
        words = txt.split()
        step = max(80, max_words - 25)
        for i in range(0, len(words), step):
            seg = " ".join(words[i: i + max_words]).strip()
            if len(seg) >= 25:
                chunks.append({"chunk_id": cid, "page_no": pno, "text": seg})
                cid += 1
            if i + max_words >= len(words):
                break
        if len(chunks) >= 400:
            break
    return chunks


def _retrieve_rag_chunks(chunks: List[Dict[str, Any]], question: str, top_k: int = 5) -> List[Dict[str, Any]]:
    import math

    if not chunks:
        return []
    q_toks = [w for w in re.findall(r"[a-z0-9]{3,}", (question or "").lower()) if w not in _CITE_STOPWORDS]
    if not q_toks:
        return [{"score": 1.0, **c} for c in chunks[:top_k]]

    # Simple IDF weighting across document chunks
    df: Dict[str, int] = {}
    chunk_toks_list = []
    for c in chunks:
        toks = set(re.findall(r"[a-z0-9]{3,}", c["text"].lower()))
        chunk_toks_list.append(toks)
        for t in q_toks:
            if t in toks:
                df[t] = df.get(t, 0) + 1

    n_docs = len(chunks)
    scored = []
    for c, toks in zip(chunks, chunk_toks_list):
        s = 0.0
        tl = c["text"].lower()
        for t in q_toks:
            if t in toks:
                idf = math.log(1.0 + (n_docs / (1.0 + df.get(t, 0))))
                s += idf * (1.5 if tl.count(t) >= 2 else 1.0)
        if s > 0:
            scored.append((round(s, 3), c))
    scored.sort(key=lambda x: x[0], reverse=True)
    if not scored:
        return [{"score": 0.0, **c} for c in chunks[:min(3, top_k)]]
    return [{"score": sc, **c} for sc, c in scored[:top_k]]


class PaperChatRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=1500)
    history: List[Dict[str, str]] = Field(default_factory=list)


@router.get("/paper-reading/documents")
def list_rag_documents(user: User = Depends(require_subscription), db: Session = Depends(get_db)):
    rows = (
        db.query(ResearchDocument)
        .filter(ResearchDocument.user_id == user.id, ResearchDocument.module_name == "paper-reading-xpert")
        .order_by(ResearchDocument.updated_at.desc())
        .limit(50)
        .all()
    )
    return [
        {
            "id": d.id,
            "title": d.title,
            "original_filename": d.original_filename,
            "doc_type": d.doc_type,
            "file_size": d.file_size,
            "page_count": (d.content_json or {}).get("page_count", 1),
            "word_count": (d.content_json or {}).get("word_count", 0),
            "created_at": as_utc(d.created_at).isoformat(),
        }
        for d in rows
    ]


@router.get("/paper-reading/{doc_id}")
def get_rag_document(doc_id: int, user: User = Depends(require_subscription), db: Session = Depends(get_db)):
    doc = db.query(ResearchDocument).filter(
        ResearchDocument.id == doc_id,
        ResearchDocument.user_id == user.id,
        ResearchDocument.module_name == "paper-reading-xpert",
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    return {
        "id": doc.id,
        "title": doc.title,
        "original_filename": doc.original_filename,
        "doc_type": doc.doc_type,
        "analysis": doc.content_json or {},
    }


@router.get("/paper-reading/{doc_id}/file")
def stream_rag_document_file(doc_id: int, user: User = Depends(require_subscription), db: Session = Depends(get_db)):
    doc = db.query(ResearchDocument).filter(
        ResearchDocument.id == doc_id,
        ResearchDocument.user_id == user.id,
        ResearchDocument.module_name == "paper-reading-xpert",
    ).first()
    if not doc or not doc.file_path or not Path(doc.file_path).exists():
        raise HTTPException(status_code=404, detail="Original file not found.")
    mtype = "application/pdf" if doc.doc_type == "pdf" else (
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document" if doc.doc_type == "docx" else "text/plain"
    )
    return FileResponse(
        path=doc.file_path,
        media_type=mtype,
        filename=doc.original_filename or "document",
        headers={"Content-Disposition": f'inline; filename="{doc.original_filename or "document"}"'},
    )


@router.post("/paper-reading/upload", status_code=201)
async def upload_and_parse_paper(
    file: UploadFile = File(...),
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    fname = file.filename or "document"
    ext = Path(fname).suffix.lower()
    if ext == ".doc":
        raise HTTPException(status_code=400, detail="Legacy binary .doc cannot be parsed directly. Save as .docx or .pdf and upload again.")
    if ext not in {".pdf", ".docx", ".txt", ".md"}:
        raise HTTPException(status_code=400, detail="Upload a PDF, Word (.docx), or TXT/MD document.")

    content = await file.read()
    max_bytes = max(settings.MAX_UPLOAD_MB, 25) * 1024 * 1024
    if len(content) > max_bytes:
        raise HTTPException(status_code=400, detail=f"File exceeds maximum size of {max(settings.MAX_UPLOAD_MB, 25)} MB.")

    pages: List[Dict[str, Any]] = []
    if ext == ".pdf":
        if not content.startswith(b"%PDF"):
            raise HTTPException(status_code=400, detail="Uploaded file does not appear to be a valid PDF.")
        try:
            parsed = extract_pdf_paper_structure(content)
            reader = PdfReader(io.BytesIO(content))
            for i, pg in enumerate(reader.pages[:120], 1):
                pages.append({"page_no": i, "text": (pg.extract_text() or "").strip()})
            full_text = parsed.pop("full_text", "") or "\n\n".join(p["text"] for p in pages)
            doc_type = "pdf"
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Unable to parse PDF: {type(exc).__name__}")
    elif ext == ".docx":
        try:
            paras = _extract_docx_paragraphs(content)
            if not paras:
                raise ValueError("Empty DOCX")
            # Group into ~320-word readable pages
            buf: List[str] = []
            wc = 0
            pno = 1
            for pr in paras:
                buf.append(pr)
                wc += len(pr.split())
                if wc >= 320:
                    pages.append({"page_no": pno, "text": "\n\n".join(buf)})
                    buf = []
                    wc = 0
                    pno += 1
            if buf:
                pages.append({"page_no": pno, "text": "\n\n".join(buf)})
            full_text = "\n\n".join(paras)
            parsed = {
                "page_count": len(pages),
                "word_count": len(full_text.split()),
                "sections": {"Document Content": full_text[:4000]},
                "key_findings": [],
                "limitations": [],
                "table_mentions": [],
            }
            doc_type = "docx"
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Unable to parse DOCX: {type(exc).__name__}")
    else:
        full_text = content.decode("utf-8", errors="ignore").strip()
        if not full_text:
            raise HTTPException(status_code=400, detail="Uploaded text file is empty.")
        pages = [{"page_no": 1, "text": full_text[:50000]}]
        parsed = {
            "page_count": 1,
            "word_count": len(full_text.split()),
            "sections": {"Document Content": full_text[:4000]},
            "key_findings": [],
            "limitations": [],
            "table_mentions": [],
        }
        doc_type = "txt"

    chunks = _chunk_pages_for_rag(pages)
    parsed["pages"] = pages[:120]
    parsed["chunk_count"] = len(chunks)
    parsed["chunks"] = chunks

    stored_name = f"paper_{user.id}_{secrets.token_hex(8)}{ext}"
    out_path = ensure_upload_dir() / "papers" / stored_name
    out_path.write_bytes(content)

    doc = ResearchDocument(
        user_id=user.id,
        module_name="paper-reading-xpert",
        title=Path(fname).stem[:250],
        doc_type=doc_type,
        content_json=parsed,
        extracted_text=full_text[:200000],
        file_path=str(out_path),
        original_filename=Path(fname).name,
        file_size=len(content),
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return {
        "id": doc.id,
        "title": doc.title,
        "original_filename": doc.original_filename,
        "doc_type": doc.doc_type,
        "analysis": {k: v for k, v in parsed.items() if k != "chunks"},
    }


@router.post("/paper-reading/{doc_id}/chat")
async def rag_chat_with_paper(
    doc_id: int,
    data: PaperChatRequest,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    doc = db.query(ResearchDocument).filter(
        ResearchDocument.id == doc_id,
        ResearchDocument.user_id == user.id,
        ResearchDocument.module_name == "paper-reading-xpert",
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Uploaded document not found.")

    meta = doc.content_json or {}
    chunks = meta.get("chunks") or _chunk_pages_for_rag(meta.get("pages") or [{"page_no": 1, "text": doc.extracted_text or ""}])
    top_chunks = _retrieve_rag_chunks(chunks, data.question, top_k=5)
    citations = [
        {
            "chunk_id": c["chunk_id"],
            "page_no": c["page_no"],
            "score": c["score"],
            "excerpt": c["text"][:320] + ("…" if len(c["text"]) > 320 else ""),
        }
        for c in top_chunks
    ]

    cfg = resolve_ai_config(db)
    if cfg["connected"] and top_chunks:
        ctx_text = "\n\n".join(f"[Page {c['page_no']}] {c['text']}" for c in top_chunks)
        prompt = (
            f"You are answering a question about the uploaded research document '{doc.original_filename}'.\n"
            "STRICT RAG RULES:\n"
            "- Answer ONLY using the retrieved passages below.\n"
            "- Cite exact page numbers inline like [Page 2].\n"
            "- If the answer is NOT present in the passages, say clearly: 'This document excerpt does not specify that.'\n"
            "- NEVER invent numbers, citations, or external findings.\n\n"
            f"RETRIEVED PASSAGES:\n{ctx_text}\n\n"
            f"QUESTION: {data.question}"
        )
        hist = [
            {"role": h.get("role", "user"), "content": str(h.get("content", ""))[:600]}
            for h in (data.history or [])[-6:]
            if h.get("role") in {"user", "assistant"}
        ]
        res = await generate_shree_response(prompt, db, hist, feature_context="paper-reading-xpert")
        return {
            "mode": "rag_llm",
            "provider": res.get("provider"),
            "model": res.get("model"),
            "answer": res["reply"],
            "citations": citations,
        }

    # Honest local retrieval answer (no LLM required)
    if not top_chunks or top_chunks[0]["score"] == 0:
        ans = "No strongly matching passage was found for that question in the uploaded document. Try rephrasing with exact terms from the paper."
    else:
        ans = "Relevant passages retrieved directly from your document (configure an LLM key in Admin for synthesized answers):\n\n" + "\n\n".join(
            f"• **[Page {c['page_no']}]** {c['text'][:420]}" for c in top_chunks[:3]
        )
    return {
        "mode": "rag_extractive",
        "provider": "local_rag",
        "model": None,
        "answer": ans,
        "citations": citations,
    }


@router.post("/paper-reading/{doc_id}/ask")
def ask_paper_question(
    doc_id: int,
    data: PaperQuestionRequest,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    doc = db.query(ResearchDocument).filter(
        ResearchDocument.id == doc_id,
        ResearchDocument.user_id == user.id,
        ResearchDocument.module_name == "paper-reading-xpert",
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Uploaded paper not found.")
    return answer_question_from_paper(doc.extracted_text or "", data.question)


@router.get("/access-status/{slug}")
def get_module_access_status(
    slug: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    from app.models.models import Feature, FeatureUsageDaily
    from app.security.deps import is_subscription_enforced, refresh_user_subscriptions

    feat = db.query(Feature).filter(Feature.slug == slug.strip().lower()).first()
    if not feat:
        return {
            "slug": slug,
            "name": slug,
            "is_enabled": True,
            "is_protected": True,
            "has_access": True,
            "reason": "ok",
            "daily_limit": None,
            "used_today": 0,
            "remaining_today": None,
            "message": "",
        }

    today = utcnow().strftime("%Y-%m-%d")
    usage = (
        db.query(FeatureUsageDaily)
        .filter(
            FeatureUsageDaily.user_id == user.id,
            FeatureUsageDaily.feature_slug == feat.slug,
            FeatureUsageDaily.usage_date == today,
        )
        .first()
    )
    used_today = int(usage.usage_count) if usage else 0
    limit = int(feat.daily_limit) if (feat.daily_limit and feat.daily_limit > 0) else None
    remaining = max(0, limit - used_today) if limit is not None else None

    if not feat.is_enabled:
        return {
            "slug": feat.slug,
            "name": feat.name,
            "is_enabled": False,
            "is_protected": feat.is_protected,
            "has_access": False,
            "reason": "disabled",
            "daily_limit": limit,
            "used_today": used_today,
            "remaining_today": remaining,
            "message": f"{feat.name} is temporarily disabled by the administrator.",
        }

    if feat.is_protected and is_subscription_enforced(db):
        active_sub, has_expired = refresh_user_subscriptions(db, user.id)
        if not active_sub:
            return {
                "slug": feat.slug,
                "name": feat.name,
                "is_enabled": True,
                "is_protected": True,
                "has_access": False,
                "reason": "subscription",
                "daily_limit": limit,
                "used_today": used_today,
                "remaining_today": remaining,
                "message": (
                    "Your subscription has ended. Please subscribe again."
                    if has_expired
                    else f"An active subscription is required to access {feat.name}."
                ),
            }

    if limit is not None and used_today >= limit:
        return {
            "slug": feat.slug,
            "name": feat.name,
            "is_enabled": True,
            "is_protected": feat.is_protected,
            "has_access": False,
            "reason": "daily_limit",
            "daily_limit": limit,
            "used_today": used_today,
            "remaining_today": 0,
            "message": f"Daily usage limit reached for {feat.name} ({limit}/{limit} uses today). Please try again tomorrow.",
        }

    return {
        "slug": feat.slug,
        "name": feat.name,
        "is_enabled": True,
        "is_protected": feat.is_protected,
        "has_access": True,
        "reason": "ok",
        "daily_limit": limit,
        "used_today": used_today,
        "remaining_today": remaining,
        "message": "",
    }
