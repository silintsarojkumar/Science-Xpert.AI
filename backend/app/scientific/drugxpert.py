"""Hansen Solubility Parameter (HSP) calculation engine for DrugXpert.

Exact formula specified in prompt section 18.3:
Ra = sqrt[ 4*(dD_polymer - dD_solvent)^2 + (dP_polymer - dP_solvent)^2 + (dH_polymer - dH_solvent)^2 ]

Compatibility bands:
- When a published polymer interaction radius (Ro) is provided, Relative Energy Difference
  RED = Ra / Ro is reported per Hansen (2007) theory (RED < 1.0 indicates solubility inside the sphere).
- Distance-based bands are explicitly labeled as Hansen distance guideline bands based on Ra
  (MPa^0.5) so no undocumented threshold is presented as an external standard.
"""
import math
from typing import Any, Dict, List, Optional


CLASSIFICATION_METHOD_DOC = (
    "Distance classification uses two transparent criteria: "
    "(1) Primary Hansen Theory RED = Ra / Ro when a published polymer interaction radius (Ro) is available "
    "(Hansen, 2007: RED < 1.0 lies inside the polymer solubility sphere). "
    "(2) Ra distance ranking bands (MPa^0.5): Excellent (Ra ≤ 4.0), Good (4.0 < Ra ≤ 8.0), "
    "Moderate (8.0 < Ra ≤ 12.0), Low (Ra > 12.0) — provided as a comparative heuristic guideline "
    "for screening solvents against a common polymer."
)


def calculate_ra(
    p_d: float,
    p_p: float,
    p_h: float,
    s_d: float,
    s_p: float,
    s_h: float,
    ro: Optional[float] = None,
) -> Dict[str, Any]:
    diff_d = p_d - s_d
    diff_p = p_p - s_p
    diff_h = p_h - s_h
    ra_sq = 4.0 * (diff_d ** 2) + (diff_p ** 2) + (diff_h ** 2)
    ra = math.sqrt(ra_sq)

    red: Optional[float] = None
    inside_sphere: Optional[bool] = None
    if ro is not None and ro > 0:
        red = ra / ro
        inside_sphere = red < 1.0

    # Comparative Ra guideline band
    if ra <= 4.0:
        compatibility_level = "Excellent Compatibility"
        rank_code = "excellent"
        interpretation = (
            f"Ra = {ra:.3f} MPa^0.5 lies in very close HSP proximity (Ra ≤ 4.0 MPa^0.5). "
            "Strong thermodynamic affinity is expected."
        )
    elif ra <= 8.0:
        compatibility_level = "Good Compatibility"
        rank_code = "good"
        interpretation = (
            f"Ra = {ra:.3f} MPa^0.5 indicates favorable HSP proximity (4.0 < Ra ≤ 8.0 MPa^0.5). "
            "Good solubility or swelling is typically expected; verify experimentally."
        )
    elif ra <= 12.0:
        compatibility_level = "Moderate Compatibility"
        rank_code = "moderate"
        interpretation = (
            f"Ra = {ra:.3f} MPa^0.5 indicates partial affinity (8.0 < Ra ≤ 12.0 MPa^0.5). "
            "Co-solvent blending or heating may be required."
        )
    else:
        compatibility_level = "Low Compatibility"
        rank_code = "low"
        interpretation = (
            f"Ra = {ra:.3f} MPa^0.5 indicates large HSP distance (Ra > 12.0 MPa^0.5). "
            "Poor solubility expected; may act as a non-solvent or antisolvent."
        )

    if red is not None:
        interpretation += (
            f" Using published Ro = {ro:.2f} MPa^0.5, RED = Ra/Ro = {red:.3f} "
            + ("(< 1.0: inside Hansen solubility sphere)." if red < 1.0 else "(≥ 1.0: outside Hansen solubility sphere).")
        )

    return {
        "formula_used": "Ra = √[4(δD_p − δD_s)² + (δP_p − δP_s)² + (δH_p − δH_s)²]",
        "delta_d_diff": round(diff_d, 4),
        "delta_p_diff": round(diff_p, 4),
        "delta_h_diff": round(diff_h, 4),
        "term_4d2": round(4.0 * (diff_d ** 2), 4),
        "term_p2": round(diff_p ** 2, 4),
        "term_h2": round(diff_h ** 2, 4),
        "ra": round(ra, 4),
        "ro": round(ro, 4) if ro is not None else None,
        "red": round(red, 4) if red is not None else None,
        "inside_hansen_sphere": inside_sphere,
        "compatibility_level": compatibility_level,
        "rank_code": rank_code,
        "classification_method": CLASSIFICATION_METHOD_DOC,
        "interpretation": interpretation,
    }


