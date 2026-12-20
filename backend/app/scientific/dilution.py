"""Real pharmaceutical & analytical chemistry calculation engine for DilutionXpert.

All formulas follow standard analytical chemistry and ICH Q2(R2) conventions.
Zero fabricated outputs.
"""
import math
import re
from typing import Any, Dict, List, Optional

import numpy as np
from scipy import stats


def _safe_round(val: float, digits: int = 6) -> float:
    if not math.isfinite(val):
        raise ValueError("Calculation produced a non-finite value. Check your inputs.")
    return round(float(val), digits)


def calculate_stock_dilution(
    initial_conc: Optional[float] = None,
    final_conc: Optional[float] = None,
    initial_vol: Optional[float] = None,
    final_vol: Optional[float] = None,
    dilution_factor: Optional[float] = None,
    conc_unit: str = "µg/mL",
    vol_unit: str = "mL",
) -> Dict[str, Any]:
    """Solve C1*V1 = C2*V2 with optional dilution factor (DF = C1/C2 = V2/V1)."""
    for label, v in [
        ("initial_conc", initial_conc),
        ("final_conc", final_conc),
        ("initial_vol", initial_vol),
        ("final_vol", final_vol),
        ("dilution_factor", dilution_factor),
    ]:
        if v is not None and v <= 0:
            raise ValueError(f"{label} must be strictly positive.")

    solved_for = None
    formula = "C1 × V1 = C2 × V2"

    if dilution_factor is not None:
        if initial_conc is not None and final_conc is None:
            final_conc = initial_conc / dilution_factor
            solved_for = "final_conc"
            formula = "C2 = C1 / DF"
        elif final_conc is not None and initial_conc is None:
            initial_conc = final_conc * dilution_factor
            solved_for = "initial_conc"
            formula = "C1 = C2 × DF"
        if final_vol is not None and initial_vol is None:
            initial_vol = final_vol / dilution_factor
            solved_for = f"{solved_for}, initial_vol" if solved_for else "initial_vol"
            formula += " ; V1 = V2 / DF"
        elif initial_vol is not None and final_vol is None:
            final_vol = initial_vol * dilution_factor
            solved_for = f"{solved_for}, final_vol" if solved_for else "final_vol"
            formula += " ; V2 = V1 × DF"

    provided = sum(x is not None for x in (initial_conc, final_conc, initial_vol, final_vol))
    if provided == 3:
        if initial_conc is None:
            initial_conc = (final_conc * final_vol) / initial_vol  # type: ignore
            solved_for = "initial_conc"
            formula = "C1 = (C2 × V2) / V1"
        elif final_conc is None:
            final_conc = (initial_conc * initial_vol) / final_vol  # type: ignore
            solved_for = "final_conc"
            formula = "C2 = (C1 × V1) / V2"
        elif initial_vol is None:
            initial_vol = (final_conc * final_vol) / initial_conc  # type: ignore
            solved_for = "initial_vol"
            formula = "V1 = (C2 × V2) / C1"
        elif final_vol is None:
            final_vol = (initial_conc * initial_vol) / final_conc  # type: ignore
            solved_for = "final_vol"
            formula = "V2 = (C1 × V1) / C2"
    elif provided < 3:
        raise ValueError(
            "Provide at least 3 of (C1, V1, C2, V2), or provide Dilution Factor with C1/C2 and V1/V2."
        )

    if final_conc > initial_conc:  # type: ignore
        raise ValueError(
            "For dilution, final concentration (C2) cannot exceed initial stock concentration (C1)."
        )

    diluent_vol = final_vol - initial_vol  # type: ignore
    df_calc = initial_conc / final_conc  # type: ignore
    if diluent_vol < -1e-9:
        raise ValueError("Required stock volume (V1) exceeds final volume (V2).")
    diluent_vol = max(0.0, diluent_vol)

    # Convert mass needed to prepare stock V1 at C1 if unit is µg/mL or mg/mL
    stock_mass_mg = None
    if conc_unit == "µg/mL" and vol_unit == "mL":
        stock_mass_mg = (initial_conc * final_vol) / 1000.0  # mg in V2 at C1
    elif conc_unit == "mg/mL" and vol_unit == "mL":
        stock_mass_mg = initial_conc * final_vol

    return {
        "formula_used": formula,
        "solved_for": solved_for or "verified",
        "initial_conc": _safe_round(initial_conc),  # type: ignore
        "final_conc": _safe_round(final_conc),  # type: ignore
        "initial_vol": _safe_round(initial_vol),  # type: ignore
        "final_vol": _safe_round(final_vol),  # type: ignore
        "diluent_vol": _safe_round(diluent_vol),
        "dilution_factor": _safe_round(df_calc),
        "conc_unit": conc_unit,
        "vol_unit": vol_unit,
        "stock_preparation_note": (
            f"Pipette {_safe_round(initial_vol, 4)} {vol_unit} of {_safe_round(initial_conc, 4)} {conc_unit} stock "
            f"into a volumetric flask and dilute to {_safe_round(final_vol, 4)} {vol_unit} "
            f"(add approx. {_safe_round(diluent_vol, 4)} {vol_unit} diluent; DF = {_safe_round(df_calc, 4)}x)."
        ),
        "reference_mass_for_c1_at_v2_mg": _safe_round(stock_mass_mg, 4) if stock_mass_mg is not None else None,
    }


