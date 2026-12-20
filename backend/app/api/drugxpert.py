from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.models import AdminAccount, DrugHsp, Polymer, SolubilityMaterial, Solvent, User
from app.scientific.drugxpert import (
    CLASSIFICATION_METHOD_DOC,
    calculate_combined_solubility,
    calculate_drug_polymer_ra,
    calculate_esol_log_s,
    calculate_hsp_total,
    calculate_ra,
    rank_polymers_for_drug,
    rank_solvents_for_polymer,
)
from app.security.deps import get_current_admin, require_subscription

router = APIRouter(prefix="/drugxpert", tags=["DrugXpert"])


class PolymerInput(BaseModel):
    name: str = Field(..., min_length=2, max_length=200)
    identifier: str = Field(..., min_length=2, max_length=80)
    delta_d: float = Field(..., ge=0, le=50)
    delta_p: float = Field(..., ge=0, le=50)
    delta_h: float = Field(..., ge=0, le=60)
    ro: Optional[float] = Field(None, gt=0, le=50)
    category: Optional[str] = None
    reference_source: str = Field(..., min_length=2, max_length=500)


class SolventInput(BaseModel):
    name: str = Field(..., min_length=2, max_length=200)
    identifier: str = Field(..., min_length=2, max_length=80)
    delta_d: float = Field(..., ge=0, le=50)
    delta_p: float = Field(..., ge=0, le=50)
    delta_h: float = Field(..., ge=0, le=60)
    molar_volume: Optional[float] = Field(None, gt=0)
    boiling_point_c: Optional[float] = None
    chemical_class: Optional[str] = None
    reference_source: str = Field(..., min_length=2, max_length=500)


class CompatibilityCalcRequest(BaseModel):
    polymer_id: Optional[int] = None
    solvent_id: Optional[int] = None
    polymer_d: Optional[float] = None
    polymer_p: Optional[float] = None
    polymer_h: Optional[float] = None
    polymer_ro: Optional[float] = None
    solvent_d: Optional[float] = None
    solvent_p: Optional[float] = None
    solvent_h: Optional[float] = None


def _ser_poly(p: Polymer) -> dict:
    return {
        "id": p.id, "name": p.name, "identifier": p.identifier,
        "delta_d": p.delta_d, "delta_p": p.delta_p, "delta_h": p.delta_h,
        "ro": p.ro, "category": p.category,
        "reference_source": p.reference_source,
        "is_verified_literature": p.is_verified_literature,
    }


def _ser_solv(s: Solvent) -> dict:
    return {
        "id": s.id, "name": s.name, "identifier": s.identifier,
        "delta_d": s.delta_d, "delta_p": s.delta_p, "delta_h": s.delta_h,
        "molar_volume": s.molar_volume, "boiling_point_c": s.boiling_point_c,
        "chemical_class": s.chemical_class, "reference_source": s.reference_source,
        "is_verified_literature": s.is_verified_literature,
    }


@router.get("/polymers")
def list_polymers(search: Optional[str] = Query(None), db: Session = Depends(get_db)):
    q = db.query(Polymer)
    if search:
        like = f"%{search.strip()}%"
        q = q.filter((Polymer.name.ilike(like)) | (Polymer.identifier.ilike(like)) | (Polymer.category.ilike(like)))
    return [_ser_poly(p) for p in q.order_by(Polymer.name.asc()).all()]


@router.get("/solvents")
def list_solvents(search: Optional[str] = Query(None), db: Session = Depends(get_db)):
    q = db.query(Solvent)
    if search:
        like = f"%{search.strip()}%"
        q = q.filter((Solvent.name.ilike(like)) | (Solvent.identifier.ilike(like)) | (Solvent.chemical_class.ilike(like)))
    return [_ser_solv(s) for s in q.order_by(Solvent.name.asc()).all()]


@router.get("/methodology")
def get_hsp_methodology():
    return {
        "formula": "Ra = √[4(δD polymer − δD solvent)² + (δP polymer − δP solvent)² + (δH polymer − δH solvent)²]",
        "classification_method": CLASSIFICATION_METHOD_DOC,
        "reference": "Hansen, C.M. (2007). Hansen Solubility Parameters: A User's Handbook, 2nd Ed., CRC Press.",
    }