def rank_solvents_for_polymer(polymer: Dict[str, Any], solvents: List[Dict[str, Any]]) -> Dict[str, Any]:
    results = []
    counts = {"excellent": 0, "good": 0, "moderate": 0, "low": 0}
    for s in solvents:
        calc = calculate_ra(
            float(polymer["delta_d"]),
            float(polymer["delta_p"]),
            float(polymer["delta_h"]),
            float(s["delta_d"]),
            float(s["delta_p"]),
            float(s["delta_h"]),
            float(polymer["ro"]) if polymer.get("ro") is not None else None,
        )
        counts[calc["rank_code"]] += 1
        results.append(
            {
                "solvent_id": s.get("id"),
                "solvent_name": s["name"],
                "solvent_identifier": s["identifier"],
                "chemical_class": s.get("chemical_class"),
                "delta_d": s["delta_d"],
                "delta_p": s["delta_p"],
                "delta_h": s["delta_h"],
                "boiling_point_c": s.get("boiling_point_c"),
                "reference_source": s.get("reference_source"),
                **calc,
            }
        )
    results.sort(key=lambda x: x["ra"])
    return {
        "polymer": polymer,
        "total_solvents": len(results),
        "summary_counts": counts,
        "classification_method": CLASSIFICATION_METHOD_DOC,
        "ranked_solvents": results,
    }


def calculate_hsp_total(d: float, p: float, h: float) -> float:
    return round(math.sqrt(d * d + p * p + h * h), 4)


def _drug_polymer_band(ra: float) -> Dict[str, str]:
    """Comparative bands from DrugXpert index.html reference template."""
    if ra <= 3.0:
        return {"label": "Excellent compatibility", "code": "excellent"}
    if ra <= 5.0:
        return {"label": "Good compatibility", "code": "good"}
    if ra <= 8.0:
        return {"label": "Moderate compatibility", "code": "moderate"}
    if ra <= 12.0:
        return {"label": "Low compatibility", "code": "low"}
    return {"label": "Poor compatibility", "code": "poor"}


def calculate_drug_polymer_ra(
    drug_d: float,
    drug_p: float,
    drug_h: float,
    poly_d: float,
    poly_p: float,
    poly_h: float,
) -> Dict[str, Any]:
    diff_d = drug_d - poly_d
    diff_p = drug_p - poly_p
    diff_h = drug_h - poly_h
    ra = math.sqrt(4.0 * (diff_d ** 2) + (diff_p ** 2) + (diff_h ** 2))
    band = _drug_polymer_band(ra)
    return {
        "formula_used": "Ra = √[4(δD_drug − δD_polymer)² + (δP_drug − δP_polymer)² + (δH_drug − δH_polymer)²]",
        "delta_d_diff": round(diff_d, 4),
        "delta_p_diff": round(diff_p, 4),
        "delta_h_diff": round(diff_h, 4),
        "ra": round(ra, 4),
        "drug_hsp_total": calculate_hsp_total(drug_d, drug_p, drug_h),
        "polymer_hsp_total": calculate_hsp_total(poly_d, poly_p, poly_h),
        "compatibility_level": band["label"],
        "rank_code": band["code"],
        "band_basis": "DrugXpert screening bands (Ra MPa^0.5): ≤3 Excellent, ≤5 Good, ≤8 Moderate, ≤12 Low, >12 Poor.",
    }