def calculate_uv_calibration(
    concentrations: List[float],
    absorbances: List[float],
    conc_unit: str = "µg/mL",
    wavelength_nm: Optional[float] = None,
    unknown_absorbance: Optional[float] = None,
) -> Dict[str, Any]:
    if len(concentrations) != len(absorbances):
        raise ValueError("Concentrations and absorbances lists must have identical length.")
    if len(concentrations) < 3:
        raise ValueError("At least 3 calibration data points are required for linear regression.")

    x = np.array(concentrations, dtype=float)
    y = np.array(absorbances, dtype=float)
    if np.any(~np.isfinite(x)) or np.any(~np.isfinite(y)):
        raise ValueError("All calibration values must be finite numbers.")
    if np.std(x) == 0:
        raise ValueError("Concentrations must have variation (cannot all be equal).")

    res = stats.linregress(x, y)
    slope = float(res.slope)
    intercept = float(res.intercept)
    r_value = float(res.rvalue)
    r_squared = r_value ** 2
    std_err_slope = float(res.stderr)
    p_value = float(res.pvalue)

    y_pred = slope * x + intercept
    residuals = y - y_pred
    n = len(x)
    dof = n - 2
    rss = float(np.sum(residuals ** 2))
    s_yx = math.sqrt(rss / dof) if dof > 0 else 0.0  # standard error of regression (sigma)

    # ICH Q2(R2) estimates from regression
    lod_ich = (3.3 * s_yx / abs(slope)) if slope != 0 else None
    loq_ich = (10.0 * s_yx / abs(slope)) if slope != 0 else None

    unknown_conc = None
    if unknown_absorbance is not None and slope != 0:
        unknown_conc = (unknown_absorbance - intercept) / slope

    points = [
        {
            "concentration": _safe_round(float(xi)),
            "absorbance": _safe_round(float(yi)),
            "predicted_absorbance": _safe_round(float(yp)),
            "residual": _safe_round(float(r)),
        }
        for xi, yi, yp, r in zip(x, y, y_pred, residuals)
    ]

    if r_squared >= 0.999:
        linearity_assessment = "Excellent linearity (R² ≥ 0.999, suitable for most pharmaceutical assays)."
    elif r_squared >= 0.995:
        linearity_assessment = "Good linearity (R² ≥ 0.995, commonly acceptable for UV spectrophotometric methods)."
    elif r_squared >= 0.99:
        linearity_assessment = "Moderate linearity (0.99 ≤ R² < 0.995). Review outliers and sample preparation."
    else:
        linearity_assessment = "Poor linearity (R² < 0.99). Verify Beer-Lambert range, wavelength, and cuvette cleanliness."

    sign = "+" if intercept >= 0 else "-"
    return {
        "equation": f"A = {_safe_round(slope, 6)}·C {sign} {_safe_round(abs(intercept), 6)}",
        "slope": _safe_round(slope, 6),
        "intercept": _safe_round(intercept, 6),
        "r_value": _safe_round(r_value, 6),
        "r_squared": _safe_round(r_squared, 6),
        "std_error_slope": _safe_round(std_err_slope, 6),
        "std_error_regression": _safe_round(s_yx, 6),
        "residual_sum_squares": _safe_round(rss, 6),
        "p_value": _safe_round(p_value, 8),
        "n_points": n,
        "conc_unit": conc_unit,
        "wavelength_nm": wavelength_nm,
        "lod_from_curve": _safe_round(lod_ich, 6) if lod_ich is not None else None,
        "loq_from_curve": _safe_round(loq_ich, 6) if loq_ich is not None else None,
        "unknown_absorbance": unknown_absorbance,
        "unknown_concentration": _safe_round(unknown_conc, 6) if unknown_conc is not None else None,
        "linearity_assessment": linearity_assessment,
        "points": points,
    }