@router.post("/calculate")
def calculate_compatibility(
    data: CompatibilityCalcRequest,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    pol_info = None
    sol_info = None
    if data.polymer_id is not None:
        p = db.query(Polymer).filter(Polymer.id == data.polymer_id).first()
        if not p:
            raise HTTPException(status_code=404, detail="Polymer not found.")
        pd, pp, ph, pro = p.delta_d, p.delta_p, p.delta_h, p.ro
        pol_info = _ser_poly(p)
    else:
        if None in (data.polymer_d, data.polymer_p, data.polymer_h):
            raise HTTPException(status_code=400, detail="Select a polymer or supply δD, δP, δH values.")
        pd, pp, ph, pro = data.polymer_d, data.polymer_p, data.polymer_h, data.polymer_ro

    if data.solvent_id is not None:
        s = db.query(Solvent).filter(Solvent.id == data.solvent_id).first()
        if not s:
            raise HTTPException(status_code=404, detail="Solvent not found.")
        sd, sp, sh = s.delta_d, s.delta_p, s.delta_h
        sol_info = _ser_solv(s)
    else:
        if None in (data.solvent_d, data.solvent_p, data.solvent_h):
            raise HTTPException(status_code=400, detail="Select a solvent or supply δD, δP, δH values.")
        sd, sp, sh = data.solvent_d, data.solvent_p, data.solvent_h

    res = calculate_ra(pd, pp, ph, sd, sp, sh, pro)  # type: ignore
    return {"polymer": pol_info, "solvent": sol_info, **res}


@router.get("/rank/{polymer_id}")
def rank_for_polymer(
    polymer_id: int,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    p = db.query(Polymer).filter(Polymer.id == polymer_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Polymer not found.")
    solvents = [_ser_solv(s) for s in db.query(Solvent).order_by(Solvent.name.asc()).all()]
    return rank_solvents_for_polymer(_ser_poly(p), solvents)


# ===== Admin CRUD for Solvent & Polymer Databases =====
@router.post("/admin/solvents", status_code=201)
def admin_add_solvent(data: SolventInput, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    if db.query(Solvent).filter((Solvent.name == data.name.strip()) | (Solvent.identifier == data.identifier.strip())).first():
        raise HTTPException(status_code=409, detail="Solvent with that name or identifier already exists.")
    s = Solvent(**data.model_dump(), is_verified_literature=True)
    db.add(s)
    db.commit()
    db.refresh(s)
    return _ser_solv(s)


@router.put("/admin/solvents/{solvent_id}")
def admin_edit_solvent(solvent_id: int, data: SolventInput, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    s = db.query(Solvent).filter(Solvent.id == solvent_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Solvent not found.")
    for k, v in data.model_dump().items():
        setattr(s, k, v)
    db.commit()
    db.refresh(s)
    return _ser_solv(s)


@router.delete("/admin/solvents/{solvent_id}")
def admin_delete_solvent(solvent_id: int, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    s = db.query(Solvent).filter(Solvent.id == solvent_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Solvent not found.")
    db.delete(s)
    db.commit()
    return {"message": f"Deleted solvent '{s.name}'."}


@router.post("/admin/polymers", status_code=201)
def admin_add_polymer(data: PolymerInput, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    if db.query(Polymer).filter((Polymer.name == data.name.strip()) | (Polymer.identifier == data.identifier.strip())).first():
        raise HTTPException(status_code=409, detail="Polymer with that name or identifier already exists.")
    p = Polymer(**data.model_dump(), is_verified_literature=True)
    db.add(p)
    db.commit()
    db.refresh(p)
    return _ser_poly(p)


@router.put("/admin/polymers/{polymer_id}")
def admin_edit_polymer(polymer_id: int, data: PolymerInput, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    p = db.query(Polymer).filter(Polymer.id == polymer_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Polymer not found.")
    for k, v in data.model_dump().items():
        setattr(p, k, v)
    db.commit()
    db.refresh(p)
    return _ser_poly(p)


@router.delete("/admin/polymers/{polymer_id}")
def admin_delete_polymer(polymer_id: int, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    p = db.query(Polymer).filter(Polymer.id == polymer_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Polymer not found.")
    db.delete(p)
    db.commit()
    return {"message": f"Deleted polymer '{p.name}'."}


# ===== Drug HSP Compatibility & Ranking (from DrugXpert index.html) =====
class DrugHspInput(BaseModel):
    name: str = Field(..., min_length=2, max_length=200)
    identifier: Optional[str] = Field(None, max_length=80)
    delta_d: float = Field(..., ge=0, le=50)
    delta_p: float = Field(..., ge=0, le=50)
    delta_h: float = Field(..., ge=0, le=60)
    reference_source: str = Field("User / Admin Entered HSP", min_length=2, max_length=500)


class DrugPolymerCalcRequest(BaseModel):
    drug_id: Optional[int] = None
    polymer_id: Optional[int] = None
    drug_d: Optional[float] = None
    drug_p: Optional[float] = None
    drug_h: Optional[float] = None
    polymer_d: Optional[float] = None
    polymer_p: Optional[float] = None
    polymer_h: Optional[float] = None


class SolubilityMaterialInput(BaseModel):
    name: str = Field(..., min_length=2, max_length=200)
    log_p: float
    mw: float = Field(..., gt=0)
    aromatic_proportion: float = Field(..., ge=0, le=1)
    rotatable_bonds: float = Field(..., ge=0)
    notes: Optional[str] = None


class CombinedMaterialSelection(BaseModel):
    material_id: Optional[int] = None
    name: Optional[str] = None
    log_p: Optional[float] = None
    mw: Optional[float] = None
    aromatic_proportion: Optional[float] = None
    rotatable_bonds: Optional[float] = None


class CombinedSolubilityRequest(BaseModel):
    materials: List[CombinedMaterialSelection] = Field(..., min_length=2, max_length=3)
    ratios: List[float] = Field(..., min_length=2, max_length=3)


def _ser_drug(d: DrugHsp) -> dict:
    return {
        "id": d.id,
        "name": d.name,
        "identifier": d.identifier,
        "delta_d": d.delta_d,
        "delta_p": d.delta_p,
        "delta_h": d.delta_h,
        "hsp_total": calculate_hsp_total(d.delta_d, d.delta_p, d.delta_h),
        "reference_source": d.reference_source,
        "is_verified_literature": d.is_verified_literature,
    }


def _ser_sol_mat(m: SolubilityMaterial) -> dict:
    return {
        "id": m.id,
        "name": m.name,
        "log_p": m.log_p,
        "mw": m.mw,
        "aromatic_proportion": m.aromatic_proportion,
        "rotatable_bonds": m.rotatable_bonds,
        "esol_log_s": round(calculate_esol_log_s(m.log_p, m.mw, m.rotatable_bonds, m.aromatic_proportion), 6),
        "notes": m.notes,
    }


def _slug_ident(prefix: str, name: str) -> str:
    import re
    clean = re.sub(r"[^A-Z0-9]+", "", name.upper())[:24] or "ITEM"
    return f"{prefix}-{clean}"


@router.get("/drugs")
def list_drugs(search: Optional[str] = Query(None), db: Session = Depends(get_db)):
    q = db.query(DrugHsp)
    if search:
        like = f"%{search.strip()}%"
        q = q.filter((DrugHsp.name.ilike(like)) | (DrugHsp.identifier.ilike(like)))
    return [_ser_drug(d) for d in q.order_by(DrugHsp.name.asc()).all()]


@router.post("/drug-polymer/calculate")
def calc_drug_polymer(
    data: DrugPolymerCalcRequest,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    drug_info = None
    poly_info = None
    if data.drug_id is not None:
        d = db.query(DrugHsp).filter(DrugHsp.id == data.drug_id).first()
        if not d:
            raise HTTPException(status_code=404, detail="Drug not found.")
        dd, dp, dh = d.delta_d, d.delta_p, d.delta_h
        drug_info = _ser_drug(d)
    else:
        if None in (data.drug_d, data.drug_p, data.drug_h):
            raise HTTPException(status_code=400, detail="Select a drug or supply δD, δP, δH values.")
        dd, dp, dh = data.drug_d, data.drug_p, data.drug_h

    if data.polymer_id is not None:
        p = db.query(Polymer).filter(Polymer.id == data.polymer_id).first()
        if not p:
            raise HTTPException(status_code=404, detail="Polymer not found.")
        pd, pp, ph = p.delta_d, p.delta_p, p.delta_h
        poly_info = _ser_poly(p)
    else:
        if None in (data.polymer_d, data.polymer_p, data.polymer_h):
            raise HTTPException(status_code=400, detail="Select a polymer or supply δD, δP, δH values.")
        pd, pp, ph = data.polymer_d, data.polymer_p, data.polymer_h

    res = calculate_drug_polymer_ra(dd, dp, dh, pd, pp, ph)  # type: ignore
    return {"drug": drug_info, "polymer": poly_info, **res}


@router.get("/drug-polymer/rank/{drug_id}")
def rank_for_drug(
    drug_id: int,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    d = db.query(DrugHsp).filter(DrugHsp.id == drug_id).first()
    if not d:
        raise HTTPException(status_code=404, detail="Drug not found.")
    polymers = [_ser_poly(p) for p in db.query(Polymer).order_by(Polymer.name.asc()).all()]
    return rank_polymers_for_drug(_ser_drug(d), polymers)


@router.post("/admin/drugs", status_code=201)
def admin_add_drug(data: DrugHspInput, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    ident = (data.identifier or "").strip() or _slug_ident("DRG", data.name)
    if db.query(DrugHsp).filter((DrugHsp.name == data.name.strip()) | (DrugHsp.identifier == ident)).first():
        raise HTTPException(status_code=409, detail="Drug with that name or identifier already exists.")
    d = DrugHsp(
        name=data.name.strip(),
        identifier=ident,
        delta_d=data.delta_d,
        delta_p=data.delta_p,
        delta_h=data.delta_h,
        reference_source=data.reference_source.strip(),
        is_verified_literature=False,
    )
    db.add(d)
    db.commit()
    db.refresh(d)
    return _ser_drug(d)


@router.put("/admin/drugs/{drug_id}")
def admin_edit_drug(drug_id: int, data: DrugHspInput, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    d = db.query(DrugHsp).filter(DrugHsp.id == drug_id).first()
    if not d:
        raise HTTPException(status_code=404, detail="Drug not found.")
    d.name = data.name.strip()
    if data.identifier:
        d.identifier = data.identifier.strip()
    d.delta_d = data.delta_d
    d.delta_p = data.delta_p
    d.delta_h = data.delta_h
    d.reference_source = data.reference_source.strip()
    db.commit()
    db.refresh(d)
    return _ser_drug(d)


@router.delete("/admin/drugs/{drug_id}")
def admin_delete_drug(drug_id: int, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    d = db.query(DrugHsp).filter(DrugHsp.id == drug_id).first()
    if not d:
        raise HTTPException(status_code=404, detail="Drug not found.")
    db.delete(d)
    db.commit()
    return {"message": f"Deleted drug '{d.name}'."}


# ===== Combined Solubility Predictor (from DrugXpert combined-solubility.html) =====
@router.get("/solubility-materials")
def list_solubility_materials(db: Session = Depends(get_db)):
    rows = db.query(SolubilityMaterial).order_by(SolubilityMaterial.name.asc()).all()
    return [_ser_sol_mat(m) for m in rows]


@router.post("/combined-solubility")
def predict_combined_solubility(
    data: CombinedSolubilityRequest,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    resolved = []
    for idx, sel in enumerate(data.materials, 1):
        if sel.material_id is not None:
            m = db.query(SolubilityMaterial).filter(SolubilityMaterial.id == sel.material_id).first()
            if not m:
                raise HTTPException(status_code=404, detail=f"Solubility material {idx} not found.")
            resolved.append({
                "id": m.id,
                "name": m.name,
                "log_p": m.log_p,
                "mw": m.mw,
                "aromatic_proportion": m.aromatic_proportion,
                "rotatable_bonds": m.rotatable_bonds,
            })
        else:
            if None in (sel.log_p, sel.mw, sel.aromatic_proportion, sel.rotatable_bonds):
                raise HTTPException(
                    status_code=400,
                    detail=f"Material {idx} needs either a database selection or LogP, MW, AP, and RB values.",
                )
            resolved.append({
                "id": None,
                "name": (sel.name or f"Custom Material {idx}").strip(),
                "log_p": sel.log_p,
                "mw": sel.mw,
                "aromatic_proportion": sel.aromatic_proportion,
                "rotatable_bonds": sel.rotatable_bonds,
            })
    try:
        return calculate_combined_solubility(resolved, data.ratios)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/admin/solubility-materials", status_code=201)
def admin_add_sol_material(
    data: SolubilityMaterialInput,
    admin: AdminAccount = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    if db.query(SolubilityMaterial).filter(SolubilityMaterial.name == data.name.strip()).first():
        raise HTTPException(status_code=409, detail="Solubility material with that name already exists.")
    m = SolubilityMaterial(
        name=data.name.strip(),
        log_p=data.log_p,
        mw=data.mw,
        aromatic_proportion=data.aromatic_proportion,
        rotatable_bonds=data.rotatable_bonds,
        notes=data.notes,
    )
    db.add(m)
    db.commit()
    db.refresh(m)
    return _ser_sol_mat(m)


@router.put("/admin/solubility-materials/{material_id}")
def admin_edit_sol_material(
    material_id: int,
    data: SolubilityMaterialInput,
    admin: AdminAccount = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    m = db.query(SolubilityMaterial).filter(SolubilityMaterial.id == material_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="Solubility material not found.")
    m.name = data.name.strip()
    m.log_p = data.log_p
    m.mw = data.mw
    m.aromatic_proportion = data.aromatic_proportion
    m.rotatable_bonds = data.rotatable_bonds
    m.notes = data.notes
    db.commit()
    db.refresh(m)
    return _ser_sol_mat(m)


@router.delete("/admin/solubility-materials/{material_id}")
def admin_delete_sol_material(
    material_id: int,
    admin: AdminAccount = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    m = db.query(SolubilityMaterial).filter(SolubilityMaterial.id == material_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="Solubility material not found.")
    db.delete(m)
    db.commit()
    return {"message": f"Deleted solubility material '{m.name}'."}
