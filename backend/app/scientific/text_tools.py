"""Real text analysis, similarity checking, PDF paper extraction, and citation formatting engines.

Strictly avoids fabricated scores, fabricated references, or ungrounded claims.
"""
import io
import math
import re
from collections import Counter
from typing import Any, Dict, List, Optional, Set, Tuple

from pypdf import PdfReader


def _tokenize(text: str) -> List[str]:
    return re.findall(r"[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*", text.lower())


def _split_sentences(text: str) -> List[str]:
    parts = re.split(r"(?<=[.!?])\s+|\n+", text.strip())
    return [p.strip() for p in parts if len(p.strip()) >= 8]


def _ngrams(tokens: List[str], n: int = 5) -> Set[Tuple[str, ...]]:
    if len(tokens) < n:
        return set()
    return {tuple(tokens[i : i + n]) for i in range(len(tokens) - n + 1)}


def analyze_writing_and_similarity(
    text: str,
    sources: Optional[List[Dict[str, str]]] = None,
    ngram_size: int = 5,
) -> Dict[str, Any]:
    """Transparent lexical/statistical writing analysis + real n-gram & cosine similarity vs provided sources.

    IMPORTANT: Clearly distinguishes heuristic writing pattern indicators from conclusive
    AI detection, and reports similarity ONLY against provided comparison texts.
    """
    cleaned = text.strip()
    if len(cleaned) < 20:
        raise ValueError("Please provide at least 20 characters of text for analysis.")

    tokens = _tokenize(cleaned)
    sentences = _split_sentences(cleaned)
    sent_lengths = [len(_tokenize(s)) for s in sentences] or [len(tokens)]
    word_count = len(tokens)
    unique_words = len(set(tokens))
    ttr = unique_words / word_count if word_count > 0 else 0.0

    mean_sl = sum(sent_lengths) / len(sent_lengths)
    var_sl = sum((l - mean_sl) ** 2 for l in sent_lengths) / max(len(sent_lengths), 1)
    sd_sl = math.sqrt(var_sl)
    cv_sl = (sd_sl / mean_sl) if mean_sl > 0 else 0.0  # burstiness proxy

    # Common formulaic transition words often inspected in style checks
    formulaic_phrases = [
        "furthermore", "moreover", "in conclusion", "it is worth noting",
        "plays a crucial role", "comprehensive overview", "delve into",
        "significant impact", "in summary", "additionally", "consequently",
    ]
    lower = cleaned.lower()
    phrase_hits = []
    for ph in formulaic_phrases:
        cnt = lower.count(ph)
        if cnt > 0:
            phrase_hits.append({"phrase": ph, "count": cnt})

    # Transparent uniformity score (NOT a conclusive AI probability)
    uniformity_index = max(0.0, min(100.0, (1.0 - min(cv_sl, 1.0)) * 55.0 + min(len(phrase_hits) * 6.0, 25.0) + max(0.0, (0.55 - ttr) * 40.0)))

    # Real comparison against user-provided source texts
    source_results = []
    highlighted_sentences: List[Dict[str, Any]] = []
    overall_matched_tokens: Set[str] = set()
    overall_max_ngram_overlap = 0.0
    doc_ngrams = _ngrams(tokens, ngram_size)
    doc_tf = Counter(tokens)

    if sources:
        doc_norm = math.sqrt(sum(v * v for v in doc_tf.values())) or 1.0
        for src in sources:
            s_text = (src.get("text") or "").strip()
            s_label = (src.get("label") or "Source").strip()
            if not s_text:
                continue
            s_tokens = _tokenize(s_text)
            s_ngrams = _ngrams(s_tokens, ngram_size)
            shared_ngrams = doc_ngrams.intersection(s_ngrams)
            ngram_overlap_pct = (len(shared_ngrams) / len(doc_ngrams) * 100.0) if doc_ngrams else 0.0
            overall_max_ngram_overlap = max(overall_max_ngram_overlap, ngram_overlap_pct)

            s_tf = Counter(s_tokens)
            dot = sum(doc_tf[k] * s_tf[k] for k in set(doc_tf).intersection(s_tf))
            s_norm = math.sqrt(sum(v * v for v in s_tf.values())) or 1.0
            cosine_pct = (dot / (doc_norm * s_norm)) * 100.0

            matched_sents = []
            for sent in sentences:
                st = _tokenize(sent)
                sn = _ngrams(st, min(ngram_size, max(3, len(st))))
                if sn and any(g in s_ngrams for g in sn):
                    matched_sents.append(sent)
                    highlighted_sentences.append({"sentence": sent, "reason": f"Exact {ngram_size}-gram overlap with '{s_label}'", "type": "similarity"})
                    overall_matched_tokens.update(st)

            source_results.append(
                {
                    "label": s_label,
                    "source_word_count": len(s_tokens),
                    "shared_ngrams": len(shared_ngrams),
                    "ngram_overlap_pct": round(ngram_overlap_pct, 2),
                    "cosine_similarity_pct": round(cosine_pct, 2),
                    "matched_sentences_count": len(matched_sents),
                }
            )

    # Also highlight sentences containing formulaic transitions
    for sent in sentences:
        sl = sent.lower()
        found_ph = [p["phrase"] for p in phrase_hits if p["phrase"] in sl]
        if found_ph and not any(h["sentence"] == sent for h in highlighted_sentences):
            highlighted_sentences.append(
                {
                    "sentence": sent,
                    "reason": f"Formulaic phrasing indicator: {', '.join(found_ph)}",
                    "type": "style_indicator",
                }
            )

    return {
        "disclaimer": (
            "Heuristic analysis only: AI writing detectors cannot conclusively prove whether text was AI-generated. "
            "Similarity scores are computed strictly against the reference texts you supplied — no external web or journal plagiarism database was queried."
        ),
        "metrics": {
            "word_count": word_count,
            "unique_words": unique_words,
            "sentence_count": len(sentences),
            "avg_sentence_length": round(mean_sl, 2),
            "sentence_length_sd": round(sd_sl, 2),
            "sentence_burstiness_cv": round(cv_sl, 3),
            "lexical_diversity_ttr": round(ttr, 3),
            "style_uniformity_index": round(uniformity_index, 1),
        },
        "ai_writing_pattern_analysis": {
            "label": "Heuristic Stylistic Uniformity Assessment (NOT conclusive AI detection)",
            "uniformity_band": (
                "High stylistic uniformity" if uniformity_index >= 60 else
                "Moderate stylistic uniformity" if uniformity_index >= 35 else
                "Varied human-like sentence rhythm"
            ),
            "formulaic_phrases_detected": phrase_hits,
        },
        "similarity_analysis": {
            "engine": f"Local {ngram_size}-gram overlap + Bag-of-Words Cosine Similarity",
            "sources_compared": len(source_results),
            "max_ngram_overlap_pct": round(overall_max_ngram_overlap, 2) if source_results else None,
            "source_results": source_results,
            "note": (
                "Computed strictly against provided comparison texts."
                if source_results
                else "No comparison source texts were provided, so no similarity percentage is reported."
            ),
        },
        "highlighted_sections": highlighted_sentences[:40],
    }


