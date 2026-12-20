import csv
import io
import re
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from pypdf import PdfReader
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.models import ScientificAnalysisRecord, User
from app.scientific.dilution import (
    analyze_scientific_question,
    calculate_accuracy,
    calculate_lod_loq,
    calculate_precision,
    calculate_robustness,
    calculate_stock_dilution,
    calculate_uv_calibration,
)
from app.security.auth import as_utc
from app.security.deps import require_subscription
from app.services.export_service import build_excel_report, build_table_pdf

router = APIRouter(prefix="/dilutionxpert", tags=["DilutionXpert"])


class QuestionAnalysisInput(BaseModel):
    question: str = Field(..., min_length=3, max_length=2000)


class StockDilutionInput(BaseModel):
    initial_conc: Optional[float] = None
    final_conc: Optional[float] = None
    initial_vol: Optional[float] = None
    final_vol: Optional[float] = None
    dilution_factor: Optional[float] = None
    conc_unit: str = "µg/mL"
    vol_unit: str = "mL"
    save_title: Optional[str] = None


class UVCalibrationInput(BaseModel):
    concentrations: List[float]
    absorbances: List[float]
    conc_unit: str = "µg/mL"
    wavelength_nm: Optional[float] = None
    unknown_absorbance: Optional[float] = None
    save_title: Optional[str] = None


class AccuracyInput(BaseModel):
    levels: List[Dict[str, Any]]
    save_title: Optional[str] = None


class PrecisionInput(BaseModel):
    values: List[float]
    unit: str = "%"
    rsd_limit_pct: float = Field(2.0, gt=0)
    save_title: Optional[str] = None


class LodLoqInput(BaseModel):
    sigma: float = Field(..., ge=0)
    slope: float = Field(..., gt=0)
    unit: str = "µg/mL"
    basis: str = "SD of blank / regression"
    save_title: Optional[str] = None


class RobustnessInput(BaseModel):
    baseline_value: float
    conditions: List[Dict[str, Any]]
    max_pct_change_limit: float = Field(2.0, gt=0)
    save_title: Optional[str] = None


class ExportReportInput(BaseModel):
    title: str
    subtitle: str = "DilutionXpert Calculated Report"
    headers: List[str]
    rows: List[List[Any]]
    metadata: Optional[List[List[str]]] = None