def calculate_accuracy(levels: List[Dict[str, Any]]) -> Dict[str, Any]:
    """levels: [{level_name, added, found_values: [..]}] or [{level_name, spiked, recovered}]."""
    if not levels:
        raise ValueError("Provide at least one accuracy recovery level.")

    all_recoveries: List[float] = []
    summary_rows: List[Dict[str, Any]] = []
    for lv in levels:
        added = float(lv.get("added", 0))
        if added <= 0:
            raise ValueError("Added/spiked amount must be strictly positive.")
        found_vals = lv.get("found_values")
        if found_vals is None:
            found_vals = [lv.get("found", 0)]
        found_arr = np.array([float(v) for v in found_vals], dtype=float)
        if found_arr.size == 0:
            raise ValueError("Each accuracy level must contain at least one measured value.")
        rec_arr = (found_arr / added) * 100.0
        mean_rec = float(np.mean(rec_arr))
        sd_rec = float(np.std(rec_arr, ddof=1)) if rec_arr.size > 1 else 0.0
        rsd_rec = (sd_rec / mean_rec * 100.0) if mean_rec != 0 and rec_arr.size > 1 else 0.0
        bias_pct = mean_rec - 100.0
        all_recoveries.extend(rec_arr.tolist())
        summary_rows.append(
            {
                "level_name": str(lv.get("level_name", "Level")),
                "added": _safe_round(added, 4),
                "n": int(rec_arr.size),
                "mean_found": _safe_round(float(np.mean(found_arr)), 4),
                "mean_recovery_pct": _safe_round(mean_rec, 3),
                "sd_pct": _safe_round(sd_rec, 3),
                "rsd_pct": _safe_round(rsd_rec, 3),
                "bias_pct": _safe_round(bias_pct, 3),
            }
        )

    all_arr = np.array(all_recoveries, dtype=float)
    overall_mean = float(np.mean(all_arr))
    overall_sd = float(np.std(all_arr, ddof=1)) if all_arr.size > 1 else 0.0
    overall_rsd = (overall_sd / overall_mean * 100.0) if overall_mean != 0 and all_arr.size > 1 else 0.0
    within_98_102 = 98.0 <= overall_mean <= 102.0
    return {
        "formula_used": "%Recovery = (Amount Found / Amount Added) × 100",
        "levels": summary_rows,
        "overall_n": int(all_arr.size),
        "overall_mean_recovery_pct": _safe_round(overall_mean, 3),
        "overall_sd_pct": _safe_round(overall_sd, 3),
        "overall_rsd_pct": _safe_round(overall_rsd, 3),
        "meets_98_102_assay_criterion": within_98_102,
        "interpretation": (
            f"Overall mean recovery is {_safe_round(overall_mean, 2)}% (RSD {_safe_round(overall_rsd, 2)}%). "
            + ("Within typical 98.0%–102.0% pharmaceutical assay range." if within_98_102 else "Outside 98.0%–102.0% assay range; confirm method matrix and acceptance criteria per ICH Q2(R2).")
        ),
    }


def calculate_precision(values: List[float], unit: str = "%", rsd_limit_pct: float = 2.0) -> Dict[str, Any]:
    if len(values) < 2:
        raise ValueError("At least 2 replicate measurements are required to compute precision (SD and %RSD).")
    arr = np.array([float(v) for v in values], dtype=float)
    mean_v = float(np.mean(arr))
    if mean_v == 0:
        raise ValueError("Mean of replicate values cannot be zero when computing %RSD.")
    sd = float(np.std(arr, ddof=1))
    rsd = (abs(sd) / abs(mean_v)) * 100.0
    se = sd / math.sqrt(arr.size)
    ci95 = float(stats.t.ppf(0.975, df=arr.size - 1) * se)
    passes = rsd <= rsd_limit_pct
    return {
        "formula_used": "%RSD = (SD / Mean) × 100, using sample SD (n − 1)",
        "n": int(arr.size),
        "unit": unit,
        "mean": _safe_round(mean_v, 5),
        "median": _safe_round(float(np.median(arr)), 5),
        "min": _safe_round(float(np.min(arr)), 5),
        "max": _safe_round(float(np.max(arr)), 5),
        "range": _safe_round(float(np.max(arr) - np.min(arr)), 5),
        "sd": _safe_round(sd, 6),
        "rsd_pct": _safe_round(rsd, 4),
        "sem": _safe_round(se, 6),
        "ci_95_half_width": _safe_round(ci95, 5),
        "rsd_limit_pct": rsd_limit_pct,
        "passes_limit": passes,
        "interpretation": (
            f"Precision %RSD is {_safe_round(rsd, 3)}% (limit ≤ {rsd_limit_pct}%). "
            + ("Acceptable repeatability." if passes else "Exceeds specified %RSD limit; inspect pipetting, dilution, or instrument stability.")
        ),
    }


