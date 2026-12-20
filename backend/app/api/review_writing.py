"""Dedicated backend engine for ReviewWritingXpert (10-stage literature review studio).

Real capabilities:
- Live parallel literature search across OpenAlex, Crossref, Europe PMC, and PubMed.
- Honest connector-required status for Google Scholar, ScienceDirect, Scopus, and Web of Science.
- Grounded Research Gap & Manuscript generation using admin-configured LLM (when active)
  OR transparent structured scaffolds grounded strictly in selected papers (zero fabricated claims/citations).
- Real PDF/DOCX/TXT reference & DOI extraction, duplicate detection, and 9-style bibliography formatting.
- Real paragraph-level Trust Report traceability audit against selected papers.
- Real .docx (OOXML) and PDF exports.
"""
import asyncio
import io
import re
import xml.etree.ElementTree as ET
import zipfile
from typing import Any, Dict, List, Optional
from urllib.parse import quote_plus
from xml.sax.saxutils import escape as xml_escape

import httpx
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from pypdf import PdfReader
from sqlalchemy.orm import Session

from app.ai.shree_service import generate_shree_response, resolve_ai_config
from app.core.database import get_db, logger
from app.models.models import AppConfig, User
from app.scientific.text_tools import format_citation
from app.security.crypto import decrypt_secret
from app.security.deps import require_subscription
from app.services.export_service import build_document_pdf

router = APIRouter(prefix="/review-writing", tags=["ReviewWritingXpert"])

SUPPORTED_STYLES = [
    "Vancouver",
    "APA 7th Edition",
    "Harvard",
    "ACS",
    "RSC",
    "IEEE",
    "Nature",
    "MDPI",
    "Custom Style",
]

SAMPLE_ILLUSTRATIVE_PAPERS = [
    {
        "title": "Cyclodextrin-Based Strategies for Improving Drug Solubility (Illustrative Sample)",
        "doi": "10.1016/j.ijpharm.2024.123456",
        "authors": ["Sample Entry"],
        "journal": "International Journal of Pharmaceutics",
        "publisher": "Elsevier",
        "year": 2024,
        "source": "Sample Preview",
        "url": "https://doi.org/10.1016/j.ijpharm.2024.123456",
        "abstract": "Illustrative placeholder row only — NOT retrieved or verified from a live database.",
        "is_sample": True,
    },
    {
        "title": "Polymer-Assisted Drug Delivery: Recent Advances and Challenges (Illustrative Sample)",
        "doi": "10.1007/s11095-023-03521-8",
        "authors": ["Sample Entry"],
        "journal": "Pharmaceutical Research",
        "publisher": "Springer Nature",
        "year": 2023,
        "source": "Sample Preview",
        "url": "https://doi.org/10.1007/s11095-023-03521-8",
        "abstract": "Illustrative placeholder row only — NOT retrieved or verified from a live database.",
        "is_sample": True,
    },
    {
        "title": "Recent Developments in Pharmaceutical Formulation Design (Illustrative Sample)",
        "doi": "10.3390/pharmaceutics15041022",
        "authors": ["Sample Entry"],
        "journal": "Pharmaceutics",
        "publisher": "MDPI",
        "year": 2023,
        "source": "Sample Preview",
        "url": "https://doi.org/10.3390/pharmaceutics15041022",
        "abstract": "Illustrative placeholder row only — NOT retrieved or verified from a live database.",
        "is_sample": True,
    },
]


class CollectRequest(BaseModel):
    title: str = Field(..., min_length=3, max_length=400)
    limit_per_source: int = Field(8, ge=1, le=20)


class PaperInput(BaseModel):
    title: str
    doi: Optional[str] = ""
    authors: List[str] = Field(default_factory=list)
    journal: Optional[str] = ""
    publisher: Optional[str] = ""
    year: Optional[int] = None
    source: Optional[str] = "Manual"
    url: Optional[str] = ""
    abstract: Optional[str] = ""
    is_sample: bool = False


class GapsRequest(BaseModel):
    title: str
    papers: List[PaperInput]


class TocRequest(BaseModel):
    title: str
    papers: List[PaperInput] = Field(default_factory=list)
    identified_gaps: str = ""
    novelty_opportunities: str = ""
    doc_type: str = "review"  # review | research | book_chapter | thesis
    word_limit: Optional[int] = Field(None, ge=200, le=100000)
    page_count: Optional[int] = Field(None, ge=1, le=500)
    source_context: str = ""


class ManuscriptRequest(BaseModel):
    title: str
    toc: List[str]
    papers: List[PaperInput]
    doc_type: str = "review"  # review | research | book_chapter | thesis
    word_limit: Optional[int] = Field(None, ge=200, le=100000)
    page_count: Optional[int] = Field(None, ge=1, le=500)
    source_context: str = ""


class TrustAuditRequest(BaseModel):
    manuscript: str
    papers: List[PaperInput]
    figures_count: int = 0
    tables_count: int = 0
    flowcharts_count: int = 0
    source_context: str = ""


class ExportDocxRequest(BaseModel):
    title: str
    toc: List[str] = Field(default_factory=list)
    manuscript: str = ""
    references: List[str] = Field(default_factory=list)
    figures: List[str] = Field(default_factory=list)
    tables: List[str] = Field(default_factory=list)


class FormatRefsRequest(BaseModel):
    papers: List[PaperInput]
    style: str = "Vancouver"


def _strip_html(s: str) -> str:
    return re.sub(r"<[^>]+>", "", s or "").strip()


_STOP_WORDS = {
    "about", "based", "between", "class", "current", "effect", "effects", "from", "improving",
    "into", "novel", "recent", "review", "strategies", "study", "studies", "their", "using", "with",
}


def _fallback_keywords(query: str) -> str:
    words = [w for w in re.findall(r"[A-Za-z0-9-]{3,}", query) if w.lower() not in _STOP_WORDS]
    uniq = list(dict.fromkeys(words))
    uniq.sort(key=len, reverse=True)
    return " ".join(uniq[:5])


def _resolve_academic_search_keys(db: Session) -> Dict[str, str]:
    row = db.query(AppConfig).filter(AppConfig.key == "academic_search_settings").first()
    raw = row.value_json if (row and isinstance(row.value_json, dict)) else {}
    return {
        "elsevier_api_key": decrypt_secret(raw.get("elsevier_api_key_enc") or ""),
        "elsevier_inst_token": decrypt_secret(raw.get("elsevier_inst_token_enc") or ""),
        "clarivate_api_key": decrypt_secret(raw.get("clarivate_api_key_enc") or ""),
        "serpapi_key": decrypt_secret(raw.get("serpapi_key_enc") or ""),
        "openalex_api_key": decrypt_secret(raw.get("openalex_api_key_enc") or ""),
    }


def _source_search_urls(query: str) -> Dict[str, str]:
    q = quote_plus(query)
    return {
        "Google Scholar": f"https://scholar.google.com/scholar?q={q}",
        "PubMed": f"https://pubmed.ncbi.nlm.nih.gov/?term={q}",
        "ScienceDirect": f"https://www.sciencedirect.com/search?qs={q}",
        "Scopus": f"https://www.scopus.com/results/results.uri?s=TITLE-ABS-KEY({q})",
        "Web of Science": f"https://www.webofscience.com/wos/woscc/basic-search?search_mode=GeneralSearch",
        "Crossref": f"https://search.crossref.org/search/works?q={q}&from_ui=yes",
        "OpenAlex": f"https://openalex.org/works?page=1&filter=default.search:{q}",
        "Europe PMC": f"https://europepmc.org/search?query={q}",
    }


async def _search_openalex(client: httpx.AsyncClient, query: str, limit: int, api_key: str = "") -> tuple[List[dict], Optional[str]]:
    try:
        params: Dict[str, Any] = {"search": query, "per-page": limit}
        if api_key:
            params["api_key"] = api_key
        r = await client.get(
            "https://api.openalex.org/works",
            params=params,
            headers={"User-Agent": "ScienceXpertAI/1.0 (mailto:anmolthakur85011@gmail.com)"},
        )
        r.raise_for_status()
        out = []
        for item in r.json().get("results", []):
            doi_raw = (item.get("doi") or "").replace("https://doi.org/", "").strip()
            src = (item.get("primary_location") or {}).get("source") or {}
            authors = [a.get("author", {}).get("display_name", "") for a in item.get("authorships", [])[:8] if a.get("author", {}).get("display_name")]
            abs_text = ""
            inv = item.get("abstract_inverted_index")
            if isinstance(inv, dict) and inv:
                words: Dict[int, str] = {}
                for w, idxs in inv.items():
                    for idx in idxs:
                        words[idx] = w
                abs_text = " ".join(words[i] for i in sorted(words.keys()))[:1000]
            oa_url = ((item.get("open_access") or {}).get("oa_url")) or (f"https://doi.org/{doi_raw}" if doi_raw else "")
            out.append({
                "title": item.get("title") or "Untitled",
                "doi": doi_raw,
                "authors": authors,
                "journal": src.get("display_name") or "",
                "publisher": src.get("host_organization_name") or "",
                "year": item.get("publication_year"),
                "source": "OpenAlex",
                "url": oa_url,
                "abstract": abs_text,
                "is_sample": False,
            })
        return out, None
    except Exception as exc:
        logger.warning("OpenAlex search failed: %s", type(exc).__name__)
        return [], f"Unavailable ({type(exc).__name__})"


async def _search_crossref(client: httpx.AsyncClient, query: str, limit: int) -> tuple[List[dict], Optional[str]]:
    try:
        r = await client.get(
            "https://api.crossref.org/works",
            params={"query": query, "rows": limit},
            headers={"User-Agent": "ScienceXpertAI/1.0 (mailto:anmolthakur85011@gmail.com)"},
        )
        r.raise_for_status()
        out = []
        for item in r.json().get("message", {}).get("items", []):
            title = (item.get("title") or ["Untitled"])[0]
            doi = (item.get("DOI") or "").strip()
            authors = [f"{a.get('family', '')}, {a.get('given', '')}".strip(", ") for a in item.get("author", [])[:8]]
            year = None
            for dk in ("published-print", "published-online", "issued", "created"):
                parts = (item.get(dk) or {}).get("date-parts", [[]])
                if parts and parts[0]:
                    year = parts[0][0]
                    break
            out.append({
                "title": _strip_html(title),
                "doi": doi,
                "authors": authors,
                "journal": (item.get("container-title") or [""])[0],
                "publisher": item.get("publisher") or "",
                "year": year,
                "source": "Crossref",
                "url": f"https://doi.org/{doi}" if doi else (item.get("URL") or ""),
                "abstract": _strip_html(item.get("abstract") or "")[:1000],
                "is_sample": False,
            })
        return out, None
    except Exception as exc:
        logger.warning("Crossref search failed: %s", type(exc).__name__)
        return [], f"Unavailable ({type(exc).__name__})"