def rank_polymers_for_drug(drug: Dict[str, Any], polymers: List[Dict[str, Any]]) -> Dict[str, Any]:
    rows = []
    counts = {"excellent": 0, "good": 0, "moderate": 0, "low": 0, "poor": 0}
    for p in polymers:
        calc = calculate_drug_polymer_ra(
            float(drug["delta_d"]),
            float(drug["delta_p"]),
            float(drug["delta_h"]),
            float(p["delta_d"]),
            float(p["delta_p"]),
            float(p["delta_h"]),
        )
        counts[calc["rank_code"]] += 1
        rows.append(
            {
                "polymer_id": p.get("id"),
                "polymer_name": p["name"],
                "polymer_identifier": p["identifier"],
                "category": p.get("category"),
                "delta_d": p["delta_d"],
                "delta_p": p["delta_p"],
                "delta_h": p["delta_h"],
                "hsp_total": calc["polymer_hsp_total"],
                "reference_source": p.get("reference_source"),
                "is_verified_literature": p.get("is_verified_literature", False),
                **calc,
            }
        )
    rows.sort(key=lambda x: x["ra"])
    return {
        "drug": {
            **drug,
            "hsp_total": calculate_hsp_total(
                float(drug["delta_d"]), float(drug["delta_p"]), float(drug["delta_h"])
            ),
        },
        "total_polymers": len(rows),
        "summary_counts": counts,
        "ranked_polymers": rows,
    }


def calculate_esol_log_s(log_p: float, mw: float, rb: float, ap: float) -> float:
    """Model equation matching the supplied DrugXpert combined-solubility.html template."""
    return 0.16 - 1.5 * log_p - 0.01 * (mw - 40.0) + 0.066 * rb + 0.066 * ap


def calculate_combined_solubility(
    materials: List[Dict[str, Any]],
    ratios: List[float],
) -> Dict[str, Any]:
    if len(materials) not in (2, 3):
        raise ValueError("Select exactly 2 or 3 materials.")
    if len(ratios) != len(materials):
        raise ValueError("Number of molar ratios must match number of materials.")
    if any((not math.isfinite(r) or r <= 0) for r in ratios):
        raise ValueError("All molar ratio values must be positive finite numbers.")

    total_ratio = sum(ratios)
    weights = [r / total_ratio for r in ratios]

    per_material = []
    log_s_mix = 0.0
    effective_mw = 0.0

    for mat, ratio, weight in zip(materials, ratios, weights):
        log_p = float(mat["log_p"])
        mw = float(mat["mw"])
        ap = float(mat["aromatic_proportion"])
        rb = float(mat["rotatable_bonds"])
        if mw <= 0:
            raise ValueError(f"Molecular weight for '{mat.get('name', 'Material')}' must be greater than 0.")
        if ap < 0 or ap > 1:
            raise ValueError(f"Aromatic proportion for '{mat.get('name', 'Material')}' must be between 0 and 1.")
        log_s = calculate_esol_log_s(log_p, mw, rb, ap)
        log_s_mix += weight * log_s
        effective_mw += ratio * mw
        per_material.append(
            {
                "id": mat.get("id"),
                "name": mat.get("name", "Custom Material"),
                "log_p": log_p,
                "mw": mw,
                "aromatic_proportion": ap,
                "rotatable_bonds": rb,
                "esol_log_s": round(log_s, 6),
                "ratio": ratio,
                "weight": round(weight, 6),
            }
        )

    effective_mw = effective_mw / total_ratio
    s_mix_mol_l = math.pow(10.0, log_s_mix)
    mass_eq_ug_l = s_mix_mol_l * effective_mw * 1_000_000.0

    return {
        "material_count": len(materials),
        "ratios": ratios,
        "weights": [round(w, 6) for w in weights],
        "materials": per_material,
        "combined_log_s": round(log_s_mix, 6),
        "combined_solubility_mol_l": s_mix_mol_l,
        "effective_mw_g_mol": round(effective_mw, 6),
        "mass_equivalent_ug_l": mass_eq_ug_l,
        "model_note": (
            "Values are model-predicted estimates using the supplied DrugXpert combined-solubility "
            "descriptor equation and log-linear ratio mixing. (Note: standard Delaney 2004 ESOL "
            "coefficients differ; verify predicted solubilities experimentally before formulation use.)"
        ),
    }