def calculate_lod_loq(sigma: float, slope: float, unit: str = "µg/mL", basis: str = "SD of blank / regression") -> Dict[str, Any]:
    if sigma < 0:
        raise ValueError("Standard deviation (σ) cannot be negative.")
    if slope <= 0:
        raise ValueError("Calibration slope (S) must be strictly positive.")
    lod = (3.3 * sigma) / slope
    loq = (10.0 * sigma) / slope
    return {
        "basis": basis,
        "sigma": _safe_round(sigma, 6),
        "slope": _safe_round(slope, 6),
        "unit": unit,
        "lod_formula": "LOD = 3.3 × σ / S (ICH Q2(R2))",
        "loq_formula": "LOQ = 10 × σ / S (ICH Q2(R2))",
        "lod": _safe_round(lod, 6),
        "loq": _safe_round(loq, 6),
        "loq_to_lod_ratio": _safe_round(loq / lod, 3) if lod > 0 else None,
        "interpretation": (
            f"Based on ICH Q2(R2) (σ={sigma}, S={slope}), estimated LOD = {_safe_round(lod, 4)} {unit} "
            f"and LOQ = {_safe_round(loq, 4)} {unit}. Experimentally verify LOQ precision and accuracy."
        ),
    }


def calculate_robustness(
    baseline_value: float,
    conditions: List[Dict[str, Any]],
    max_pct_change_limit: float = 2.0,
) -> Dict[str, Any]:
    if baseline_value == 0:
        raise ValueError("Baseline value cannot be zero.")
    if not conditions:
        raise ValueError("Provide at least one varied experimental condition.")

    rows = []
    max_abs_diff = 0.0
    all_vals = [float(baseline_value)]
    for cond in conditions:
        name = str(cond.get("parameter", "Parameter"))
        level = str(cond.get("level", "Varied"))
        val = float(cond.get("measured_value", 0))
        abs_diff = val - baseline_value
        pct_change = (abs_diff / baseline_value) * 100.0
        within = abs(pct_change) <= max_pct_change_limit
        max_abs_diff = max(max_abs_diff, abs(pct_change))
        all_vals.append(val)
        rows.append(
            {
                "parameter": name,
                "level": level,
                "measured_value": _safe_round(val, 4),
                "diff_from_baseline": _safe_round(abs_diff, 4),
                "pct_change": _safe_round(pct_change, 3),
                "within_limit": within,
            }
        )

    arr = np.array(all_vals, dtype=float)
    overall_mean = float(np.mean(arr))
    overall_sd = float(np.std(arr, ddof=1)) if arr.size > 1 else 0.0
    overall_rsd = (overall_sd / abs(overall_mean)) * 100.0 if overall_mean != 0 else 0.0
    is_robust = all(r["within_limit"] for r in rows)
    return {
        "formula_used": "%Change = [(Varied − Baseline) / Baseline] × 100",
        "baseline_value": _safe_round(baseline_value, 4),
        "max_pct_change_limit": max_pct_change_limit,
        "conditions": rows,
        "overall_mean": _safe_round(overall_mean, 4),
        "overall_sd": _safe_round(overall_sd, 5),
        "overall_rsd_pct": _safe_round(overall_rsd, 3),
        "max_abs_pct_change": _safe_round(max_abs_diff, 3),
        "is_robust": is_robust,
        "interpretation": (
            f"Max absolute change across varied conditions is {_safe_round(max_abs_diff, 2)}% (limit ±{max_pct_change_limit}%, overall %RSD = {_safe_round(overall_rsd, 2)}%). "
            + ("Method demonstrates acceptable robustness across tested variations." if is_robust else "One or more variations exceed the threshold; tighten operational tolerances.")
        ),
    }