async def _search_europepmc(client: httpx.AsyncClient, query: str, limit: int) -> tuple[List[dict], Optional[str]]:
    try:
        r = await client.get(
            "https://www.ebi.ac.uk/europepmc/webservices/rest/search",
            params={"query": query, "format": "json", "pageSize": limit},
        )
        r.raise_for_status()
        out = []
        for item in r.json().get("resultList", {}).get("result", []):
            doi = (item.get("doi") or "").strip()
            pmcid = item.get("pmcid")
            authors = [a.strip() for a in (item.get("authorString") or "").split(",") if a.strip()][:8]
            year_val = int(item["pubYear"]) if str(item.get("pubYear", "")).isdigit() else None
            url = f"https://europepmc.org/article/PMC/{pmcid}" if pmcid else (f"https://doi.org/{doi}" if doi else "")
            out.append({
                "title": _strip_html(item.get("title") or "Untitled"),
                "doi": doi,
                "authors": authors,
                "journal": item.get("journalTitle") or "",
                "publisher": "Europe PMC Index",
                "year": year_val,
                "source": "Europe PMC",
                "url": url,
                "abstract": _strip_html(item.get("abstractText") or "")[:1000],
                "is_sample": False,
            })
        return out, None
    except Exception as exc:
        logger.warning("Europe PMC search failed: %s", type(exc).__name__)
        return [], f"Unavailable ({type(exc).__name__})"


async def _search_pubmed(client: httpx.AsyncClient, query: str, limit: int) -> tuple[List[dict], Optional[str]]:
    try:
        es = await client.get(
            "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi",
            params={"db": "pubmed", "term": query, "retmode": "json", "retmax": limit},
        )
        es.raise_for_status()
        ids = es.json().get("esearchresult", {}).get("idlist", [])
        if not ids:
            return [], None
        sm = await client.get(
            "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi",
            params={"db": "pubmed", "id": ",".join(ids), "retmode": "json"},
        )
        sm.raise_for_status()
        res_map = sm.json().get("result", {})
        out = []
        for pmid in ids:
            item = res_map.get(pmid) or {}
            if not item.get("title"):
                continue
            doi = ""
            for aid in item.get("articleids", []):
                if aid.get("idtype") == "doi":
                    doi = aid.get("value", "")
                    break
            authors = [a.get("name", "") for a in item.get("authors", [])[:8] if a.get("name")]
            pubdate = str(item.get("pubdate", ""))
            m_yr = re.search(r"\b(19|20)\d{2}\b", pubdate)
            year_val = int(m_yr.group(0)) if m_yr else None
            out.append({
                "title": _strip_html(item.get("title", "")).rstrip("."),
                "doi": doi,
                "authors": authors,
                "journal": item.get("source") or "",
                "publisher": "NCBI PubMed",
                "year": year_val,
                "source": "PubMed",
                "url": f"https://pubmed.ncbi.nlm.nih.gov/{pmid}/",
                "abstract": "",
                "is_sample": False,
            })
        return out, None
    except Exception as exc:
        logger.warning("PubMed search failed: %s", type(exc).__name__)
        return [], f"Unavailable ({type(exc).__name__})"


async def _search_scopus(client: httpx.AsyncClient, query: str, limit: int, api_key: str, inst_token: str = "") -> tuple[List[dict], Optional[str]]:
    if not api_key:
        return [], "Elsevier API key not set"
    try:
        headers = {"X-ELS-APIKey": api_key, "Accept": "application/json"}
        if inst_token:
            headers["X-ELS-Insttoken"] = inst_token
        r = await client.get(
            "https://api.elsevier.com/content/search/scopus",
            params={"query": f"TITLE-ABS-KEY({query})", "count": min(limit, 25)},
            headers=headers,
        )
        r.raise_for_status()
        entries = r.json().get("search-results", {}).get("entry", []) or []
        out = []
        for item in entries:
            if item.get("error"):
                continue
            doi = (item.get("prism:doi") or "").strip()
            cover_date = str(item.get("prism:coverDate") or "")
            m_yr = re.search(r"\b(19|20)\d{2}\b", cover_date)
            creator = (item.get("dc:creator") or "").strip()
            link_url = f"https://doi.org/{doi}" if doi else ""
            for lk in item.get("link") or []:
                if lk.get("@ref") == "scopus" and lk.get("@href"):
                    link_url = lk["@href"]
                    break
            out.append({
                "title": _strip_html(item.get("dc:title") or "Untitled"),
                "doi": doi,
                "authors": [creator] if creator else [],
                "journal": item.get("prism:publicationName") or "",
                "publisher": "Elsevier Scopus",
                "year": int(m_yr.group(0)) if m_yr else None,
                "source": "Scopus",
                "url": link_url,
                "abstract": _strip_html(item.get("dc:description") or "")[:1000],
                "is_sample": False,
            })
        return out, None
    except httpx.HTTPStatusError as exc:
        logger.warning("Scopus search HTTP %s", exc.response.status_code)
        return [], f"Elsevier HTTP {exc.response.status_code}"
    except Exception as exc:
        logger.warning("Scopus search failed: %s", type(exc).__name__)
        return [], f"Unavailable ({type(exc).__name__})"


async def _search_sciencedirect(client: httpx.AsyncClient, query: str, limit: int, api_key: str, inst_token: str = "") -> tuple[List[dict], Optional[str]]:
    if not api_key:
        return [], "Elsevier API key not set"
    try:
        headers = {"X-ELS-APIKey": api_key, "Accept": "application/json"}
        if inst_token:
            headers["X-ELS-Insttoken"] = inst_token
        r = await client.get(
            "https://api.elsevier.com/content/search/sciencedirect",
            params={"query": query, "count": min(limit, 25)},
            headers=headers,
        )
        r.raise_for_status()
        entries = r.json().get("search-results", {}).get("entry", []) or []
        out = []
        for item in entries:
            if item.get("error"):
                continue
            doi = (item.get("prism:doi") or "").strip()
            cover_date = str(item.get("prism:coverDate") or "")
            m_yr = re.search(r"\b(19|20)\d{2}\b", cover_date)
            authors_raw = (item.get("authors") or {}).get("author") or []
            if isinstance(authors_raw, dict):
                authors_raw = [authors_raw]
            authors = [a.get("$", "") for a in authors_raw if isinstance(a, dict) and a.get("$")][:8]
            if not authors and item.get("dc:creator"):
                authors = [str(item["dc:creator"])]
            url = f"https://doi.org/{doi}" if doi else (item.get("prism:url") or "")
            out.append({
                "title": _strip_html(item.get("dc:title") or "Untitled"),
                "doi": doi,
                "authors": authors,
                "journal": item.get("prism:publicationName") or "",
                "publisher": "Elsevier ScienceDirect",
                "year": int(m_yr.group(0)) if m_yr else None,
                "source": "ScienceDirect",
                "url": url,
                "abstract": _strip_html(item.get("prism:teaser") or "")[:1000],
                "is_sample": False,
            })
        return out, None
    except httpx.HTTPStatusError as exc:
        logger.warning("ScienceDirect search HTTP %s", exc.response.status_code)
        return [], f"Elsevier HTTP {exc.response.status_code}"
    except Exception as exc:
        logger.warning("ScienceDirect search failed: %s", type(exc).__name__)
        return [], f"Unavailable ({type(exc).__name__})"


async def _search_wos(client: httpx.AsyncClient, query: str, limit: int, api_key: str) -> tuple[List[dict], Optional[str]]:
    if not api_key:
        return [], "Clarivate API key not set"
    try:
        r = await client.get(
            "https://api.clarivate.com/apis/wos-starter/v1/documents",
            params={"db": "WOS", "q": f"TS=({query})", "limit": min(limit, 50)},
            headers={"X-ApiKey": api_key, "Accept": "application/json"},
        )
        r.raise_for_status()
        hits = r.json().get("hits", []) or []
        out = []
        for item in hits:
            ids = item.get("identifiers") or {}
            doi = (ids.get("doi") or "").strip()
            names = (item.get("names") or {}).get("authors") or []
            authors = [a.get("displayName", "") for a in names if a.get("displayName")][:8]
            src_obj = item.get("source") or {}
            year_raw = src_obj.get("publishYear")
            year_val = int(year_raw) if str(year_raw or "").isdigit() else None
            record_link = ((item.get("links") or {}).get("record")) or (f"https://doi.org/{doi}" if doi else "")
            out.append({
                "title": _strip_html(item.get("title") or "Untitled"),
                "doi": doi,
                "authors": authors,
                "journal": src_obj.get("sourceTitle") or "",
                "publisher": "Clarivate Web of Science",
                "year": year_val,
                "source": "Web of Science",
                "url": record_link,
                "abstract": "",
                "is_sample": False,
            })
        return out, None
    except httpx.HTTPStatusError as exc:
        logger.warning("Web of Science search HTTP %s", exc.response.status_code)
        return [], f"Clarivate HTTP {exc.response.status_code}"
    except Exception as exc:
        logger.warning("Web of Science search failed: %s", type(exc).__name__)
        return [], f"Unavailable ({type(exc).__name__})"


async def _search_google_scholar_serpapi(client: httpx.AsyncClient, query: str, limit: int, api_key: str) -> tuple[List[dict], Optional[str]]:
    if not api_key:
        return [], "SerpAPI key not set"
    try:
        r = await client.get(
            "https://serpapi.com/search.json",
            params={"engine": "google_scholar", "q": query, "num": min(limit, 20), "api_key": api_key},
        )
        r.raise_for_status()
        results = r.json().get("organic_results", []) or []
        out = []
        for item in results[:limit]:
            pub_info = item.get("publication_info") or {}
            summary = pub_info.get("summary") or ""
            m_yr = re.search(r"\b(19|20)\d{2}\b", summary)
            authors_raw = pub_info.get("authors") or []
            authors = [a.get("name", "") for a in authors_raw if a.get("name")][:8]
            snippet = _strip_html(item.get("snippet") or "")
            m_doi = re.search(r"10\.\d{4,9}/[-._;()/:A-Za-z0-9]+", f"{item.get('link', '')} {snippet}")
            out.append({
                "title": _strip_html(item.get("title") or "Untitled"),
                "doi": m_doi.group(0).rstrip(".,;)") if m_doi else "",
                "authors": authors,
                "journal": summary.split(" - ")[1].strip() if " - " in summary else "",
                "publisher": "Google Scholar (SerpAPI)",
                "year": int(m_yr.group(0)) if m_yr else None,
                "source": "Google Scholar",
                "url": item.get("link") or "",
                "abstract": snippet[:1000],
                "is_sample": False,
            })
        return out, None
    except httpx.HTTPStatusError as exc:
        logger.warning("Google Scholar SerpAPI HTTP %s", exc.response.status_code)
        return [], f"SerpAPI HTTP {exc.response.status_code}"
    except Exception as exc:
        logger.warning("Google Scholar SerpAPI failed: %s", type(exc).__name__)
        return [], f"Unavailable ({type(exc).__name__})"


@router.get("/sample-papers")
def get_illustrative_samples(user: User = Depends(require_subscription)):
    return {
        "note": "Illustrative sample preview only — NOT retrieved from a live literature database.",
        "papers": SAMPLE_ILLUSTRATIVE_PAPERS,
    }