def _save_record(db: Session, user: User, analysis_type: str, title: str, inputs: dict, results: dict) -> int:
    rec = ScientificAnalysisRecord(
        user_id=user.id,
        module_name="dilutionxpert",
        analysis_type=analysis_type,
        title=title,
        inputs_json=inputs,
        results_json=results,
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return rec.id


@router.post("/question-analysis")
def question_analysis(
    data: QuestionAnalysisInput,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    try:
        res = analyze_scientific_question(data.question)
        _save_record(db, user, "question_analysis", data.question[:120], data.model_dump(), res)
        return res
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/stock-dilution")
def stock_dilution(
    data: StockDilutionInput,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    try:
        res = calculate_stock_dilution(
            initial_conc=data.initial_conc,
            final_conc=data.final_conc,
            initial_vol=data.initial_vol,
            final_vol=data.final_vol,
            dilution_factor=data.dilution_factor,
            conc_unit=data.conc_unit,
            vol_unit=data.vol_unit,
        )
        rid = _save_record(db, user, "stock_dilution", data.save_title or "Stock & Dilution Calculation", data.model_dump(), res)
        return {"record_id": rid, **res}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/uv-calibration")
def uv_calibration(
    data: UVCalibrationInput,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    try:
        res = calculate_uv_calibration(
            concentrations=data.concentrations,
            absorbances=data.absorbances,
            conc_unit=data.conc_unit,
            wavelength_nm=data.wavelength_nm,
            unknown_absorbance=data.unknown_absorbance,
        )
        rid = _save_record(db, user, "uv_calibration", data.save_title or "UV Calibration Curve", data.model_dump(), res)
        return {"record_id": rid, **res}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/accuracy")
def accuracy(
    data: AccuracyInput,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    try:
        res = calculate_accuracy(data.levels)
        rid = _save_record(db, user, "accuracy", data.save_title or "Method Validation: Accuracy", data.model_dump(), res)
        return {"record_id": rid, **res}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/precision")
def precision(
    data: PrecisionInput,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    try:
        res = calculate_precision(data.values, unit=data.unit, rsd_limit_pct=data.rsd_limit_pct)
        rid = _save_record(db, user, "precision", data.save_title or "Method Validation: Precision", data.model_dump(), res)
        return {"record_id": rid, **res}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/lod-loq")
def lod_loq(
    data: LodLoqInput,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    try:
        res = calculate_lod_loq(data.sigma, data.slope, unit=data.unit, basis=data.basis)
        rid = _save_record(db, user, "lod_loq", data.save_title or "LOD / LOQ Calculation", data.model_dump(), res)
        return {"record_id": rid, **res}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/robustness")
def robustness(
    data: RobustnessInput,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    try:
        res = calculate_robustness(data.baseline_value, data.conditions, max_pct_change_limit=data.max_pct_change_limit)
        rid = _save_record(db, user, "robustness", data.save_title or "Method Validation: Robustness", data.model_dump(), res)
        return {"record_id": rid, **res}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/history")
def get_history(user: User = Depends(require_subscription), db: Session = Depends(get_db)):
    rows = (
        db.query(ScientificAnalysisRecord)
        .filter(ScientificAnalysisRecord.user_id == user.id, ScientificAnalysisRecord.module_name == "dilutionxpert")
        .order_by(ScientificAnalysisRecord.created_at.desc())
        .limit(50)
        .all()
    )
    return [
        {
            "id": r.id,
            "analysis_type": r.analysis_type,
            "title": r.title,
            "results": r.results_json,
            "created_at": as_utc(r.created_at).isoformat(),
        }
        for r in rows
    ]


@router.post("/export/pdf")
def export_pdf(data: ExportReportInput, user: User = Depends(require_subscription)):
    extra = []
    if data.metadata:
        extra.append({"heading": "Report Summary", "headers": ["Parameter", "Value"], "rows": data.metadata})
    pdf = build_table_pdf(
        title=data.title,
        subtitle=data.subtitle,
        headers=data.headers,
        rows=data.rows,
        landscape_mode=True,
        extra_sections=extra or None,
    )
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="dilutionxpert-report.pdf"'},
    )


@router.post("/import-uv-file")
async def import_uv_file(
    file: UploadFile = File(...),
    user: User = Depends(require_subscription),
):
    """Extract Concentration + Triplicate Absorbance readings from CSV, XLSX, or UV Instrument PDF."""
    fname = (file.filename or "data").lower()
    content = await file.read()
    if len(content) > 15 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File exceeds 15 MB limit.")

    extracted_rows: List[Dict[str, Any]] = []
    try:
        if fname.endswith(".csv"):
            txt = content.decode("utf-8-sig", errors="ignore")
            reader = list(csv.reader(io.StringIO(txt)))
            if len(reader) < 2:
                raise HTTPException(status_code=400, detail="CSV must include a header and at least 2 data rows.")
            for row in reader[1:]:
                nums = []
                for cell in row:
                    try:
                        nums.append(float(str(cell).strip()))
                    except ValueError:
                        continue
                if len(nums) >= 2 and nums[0] > 0:
                    extracted_rows.append({"concentration": nums[0], "readings": nums[1:4]})
        elif fname.endswith(".xlsx") or fname.endswith(".xlsm"):
            import openpyxl

            wb = openpyxl.load_workbook(io.BytesIO(content), data_only=True)
            ws = wb[wb.sheetnames[0]]
            all_r = list(ws.iter_rows(values_only=True))
            for row in all_r[1:]:
                nums = []
                for cell in row:
                    if cell is None or cell == "":
                        continue
                    try:
                        nums.append(float(cell))
                    except (ValueError, TypeError):
                        continue
                if len(nums) >= 2 and nums[0] > 0:
                    extracted_rows.append({"concentration": nums[0], "readings": nums[1:4]})
        elif fname.endswith(".pdf"):
            pdf_r = PdfReader(io.BytesIO(content))
            full = "\n".join((p.extract_text() or "") for p in pdf_r.pages[:20])
            # Extract lines containing numeric concentration followed by 1-3 absorbance values (0.0001..4.5)
            for ln in full.splitlines():
                nums = [float(x) for x in re.findall(r"\b\d+(?:\.\d+)?\b", ln)]
                if len(nums) >= 2 and 0 < nums[0] <= 10000 and all(0 <= v <= 5.0 for v in nums[1:4]):
                    extracted_rows.append({"concentration": nums[0], "readings": nums[1:4]})
        else:
            raise HTTPException(status_code=400, detail="Upload a CSV, XLSX, or PDF UV report.")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not parse file ({type(exc).__name__}).")

    if len(extracted_rows) < 2:
        raise HTTPException(status_code=400, detail="Could not find at least 2 valid concentration rows. Check the file format or enter manually.")

    return {"filename": file.filename, "count": len(extracted_rows), "rows": extracted_rows[:30]}


@router.post("/export/excel")
def export_excel(data: ExportReportInput, user: User = Depends(require_subscription)):
    meta = [(r[0], r[1] if len(r) > 1 else "") for r in (data.metadata or [])]
    xlsx = build_excel_report(data.title, data.headers, data.rows, metadata=meta or None)
    return Response(
        content=xlsx,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="dilutionxpert-report.xlsx"'},
    )