def extract_pdf_paper_structure(pdf_bytes: bytes) -> Dict[str, Any]:
    """Extract real text and academic sections from an uploaded PDF file."""
    reader = PdfReader(io.BytesIO(pdf_bytes))
    num_pages = len(reader.pages)
    pages_text: List[str] = []
    for idx, page in enumerate(reader.pages):
        try:
            txt = page.extract_text() or ""
        except Exception:
            txt = ""
        pages_text.append(txt)

    full_text = "\n\n".join(pages_text).strip()
    if not full_text:
        return {
            "page_count": num_pages,
            "char_count": 0,
            "full_text": "",
            "sections": {},
            "table_mentions": [],
            "key_findings": [],
            "limitations": [],
            "research_questions": [],
            "warning": "No selectable text could be extracted. This PDF may be scanned images requiring OCR.",
        }

    # Regex section detection
    heading_patterns = [
        ("abstract", r"(?im)^\s*(?:abstract)\s*[:.]?\s*$"),
        ("introduction", r"(?im)^\s*(?:\d+\.?\s*)?(?:introduction|background)\s*[:.]?\s*$"),
        ("methodology", r"(?im)^\s*(?:\d+\.?\s*)?(?:methods|methodology|materials\s+and\s+methods|experimental(?:\s+section)?)\s*[:.]?\s*$"),
        ("results", r"(?im)^\s*(?:\d+\.?\s*)?(?:results|results\s+and\s+discussion|findings)\s*[:.]?\s*$"),
        ("discussion", r"(?im)^\s*(?:\d+\.?\s*)?(?:discussion)\s*[:.]?\s*$"),
        ("conclusion", r"(?im)^\s*(?:\d+\.?\s*)?(?:conclusion|conclusions|summary)\s*[:.]?\s*$"),
        ("references", r"(?im)^\s*(?:\d+\.?\s*)?(?:references|bibliography)\s*[:.]?\s*$"),
    ]

    matches: List[Tuple[int, int, str]] = []
    for sec_name, pat in heading_patterns:
        for m in re.finditer(pat, full_text):
            matches.append((m.start(), m.end(), sec_name))
    matches.sort(key=lambda x: x[0])

    sections: Dict[str, str] = {}
    for i, (start, end, name) in enumerate(matches):
        next_start = matches[i + 1][0] if i + 1 < len(matches) else len(full_text)
        body = full_text[end:next_start].strip()
        if name not in sections and body:
            sections[name] = body[:4000]

    # If abstract appears inline like "Abstract: ..."
    if "abstract" not in sections:
        m = re.search(r"(?is)\babstract\b\s*[:\-]?\s*(.{80,2000}?)(?:\n\s*(?:1\.?\s*)?(?:introduction|keywords)|$)", full_text)
        if m:
            sections["abstract"] = m.group(1).strip()

    sentences = _split_sentences(full_text)
    key_findings = [
        s for s in sentences
        if any(k in s.lower() for k in ["we found", "results show", "demonstrated that", "significant increase", "significant decrease", "conclude that", "indicates that"])
    ][:8]
    limitations = [
        s for s in sentences
        if any(k in s.lower() for k in ["limitation", "limited by", "future work", "further study", "further research", "however, our", "small sample"])
    ][:6]
    research_questions = [s for s in sentences if s.endswith("?") and len(s) < 280][:6]
    table_mentions = [
        m.group(0).strip()
        for m in re.finditer(r"(?i)table\s+\d+[^\n.]{0,120}", full_text)
    ][:12]

    return {
        "page_count": num_pages,
        "char_count": len(full_text),
        "word_count": len(_tokenize(full_text)),
        "full_text": full_text,
        "sections": {k: v for k, v in sections.items()},
        "key_findings": key_findings,
        "limitations": limitations,
        "research_questions": research_questions,
        "table_mentions": list(dict.fromkeys(table_mentions)),
    }