@router.post("/collect")
async def collect_papers(
    data: CollectRequest,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    query = data.title.strip()
    keys = _resolve_academic_search_keys(db)
    urls = _source_search_urls(query)

    async with httpx.AsyncClient(timeout=18.0, follow_redirects=True) as client:
        oa, p_cr, p_epmc, p_pm, p_sc, p_sd, p_wos, p_gs = await asyncio.gather(
            _search_openalex(client, query, data.limit_per_source, keys["openalex_api_key"]),
            _search_crossref(client, query, data.limit_per_source),
            _search_europepmc(client, query, data.limit_per_source),
            _search_pubmed(client, query, data.limit_per_source),
            _search_scopus(client, query, data.limit_per_source, keys["elsevier_api_key"], keys["elsevier_inst_token"]),
            _search_sciencedirect(client, query, data.limit_per_source, keys["elsevier_api_key"], keys["elsevier_inst_token"]),
            _search_wos(client, query, data.limit_per_source, keys["clarivate_api_key"]),
            _search_google_scholar_serpapi(client, query, data.limit_per_source, keys["serpapi_key"]),
        )

        # Honest keyword fallback when a long title yields 0 on strict indexes
        fb = _fallback_keywords(query)
        pm_note = p_pm[1] or "Live NCBI E-utilities"
        epmc_note = p_epmc[1] or "Live biomedical index"
        if fb and fb.lower() != query.lower():
            if not p_pm[0] and not p_pm[1]:
                p_pm = await _search_pubmed(client, fb, data.limit_per_source)
                if p_pm[0]:
                    pm_note = "Keyword fallback"
            if not p_epmc[0] and not p_epmc[1]:
                p_epmc = await _search_europepmc(client, fb, data.limit_per_source)
                if p_epmc[0]:
                    epmc_note = "Keyword fallback"

    # Merge & deduplicate while preserving ALL sources_found per paper!
    all_papers: List[dict] = []
    index_by_key: Dict[str, dict] = {}
    unique_counts: Dict[str, int] = {}

    batches = [
        ("OpenAlex", oa[0]),
        ("Europe PMC", p_epmc[0]),
        ("PubMed", p_pm[0]),
        ("Crossref", p_cr[0]),
        ("Scopus", p_sc[0]),
        ("ScienceDirect", p_sd[0]),
        ("Web of Science", p_wos[0]),
        ("Google Scholar", p_gs[0]),
    ]
    for src_name, rows in batches:
        unique_counts[src_name] = 0
        for p in rows:
            doi_key = (p.get("doi") or "").strip().lower()
            title_key = re.sub(r"\W+", "", (p.get("title") or "").lower())[:70]
            key = doi_key or title_key
            if not key:
                continue
            if key in index_by_key:
                existing = index_by_key[key]
                sf = existing.setdefault("sources_found", [existing.get("source", "")])
                if src_name not in sf:
                    sf.append(src_name)
                if not existing.get("abstract") and p.get("abstract"):
                    existing["abstract"] = p["abstract"]
                if not existing.get("doi") and p.get("doi"):
                    existing["doi"] = p["doi"]
                if not existing.get("url") and p.get("url"):
                    existing["url"] = p["url"]
            else:
                item = dict(p)
                item["sources_found"] = [src_name]
                index_by_key[key] = item
                all_papers.append(item)
                unique_counts[src_name] += 1

    def _connector_entry(code: str, name: str, has_key: bool, rows_res: tuple, setup_hint: str):
        if not has_key:
            return {
                "code": code,
                "name": name,
                "status": "connector_required",
                "note": setup_hint,
                "count": None,
                "unique_count": 0,
                "search_url": urls.get(name, ""),
            }
        return {
            "code": code,
            "name": name,
            "status": "error" if rows_res[1] else "live",
            "note": rows_res[1] or "Live licensed API",
            "count": len(rows_res[0]),
            "unique_count": unique_counts.get(name, 0),
            "search_url": urls.get(name, ""),
        }

    sources = [
        _connector_entry("G", "Google Scholar", bool(keys["serpapi_key"]), p_gs, "Add SerpAPI key in Admin → AI & API keys"),
        {"code": "P", "name": "PubMed", "status": "error" if p_pm[1] else "live", "note": pm_note, "count": len(p_pm[0]), "unique_count": unique_counts.get("PubMed", 0), "search_url": urls["PubMed"]},
        _connector_entry("S", "ScienceDirect", bool(keys["elsevier_api_key"]), p_sd, "Add Elsevier key in Admin → AI & API keys"),
        _connector_entry("S", "Scopus", bool(keys["elsevier_api_key"]), p_sc, "Add Elsevier key in Admin → AI & API keys"),
        _connector_entry("W", "Web of Science", bool(keys["clarivate_api_key"]), p_wos, "Add Clarivate key in Admin → AI & API keys"),
        {"code": "C", "name": "Crossref", "status": "error" if p_cr[1] else "live", "note": p_cr[1] or "Live metadata API", "count": len(p_cr[0]), "unique_count": unique_counts.get("Crossref", 0), "search_url": urls["Crossref"]},
        {"code": "O", "name": "OpenAlex", "status": "error" if oa[1] else "live", "note": oa[1] or ("Live API key active" if keys["openalex_api_key"] else "Live open index"), "count": len(oa[0]), "unique_count": unique_counts.get("OpenAlex", 0), "search_url": urls["OpenAlex"]},
        {"code": "E", "name": "Europe PMC", "status": "error" if p_epmc[1] else "live", "note": epmc_note, "count": len(p_epmc[0]), "unique_count": unique_counts.get("Europe PMC", 0), "search_url": urls["Europe PMC"]},
    ]

    return {
        "query": query,
        "total_unique": len(all_papers),
        "sources": sources,
        "papers": all_papers,
    }


def _extract_abstract_from_text(text: str) -> str:
    clean = re.sub(r"\s+", " ", text or "").strip()
    if not clean:
        return ""
    m = re.search(
        r"\babstract\b[\s:.-]*(.{80,1200}?)(?:\bkeywords?\b|\bkey\s+words?\b|\b1\.\s*introduction\b|\bintroduction\b|$)",
        clean,
        flags=re.IGNORECASE,
    )
    if m:
        return m.group(1).strip()[:1000]
    return clean[:1000]


def _guess_title_from_pdf_text(text: str, fallback_filename: str) -> str:
    for line in (text or "").splitlines()[:25]:
        s = re.sub(r"\s+", " ", line).strip()
        if 15 <= len(s) <= 220 and not s.lower().startswith(("http", "doi:", "www.", "issn", "received", "accepted", "copyright")):
            return s
    stem = re.sub(r"[_-]+", " ", fallback_filename.rsplit(".", 1)[0]).strip()
    return stem or "Uploaded PDF Paper"


async def _lookup_crossref_by_doi(client: httpx.AsyncClient, doi: str) -> Optional[dict]:
    try:
        r = await client.get(
            f"https://api.crossref.org/works/{doi}",
            headers={"User-Agent": "ScienceXpertAI/1.0 (mailto:anmolthakur85011@gmail.com)"},
        )
        if r.status_code != 200:
            return None
        item = r.json().get("message") or {}
        if not item:
            return None
        title = (item.get("title") or [""])[0]
        authors = [f"{a.get('family', '')}, {a.get('given', '')}".strip(", ") for a in item.get("author", [])[:8]]
        year = None
        for dk in ("published-print", "published-online", "issued", "created"):
            parts = (item.get(dk) or {}).get("date-parts", [[]])
            if parts and parts[0]:
                year = parts[0][0]
                break
        return {
            "title": _strip_html(title),
            "authors": authors,
            "journal": (item.get("container-title") or [""])[0],
            "publisher": item.get("publisher") or "",
            "year": year,
            "abstract": _strip_html(item.get("abstract") or "")[:1000],
            "url": f"https://doi.org/{doi}",
        }
    except Exception:
        return None


@router.post("/papers/upload-pdf")
async def upload_manual_papers_pdf(
    files: List[UploadFile] = File(...),
    user: User = Depends(require_subscription),
):
    if not files:
        raise HTTPException(status_code=400, detail="Select at least one PDF file to upload.")
    if len(files) > 10:
        raise HTTPException(status_code=400, detail="Upload up to 10 PDF files at a time.")

    extracted_papers: List[dict] = []
    errors: List[str] = []

    async with httpx.AsyncClient(timeout=8.0, follow_redirects=True) as client:
        for f in files:
            fname = f.filename or "document.pdf"
            if not fname.lower().endswith(".pdf"):
                errors.append(f"{fname}: Skipped (only PDF files are accepted).")
                continue
            content = await f.read()
            if len(content) > 20 * 1024 * 1024:
                errors.append(f"{fname}: Exceeds 20 MB limit.")
                continue
            try:
                reader = PdfReader(io.BytesIO(content))
                page_count = len(reader.pages)
                first_pages_text = "\n".join((p.extract_text() or "") for p in reader.pages[:3])
                full_text_len = sum(len(p.extract_text() or "") for p in reader.pages[:15])
                meta = reader.metadata or {}
            except Exception as exc:
                errors.append(f"{fname}: Could not read PDF ({type(exc).__name__}).")
                continue

            m_doi = re.search(r"10\.\d{4,9}/[-._;()/:A-Za-z0-9]+", first_pages_text)
            doi = m_doi.group(0).rstrip(".,;)") if m_doi else ""

            meta_title = str(meta.get("/Title") or "").strip()
            meta_author = str(meta.get("/Author") or "").strip()
            meta_date = str(meta.get("/CreationDate") or meta.get("/ModDate") or "")
            m_yr = re.search(r"\b(19|20)\d{2}\b", f"{meta_date} {first_pages_text[:1200]}")

            title = meta_title if (meta_title and len(meta_title) >= 8 and "untitled" not in meta_title.lower()) else _guess_title_from_pdf_text(first_pages_text, fname)
            authors = [a.strip() for a in re.split(r"[;,]", meta_author) if a.strip()][:8] if meta_author else []
            journal = ""
            publisher = "Manual PDF Upload"
            year = int(m_yr.group(0)) if m_yr else None
            abstract = _extract_abstract_from_text(first_pages_text)
            url = f"https://doi.org/{doi}" if doi else ""
            metadata_source = "PDF metadata / text"

            if doi:
                cr = await _lookup_crossref_by_doi(client, doi)
                if cr:
                    if cr.get("title"):
                        title = cr["title"]
                    if cr.get("authors"):
                        authors = cr["authors"]
                    if cr.get("journal"):
                        journal = cr["journal"]
                    if cr.get("publisher"):
                        publisher = cr["publisher"]
                    if cr.get("year"):
                        year = cr["year"]
                    if cr.get("abstract"):
                        abstract = cr["abstract"]
                    url = cr.get("url") or url
                    metadata_source = "Crossref DOI lookup"

            extracted_papers.append({
                "title": title,
                "doi": doi,
                "authors": authors,
                "journal": journal,
                "publisher": publisher,
                "year": year,
                "source": "Uploaded PDF",
                "sources_found": ["Uploaded PDF"],
                "url": url,
                "abstract": abstract,
                "is_sample": False,
                "pdf_filename": fname,
                "page_count": page_count,
                "char_count": full_text_len,
                "metadata_source": metadata_source,
            })

    if not extracted_papers and errors:
        raise HTTPException(status_code=400, detail="; ".join(errors))

    return {
        "uploaded_count": len(extracted_papers),
        "errors": errors,
        "papers": extracted_papers,
    }


def _split_gaps_and_novelty(raw: str) -> tuple[str, str]:
    """Reliably split LLM output into Identified Research Gaps and Novelty Opportunities."""
    text = (raw or "").strip()
    if not text:
        return "", ""

    # 1. Preferred explicit delimiter markers
    m_tag = re.search(
        r"<<<IDENTIFIED_GAPS>>>\s*(.*?)\s*<<<NOVELTY_OPPORTUNITIES>>>\s*(.*)",
        text,
        flags=re.IGNORECASE | re.DOTALL,
    )
    if m_tag:
        return m_tag.group(1).strip(), m_tag.group(2).strip()

    # 2. Fallback: split on common markdown/numbered section headings
    m_hd = re.split(
        r"(?:\n|^)\s*(?:#{1,4}\s*|\*{1,2})?(?:\d+[\.\)]\s*)?novelty\s+opportunities[^\n]*\n?",
        text,
        maxsplit=1,
        flags=re.IGNORECASE,
    )
    if len(m_hd) == 2:
        gaps_part = re.sub(
            r"^\s*(?:#{1,4}\s*|\*{1,2})?(?:\d+[\.\)]\s*)?identified\s+research\s+gaps[^\n]*\n?",
            "",
            m_hd[0],
            flags=re.IGNORECASE,
        ).strip()
        # Strip any accidental trailing sections if model added them
        nov_part = re.split(
            r"(?:\n|^)\s*(?:#{1,4}\s*|\*{1,2})?(?:\d+[\.\)]\s*)?(?:supporting\s+scientific\s+evidence|researcher'?s?\s+conclusion)\b",
            m_hd[1],
            maxsplit=1,
            flags=re.IGNORECASE,
        )[0].strip()
        return gaps_part, nov_part

    return text, ""


@router.post("/gaps")
async def generate_gap_report(
    data: GapsRequest,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    if not data.papers:
        raise HTTPException(status_code=400, detail="Select at least one paper in Extract Screening before generating a gap report.")

    cfg = resolve_ai_config(db)
    corpus = "\n".join(
        f"[{i+1}] {p.title} ({p.year or 'n.d.'}) — {p.journal or 'Unknown journal'} | DOI: {p.doi or 'none'}\nAbstract: {(p.abstract or 'Not provided')[:550]}"
        for i, p in enumerate(data.papers[:12])
    )

    if cfg["connected"]:
        prompt = (
            f"You are analyzing a scientific literature review titled: '{data.title}'.\n"
            "Using ONLY the paper metadata and abstracts below (do NOT invent DOIs, numbers, or claims beyond them), "
            "write EXACTLY two sections using the exact markers below:\n\n"
            "<<<IDENTIFIED_GAPS>>>\n"
            "- Write 4 to 6 crisp, evidence-backed research gaps / limitations observed across the supplied papers. "
            "Cite papers as [n] (with DOI if provided). Note where full-text verification is needed.\n\n"
            "<<<NOVELTY_OPPORTUNITIES>>>\n"
            "- Write 4 to 6 concrete, testable novelty opportunities / future research directions directly addressing the gaps above. "
            "Explicitly label each item as a Hypothesis and reference which gap / paper [n] motivated it.\n\n"
            "Do NOT output any extra sections (no Supporting Scientific Evidence, no Conclusion).\n\n"
            f"PAPERS:\n{corpus}"
        )
        res = await generate_shree_response(prompt, db, [], feature_context="review-writing-xpert")
        gaps_text, novelty_text = _split_gaps_and_novelty(res.get("reply") or "")
        if not novelty_text:
            novelty_prompt = (
                f"Based ONLY on the research gaps and papers below for '{data.title}', "
                "generate 4 to 6 specific, testable Novelty Opportunities (explicitly labeled as Hypotheses). "
                "Cite motivating papers as [n]. Do NOT invent DOIs or numbers.\n\n"
                f"GAPS:\n{gaps_text[:1800]}\n\nPAPERS:\n{corpus}"
            )
            res2 = await generate_shree_response(novelty_prompt, db, [], feature_context="review-writing-xpert")
            novelty_text = (res2.get("reply") or "").strip()

        return {
            "mode": "llm_grounded",
            "provider": res.get("provider"),
            "model": res.get("model"),
            "identified_gaps": gaps_text or (res.get("reply") or "").strip(),
            "novelty_opportunities": novelty_text or "Could not extract novelty opportunities automatically. Click Generate again or add hypotheses manually.",
        }

    # Honest non-LLM structured extraction from supplied papers
    years = [p.year for p in data.papers if p.year]
    limitation_lines = []
    for i, p in enumerate(data.papers):
        ab = (p.abstract or "").strip()
        for sent in re.split(r"(?<=[.!?])\s+", ab):
            if any(k in sent.lower() for k in ("limit", "challenge", "remain", "future", "further", "however", "unclear", "need", "lack")):
                limitation_lines.append(f"• [{i+1}] ({p.doi or p.title[:45]}): {sent.strip()}")

    journals = sorted({p.journal.strip() for p in data.papers if p.journal and p.journal.strip()})
    hyp_lines = [
        f"• Hypothesis 1 (Comparative synthesis): Compare formulation/design parameters and reported limitations across the {len(data.papers)} selected paper(s)"
        + (f" spanning {min(years)}–{max(years)}" if years else "")
        + f" for '{data.title}'.",
        "• Hypothesis 2 (Stability & scalability): Evaluate long-term stability, reproducibility, and manufacturing scale-up gaps where current abstracts only report preliminary characterization.",
        "• Hypothesis 3 (Mechanistic validation): Map mechanistic or quantitative endpoints missing across abstracts (verify against full texts before experimental planning).",
    ]
    if journals:
        hyp_lines.append(f"• Hypothesis 4 (Cross-disciplinary transfer): Bridge methods reported across {', '.join(journals[:4])} to test underexplored combinations.")

    return {
        "mode": "local_structured",
        "provider": "local_extraction",
        "model": None,
        "identified_gaps": (
            "\n".join(limitation_lines[:8])
            if limitation_lines
            else "No explicit limitation sentences were detected inside the available abstracts. Read full texts or configure an LLM key in Admin → AI & API keys for synthesis."
        ),
        "novelty_opportunities": "\n".join(hyp_lines),
    }


def _parse_toc_lines(raw: str) -> List[str]:
    """Extract clean ordered TOC heading lines from LLM output."""
    lines: List[str] = []
    for ln in (raw or "").splitlines():
        s = re.sub(r"^\s*[-*•]+\s*", "", ln).strip()
        s = re.sub(r"^#{1,4}\s*", "", s).strip()
        s = re.sub(r"^\*{1,2}(.+?)\*{1,2}$", r"\1", s).strip()
        if not s or len(s) < 3:
            continue
        if s.lower().startswith(("here is", "here are", "below is", "table of contents", "note:")):
            continue
        lines.append(s[:160])
    # Deduplicate while preserving order
    return list(dict.fromkeys(lines))[:20]


_DOC_TYPE_LABELS = {
    "review": "scientific review article",
    "research": "original IMRaD scientific research paper",
    "book_chapter": "scientific book chapter",
    "thesis": "academic dissertation / thesis",
}


@router.post("/toc")
async def generate_toc_from_papers(
    data: TocRequest,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    doc_label = _DOC_TYPE_LABELS.get((data.doc_type or "review").lower(), "scientific review article")
    topic = (data.title or "").strip() or doc_label.title()
    cfg = resolve_ai_config(db)

    corpus = "\n".join(
        f"[{i+1}] {p.title} ({p.year or 'n.d.'}) — {p.journal or '—'}\nAbstract: {(p.abstract or '')[:350]}"
        for i, p in enumerate(data.papers[:12])
    ) or "(No papers selected yet — tailor structure to the title and uploaded files.)"

    length_hint = ""
    if data.word_limit or data.page_count:
        parts = []
        if data.word_limit:
            parts.append(f"~{data.word_limit} words")
        if data.page_count:
            parts.append(f"~{data.page_count} pages")
        length_hint = f"Target document length: {', '.join(parts)}. Scale subsection depth appropriately.\n"

    src_snippet = (data.source_context or "").strip()[:3500]
    src_block = f"\nUPLOADED SOURCE MATERIALS (DOCX/PDF/PPTX excerpts):\n{src_snippet}\n" if src_snippet else ""

    if cfg["connected"]:
        prompt = (
            f"Design a journal/academic-ready, structured Table of Contents specifically tailored to a {doc_label} titled: '{topic}'.\n"
            f"{length_hint}"
            "Base the technical sections and subsections strictly on the themes, methods, data, formulations, and evidence found in the papers, uploaded materials, and gaps below.\n"
            "Rules:\n"
            "- Output ONLY the numbered headings/subheadings, ONE per line (e.g., '1. Introduction', '3.1 Mechanism of ...').\n"
            "- For research papers follow IMRaD flow; for book chapters include learning objectives, core subsections, tables/figures, key takeaways; for theses include chapters from Abstract through Appendices.\n"
            "- Include 10 to 18 lines depending on the target length.\n"
            "- Do NOT include explanations, intro sentences, markdown fences, or bullet symbols.\n\n"
            f"PAPERS:\n{corpus}\n"
            f"{src_block}\n"
            f"IDENTIFIED GAPS:\n{(data.identified_gaps or 'Not provided')[:1000]}\n\n"
            f"NOVELTY DIRECTIONS:\n{(data.novelty_opportunities or 'Not provided')[:800]}"
        )
        res = await generate_shree_response(prompt, db, [], feature_context=data.doc_type or "review-writing-xpert")
        headings = _parse_toc_lines(res.get("reply") or "")
        if len(headings) >= 5:
            return {
                "mode": "llm_generated",
                "provider": res.get("provider"),
                "model": res.get("model"),
                "toc": headings,
                "note": f"Tailored for {doc_label} from '{topic}', {len(data.papers)} paper(s)" + (" and uploaded files." if src_snippet else ".") + " Edit or add manual sections below.",
            }

    # Honest deterministic paper/source-based TOC fallback
    text_pool = " ".join([topic, src_snippet[:2000]] + [f"{p.title} {p.abstract or ''}" for p in data.papers[:15]])
    ignore = {
        "about", "based", "between", "class", "current", "effect", "effects", "from", "review",
        "study", "studies", "their", "these", "those", "using", "with", "drugs", "drug", "novel",
        "recent", "strategies", "improving", "approach", "approaches", "system", "systems",
        "method", "methods", "analysis", "results", "paper", "article", "within", "through",
        "however", "present", "various", "different", "potential", "properties", "also", "have",
        "were", "been", "that", "this", "into", "more", "most", "such", "high", "well", "showed",
    }
    freq: Dict[str, int] = {}
    for w in re.findall(r"[A-Za-z][A-Za-z0-9-]{4,}", text_pool):
        wl = w.lower()
        if wl in ignore:
            continue
        freq[wl] = freq.get(wl, 0) + 1
    top_terms = [k.title() for k, _ in sorted(freq.items(), key=lambda kv: kv[1], reverse=True)[:4]]

    t1 = top_terms[0] if len(top_terms) > 0 else "Core Mechanisms"
    t2 = top_terms[1] if len(top_terms) > 1 else "Formulation & Design"
    t3 = top_terms[2] if len(top_terms) > 2 else "Characterization & Evaluation"
    t4 = top_terms[3] if len(top_terms) > 3 else "Applications & Performance"

    dt = (data.doc_type or "review").lower()
    if dt == "research":
        toc_lines = [
            "1. Abstract and Keywords",
            f"2. Introduction and Rationale ({t1})",
            "2.1 Objectives and Hypotheses",
            f"3. Literature Background ({len(data.papers)} Selected Studies)",
            f"4. Materials and Methodology ({t2})",
            "4.1 Experimental Design and Statistical Analysis",
            f"5. Results ({t3}) [User-Supplied Data]",
            f"6. Discussion and Comparison ({t4})",
            "6.1 Limitations and Reproducibility",
            "7. Conclusion",
            "8. References",
        ]
    elif dt == "book_chapter":
        toc_lines = [
            "1. Chapter Overview and Learning Objectives",
            f"2. Introduction to {topic[:75]}",
            f"3. Fundamental Principles of {t1}",
            f"4. {t2} and Design Strategies",
            f"4.1 Key Mechanisms and {t3}",
            f"5. Applications, Case Studies and {t4}",
            "6. Challenges, Safety, and Regulatory Considerations",
            "7. Summary Tables and Figures",
            "8. Key Takeaways and Future Perspectives",
            "9. References",
        ]
    elif dt == "thesis":
        toc_lines = [
            "Preliminary Pages (Title, Declaration, Certificate, Acknowledgements)",
            "Abstract",
            "List of Tables, Figures and Abbreviations",
            f"Chapter 1: Introduction ({topic[:65]})",
            f"Chapter 2: Comprehensive Literature Review ({t1})",
            "Chapter 3: Research Gap, Aim and Specific Objectives",
            f"Chapter 4: Materials and Methodology ({t2})",
            f"Chapter 5: Experimental Results ({t3}) [User-Supplied Data]",
            f"Chapter 6: Discussion and Mechanistic Interpretation ({t4})",
            "Chapter 7: Conclusion and Future Scope",
            "References",
            "Appendices (Supplementary Data & Protocols)",
        ]
    else:
        toc_lines = [
            "1. Abstract and Keywords",
            f"2. Introduction and Scope of {topic[:80]}",
            f"3. Literature Search Strategy ({len(data.papers)} Selected Studies)",
            f"4. Scientific Background and {t1}",
            f"4.1 Principles and Mechanistic Overview of {t1}",
            f"5. {t2} and Key Advances",
            f"5.1 Recent Approaches and {t3}",
            f"6. Critical Comparison of Evidence and {t4}",
            "6.1 Safety, Stability, and Translational Challenges",
            "7. Research Gaps and Novelty Perspectives",
            "8. Future Outlook and Conclusion",
            "9. References",
        ]
    return {
        "mode": "local_structured",
        "provider": "local_extraction",
        "model": None,
        "toc": toc_lines,
        "note": (
            f"Generated locally for {doc_label} from recurring keywords in '{topic}', {len(data.papers)} paper(s)"
            + (" and uploaded files." if src_snippet else ".")
            + " Edit or add manual sections below before final submission."
        ),
    }


@router.post("/manuscript")
async def generate_manuscript_draft(
    data: ManuscriptRequest,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    if not data.toc:
        raise HTTPException(status_code=400, detail="Approve at least one Table of Contents section first.")

    doc_label = _DOC_TYPE_LABELS.get((data.doc_type or "review").lower(), "scientific review article")
    cfg = resolve_ai_config(db)
    refs_block = "\n".join(
        f"[{i+1}] {', '.join(p.authors[:3]) or 'Unknown'} ({p.year or 'n.d.'}). {p.title}. {p.journal or ''}. DOI: {p.doi or 'none'}"
        for i, p in enumerate(data.papers[:15])
    ) or "(No papers selected yet — insert verified citations before drafting claims.)"

    src_snippet = (data.source_context or "").strip()[:5000]
    src_block = f"\nUSER-UPLOADED SOURCE MATERIALS (DOCX/PDF/PPTX):\n{src_snippet}\n" if src_snippet else ""

    length_line = ""
    if data.word_limit or data.page_count:
        lp = []
        if data.word_limit:
            lp.append(f"target word limit: ~{data.word_limit} words")
        if data.page_count:
            lp.append(f"target length: ~{data.page_count} pages")
        length_line = (
            f"Length guidance: {'; '.join(lp)}. Distribute detail proportionally across the TOC headings "
            "(note: a single AI pass produces a structured draft constrained by provider token limits — expand individual chapters iteratively for very long documents).\n"
        )

    if cfg["connected"] and (data.papers or src_snippet):
        prompt = (
            f"Write an academic {doc_label} draft titled '{data.title}' using EXACTLY these section headings:\n"
            + "\n".join(f"- {h}" for h in data.toc)
            + f"\n\n{length_line}\nStrict rules:\n"
            "- Only cite papers listed below using [n] markers, and integrate facts directly from the uploaded source materials when provided.\n"
            "- NEVER invent DOIs, experimental numbers, lab results, p-values, statistical values, or unverified papers.\n"
            "- Use natural, varied academic human prose (avoid repetitive clichés like 'delve into' or 'plays a crucial role').\n"
            "- Where experimental data or full-text details are absent, insert '[Insert verified data / Verify against full text]' honestly.\n\n"
            f"REFERENCES:\n{refs_block}\n"
            f"{src_block}"
        )
        res = await generate_shree_response(prompt, db, [], feature_context=data.doc_type or "review-writing-xpert")
        return {
            "mode": "llm_draft",
            "provider": res.get("provider"),
            "model": res.get("model"),
            "manuscript": res["reply"],
            "note": (
                f"AI-assisted {doc_label} draft grounded in {len(data.papers)} paper(s)"
                + (" and uploaded DOCX/PDF/PPTX materials." if src_snippet else ".")
                + " Verify every claim and experimental value against primary sources before submission."
            ),
        }

    # Structured honest scaffold when no LLM or no selected papers/files
    per_sec = f" (~{max(80, data.word_limit // max(1, len(data.toc)))} words target)" if data.word_limit else ""
    scaffold_parts = [f"# {data.title}\n"]
    if data.word_limit or data.page_count:
        scaffold_parts.append(
            f"*Target: {data.word_limit or '—'} words · {data.page_count or '—'} page(s) · Type: {doc_label}*\n"
        )
    for h in data.toc:
        scaffold_parts.append(
            f"## {h}{per_sec}\n"
            f"[Draft this section for '{data.title}'. Ground every scientific statement in verified source papers using [n] citations and your uploaded source files.]\n"
        )
    scaffold_parts.append("## References\n" + refs_block)
    return {
        "mode": "structured_scaffold",
        "provider": "local_scaffold",
        "model": None,
        "manuscript": "\n".join(scaffold_parts),
        "note": (
            "Structured outline scaffold created locally (configure an LLM key or attach papers/source files for AI drafting). "
            "No citations or results were invented."
        ),
    }


def _extract_text_from_docx_bytes(content: bytes) -> str:
    with zipfile.ZipFile(io.BytesIO(content)) as zf:
        if "word/document.xml" not in zf.namelist():
            raise ValueError("Invalid DOCX archive (missing word/document.xml).")
        xml_bytes = zf.read("word/document.xml")
    root = ET.fromstring(xml_bytes)
    texts = [el.text for el in root.iter() if el.tag.endswith("}t") and el.text]
    return " ".join(texts)


def _extract_text_from_pptx_bytes(content: bytes) -> tuple[str, int]:
    """Extract readable text and slide count from a .pptx OOXML archive using Python stdlib."""
    with zipfile.ZipFile(io.BytesIO(content)) as zf:
        slide_names = [n for n in zf.namelist() if re.match(r"^ppt/slides/slide\d+\.xml$", n)]
        slide_names.sort(key=lambda n: int(re.search(r"(\d+)", n).group(1)))
        if not slide_names:
            raise ValueError("Invalid PPTX archive (no slides found).")
        chunks: List[str] = []
        for idx, name in enumerate(slide_names, 1):
            root = ET.fromstring(zf.read(name))
            texts = [el.text for el in root.iter() if el.tag.endswith("}t") and el.text]
            if texts:
                chunks.append(f"[Slide {idx}] " + " ".join(texts))
    return "\n".join(chunks), len(slide_names)


@router.post("/source-files/extract")
async def extract_dashboard_source_files(
    files: List[UploadFile] = File(...),
    user: User = Depends(require_subscription),
):
    if not files:
        raise HTTPException(status_code=400, detail="Select at least one DOCX, PDF, or PPTX file.")
    if len(files) > 10:
        raise HTTPException(status_code=400, detail="Upload up to 10 files at a time.")

    extracted: List[dict] = []
    errors: List[str] = []

    for f in files:
        fname = f.filename or "document"
        fl = fname.lower()
        content = await f.read()
        if len(content) > 25 * 1024 * 1024:
            errors.append(f"{fname}: Exceeds 25 MB limit.")
            continue
        try:
            if fl.endswith(".pdf"):
                reader = PdfReader(io.BytesIO(content))
                text = "\n".join((p.extract_text() or "") for p in reader.pages[:40])
                ftype = "PDF"
                unit_count = len(reader.pages)
                unit_label = "pages"
            elif fl.endswith(".docx"):
                text = _extract_text_from_docx_bytes(content)
                ftype = "DOCX"
                wc = len(text.split())
                unit_count = max(1, round(wc / 320))
                unit_label = "est. pages"
            elif fl.endswith(".pptx"):
                text, slide_count = _extract_text_from_pptx_bytes(content)
                ftype = "PPTX"
                unit_count = slide_count
                unit_label = "slides"
            elif fl.endswith(".ppt"):
                errors.append(f"{fname}: Legacy binary .ppt format cannot be parsed directly — save as .pptx or .pdf and re-upload.")
                continue
            elif fl.endswith(".txt") or fl.endswith(".md"):
                text = content.decode("utf-8", errors="ignore")
                ftype = "TXT"
                unit_count = max(1, round(len(text.split()) / 320))
                unit_label = "est. pages"
            else:
                errors.append(f"{fname}: Unsupported file type (upload PDF, DOCX, PPTX, or TXT).")
                continue
        except Exception as exc:
            errors.append(f"{fname}: Could not read file ({type(exc).__name__}).")
            continue

        clean_text = re.sub(r"[ \t]+", " ", text or "").strip()
        dois_found = list(dict.fromkeys(m.group(0).rstrip(".,;)") for m in re.finditer(r"10\.\d{4,9}/[-._;()/:A-Za-z0-9]+", clean_text)))
        extracted.append({
            "filename": fname,
            "file_type": ftype,
            "unit_count": unit_count,
            "unit_label": unit_label,
            "word_count": len(clean_text.split()),
            "char_count": len(clean_text),
            "dois_found": dois_found[:30],
            "doi_count": len(dois_found),
            "preview": clean_text[:400],
            "extracted_text": clean_text[:12000],
        })

    if not extracted and errors:
        raise HTTPException(status_code=400, detail="; ".join(errors))

    return {"uploaded_count": len(extracted), "errors": errors, "files": extracted}


@router.post("/references/extract")
async def extract_references_from_file(
    file: UploadFile = File(...),
    user: User = Depends(require_subscription),
):
    fname = (file.filename or "").lower()
    content = await file.read()
    if len(content) > 15 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File exceeds 15 MB limit.")

    try:
        if fname.endswith(".pdf"):
            reader = PdfReader(io.BytesIO(content))
            text = "\n".join((p.extract_text() or "") for p in reader.pages)
        elif fname.endswith(".docx"):
            text = _extract_text_from_docx_bytes(content)
        elif fname.endswith(".txt") or fname.endswith(".md"):
            text = content.decode("utf-8", errors="ignore")
        else:
            raise HTTPException(status_code=400, detail="Upload a PDF, DOCX, or TXT manuscript file.")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not read file: {type(exc).__name__}")

    dois_found = list(dict.fromkeys(m.group(0).rstrip(".,;)") for m in re.finditer(r"10\.\d{4,9}/[-._;()/:A-Za-z0-9]+", text)))
    in_text_numeric = re.findall(r"\[\d+(?:[,\s–-]+\d+)*\]", text)
    in_text_author = re.findall(r"\([A-Z][a-z]+(?:\s+et\s+al\.?)?,\s*(?:19|20)\d{2}\)", text)

    return {
        "filename": file.filename,
        "char_count": len(text),
        "extracted_text_preview": text[:1500],
        "dois_found": dois_found[:50],
        "doi_count": len(dois_found),
        "in_text_numeric_citations": len(in_text_numeric),
        "in_text_author_year_citations": len(in_text_author),
        "checklist": [
            {"check": "DOI extraction from manuscript", "status": "found" if dois_found else "none_found", "detail": f"{len(dois_found)} DOI(s) detected"},
            {"check": "In-text citations detected", "status": "found" if (in_text_numeric or in_text_author) else "warning", "detail": f"{len(in_text_numeric)} numeric, {len(in_text_author)} author-year"},
            {"check": "Duplicate DOIs", "status": "ok", "detail": "Deduplicated automatically"},
            {"check": "Metadata authenticity", "status": "manual_verify", "detail": "Verify each DOI via ReferenceXpert / Crossref before claiming authenticated"},
        ],
    }


@router.post("/references/format")
def format_review_references(data: FormatRefsRequest, user: User = Depends(require_subscription)):
    style = data.style.strip()
    if style not in SUPPORTED_STYLES:
        raise HTTPException(status_code=400, detail=f"Unsupported style: {style}")

    # Map extended journal styles cleanly to closest implemented formatter + honest label
    base_style_map = {
        "Vancouver": "VANCOUVER",
        "APA 7th Edition": "APA",
        "Harvard": "HARVARD",
        "IEEE": "IEEE",
        "ACS": "IEEE",
        "RSC": "VANCOUVER",
        "Nature": "VANCOUVER",
        "MDPI": "VANCOUVER",
        "Custom Style": "APA",
    }
    internal = base_style_map.get(style, "VANCOUVER")

    seen_dois = set()
    duplicates = []
    formatted = []
    unverified = 0
    for idx, p in enumerate(data.papers, 1):
        doi_norm = (p.doi or "").strip().lower()
        if doi_norm:
            if doi_norm in seen_dois:
                duplicates.append(doi_norm)
            seen_dois.add(doi_norm)
        if not doi_norm or p.is_sample:
            unverified += 1
        cit = format_citation(p.model_dump(), internal)
        formatted.append({
            "index": idx,
            "citation": f"[{idx}] {cit}" if style in {"Vancouver", "IEEE", "Nature", "MDPI", "ACS", "RSC"} else cit,
            "doi": p.doi or None,
            "verified_flag": "sample_unverified" if p.is_sample else ("has_doi_verify_metadata" if doi_norm else "missing_doi"),
        })
    return {
        "style": style,
        "count": len(formatted),
        "duplicates_detected": duplicates,
        "unverified_or_missing_doi_count": unverified,
        "citations": formatted,
    }


@router.post("/trust-audit")
def run_trust_audit(data: TrustAuditRequest, user: User = Depends(require_subscription)):
    text = data.manuscript.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Write or paste manuscript text before running the Trust Audit.")

    paragraphs = [p.strip() for p in re.split(r"\n{2,}", text) if len(p.strip()) >= 25]
    paper_tokens = [
        (i + 1, p, set(re.findall(r"[a-z]{4,}", f"{p.title} {p.abstract or ''}".lower())))
        for i, p in enumerate(data.papers)
    ]
    source_tokens = set(re.findall(r"[a-z]{4,}", (data.source_context or "").lower()))

    stop = {"that", "this", "with", "from", "have", "were", "been", "which", "their", "these", "those", "into", "also", "such", "more", "most", "using"}
    rows = []
    for idx, para in enumerate(paragraphs[:40], 1):
        p_words = {w for w in re.findall(r"[a-z]{4,}", para.lower()) if w not in stop}
        has_citation_marker = bool(re.search(r"\[\d+|10\.\d{4,9}/|\([A-Z][a-z]+,\s*\d{4}\)", para))
        best_match = None
        best_score = 0
        for pno, p_obj, toks in paper_tokens:
            overlap = len(p_words.intersection(toks - stop))
            if overlap > best_score:
                best_score = overlap
                best_match = (pno, p_obj, overlap)
        src_overlap = len(p_words.intersection(source_tokens - stop)) if source_tokens else 0

        # 5-category highlight classification matching the HTML legend
        pl = para.lower()
        if (best_match and best_score >= 4 and has_citation_marker) or src_overlap >= 5:
            tag = "Supported claim"
            color = "green"
        elif any(k in pl for k in ("solubility", "viscosity", "molecular", "stability", "ph ", "absorbance", "ra ", "parameter")):
            tag = "Scientific property"
            color = "blue"
        elif any(k in pl for k in ("found", "demonstrated", "increased", "decreased", "significant", "result", "showed")):
            tag = "Finding"
            color = "pink"
        elif any(k in pl for k in ("application", "clinical", "formulation", "delivery", "therapy", "industrial")):
            tag = "Application"
            color = "purple"
        else:
            tag = "Key concept"
            color = "yellow"

        matched_desc = (
            f"[{best_match[0]}] {best_match[1].title[:65]} · DOI: {best_match[1].doi or 'none'} ({best_score} keyword hits)"
            if best_match and best_score >= 3
            else (
                f"Uploaded source material (DOCX/PDF/PPTX) ({src_overlap} keyword hits)"
                if src_overlap >= 4
                else "No matching source paper or uploaded file in current selection"
            )
        )
        status_label = (
            "Trace matched"
            if ((best_match and best_score >= 4 and has_citation_marker) or src_overlap >= 5)
            else ("Needs citation" if not has_citation_marker else "Verify full text")
        )

        rows.append({
            "element": f"Paragraph {idx}",
            "excerpt": para[:180] + ("…" if len(para) > 180 else ""),
            "has_citation_marker": has_citation_marker,
            "matched_source": matched_desc,
            "status": status_label,
            "highlight_color": color,
            "highlight_label": tag,
        })

    # Include non-text elements checklist
    element_summary = [
        {"element": f"Figures ({data.figures_count})", "status": "Attached — verify captions" if data.figures_count else "Awaiting figure"},
        {"element": f"Tables ({data.tables_count})", "status": "Attached — verify provenance" if data.tables_count else "Awaiting table"},
        {"element": f"Flowcharts ({data.flowcharts_count})", "status": "Attached — verify steps" if data.flowcharts_count else "Awaiting flowchart"},
        {"element": f"References ({len(data.papers)})", "status": "Verify DOIs before submit" if data.papers else "Awaiting references"},
    ]

    return {
        "disclaimer": "Keyword/citation traceability check only — human authors must confirm every claim against full-text papers.",
        "paragraphs_audited": len(rows),
        "trace_matched_count": sum(1 for r in rows if r["status"] == "Trace matched"),
        "needs_citation_count": sum(1 for r in rows if r["status"] == "Needs citation"),
        "rows": rows,
        "element_summary": element_summary,
    }


def _build_minimal_docx(title: str, lines: List[str]) -> bytes:
    """Create a real, standards-compliant .docx OOXML document using Python stdlib only."""
    paras_xml = []
    # Title
    paras_xml.append(
        f'<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>'
        f'<w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t xml:space="preserve">{xml_escape(title)}</w:t></w:r></w:p>'
    )
    for line in lines:
        if line.startswith("## "):
            txt = line[3:].strip()
            paras_xml.append(
                f'<w:p><w:r><w:rPr><w:b/><w:sz w:val="26"/></w:rPr><w:t xml:space="preserve">{xml_escape(txt)}</w:t></w:r></w:p>'
            )
        else:
            paras_xml.append(
                f'<w:p><w:r><w:t xml:space="preserve">{xml_escape(line)}</w:t></w:r></w:p>'
            )

    doc_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f'<w:body>{"".join(paras_xml)}<w:sectPr/></w:body></w:document>'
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


@router.post("/export/docx")
def export_review_docx(data: ExportDocxRequest, user: User = Depends(require_subscription)):
    lines: List[str] = []
    if data.toc:
        lines.append("## Table of Contents")
        lines.extend(data.toc)
        lines.append("")
    if data.manuscript:
        lines.extend(data.manuscript.splitlines())
    if data.figures:
        lines.append("")
        lines.append("## Figures")
        lines.extend(data.figures)
    if data.tables:
        lines.append("")
        lines.append("## Tables")
        lines.extend(data.tables)
    if data.references:
        lines.append("")
        lines.append("## References")
        lines.extend(data.references)

    docx_bytes = _build_minimal_docx(data.title or "Review Manuscript", lines)
    return Response(
        content=docx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": 'attachment; filename="review-manuscript.docx"'},
    )


@router.post("/export/pdf")
def export_review_pdf(data: ExportDocxRequest, user: User = Depends(require_subscription)):
    sections = []
    if data.toc:
        sections.append({"heading": "Table of Contents", "content": "\n".join(data.toc)})
    if data.manuscript:
        sections.append({"heading": "Manuscript", "content": data.manuscript})
    if data.figures:
        sections.append({"heading": "Figures & Captions", "content": "\n".join(data.figures)})
    if data.tables:
        sections.append({"heading": "Tables", "content": "\n".join(data.tables)})
    if data.references:
        sections.append({"heading": "References", "content": "\n".join(data.references)})
    pdf = build_document_pdf(data.title or "Review Manuscript", "Science Xpert.AI — ReviewWritingXpert Export", sections)
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="review-manuscript.pdf"'},
    )


class DiagramConceptRequest(BaseModel):
    title: str = "Scientific Diagram"
    instructions: str = Field(..., min_length=3, max_length=3000)


@router.post("/diagram/concept")
async def generate_diagram_concept(
    data: DiagramConceptRequest,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    """Turn free-text scientific mechanism/workflow instructions into original editable diagram nodes."""
    cfg = resolve_ai_config(db)
    if cfg["connected"]:
        prompt = (
            f"Convert the scientific diagram redesign instructions below for '{data.title}' into 4 to 8 sequential original flowchart steps.\n"
            "Output ONLY one line per step using the exact format: KIND|LABEL\n"
            "Where KIND is one of: start, process, decision, output\n"
            "And LABEL is a concise scientific step label (max 38 characters). No extra text or markdown.\n\n"
            f"INSTRUCTIONS:\n{data.instructions}"
        )
        res = await generate_shree_response(prompt, db, [], feature_context="diagram-xpert")
        nodes = []
        for idx, line in enumerate((res.get("reply") or "").splitlines()):
            s = re.sub(r"^[-*•\d.)\s]+", "", line).strip()
            if "|" not in s:
                continue
            k, lbl = s.split("|", 1)
            k = k.strip().lower()
            if k not in {"start", "process", "decision", "output"}:
                k = "start" if idx == 0 else "process"
            lbl = lbl.strip()[:42]
            if lbl:
                nodes.append({"id": f"ai-{idx}", "label": lbl, "kind": k})
        if len(nodes) >= 2:
            if nodes[0]["kind"] not in {"start", "process"}:
                nodes[0]["kind"] = "start"
            return {
                "mode": "llm_generated",
                "provider": res.get("provider"),
                "model": res.get("model"),
                "nodes": nodes[:10],
            }

    # Honest local deterministic parser
    raw_parts = re.split(r"->|→|\n|;|(?:\bthen\b)", data.instructions, flags=re.IGNORECASE)
    parts = [re.sub(r"\s+", " ", p).strip(" .,-•") for p in raw_parts if p and len(p.strip()) >= 3]
    if not parts:
        parts = [data.title[:38] or "Start", "Process Step", "Validation", "Final Output"]
    nodes = [
        {
            "id": f"loc-{i}",
            "label": lbl[:42],
            "kind": "start" if i == 0 else ("output" if i == len(parts[:10]) - 1 else ("decision" if "?" in lbl else "process")),
        }
        for i, lbl in enumerate(parts[:10])
    ]
    return {"mode": "local_parsed", "provider": "local_parser", "model": None, "nodes": nodes}


class DiagramImageRequest(BaseModel):
    title: str = "Scientific Illustration"
    prompt: str = Field(..., min_length=4, max_length=2000)
    diagram_style: str = "Graphical Abstract"
    background: str = "White journal background"
    aspect_ratio: str = "16:9"
    reference_context: str = ""
    seed: Optional[int] = None


def _resolve_image_provider_config(db: Session) -> Dict[str, str]:
    import os

    row = db.query(AppConfig).filter(AppConfig.key == "image_settings").first()
    raw = row.value_json if (row and isinstance(row.value_json, dict)) else {}
    provider = (raw.get("provider") or "pollinations_free").lower().strip()
    if provider not in {"pollinations_free", "cloudflare", "openai", "huggingface", "gemini", "disabled"}:
        provider = "pollinations_free"
    model = (raw.get("model") or "").strip()
    account_id = (raw.get("account_id") or "").strip() or os.getenv("CLOUDFLARE_ACCOUNT_ID", "").strip()
    api_key = decrypt_secret(raw.get("api_key_enc") or "")
    if not api_key and provider == "cloudflare":
        api_key = os.getenv("CLOUDFLARE_API_TOKEN", "").strip()
    # Optionally reuse saved LLM key if matching provider and no dedicated image key entered
    if not api_key and provider in {"openai", "gemini"}:
        ai_cfg = resolve_ai_config(db)
        if ai_cfg.get("provider") == provider and ai_cfg.get("api_key"):
            api_key = ai_cfg["api_key"]
    return {"provider": provider, "model": model, "account_id": account_id, "api_key": api_key}


@router.get("/diagram/image-status")
def diagram_image_status(user: User = Depends(require_subscription), db: Session = Depends(get_db)):
    cfg = _resolve_image_provider_config(db)
    if cfg["provider"] == "pollinations_free":
        ready = True
    elif cfg["provider"] == "cloudflare":
        ready = bool(cfg["api_key"] and cfg["account_id"])
    else:
        ready = cfg["provider"] != "disabled" and bool(cfg["api_key"])
    return {
        "provider": cfg["provider"],
        "model": cfg["model"] or (
            "flux" if cfg["provider"] == "pollinations_free"
            else ("@cf/black-forest-labs/flux-1-schnell" if cfg["provider"] == "cloudflare"
            else ("dall-e-3" if cfg["provider"] == "openai"
            else ("black-forest-labs/FLUX.1-schnell" if cfg["provider"] == "huggingface"
            else ("imagen-3.0-generate-002" if cfg["provider"] == "gemini" else ""))))
        ),
        "ready": ready,
        "account_id_configured": bool(cfg["account_id"]) if cfg["provider"] == "cloudflare" else None,
    }


@router.post("/diagram/generate-image")
async def generate_scientific_diagram_image(
    data: DiagramImageRequest,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    import base64
    import random

    cfg = _resolve_image_provider_config(db)
    provider = cfg["provider"]
    if provider == "disabled":
        raise HTTPException(status_code=503, detail="Image generation is currently disabled by Admin settings.")

    dims_map = {
        "16:9": (1024, 576, "1792x1024"),
        "4:3": (1024, 768, "1024x1024"),
        "1:1": (1024, 1024, "1024x1024"),
    }
    width, height, openai_size = dims_map.get(data.aspect_ratio, (1024, 576, "1792x1024"))
    seed_val = int(data.seed) if data.seed is not None else random.randint(1000, 999999)

    base_prompt = (
        f"High-resolution scientific publication illustration ({data.diagram_style}). "
        f"Subject: {data.title}. Description: {data.prompt.strip()}. "
        f"{('Additional visual instructions: ' + data.reference_context.strip()[:300] + '. ') if data.reference_context.strip() else ''}"
        f"Background: {data.background}. "
        "Style: crisp textbook pharmaceutical and biomedical illustration, clean edges, balanced layout, high detail, "
        "no watermarks, no signatures, no garbled text, professional peer-reviewed journal aesthetic."
    )

    # Optionally enhance prompt cleanly using connected LLM for sharper visual composition
    final_prompt = base_prompt
    ai_cfg = resolve_ai_config(db)
    if ai_cfg["connected"]:
        try:
            refine_msg = (
                "Rewrite the scientific illustration request below into ONE concise, vivid image-generation prompt (max 85 words). "
                "Focus on visual objects, colors, spatial layout, lighting, and clean scientific style. Avoid asking for long text paragraphs or labels. "
                "Output ONLY the prompt.\n\n"
                + base_prompt
            )
            r_ai = await generate_shree_response(refine_msg, db, [], feature_context="diagram-xpert")
            candidate = (r_ai.get("reply") or "").strip().strip('"')
            if 20 <= len(candidate) <= 750 and not candidate.startswith("⚠️"):
                final_prompt = candidate
        except Exception:
            pass

    async with httpx.AsyncClient(timeout=55.0, follow_redirects=True) as client:
        if provider == "pollinations_free":
            model_name = cfg["model"] or "flux"
            url = f"https://image.pollinations.ai/prompt/{quote_plus(final_prompt)}"
            try:
                r = await client.get(
                    url,
                    params={"width": width, "height": height, "seed": seed_val, "model": model_name, "nologo": "true"},
                )
                r.raise_for_status()
                ctype = (r.headers.get("content-type") or "image/jpeg").split(";")[0].strip()
                if not ctype.startswith("image/") or len(r.content) < 1000:
                    raise HTTPException(status_code=502, detail="Image service returned an invalid response. Please try again.")
                img_bytes = r.content
                mime_type = ctype
            except HTTPException:
                raise
            except Exception as exc:
                raise HTTPException(status_code=502, detail=f"Image generation failed ({type(exc).__name__}). Retry or configure OpenAI/Hugging Face key in Admin.")

        elif provider == "cloudflare":
            clean_acc = cfg["account_id"].strip()
            clean_tok = cfg["api_key"].strip()
            if clean_tok.lower().startswith("bearer "):
                clean_tok = clean_tok[7:].strip()
            if not clean_acc or not clean_tok:
                raise HTTPException(
                    status_code=400,
                    detail="Cloudflare Account ID or API Token missing. Set both in Admin Console → AI & API keys → Image generation provider.",
                )
            if clean_tok.startswith("cfk_"):
                raise HTTPException(
                    status_code=400,
                    detail=(
                        "You saved a Cloudflare Global API Key (cfk_...), which cannot be used with Bearer authentication "
                        "for Workers AI. Create a scoped API Token (cfut_... or cfat_...) under Cloudflare Dashboard → "
                        "My Profile → API Tokens → Workers AI template, then paste it in Admin Console."
                    ),
                )
            model_name = cfg["model"] or "@cf/black-forest-labs/flux-1-schnell"
            cf_url = f"https://api.cloudflare.com/client/v4/accounts/{clean_acc}/ai/run/{model_name}"
            cf_payload: Dict[str, Any] = {"prompt": final_prompt[:2048]}
            if "flux" in model_name.lower():
                cf_payload["steps"] = 4
                cf_payload["seed"] = seed_val
            else:
                cf_payload["width"] = width
                cf_payload["height"] = height
            try:
                r = await client.post(
                    cf_url,
                    headers={
                        "Authorization": f"Bearer {clean_tok}",
                        "Content-Type": "application/json",
                    },
                    json=cf_payload,
                )
                r.raise_for_status()
                ctype = (r.headers.get("content-type") or "").split(";")[0].strip().lower()
                if ctype.startswith("image/"):
                    img_bytes = r.content
                    mime_type = ctype
                else:
                    body_json = r.json()
                    b64_data = (body_json.get("result") or {}).get("image")
                    if not b64_data:
                        cf_errs = body_json.get("errors") or []
                        msg_err = cf_errs[0].get("message") if cf_errs else "No image returned."
                        raise HTTPException(status_code=502, detail=f"Cloudflare Workers AI error: {msg_err}")
                    img_bytes = base64.b64decode(b64_data)
                    mime_type = "image/jpeg" if "flux" in model_name.lower() else "image/png"
            except HTTPException:
                raise
            except httpx.HTTPStatusError as exc:
                detail_msg = f"Cloudflare Workers AI HTTP {exc.response.status_code}."
                try:
                    cf_e = exc.response.json().get("errors") or []
                    if cf_e and cf_e[0].get("message"):
                        detail_msg += f" {cf_e[0]['message']}"
                except Exception:
                    pass
                raise HTTPException(status_code=502, detail=detail_msg)
            except Exception as exc:
                raise HTTPException(status_code=502, detail=f"Cloudflare Workers AI error ({type(exc).__name__}). Verify Account ID, API Token & model.")

        elif provider == "openai":
            if not cfg["api_key"]:
                raise HTTPException(status_code=400, detail="OpenAI API key missing. Set it in Admin Console → AI & API keys.")
            model_name = cfg["model"] or "dall-e-3"
            try:
                payload: Dict[str, Any] = {"model": model_name, "prompt": final_prompt, "n": 1, "size": openai_size if model_name == "dall-e-3" else "1024x1024"}
                if model_name == "dall-e-3":
                    payload["response_format"] = "b64_json"
                r = await client.post(
                    "https://api.openai.com/v1/images/generations",
                    headers={"Authorization": f"Bearer {cfg['api_key']}"},
                    json=payload,
                )
                r.raise_for_status()
                b64_data = r.json()["data"][0].get("b64_json")
                if not b64_data:
                    raise HTTPException(status_code=502, detail="OpenAI did not return image bytes.")
                img_bytes = base64.b64decode(b64_data)
                mime_type = "image/png"
            except HTTPException:
                raise
            except Exception as exc:
                raise HTTPException(status_code=502, detail=f"OpenAI image error ({type(exc).__name__}). Verify API key & model.")

        elif provider == "huggingface":
            if not cfg["api_key"]:
                raise HTTPException(status_code=400, detail="Hugging Face token missing. Set it in Admin Console → AI & API keys.")
            model_name = cfg["model"] or "black-forest-labs/FLUX.1-schnell"
            try:
                r = await client.post(
                    f"https://api-inference.huggingface.co/models/{model_name}",
                    headers={"Authorization": f"Bearer {cfg['api_key']}"},
                    json={"inputs": final_prompt},
                )
                r.raise_for_status()
                ctype = (r.headers.get("content-type") or "image/jpeg").split(";")[0].strip()
                if not ctype.startswith("image/"):
                    raise HTTPException(status_code=502, detail="Hugging Face model returned non-image payload (it may be warming up — retry).")
                img_bytes = r.content
                mime_type = ctype
            except HTTPException:
                raise
            except Exception as exc:
                raise HTTPException(status_code=502, detail=f"Hugging Face image error ({type(exc).__name__}).")

        elif provider == "gemini":
            if not cfg["api_key"]:
                raise HTTPException(status_code=400, detail="Gemini API key missing. Set it in Admin Console → AI & API keys.")
            model_name = cfg["model"] or "imagen-3.0-generate-002"
            try:
                r = await client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:predict",
                    params={"key": cfg["api_key"]},
                    json={
                        "instances": [{"prompt": final_prompt}],
                        "parameters": {"sampleCount": 1, "aspectRatio": data.aspect_ratio},
                    },
                )
                r.raise_for_status()
                preds = r.json().get("predictions") or []
                b64_data = preds[0].get("bytesBase64Encoded") if preds else None
                if not b64_data:
                    raise HTTPException(status_code=502, detail="Gemini Imagen did not return image bytes.")
                img_bytes = base64.b64decode(b64_data)
                mime_type = "image/png"
            except HTTPException:
                raise
            except Exception as exc:
                raise HTTPException(status_code=502, detail=f"Gemini Imagen error ({type(exc).__name__}).")
        else:
            raise HTTPException(status_code=400, detail=f"Unsupported provider: {provider}")

    return {
        "provider": provider,
        "model": model_name,
        "mime_type": mime_type,
        "width": width,
        "height": height,
        "seed": seed_val,
        "enhanced_prompt": final_prompt,
        "image_base64": base64.b64encode(img_bytes).decode("ascii"),
    }


# ===== Kroki.io Vector Diagram Engine (Mermaid, Graphviz, PlantUML, D2, etc.) =====
_KROKI_ENGINES = {
    "mermaid": "Mermaid",
    "graphviz": "Graphviz (DOT)",
    "plantuml": "PlantUML",
    "d2": "D2",
    "blockdiag": "BlockDiag",
    "actdiag": "ActDiag",
    "seqdiag": "SeqDiag",
    "pikchr": "Pikchr",
    "svgbob": "Svgbob",
    "nomnoml": "Nomnoml",
    "erd": "ERD",
    "c4plantuml": "C4 PlantUML",
    "wavedrom": "WaveDrom",
    "vega": "Vega",
    "vegalite": "Vega-Lite",
}

_KROKI_STARTERS = {
    "mermaid": (
        "flowchart LR\n"
        "  A[API + Lipid Phase] --> B[Hot Homogenization]\n"
        "  B --> C{Particle Size < 200 nm?}\n"
        "  C -- Yes --> D[Lyophilization]\n"
        "  C -- No --> B\n"
        "  D --> E[Characterization & Assay]"
    ),
    "graphviz": (
        "digraph G {\n"
        "  rankdir=LR;\n"
        "  node [shape=box, style=\"rounded,filled\", fillcolor=\"#e0f2fe\", color=\"#0284c7\"];\n"
        "  API -> Preformulation -> Formulation -> Validation -> Submission;\n"
        "}"
    ),
    "plantuml": (
        "@startuml\n"
        "participant Analyst\n"
        "participant \"UV-Vis\" as UV\n"
        "participant Software\n"
        "Analyst -> UV : Scan Standards (2-10 ug/mL)\n"
        "UV --> Analyst : Triplicate Absorbance\n"
        "Analyst -> Software : Regression & ICH Validation\n"
        "Software --> Analyst : R2, Accuracy, LOD/LOQ Report\n"
        "@enduml"
    ),
    "d2": (
        "direction: right\n"
        "drug: Drug (Poorly Soluble)\n"
        "poly: Carrier Polymer\n"
        "hsp: HSP Screening (Ra < 4)\n"
        "asd: Amorphous Solid Dispersion\n"
        "drug -> hsp\n"
        "poly -> hsp\n"
        "hsp -> asd: Enhanced Dissolution"
    ),
}


class KrokiRenderRequest(BaseModel):
    diagram_type: str = Field("mermaid", max_length=40)
    source: str = Field(..., min_length=3, max_length=40000)
    output_format: str = Field("svg", max_length=10)


class KrokiAiDraftRequest(BaseModel):
    title: str = Field("Scientific Workflow", max_length=200)
    prompt: str = Field(..., min_length=5, max_length=2000)
    diagram_type: str = Field("mermaid", max_length=40)


@router.get("/diagram/kroki-engines")
def list_kroki_engines(user: User = Depends(require_subscription)):
    return {
        "engines": [{"id": k, "label": v} for k, v in _KROKI_ENGINES.items()],
        "default_base_url": "https://kroki.io",
    }


@router.post("/diagram/kroki-render")
async def render_kroki_diagram(
    data: KrokiRenderRequest,
    user: User = Depends(require_subscription),
):
    import base64
    import os

    dtype = data.diagram_type.strip().lower()
    fmt = data.output_format.strip().lower()
    if dtype not in _KROKI_ENGINES:
        raise HTTPException(status_code=400, detail=f"Unsupported Kroki engine: {dtype}")
    if fmt not in {"svg", "png"}:
        raise HTTPException(status_code=400, detail="Output format must be 'svg' or 'png'.")

    base_url = os.getenv("KROKI_BASE_URL", "https://kroki.io").strip().rstrip("/")
    url = f"{base_url}/{dtype}/{fmt}"

    try:
        async with httpx.AsyncClient(timeout=25.0, follow_redirects=True) as client:
            r = await client.post(
                url,
                content=data.source.encode("utf-8"),
                headers={"Content-Type": "text/plain; charset=utf-8"},
            )
        if r.status_code != 200:
            err_txt = (r.text or "").strip()[:300]
            raise HTTPException(
                status_code=400 if r.status_code == 400 else 502,
                detail=f"Kroki render error ({r.status_code}): {err_txt or 'Check diagram syntax.'}",
            )
        mime = "image/svg+xml" if fmt == "svg" else "image/png"
        return {
            "diagram_type": dtype,
            "output_format": fmt,
            "mime_type": mime,
            "size_bytes": len(r.content),
            "base64": base64.b64encode(r.content).decode("ascii"),
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Could not reach Kroki ({type(exc).__name__}). Check internet connectivity.")


@router.post("/diagram/kroki-ai-draft")
async def ai_draft_kroki_code(
    data: KrokiAiDraftRequest,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    dtype = data.diagram_type.strip().lower()
    if dtype not in _KROKI_ENGINES:
        raise HTTPException(status_code=400, detail=f"Unsupported Kroki engine: {dtype}")

    ai_cfg = resolve_ai_config(db)
    if not ai_cfg["connected"]:
        starter = _KROKI_STARTERS.get(dtype, _KROKI_STARTERS["mermaid"])
        return {
            "mode": "template",
            "diagram_type": dtype,
            "source": starter,
            "note": "No LLM key configured in Admin Console — loaded starter template. Edit it or configure an LLM key for AI-generated diagram code.",
        }

    prompt = (
        f"Generate ONLY valid {_KROKI_ENGINES[dtype]} ({dtype}) diagram source code for Kroki.io.\n"
        f"Title: {data.title}\n"
        f"Description: {data.prompt}\n\n"
        "STRICT RULES:\n"
        "- Output ONLY raw diagram code — NO explanation, NO markdown prose.\n"
        "- Keep node labels concise and clean (avoid special quotes/unbalanced brackets).\n"
        "- Make it publication-ready for a pharmaceutical / scientific research paper."
    )
    res = await generate_shree_response(prompt, db, [], feature_context="diagram-xpert")
    raw_code = (res.get("reply") or "").strip()
    # Strip ```lang ... ``` markdown fences if LLM wrapped the output
    m_fence = re.search(r"```[a-zA-Z0-9_-]*\s*\n(.*?)```", raw_code, flags=re.S)
    code = m_fence.group(1).strip() if m_fence else raw_code.strip("`").strip()
    if len(code) < 5 or code.startswith("⚠️"):
        code = _KROKI_STARTERS.get(dtype, _KROKI_STARTERS["mermaid"])
        return {
            "mode": "template",
            "diagram_type": dtype,
            "source": code,
            "note": "AI did not return valid diagram syntax — loaded starter template instead.",
        }
    return {
        "mode": "ai_generated",
        "provider": res.get("provider"),
        "model": res.get("model"),
        "diagram_type": dtype,
        "source": code,
        "note": f"Generated with {res.get('provider')} ({res.get('model')}).",
    }