def analyze_scientific_question(question: str) -> Dict[str, Any]:
    """Parse structured analytical/dilution questions and solve exact C1*V1=C2*V2 when present."""
    q = question.strip()
    if not q:
        raise ValueError("Please enter a scientific question.")
    ql = q.lower()

    topic = "General Analytical Chemistry"
    recommended_section = "Stock Preparation & Dilution"
    formula_hint = "C1 × V1 = C2 × V2"
    steps = []

    if any(k in ql for k in ["lod", "loq", "detection limit", "quantitation limit"]):
        topic = "LOD / LOQ (ICH Q2(R2))"
        recommended_section = "LOD / LOQ"
        formula_hint = "LOD = 3.3 × σ / S ; LOQ = 10 × σ / S"
        steps = [
            "Determine standard deviation of response (σ) from blank replicates or residual SD of regression.",
            "Determine calibration slope (S) from the linear regression equation A = S·C + b.",
            "Apply LOD = 3.3σ/S and LOQ = 10σ/S, then confirm LOQ precision and accuracy experimentally.",
        ]
    elif any(k in ql for k in ["calibration", "beer", "absorbance", "r2", "r²", "slope", "regression"]):
        topic = "UV Calibration Curve & Linearity"
        recommended_section = "UV Calibration Curve"
        formula_hint = "A = m·C + b (Beer–Lambert law)"
        steps = [
            "Prepare at least 5 standard dilutions spanning the intended assay range (typically 80–120% of target).",
            "Measure absorbance at λmax against a matched solvent blank.",
            "Run ordinary least squares regression to obtain slope, intercept, R², and residuals.",
        ]
    elif any(k in ql for k in ["accuracy", "recovery", "spike"]):
        topic = "Accuracy / Recovery Validation"
        recommended_section = "Accuracy"
        formula_hint = "%Recovery = (Amount Found / Amount Added) × 100"
        steps = [
            "Spike placebo/matrix at minimum 3 concentration levels (e.g. 80%, 100%, 120%) in triplicate.",
            "Analyze samples with the validated method and calculate %Recovery and %RSD per level.",
        ]
    elif any(k in ql for k in ["precision", "rsd", "repeatability", "sd"]):
        topic = "Precision / Repeatability"
        recommended_section = "Precision"
        formula_hint = "%RSD = (SD / Mean) × 100"
        steps = [
            "Analyze ≥ 6 replicate preparations under identical conditions (repeatability).",
            "Calculate sample mean, sample standard deviation (n−1), and %RSD.",
        ]
    elif any(k in ql for k in ["robust", "ph", "wavelength", "temperature"]):
        topic = "Robustness Testing"
        recommended_section = "Robustness"
        formula_hint = "%Change = [(Varied − Baseline) / Baseline] × 100"
        steps = [
            "Deliberately introduce small variations (e.g. ±2 nm wavelength, ±0.2 pH, ±2°C).",
            "Compare assay results and system suitability against nominal baseline conditions.",
        ]
    else:
        topic = "Stock Preparation & Dilution"
        recommended_section = "Stock Preparation & Dilution"
        formula_hint = "C1 × V1 = C2 × V2 ; DF = C1 / C2"
        steps = [
            "Identify known variables: stock concentration (C1), target concentration (C2), and required volume (V2).",
            "Ensure C1 and C2 share identical concentration units (convert mg/mL ↔ µg/mL via ×1000 if needed).",
            "Solve V1 = (C2 × V2) / C1 and add diluent up to final volume V2.",
        ]

    # Try lightweight pattern extraction for C1/C2/V2 in the prompt text
    extracted: Dict[str, Any] = {}
    c1_m = re.search(r"c1\s*=\s*([0-9]*\.?[0-9]+)", ql)
    c2_m = re.search(r"c2\s*=\s*([0-9]*\.?[0-9]+)", ql)
    v1_m = re.search(r"v1\s*=\s*([0-9]*\.?[0-9]+)", ql)
    v2_m = re.search(r"v2\s*=\s*([0-9]*\.?[0-9]+)", ql)
    computed = None
    if c1_m:
        extracted["initial_conc"] = float(c1_m.group(1))
    if c2_m:
        extracted["final_conc"] = float(c2_m.group(1))
    if v1_m:
        extracted["initial_vol"] = float(v1_m.group(1))
    if v2_m:
        extracted["final_vol"] = float(v2_m.group(1))
    if len(extracted) == 3:
        try:
            computed = calculate_stock_dilution(**extracted)
        except ValueError as e:
            extracted["note"] = str(e)

    return {
        "question": q,
        "detected_topic": topic,
        "recommended_section": recommended_section,
        "formula_hint": formula_hint,
        "workflow_steps": steps,
        "extracted_parameters": extracted,
        "auto_calculation": computed,
        "note": (
            "Auto-calculation executed using extracted C1/V1/C2/V2 variables."
            if computed
            else "Tip: include explicit values like 'C1=1000 C2=10 V2=50' for instant calculation, or open the recommended section."
        ),
    }