def answer_question_from_paper(paper_text: str, question: str) -> Dict[str, Any]:
    """Strictly grounded extractive Q&A over uploaded paper text."""
    if not paper_text.strip():
        return {"found": False, "answer": "This document contains no extractable text to answer the question.", "passages": []}

    stop = {"what", "is", "the", "of", "in", "a", "an", "to", "for", "and", "or", "on", "with", "this", "paper", "did", "does", "how", "why", "are", "was", "were", "by", "from", "about"}
    q_tokens = [t for t in _tokenize(question) if t not in stop and len(t) > 2]
    if not q_tokens:
        return {"found": False, "answer": "Please ask a more specific question using keywords from the paper.", "passages": []}

    sentences = _split_sentences(paper_text)
    scored: List[Tuple[float, str]] = []
    q_set = set(q_tokens)
    for sent in sentences:
        st = set(_tokenize(sent))
        overlap = q_set.intersection(st)
        if overlap:
            score = len(overlap) / len(q_set)
            scored.append((score, sent))

    scored.sort(key=lambda x: x[0], reverse=True)
    top = [(sc, s) for sc, s in scored[:4] if sc >= 0.34]
    if not top:
        return {
            "found": False,
            "answer": "The requested information could not be found in the uploaded document text.",
            "passages": [],
        }

    passages = [s for _, s in top]
    return {
        "found": True,
        "answer": " ".join(passages[:2]),
        "passages": passages,
        "grounding_note": "Extracted directly from the uploaded PDF document.",
    }


def format_citation(ref: Dict[str, Any], style: str = "APA") -> str:
    """Format a bibliographic record in APA, Vancouver, Harvard, or IEEE style."""
    authors: List[str] = ref.get("authors") or []
    if isinstance(authors, str):
        authors = [a.strip() for a in authors.split(",") if a.strip()]
    title = (ref.get("title") or "Untitled").strip().rstrip(".")
    year = ref.get("year") or "n.d."
    journal = (ref.get("journal") or "").strip()
    volume = (ref.get("volume") or "").strip()
    issue = (ref.get("issue") or "").strip()
    pages = (ref.get("pages") or "").strip()
    doi = (ref.get("doi") or "").strip()
    doi_str = f"https://doi.org/{doi.replace('https://doi.org/', '')}" if doi else ""

    st = style.upper().strip()
    auth_str = ", ".join(authors) if authors else "Unknown Author"

    if st == "APA":
        vol_part = f"{volume}({issue})" if volume and issue else volume
        j_part = f"{journal}, {vol_part}" if journal and vol_part else journal
        p_part = f", {pages}" if pages else ""
        return f"{auth_str} ({year}). {title}. {j_part}{p_part}. {doi_str}".strip().replace(" .", ".")

    if st == "VANCOUVER":
        vi = f"{volume}({issue})" if volume and issue else volume
        jp = f"{journal}. {year};{vi}:{pages}." if journal else f"{year}."
        d = f" doi:{doi}" if doi else ""
        return f"{auth_str}. {title}. {jp}{d}".strip()

    if st == "HARVARD":
        vi = f"{volume}({issue})" if volume and issue else volume
        jp = f"{journal}, {vi}" if journal and vi else journal
        pp = f", pp. {pages}" if pages else ""
        return f"{auth_str} ({year}) '{title}', {jp}{pp}. {doi_str}".strip()

    if st == "IEEE":
        vol_p = f"vol. {volume}" if volume else ""
        no_p = f"no. {issue}" if issue else ""
        pp_p = f"pp. {pages}" if pages else ""
        meta = ", ".join(x for x in [journal, vol_p, no_p, pp_p, str(year)] if x)
        return f"{auth_str}, \"{title},\" {meta}. {doi_str}".strip()

    raise ValueError(f"Unsupported citation style: {style}. Choose APA, Vancouver, Harvard, or IEEE.")
