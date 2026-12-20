"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Atom,
  Database,
  Droplets,
  FlaskConical,
  Info,
  Lock,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { DashboardShell } from "@/components/DashboardShell";
import { SubscriptionGate } from "@/components/SubscriptionGate";
import { useShree } from "@/contexts/ShreeContext";
import { apiFetch, getToken } from "@/lib/api";
import type { Polymer, Solvent } from "@/types";

type TabId = "drug-polymer" | "polymer-solvent" | "combined-solubility" | "admin-db" | "about";

interface DrugHsp {
  id: number;
  name: string;
  identifier: string;
  delta_d: number;
  delta_p: number;
  delta_h: number;
  hsp_total: number;
  reference_source: string;
  is_verified_literature: boolean;
}

interface SolubilityMaterial {
  id: number;
  name: string;
  log_p: number;
  mw: number;
  aromatic_proportion: number;
  rotatable_bonds: number;
  esol_log_s: number;
  notes?: string | null;
}

interface CombinedSlot {
  mode: "db" | "custom";
  material_id: string;
  name: string;
  log_p: string;
  mw: string;
  ap: string;
  rb: string;
}

const BAND_COLORS: Record<string, string> = {
  excellent: "#10b981",
  good: "#22d3ee",
  moderate: "#f59e0b",
  low: "#f97316",
  poor: "#f43f5e",
};

const RATIOS_2 = ["1:1", "1:2", "1:3", "2:1", "2:3", "3:1", "3:2", "3:3", "Custom Ratio"];
const RATIOS_3 = [
  "1:1:1",
  "1:1:2",
  "1:2:1",
  "1:2:3",
  "1:3:1",
  "2:1:1",
  "2:3:1",
  "3:1:2",
  "3:3:3",
  "Custom Ratio",
];

const hspTotal = (d: number, p: number, h: number) => Math.sqrt(d * d + p * p + h * h);
const calcEsolPreview = (logP: number, mw: number, rb: number, ap: number) =>
  0.16 - 1.5 * logP - 0.01 * (mw - 40) + 0.066 * rb + 0.066 * ap;

const fmtNum = (x: number | null | undefined, digits = 4) => {
  if (x === null || x === undefined || !Number.isFinite(x)) return "—";
  return Number(x).toFixed(digits).replace(/\.?0+$/, (m) => (m.startsWith(".") ? "" : m));
};

const fmtDecimal = (x: number) =>
  x === 0
    ? "0"
    : Number(x).toLocaleString("en-US", {
        useGrouping: false,
        maximumFractionDigits: 12,
      });

export default function DrugXpertPage() {
  const { setContextData, askShree } = useShree();
  const [tab, setTab] = useState<TabId>("drug-polymer");
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [hasAdminToken, setHasAdminToken] = useState(false);

  // Databases
  const [drugs, setDrugs] = useState<DrugHsp[]>([]);
  const [polymers, setPolymers] = useState<Polymer[]>([]);
  const [solvents, setSolvents] = useState<Solvent[]>([]);
  const [solMats, setSolMats] = useState<SolubilityMaterial[]>([]);
  const [method, setMethod] = useState<any>(null);

  // Tab 1: Drug-Polymer HSP Compatibility (index.html)
  const [drugSearch, setDrugSearch] = useState("");
  const [dpPolySearch, setDpPolySearch] = useState("");
  const [selectedDrugId, setSelectedDrugId] = useState<number | null>(null);
  const [dpSelectedPolyId, setDpSelectedPolyId] = useState<number | null>(null);
  const [dpPairRes, setDpPairRes] = useState<any>(null);
  const [dpRankRes, setDpRankRes] = useState<any>(null);

  // Tab 2: Compatible Solvents for Polymer (compatible-solvents.html)
  const [psPolySearch, setPsPolySearch] = useState("");
  const [solvSearch, setSolvSearch] = useState("");
  const [psSelectedPolyId, setPsSelectedPolyId] = useState<number | null>(null);
  const [selectedSolvId, setSelectedSolvId] = useState<number | null>(null);
  const [psPairRes, setPsPairRes] = useState<any>(null);
  const [psRankRes, setPsRankRes] = useState<any>(null);

  // Tab 3: Combined Solubility Predictor (combined-solubility.html)
  const [matCount, setMatCount] = useState<2 | 3>(2);
  const [ratioPreset, setRatioPreset] = useState<string>("1:1");
  const [customRatios, setCustomRatios] = useState<[string, string, string]>(["1", "1", "1"]);
  const [slots, setSlots] = useState<CombinedSlot[]>([
    { mode: "db", material_id: "", name: "", log_p: "2.5", mw: "300", ap: "0.4", rb: "3" },
    { mode: "db", material_id: "", name: "", log_p: "1.2", mw: "600", ap: "0.1", rb: "8" },
    { mode: "db", material_id: "", name: "", log_p: "1.8", mw: "450", ap: "0.25", rb: "5" },
  ]);
  const [combRes, setCombRes] = useState<any>(null);

  // Tab 4: Admin DB Management forms
  const [adminSub, setAdminSub] = useState<"drugs" | "polymers" | "solvents" | "solmats">("drugs");
  const [drugForm, setDrugForm] = useState({ name: "", delta_d: "", delta_p: "", delta_h: "", reference_source: "Admin Entered HSP" });
  const [polyForm, setPolyForm] = useState({ name: "", identifier: "", delta_d: "", delta_p: "", delta_h: "", ro: "", category: "", reference_source: "Admin Entered HSP" });
  const [solvForm, setSolvForm] = useState({ name: "", identifier: "", delta_d: "", delta_p: "", delta_h: "", boiling_point_c: "", chemical_class: "", reference_source: "Admin Entered HSP" });
  const [matForm, setMatForm] = useState({ name: "", log_p: "", mw: "", aromatic_proportion: "", rotatable_bonds: "", notes: "" });

  const loadAllDbs = useCallback(async () => {
    try {
      const [dList, pList, sList, mList, meth] = await Promise.all([
        apiFetch<DrugHsp[]>("/drugxpert/drugs", { auth: "none" }),
        apiFetch<Polymer[]>("/drugxpert/polymers", { auth: "none" }),
        apiFetch<Solvent[]>("/drugxpert/solvents", { auth: "none" }),
        apiFetch<SolubilityMaterial[]>("/drugxpert/solubility-materials", { auth: "none" }),
        apiFetch("/drugxpert/methodology", { auth: "none" }),
      ]);
      setDrugs(dList);
      setPolymers(pList);
      setSolvents(sList);
      setSolMats(mList);
      setMethod(meth);
      if (dList.length) setSelectedDrugId((prev) => prev ?? dList[0].id);
      if (pList.length) {
        setDpSelectedPolyId((prev) => prev ?? pList[0].id);
        setPsSelectedPolyId((prev) => prev ?? pList[0].id);
      }
      if (sList.length) setSelectedSolvId((prev) => prev ?? sList[0].id);
      if (mList.length) {
        setSlots((prev) => {
          const next = [...prev];
          if (!next[0].material_id && mList[0]) next[0] = { ...next[0], material_id: String(mList[0].id) };
          if (!next[1].material_id && mList[1]) next[1] = { ...next[1], material_id: String(mList[1].id) };
          if (!next[2].material_id && mList[2]) next[2] = { ...next[2], material_id: String(mList[2].id) };
          return next;
        });
      }
    } catch {
      // handled gracefully
    }
  }, []);

  useEffect(() => {
    loadAllDbs();
    setHasAdminToken(Boolean(getToken("admin")));
  }, [loadAllDbs]);

  const selectedDrug = useMemo(() => drugs.find((d) => d.id === selectedDrugId) || null, [drugs, selectedDrugId]);
  const dpSelectedPoly = useMemo(() => polymers.find((p) => p.id === dpSelectedPolyId) || null, [polymers, dpSelectedPolyId]);
  const psSelectedPoly = useMemo(() => polymers.find((p) => p.id === psSelectedPolyId) || null, [polymers, psSelectedPolyId]);

  useEffect(() => {
    setContextData({
      active_tab: tab,
      selected_drug: selectedDrug?.name,
      drug_polymer_ra: dpPairRes?.ra,
      polymer_solvent_ra: psPairRes?.ra,
      combined_solubility_mol_l: combRes?.combined_solubility_mol_l,
    });
  }, [tab, selectedDrug, dpPairRes, psPairRes, combRes, setContextData]);

  // Auto-rank polymers whenever selectedDrug changes
  useEffect(() => {
    if (!selectedDrugId || tab !== "drug-polymer") return;
    apiFetch(`/drugxpert/drug-polymer/rank/${selectedDrugId}`)
      .then(setDpRankRes)
      .catch(() => {});
  }, [selectedDrugId, tab]);

  // Active molar ratio list & normalized weights
  const activeRatios = useMemo(() => {
    if (ratioPreset === "Custom Ratio") {
      return customRatios.slice(0, matCount).map((x) => Number(x));
    }
    return ratioPreset.split(":").map(Number);
  }, [ratioPreset, customRatios, matCount]);

  const normalizedWeights = useMemo(() => {
    if (activeRatios.some((x) => !Number.isFinite(x) || x <= 0)) return null;
    const sum = activeRatios.reduce((a, b) => a + b, 0);
    return activeRatios.map((x) => x / sum);
  }, [activeRatios]);

  // Handlers
  const calcDrugPolymerPair = async () => {
    if (!selectedDrugId || !dpSelectedPolyId) return;
    setErr("");
    setNotice("");
    try {
      const res = await apiFetch("/drugxpert/drug-polymer/calculate", {
        method: "POST",
        body: JSON.stringify({ drug_id: selectedDrugId, polymer_id: dpSelectedPolyId }),
      });
      setDpPairRes(res);
      const rk = await apiFetch(`/drugxpert/drug-polymer/rank/${selectedDrugId}`);
      setDpRankRes(rk);
    } catch (e: any) {
      setErr(e?.message || "Calculation failed.");
    }
  };

  const calcPolySolvPair = async () => {
    if (!psSelectedPolyId || !selectedSolvId) return;
    setErr("");
    try {
      setPsPairRes(
        await apiFetch("/drugxpert/calculate", {
          method: "POST",
          body: JSON.stringify({ polymer_id: psSelectedPolyId, solvent_id: selectedSolvId }),
        })
      );
    } catch (e: any) {
      setErr(e?.message || "Calculation failed.");
    }
  };

  const rankSolventsForPoly = async () => {
    if (!psSelectedPolyId) return;
    setErr("");
    try {
      setPsRankRes(await apiFetch(`/drugxpert/rank/${psSelectedPolyId}`));
    } catch (e: any) {
      setErr(e?.message || "Ranking failed.");
    }
  };

  const runCombinedSolubility = async () => {
    setErr("");
    setNotice("");
    if (!normalizedWeights) {
      setErr("Enter valid positive molar ratio values.");
      return;
    }
    try {
      const materials = slots.slice(0, matCount).map((s, idx) => {
        if (s.mode === "db") {
          if (!s.material_id) throw new Error(`Please select Material ${idx + 1}.`);
          return { material_id: Number(s.material_id) };
        }
        return {
          name: s.name.trim() || `Custom Material ${idx + 1}`,
          log_p: Number(s.log_p),
          mw: Number(s.mw),
          aromatic_proportion: Number(s.ap),
          rotatable_bonds: Number(s.rb),
        };
      });
      const res = await apiFetch("/drugxpert/combined-solubility", {
        method: "POST",
        body: JSON.stringify({ materials, ratios: activeRatios }),
      });
      setCombRes(res);
    } catch (e: any) {
      setErr(e?.message || "Combined solubility prediction failed.");
    }
  };

  // Admin CRUD actions
  const adminAction = async (fn: () => Promise<void>, okMsg: string) => {
    setErr("");
    setNotice("");
    try {
      await fn();
      setNotice(okMsg);
      await loadAllDbs();
    } catch (e: any) {
      setErr(e?.message || "Admin action failed.");
    }
  };

  const filteredDrugs = drugs.filter((d) => `${d.name} ${d.identifier}`.toLowerCase().includes(drugSearch.toLowerCase()));
  const filteredDpPolys = polymers.filter((p) => `${p.name} ${p.identifier}`.toLowerCase().includes(dpPolySearch.toLowerCase()));
  const filteredPsPolys = polymers.filter((p) => `${p.name} ${p.identifier}`.toLowerCase().includes(psPolySearch.toLowerCase()));
  const filteredSolvs = solvents.filter((s) => `${s.name} ${s.identifier}`.toLowerCase().includes(solvSearch.toLowerCase()));

  return (
    <DashboardShell featureSlug="drugxpert">
      <SubscriptionGate>
        <div className="space-y-5">
          {/* Header */}
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <h1 className="text-2xl font-bold text-white flex items-center gap-2">
                <Atom className="h-6 w-6 text-cyan-400" /> DrugXpert — HSP Compatibility Platform
              </h1>
              <p className="text-xs text-navy-200 font-mono mt-0.5">
                Drug–Polymer HSP Screening • Compatible Solvents for Polymer • Combined Solubility Predictor
              </p>
            </div>
            <button
              type="button"
              onClick={() => askShree(`Explain the current DrugXpert module (${tab}) and my latest HSP or solubility result.`)}
              className="sx-btn-navy text-xs shrink-0"
            >
              <Sparkles className="h-4 w-4 text-cyan-300" /> Explain with Shree AI
            </button>
          </div>

          {/* Module Tabs */}
          <div className="flex flex-wrap gap-2">
            {([
              ["drug-polymer", "HSP Compatibility (Drug–Polymer)", Atom],
              ["polymer-solvent", "Compatible Solvents for Polymer", Droplets],
              ["combined-solubility", "Combined Solubility Predictor", FlaskConical],
              ["admin-db", "Database Control (Admin)", Database],
              ["about", "About & Methodology", Info],
            ] as [TabId, string, any][]).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTab(id);
                  setErr("");
                  setNotice("");
                  if (id === "admin-db") setHasAdminToken(Boolean(getToken("admin")));
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold border transition ${
                  tab === id
                    ? "border-cyan-400 bg-cyan-500/20 text-cyan-200 shadow-3d-sm"
                    : "border-navy-600/50 bg-navy-900/70 text-navy-200 hover:border-navy-400"
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>

          {err && <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-xs text-rose-200">{err}</div>}
          {notice && <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-200">{notice}</div>}

          {/* ================= TAB 1: DRUG–POLYMER HSP COMPATIBILITY (index.html) ================= */}
          {tab === "drug-polymer" && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Drug Card */}
                <div className="sx-card p-5 space-y-3">
                  <div>
                    <h2 className="text-base font-bold text-white">Select Drug ({drugs.length})</h2>
                    <p className="text-xs text-navy-300">Search and choose a drug from the HSP database</p>
                  </div>
                  <div className="relative">
                    <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-navy-400" />
                    <input className="sx-input pl-8 py-1.5 text-xs" placeholder="Search drug..." value={drugSearch} onChange={(e) => setDrugSearch(e.target.value)} />
                  </div>
                  <select className="sx-input text-xs" value={selectedDrugId ?? ""} onChange={(e) => setSelectedDrugId(e.target.value ? Number(e.target.value) : null)}>
                    <option value="">Select Drug</option>
                    {filteredDrugs.map((d) => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                  <div className="grid grid-cols-4 gap-2 text-center">
                    <div className="rounded-lg bg-navy-950/70 p-2.5 border border-navy-800"><div className="text-[10px] text-navy-400">δD</div><div className="text-sm font-bold text-white">{selectedDrug ? selectedDrug.delta_d.toFixed(2) : "—"}</div><div className="text-[9px] text-navy-400">MPa½</div></div>
                    <div className="rounded-lg bg-navy-950/70 p-2.5 border border-navy-800"><div className="text-[10px] text-navy-400">δP</div><div className="text-sm font-bold text-white">{selectedDrug ? selectedDrug.delta_p.toFixed(2) : "—"}</div><div className="text-[9px] text-navy-400">MPa½</div></div>
                    <div className="rounded-lg bg-navy-950/70 p-2.5 border border-navy-800"><div className="text-[10px] text-navy-400">δH</div><div className="text-sm font-bold text-white">{selectedDrug ? selectedDrug.delta_h.toFixed(2) : "—"}</div><div className="text-[9px] text-navy-400">MPa½</div></div>
                    <div className="rounded-lg bg-navy-950/70 p-2.5 border border-cyan-500/30"><div className="text-[10px] text-cyan-300">HSP Total</div><div className="text-sm font-bold text-cyan-200">{selectedDrug ? selectedDrug.hsp_total.toFixed(2) : "—"}</div><div className="text-[9px] text-navy-400">MPa½</div></div>
                  </div>
                </div>

                {/* Polymer Card */}
                <div className="sx-card p-5 space-y-3">
                  <div>
                    <h2 className="text-base font-bold text-white">Select Polymer ({polymers.length})</h2>
                    <p className="text-xs text-navy-300">Search and choose a polymer carrier from the database</p>
                  </div>
                  <div className="relative">
                    <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-navy-400" />
                    <input className="sx-input pl-8 py-1.5 text-xs" placeholder="Search polymer..." value={dpPolySearch} onChange={(e) => setDpPolySearch(e.target.value)} />
                  </div>
                  <select className="sx-input text-xs" value={dpSelectedPolyId ?? ""} onChange={(e) => setDpSelectedPolyId(e.target.value ? Number(e.target.value) : null)}>
                    <option value="">Select Polymer</option>
                    {filteredDpPolys.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                  <div className="grid grid-cols-4 gap-2 text-center">
                    <div className="rounded-lg bg-navy-950/70 p-2.5 border border-navy-800"><div className="text-[10px] text-navy-400">δD</div><div className="text-sm font-bold text-white">{dpSelectedPoly ? dpSelectedPoly.delta_d.toFixed(2) : "—"}</div><div className="text-[9px] text-navy-400">MPa½</div></div>
                    <div className="rounded-lg bg-navy-950/70 p-2.5 border border-navy-800"><div className="text-[10px] text-navy-400">δP</div><div className="text-sm font-bold text-white">{dpSelectedPoly ? dpSelectedPoly.delta_p.toFixed(2) : "—"}</div><div className="text-[9px] text-navy-400">MPa½</div></div>
                    <div className="rounded-lg bg-navy-950/70 p-2.5 border border-navy-800"><div className="text-[10px] text-navy-400">δH</div><div className="text-sm font-bold text-white">{dpSelectedPoly ? dpSelectedPoly.delta_h.toFixed(2) : "—"}</div><div className="text-[9px] text-navy-400">MPa½</div></div>
                    <div className="rounded-lg bg-navy-950/70 p-2.5 border border-cyan-500/30"><div className="text-[10px] text-cyan-300">HSP Total</div><div className="text-sm font-bold text-cyan-200">{dpSelectedPoly ? hspTotal(dpSelectedPoly.delta_d, dpSelectedPoly.delta_p, dpSelectedPoly.delta_h).toFixed(2) : "—"}</div><div className="text-[9px] text-navy-400">MPa½</div></div>
                  </div>
                </div>
              </div>

              {/* HSP Ra Calculator */}
              <div className="sx-card p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-white">HSP Ra Calculator (Drug × Polymer)</h2>
                    <p className="text-xs text-navy-300 font-mono">Ra = √[4(δD_drug − δD_poly)² + (δP_drug − δP_poly)² + (δH_drug − δH_poly)²]</p>
                  </div>
                  <button type="button" onClick={calcDrugPolymerPair} className="sx-btn-primary text-xs">
                    Calculate HSP Ra
                  </button>
                </div>

                {dpPairRes && (
                  <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-[11px] text-emerald-200 uppercase font-semibold">
                        {dpPairRes.drug?.name} × {dpPairRes.polymer?.name}
                      </div>
                      <div className="text-3xl font-extrabold text-white mt-0.5">
                        {Number(dpPairRes.ra).toFixed(3)} <span className="text-sm font-normal text-navy-200">MPa½</span>
                      </div>
                      <div className="text-xs font-bold mt-1" style={{ color: BAND_COLORS[dpPairRes.rank_code] || "#10b981" }}>
                        {dpPairRes.compatibility_level}
                      </div>
                    </div>
                    <div className="flex gap-4 text-xs text-navy-100 font-mono">
                      <div>ΔδD: <strong>{dpPairRes.delta_d_diff}</strong></div>
                      <div>ΔδP: <strong>{dpPairRes.delta_p_diff}</strong></div>
                      <div>ΔδH: <strong>{dpPairRes.delta_h_diff}</strong></div>
                    </div>
                  </div>
                )}
              </div>

              {/* Polymer Compatibility Ranking Table */}
              <div className="sx-card p-5 space-y-3 overflow-x-auto">
                <div>
                  <h2 className="text-base font-bold text-white">
                    Polymer Compatibility Ranking {selectedDrug ? `— ${selectedDrug.name}` : ""}
                  </h2>
                  <p className="text-xs text-navy-300">Lower Ra indicates closer HSP similarity (Bands: ≤3 Excellent, ≤5 Good, ≤8 Moderate, ≤12 Low, &gt;12 Poor)</p>
                </div>
                <table className="w-full text-left text-xs min-w-[700px]">
                  <thead className="border-b border-navy-700 text-navy-300 uppercase">
                    <tr>
                      <th className="py-2 pr-3">Rank</th>
                      <th className="py-2 pr-3">Polymer</th>
                      <th className="py-2 pr-3">δD</th>
                      <th className="py-2 pr-3">δP</th>
                      <th className="py-2 pr-3">δH</th>
                      <th className="py-2 pr-3">HSP Total</th>
                      <th className="py-2 pr-3">Ra</th>
                      <th className="py-2">Compatibility</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-navy-800/60">
                    {!dpRankRes?.ranked_polymers?.length ? (
                      <tr><td colSpan={8} className="py-4 text-navy-300">Select a drug to generate polymer compatibility ranking.</td></tr>
                    ) : (
                      dpRankRes.ranked_polymers.map((row: any, idx: number) => (
                        <tr key={row.polymer_id} className="hover:bg-navy-900/40">
                          <td className={`py-2 pr-3 font-bold ${idx === 0 ? "text-emerald-300" : "text-navy-300"}`}>#{idx + 1}</td>
                          <td className="py-2 pr-3 font-semibold text-white">
                            {row.polymer_name}
                            {!row.is_verified_literature && (
                              <span className="ml-1.5 rounded bg-amber-500/15 px-1 py-0.5 text-[9px] text-amber-200">ref dataset</span>
                            )}
                          </td>
                          <td className="py-2 pr-3 font-mono">{Number(row.delta_d).toFixed(2)}</td>
                          <td className="py-2 pr-3 font-mono">{Number(row.delta_p).toFixed(2)}</td>
                          <td className="py-2 pr-3 font-mono">{Number(row.delta_h).toFixed(2)}</td>
                          <td className="py-2 pr-3 font-mono text-navy-200">{Number(row.hsp_total).toFixed(2)}</td>
                          <td className="py-2 pr-3 font-mono font-bold text-cyan-300">{Number(row.ra).toFixed(3)}</td>
                          <td className="py-2">
                            <span
                              className="sx-badge text-[10px]"
                              style={{ backgroundColor: `${BAND_COLORS[row.rank_code]}22`, color: BAND_COLORS[row.rank_code] }}
                            >
                              {row.compatibility_level}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ================= TAB 2: COMPATIBLE SOLVENTS FOR POLYMER (compatible-solvents.html) ================= */}
          {tab === "polymer-solvent" && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="sx-card p-5 space-y-3">
                  <label className="sx-label">Select Polymer ({polymers.length} entries)</label>
                  <div className="relative">
                    <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-navy-400" />
                    <input className="sx-input pl-8 py-1.5 text-xs" placeholder="Filter polymer..." value={psPolySearch} onChange={(e) => setPsPolySearch(e.target.value)} />
                  </div>
                  <select className="sx-input text-xs" value={psSelectedPolyId ?? ""} onChange={(e) => setPsSelectedPolyId(Number(e.target.value))}>
                    {filteredPsPolys.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.identifier}) — δD:{p.delta_d} δP:{p.delta_p} δH:{p.delta_h}
                      </option>
                    ))}
                  </select>
                  {psSelectedPoly && (
                    <div className="grid grid-cols-3 gap-2 text-center text-xs">
                      <div className="rounded bg-navy-950/70 p-2"><div className="text-[10px] text-navy-400">δD</div><strong>{psSelectedPoly.delta_d}</strong></div>
                      <div className="rounded bg-navy-950/70 p-2"><div className="text-[10px] text-navy-400">δP</div><strong>{psSelectedPoly.delta_p}</strong></div>
                      <div className="rounded bg-navy-950/70 p-2"><div className="text-[10px] text-navy-400">δH</div><strong>{psSelectedPoly.delta_h}</strong></div>
                    </div>
                  )}
                  <button type="button" onClick={rankSolventsForPoly} className="sx-btn-primary w-full text-xs">
                    Find Compatible Solvents
                  </button>
                </div>

                <div className="sx-card p-5 space-y-3">
                  <label className="sx-label">Pairwise Solvent Selection ({solvents.length} entries)</label>
                  <div className="relative">
                    <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-navy-400" />
                    <input className="sx-input pl-8 py-1.5 text-xs" placeholder="Filter solvent..." value={solvSearch} onChange={(e) => setSolvSearch(e.target.value)} />
                  </div>
                  <select className="sx-input text-xs" value={selectedSolvId ?? ""} onChange={(e) => setSelectedSolvId(Number(e.target.value))}>
                    {filteredSolvs.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.identifier}) — δD:{s.delta_d} δP:{s.delta_p} δH:{s.delta_h}
                      </option>
                    ))}
                  </select>
                  <button type="button" onClick={calcPolySolvPair} className="sx-btn-navy w-full text-xs">
                    Calculate Exact Polymer × Solvent Ra
                  </button>
                  {psPairRes && (
                    <div className="rounded-xl border border-cyan-500/35 bg-navy-950/70 p-3 text-xs space-y-1">
                      <div className="flex justify-between items-center">
                        <span className="font-bold text-white">{psPairRes.polymer?.name} × {psPairRes.solvent?.name}</span>
                        <span className="font-bold" style={{ color: BAND_COLORS[psPairRes.rank_code] }}>{psPairRes.compatibility_level}</span>
                      </div>
                      <div className="font-mono text-cyan-300">
                        Ra = {psPairRes.ra} MPa½ &nbsp;|&nbsp; RED = {psPairRes.red ?? "N/A"} &nbsp;|&nbsp; Δ(D/P/H): {psPairRes.delta_d_diff}/{psPairRes.delta_p_diff}/{psPairRes.delta_h_diff}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {psRankRes && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="sx-card p-3.5 border-emerald-400/40"><div className="text-xs text-emerald-300">Excellent (Ra ≤ 4)</div><div className="text-2xl font-extrabold text-white">{psRankRes.summary_counts.excellent}</div></div>
                    <div className="sx-card p-3.5 border-cyan-400/40"><div className="text-xs text-cyan-300">Good (4 &lt; Ra ≤ 8)</div><div className="text-2xl font-extrabold text-white">{psRankRes.summary_counts.good}</div></div>
                    <div className="sx-card p-3.5 border-amber-400/40"><div className="text-xs text-amber-300">Moderate (8 &lt; Ra ≤ 12)</div><div className="text-2xl font-extrabold text-white">{psRankRes.summary_counts.moderate}</div></div>
                    <div className="sx-card p-3.5 border-rose-400/40"><div className="text-xs text-rose-300">Low (Ra &gt; 12)</div><div className="text-2xl font-extrabold text-white">{psRankRes.summary_counts.low}</div></div>
                  </div>

                  <div className="sx-card p-5">
                    <h3 className="text-sm font-bold text-white mb-3">Solvent Ra Ranking — {psRankRes.polymer.name} (Lower = Better Compatibility)</h3>
                    <div className="h-72 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={psRankRes.ranked_solvents.slice(0, 12)}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#182c5e" />
                          <XAxis dataKey="solvent_name" stroke="#91abf0" tick={{ fontSize: 10 }} interval={0} angle={-20} textAnchor="end" height={60} />
                          <YAxis stroke="#91abf0" />
                          <Tooltip contentStyle={{ backgroundColor: "#0a132c", border: "1px solid #22d3ee" }} />
                          <Bar dataKey="ra" name="Ra (MPa^0.5)">
                            {psRankRes.ranked_solvents.slice(0, 12).map((row: any, i: number) => (
                              <Cell key={i} fill={BAND_COLORS[row.rank_code] || "#22d3ee"} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="sx-card p-5 overflow-x-auto">
                    <table className="w-full text-left text-xs min-w-[760px]">
                      <thead className="border-b border-navy-600/60 text-navy-300 uppercase">
                        <tr>
                          <th className="py-2 pr-3">Rank</th>
                          <th className="py-2 pr-3">Solvent</th>
                          <th className="py-2 pr-3">δD / δP / δH</th>
                          <th className="py-2 pr-3">Ra</th>
                          <th className="py-2 pr-3">RED</th>
                          <th className="py-2 pr-3">Compatibility</th>
                          <th className="py-2">Reference</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-navy-700/50">
                        {psRankRes.ranked_solvents.map((r: any, idx: number) => (
                          <tr key={r.solvent_id}>
                            <td className="py-2 pr-3 font-mono text-navy-300">#{idx + 1}</td>
                            <td className="py-2 pr-3 font-semibold text-white">
                              {r.solvent_name}
                              <br />
                              <span className="font-mono text-[10px] text-navy-400">{r.solvent_identifier}</span>
                            </td>
                            <td className="py-2 pr-3 font-mono">{r.delta_d} / {r.delta_p} / {r.delta_h}</td>
                            <td className="py-2 pr-3 font-bold text-cyan-300">{r.ra}</td>
                            <td className="py-2 pr-3">{r.red ?? "—"}</td>
                            <td className="py-2 pr-3">
                              <span className="sx-badge text-[10px]" style={{ backgroundColor: `${BAND_COLORS[r.rank_code]}25`, color: BAND_COLORS[r.rank_code] }}>
                                {r.compatibility_level}
                              </span>
                            </td>
                            <td className="py-2 text-[11px] text-navy-300">{r.reference_source}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================= TAB 3: COMBINED SOLUBILITY PREDICTOR (combined-solubility.html) ================= */}
          {tab === "combined-solubility" && (
            <div className="space-y-5">
              <div className="sx-card p-5 space-y-4">
                <div>
                  <h2 className="text-base font-bold text-white">Combined Solubility Predictor (2 or 3 Materials)</h2>
                  <p className="text-xs text-navy-300">Predict combined solubility using ESOL Log S values and log-linear molar ratio mixing.</p>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="sx-label">Number of Materials</label>
                    <select
                      className="sx-input text-xs"
                      value={matCount}
                      onChange={(e) => {
                        const n = Number(e.target.value) as 2 | 3;
                        setMatCount(n);
                        setRatioPreset(n === 2 ? "1:1" : "1:1:1");
                        setCombRes(null);
                      }}
                    >
                      <option value={2}>2 Materials</option>
                      <option value={3}>3 Materials</option>
                    </select>
                  </div>
                  <div>
                    <label className="sx-label">Molar Ratio</label>
                    <select className="sx-input text-xs" value={ratioPreset} onChange={(e) => setRatioPreset(e.target.value)}>
                      {(matCount === 2 ? RATIOS_2 : RATIOS_3).map((opt) => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {ratioPreset === "Custom Ratio" && (
                  <div className={`grid gap-3 ${matCount === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
                    {Array.from({ length: matCount }).map((_, i) => (
                      <div key={i}>
                        <label className="sx-label">Ratio {i + 1}</label>
                        <input
                          type="number"
                          min="0.000001"
                          step="any"
                          className="sx-input text-xs"
                          value={customRatios[i]}
                          onChange={(e) => {
                            const next: [string, string, string] = [...customRatios] as any;
                            next[i] = e.target.value;
                            setCustomRatios(next);
                          }}
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div className="rounded-xl border border-navy-700/70 bg-navy-950/60 p-3.5">
                  <div className="text-[11px] font-bold text-navy-200 mb-2">Normalized Weights</div>
                  {!normalizedWeights ? (
                    <div className="text-xs text-rose-300">Enter valid positive ratios.</div>
                  ) : (
                    <div className={`grid gap-2 ${matCount === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
                      {normalizedWeights.map((w, i) => (
                        <div key={i} className="rounded-lg bg-navy-900 p-2.5 border border-navy-700/50 text-center">
                          <div className="text-[10px] text-navy-400">W{i + 1}</div>
                          <div className="text-base font-bold font-mono text-cyan-300">{w.toFixed(6)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Material Cards */}
              <div className={`grid grid-cols-1 gap-4 ${matCount === 3 ? "lg:grid-cols-3" : "lg:grid-cols-2"}`}>
                {Array.from({ length: matCount }).map((_, idx) => {
                  const s = slots[idx];
                  const dbItem = solMats.find((m) => String(m.id) === s.material_id);
                  const lp = s.mode === "db" ? dbItem?.log_p : Number(s.log_p);
                  const mw = s.mode === "db" ? dbItem?.mw : Number(s.mw);
                  const ap = s.mode === "db" ? dbItem?.aromatic_proportion : Number(s.ap);
                  const rb = s.mode === "db" ? dbItem?.rotatable_bonds : Number(s.rb);
                  const validDesc =
                    lp !== undefined &&
                    mw !== undefined &&
                    ap !== undefined &&
                    rb !== undefined &&
                    Number.isFinite(lp) &&
                    Number.isFinite(mw) &&
                    mw > 0 &&
                    Number.isFinite(ap) &&
                    ap >= 0 &&
                    ap <= 1 &&
                    Number.isFinite(rb);
                  const logSPreview = validDesc ? calcEsolPreview(lp!, mw!, rb!, ap!) : NaN;

                  return (
                    <div key={idx} className="sx-card border-l-4 border-l-cyan-500 p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-white">Material {idx + 1}</h3>
                        <div className="flex rounded-lg border border-navy-700 overflow-hidden text-[10px]">
                          <button
                            type="button"
                            onClick={() => setSlots((prev) => prev.map((x, i) => (i === idx ? { ...x, mode: "db" } : x)))}
                            className={`px-2 py-1 ${s.mode === "db" ? "bg-cyan-500/25 text-cyan-200 font-bold" : "text-navy-300"}`}
                          >
                            DB Select
                          </button>
                          <button
                            type="button"
                            onClick={() => setSlots((prev) => prev.map((x, i) => (i === idx ? { ...x, mode: "custom" } : x)))}
                            className={`px-2 py-1 ${s.mode === "custom" ? "bg-cyan-500/25 text-cyan-200 font-bold" : "text-navy-300"}`}
                          >
                            Custom
                          </button>
                        </div>
                      </div>

                      {s.mode === "db" ? (
                        <select
                          className="sx-input text-xs"
                          value={s.material_id}
                          onChange={(e) =>
                            setSlots((prev) => prev.map((x, i) => (i === idx ? { ...x, material_id: e.target.value } : x)))
                          }
                        >
                          <option value="">— Select material —</option>
                          {solMats.map((m) => (
                            <option key={m.id} value={String(m.id)}>{m.name}</option>
                          ))}
                        </select>
                      ) : (
                        <div className="grid grid-cols-2 gap-2">
                          <div className="col-span-2">
                            <input
                              className="sx-input text-xs py-1.5"
                              placeholder="Material name"
                              value={s.name}
                              onChange={(e) => setSlots((prev) => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))}
                            />
                          </div>
                          <div><label className="text-[10px] text-navy-300">LogP</label><input type="number" step="any" className="sx-input text-xs py-1" value={s.log_p} onChange={(e) => setSlots((prev) => prev.map((x, i) => (i === idx ? { ...x, log_p: e.target.value } : x)))} /></div>
                          <div><label className="text-[10px] text-navy-300">MW (g/mol)</label><input type="number" step="any" className="sx-input text-xs py-1" value={s.mw} onChange={(e) => setSlots((prev) => prev.map((x, i) => (i === idx ? { ...x, mw: e.target.value } : x)))} /></div>
                          <div><label className="text-[10px] text-navy-300">AP (0–1)</label><input type="number" step="any" className="sx-input text-xs py-1" value={s.ap} onChange={(e) => setSlots((prev) => prev.map((x, i) => (i === idx ? { ...x, ap: e.target.value } : x)))} /></div>
                          <div><label className="text-[10px] text-navy-300">Rotatable Bonds</label><input type="number" step="any" className="sx-input text-xs py-1" value={s.rb} onChange={(e) => setSlots((prev) => prev.map((x, i) => (i === idx ? { ...x, rb: e.target.value } : x)))} /></div>
                        </div>
                      )}

                      {validDesc && (
                        <>
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div className="rounded bg-navy-950/70 p-2"><div className="text-[10px] text-navy-400">LogP</div><div className="font-bold text-white">{fmtNum(lp)}</div></div>
                            <div className="rounded bg-navy-950/70 p-2"><div className="text-[10px] text-navy-400">Molecular Weight</div><div className="font-bold text-white">{fmtNum(mw)} g/mol</div></div>
                            <div className="rounded bg-navy-950/70 p-2"><div className="text-[10px] text-navy-400">Aromatic Prop.</div><div className="font-bold text-white">{fmtNum(ap)}</div></div>
                            <div className="rounded bg-navy-950/70 p-2"><div className="text-[10px] text-navy-400">Rotatable Bonds</div><div className="font-bold text-white">{fmtNum(rb)}</div></div>
                          </div>
                          <div className="rounded-lg border border-cyan-500/35 bg-cyan-500/10 p-2.5 text-center">
                            <div className="text-[10px] uppercase font-bold text-cyan-200">ESOL Predicted Log S</div>
                            <div className="text-lg font-extrabold font-mono text-white">{logSPreview.toFixed(6)}</div>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Predict Button & Result */}
              <div className="sx-card p-6 space-y-4">
                <div className="flex flex-col items-center gap-2">
                  <button type="button" onClick={runCombinedSolubility} className="sx-btn-primary text-sm px-8 py-3">
                    <FlaskConical className="h-4 w-4" /> Predict Combined Solubility
                  </button>
                </div>

                {combRes && (
                  <div className="rounded-xl border border-cyan-400/40 bg-navy-950/80 p-5 space-y-4">
                    <div>
                      <div className="text-xs uppercase font-bold text-cyan-300 tracking-wider">Predicted Combined Solubility</div>
                      <div className="text-3xl font-extrabold text-white mt-1 font-mono">
                        {fmtDecimal(combRes.combined_solubility_mol_l)} mol/L
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                      <div className="rounded-lg bg-navy-900/80 border border-navy-700/60 p-3">
                        <div className="text-navy-400">Combined Log S</div>
                        <div className="text-lg font-bold font-mono text-cyan-300 mt-0.5">{Number(combRes.combined_log_s).toFixed(6)}</div>
                      </div>
                      <div className="rounded-lg bg-navy-900/80 border border-navy-700/60 p-3">
                        <div className="text-navy-400">Ratio-Weighted Effective MW</div>
                        <div className="text-lg font-bold font-mono text-white mt-0.5">{fmtDecimal(combRes.effective_mw_g_mol)} g/mol</div>
                      </div>
                      <div className="rounded-lg bg-navy-900/80 border border-navy-700/60 p-3">
                        <div className="text-navy-400">Mass-Equivalent Combined Solubility</div>
                        <div className="text-lg font-bold font-mono text-emerald-300 mt-0.5">{fmtDecimal(combRes.mass_equivalent_ug_l)} µg/L</div>
                      </div>
                      <div className="rounded-lg bg-navy-900/80 border border-navy-700/60 p-3">
                        <div className="text-navy-400">Selected Molar Ratio</div>
                        <div className="text-lg font-bold font-mono text-white mt-0.5">{combRes.ratios.join(" : ")}</div>
                      </div>
                      {combRes.weights.map((w: number, i: number) => (
                        <div key={i} className="rounded-lg bg-navy-900/80 border border-navy-700/60 p-3">
                          <div className="text-navy-400">Weight W{i + 1}</div>
                          <div className="text-lg font-bold font-mono text-cyan-200 mt-0.5">{Number(w).toFixed(6)}</div>
                        </div>
                      ))}
                    </div>
                    <p className="text-[11px] text-navy-300 leading-relaxed">{combRes.model_note}</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================= TAB 4: DATABASE CONTROL (ADMIN) ================= */}
          {tab === "admin-db" && (
            <div className="sx-card p-6 space-y-4">
              {!hasAdminToken ? (
                <div className="py-10 text-center space-y-3">
                  <Lock className="h-9 w-9 text-cyan-400 mx-auto" />
                  <h2 className="text-lg font-bold text-white">Administrator Authentication Required</h2>
                  <p className="text-xs text-navy-300 max-w-md mx-auto">
                    All Drug, Polymer, Solvent, and Solubility Material edits are protected by the platform&apos;s authenticated Admin session (no hardcoded credentials).
                  </p>
                  <Link href="/admin/login" className="sx-btn-primary inline-flex text-xs">
                    Sign In to Admin Panel
                  </Link>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    {([
                      ["drugs", `Drug HSP (${drugs.length})`],
                      ["polymers", `Polymers (${polymers.length})`],
                      ["solvents", `Solvents (${solvents.length})`],
                      ["solmats", `Solubility Materials (${solMats.length})`],
                    ] as const).map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setAdminSub(k)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold border ${
                          adminSub === k
                            ? "border-cyan-400 bg-cyan-500/20 text-cyan-200"
                            : "border-navy-700 bg-navy-900 text-navy-200"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {adminSub === "drugs" && (
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                        <input className="sx-input text-xs" placeholder="Drug Name" value={drugForm.name} onChange={(e) => setDrugForm({ ...drugForm, name: e.target.value })} />
                        <input type="number" step="any" className="sx-input text-xs" placeholder="δD" value={drugForm.delta_d} onChange={(e) => setDrugForm({ ...drugForm, delta_d: e.target.value })} />
                        <input type="number" step="any" className="sx-input text-xs" placeholder="δP" value={drugForm.delta_p} onChange={(e) => setDrugForm({ ...drugForm, delta_p: e.target.value })} />
                        <input type="number" step="any" className="sx-input text-xs" placeholder="δH" value={drugForm.delta_h} onChange={(e) => setDrugForm({ ...drugForm, delta_h: e.target.value })} />
                        <button
                          type="button"
                          onClick={() =>
                            adminAction(async () => {
                              await apiFetch("/drugxpert/admin/drugs", {
                                auth: "admin",
                                method: "POST",
                                body: JSON.stringify({
                                  name: drugForm.name,
                                  delta_d: Number(drugForm.delta_d),
                                  delta_p: Number(drugForm.delta_p),
                                  delta_h: Number(drugForm.delta_h),
                                  reference_source: drugForm.reference_source || "Admin Entered HSP",
                                }),
                              });
                              setDrugForm({ name: "", delta_d: "", delta_p: "", delta_h: "", reference_source: "Admin Entered HSP" });
                            }, "Drug added to HSP database.")
                          }
                          className="sx-btn-primary text-xs"
                        >
                          <Plus className="h-3.5 w-3.5" /> Add Drug
                        </button>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-navy-700 text-navy-300"><tr><th className="py-2">Drug</th><th>δD</th><th>δP</th><th>δH</th><th>HSP Total</th><th /></tr></thead>
                          <tbody className="divide-y divide-navy-800/60">
                            {drugs.map((d) => (
                              <tr key={d.id}>
                                <td className="py-2 font-semibold text-white">{d.name}</td>
                                <td className="font-mono">{d.delta_d}</td><td className="font-mono">{d.delta_p}</td><td className="font-mono">{d.delta_h}</td><td className="font-mono">{d.hsp_total}</td>
                                <td className="text-right">
                                  <button type="button" onClick={() => adminAction(() => apiFetch(`/drugxpert/admin/drugs/${d.id}`, { auth: "admin", method: "DELETE" }), `Deleted ${d.name}.`)} className="text-rose-300 hover:text-rose-200"><Trash2 className="h-3.5 w-3.5" /></button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {adminSub === "polymers" && (
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
                        <input className="sx-input text-xs" placeholder="Polymer Name" value={polyForm.name} onChange={(e) => setPolyForm({ ...polyForm, name: e.target.value })} />
                        <input className="sx-input text-xs" placeholder="Code (e.g. POL-X)" value={polyForm.identifier} onChange={(e) => setPolyForm({ ...polyForm, identifier: e.target.value })} />
                        <input type="number" step="any" className="sx-input text-xs" placeholder="δD" value={polyForm.delta_d} onChange={(e) => setPolyForm({ ...polyForm, delta_d: e.target.value })} />
                        <input type="number" step="any" className="sx-input text-xs" placeholder="δP" value={polyForm.delta_p} onChange={(e) => setPolyForm({ ...polyForm, delta_p: e.target.value })} />
                        <input type="number" step="any" className="sx-input text-xs" placeholder="δH" value={polyForm.delta_h} onChange={(e) => setPolyForm({ ...polyForm, delta_h: e.target.value })} />
                        <button
                          type="button"
                          onClick={() =>
                            adminAction(async () => {
                              await apiFetch("/drugxpert/admin/polymers", {
                                auth: "admin",
                                method: "POST",
                                body: JSON.stringify({
                                  name: polyForm.name,
                                  identifier: polyForm.identifier,
                                  delta_d: Number(polyForm.delta_d),
                                  delta_p: Number(polyForm.delta_p),
                                  delta_h: Number(polyForm.delta_h),
                                  ro: polyForm.ro ? Number(polyForm.ro) : null,
                                  category: polyForm.category || null,
                                  reference_source: polyForm.reference_source || "Admin Entered HSP",
                                }),
                              });
                              setPolyForm({ name: "", identifier: "", delta_d: "", delta_p: "", delta_h: "", ro: "", category: "", reference_source: "Admin Entered HSP" });
                            }, "Polymer added.")
                          }
                          className="sx-btn-primary text-xs"
                        >
                          <Plus className="h-3.5 w-3.5" /> Add
                        </button>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-navy-700 text-navy-300"><tr><th className="py-2">Polymer</th><th>δD</th><th>δP</th><th>δH</th><th /></tr></thead>
                          <tbody className="divide-y divide-navy-800/60">
                            {polymers.map((p) => (
                              <tr key={p.id}>
                                <td className="py-2 font-semibold text-white">{p.name}</td>
                                <td className="font-mono">{p.delta_d}</td><td className="font-mono">{p.delta_p}</td><td className="font-mono">{p.delta_h}</td>
                                <td className="text-right">
                                  <button type="button" onClick={() => adminAction(() => apiFetch(`/drugxpert/admin/polymers/${p.id}`, { auth: "admin", method: "DELETE" }), `Deleted ${p.name}.`)} className="text-rose-300"><Trash2 className="h-3.5 w-3.5" /></button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {adminSub === "solvents" && (
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
                        <input className="sx-input text-xs" placeholder="Solvent Name" value={solvForm.name} onChange={(e) => setSolvForm({ ...solvForm, name: e.target.value })} />
                        <input className="sx-input text-xs" placeholder="CAS / ID" value={solvForm.identifier} onChange={(e) => setSolvForm({ ...solvForm, identifier: e.target.value })} />
                        <input type="number" step="any" className="sx-input text-xs" placeholder="δD" value={solvForm.delta_d} onChange={(e) => setSolvForm({ ...solvForm, delta_d: e.target.value })} />
                        <input type="number" step="any" className="sx-input text-xs" placeholder="δP" value={solvForm.delta_p} onChange={(e) => setSolvForm({ ...solvForm, delta_p: e.target.value })} />
                        <input type="number" step="any" className="sx-input text-xs" placeholder="δH" value={solvForm.delta_h} onChange={(e) => setSolvForm({ ...solvForm, delta_h: e.target.value })} />
                        <button
                          type="button"
                          onClick={() =>
                            adminAction(async () => {
                              await apiFetch("/drugxpert/admin/solvents", {
                                auth: "admin",
                                method: "POST",
                                body: JSON.stringify({
                                  name: solvForm.name,
                                  identifier: solvForm.identifier,
                                  delta_d: Number(solvForm.delta_d),
                                  delta_p: Number(solvForm.delta_p),
                                  delta_h: Number(solvForm.delta_h),
                                  boiling_point_c: solvForm.boiling_point_c ? Number(solvForm.boiling_point_c) : null,
                                  chemical_class: solvForm.chemical_class || null,
                                  reference_source: solvForm.reference_source || "Admin Entered HSP",
                                }),
                              });
                              setSolvForm({ name: "", identifier: "", delta_d: "", delta_p: "", delta_h: "", boiling_point_c: "", chemical_class: "", reference_source: "Admin Entered HSP" });
                            }, "Solvent added.")
                          }
                          className="sx-btn-primary text-xs"
                        >
                          <Plus className="h-3.5 w-3.5" /> Add
                        </button>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-navy-700 text-navy-300"><tr><th className="py-2">Solvent</th><th>δD</th><th>δP</th><th>δH</th><th /></tr></thead>
                          <tbody className="divide-y divide-navy-800/60">
                            {solvents.map((s) => (
                              <tr key={s.id}>
                                <td className="py-2 font-semibold text-white">{s.name}</td>
                                <td className="font-mono">{s.delta_d}</td><td className="font-mono">{s.delta_p}</td><td className="font-mono">{s.delta_h}</td>
                                <td className="text-right">
                                  <button type="button" onClick={() => adminAction(() => apiFetch(`/drugxpert/admin/solvents/${s.id}`, { auth: "admin", method: "DELETE" }), `Deleted ${s.name}.`)} className="text-rose-300"><Trash2 className="h-3.5 w-3.5" /></button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {adminSub === "solmats" && (
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
                        <input className="sx-input text-xs" placeholder="Material Name" value={matForm.name} onChange={(e) => setMatForm({ ...matForm, name: e.target.value })} />
                        <input type="number" step="any" className="sx-input text-xs" placeholder="LogP" value={matForm.log_p} onChange={(e) => setMatForm({ ...matForm, log_p: e.target.value })} />
                        <input type="number" step="any" className="sx-input text-xs" placeholder="MW (g/mol)" value={matForm.mw} onChange={(e) => setMatForm({ ...matForm, mw: e.target.value })} />
                        <input type="number" step="any" className="sx-input text-xs" placeholder="AP (0–1)" value={matForm.aromatic_proportion} onChange={(e) => setMatForm({ ...matForm, aromatic_proportion: e.target.value })} />
                        <input type="number" step="any" className="sx-input text-xs" placeholder="RB" value={matForm.rotatable_bonds} onChange={(e) => setMatForm({ ...matForm, rotatable_bonds: e.target.value })} />
                        <button
                          type="button"
                          onClick={() =>
                            adminAction(async () => {
                              await apiFetch("/drugxpert/admin/solubility-materials", {
                                auth: "admin",
                                method: "POST",
                                body: JSON.stringify({
                                  name: matForm.name,
                                  log_p: Number(matForm.log_p),
                                  mw: Number(matForm.mw),
                                  aromatic_proportion: Number(matForm.aromatic_proportion),
                                  rotatable_bonds: Number(matForm.rotatable_bonds),
                                  notes: matForm.notes || null,
                                }),
                              });
                              setMatForm({ name: "", log_p: "", mw: "", aromatic_proportion: "", rotatable_bonds: "", notes: "" });
                            }, "Solubility material added.")
                          }
                          className="sx-btn-primary text-xs"
                        >
                          <Plus className="h-3.5 w-3.5" /> Add
                        </button>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-navy-700 text-navy-300"><tr><th className="py-2">Material</th><th>LogP</th><th>MW</th><th>AP</th><th>RB</th><th>ESOL Log S</th><th /></tr></thead>
                          <tbody className="divide-y divide-navy-800/60">
                            {solMats.map((m) => (
                              <tr key={m.id}>
                                <td className="py-2 font-semibold text-white">{m.name}</td>
                                <td className="font-mono">{m.log_p}</td><td className="font-mono">{m.mw}</td><td className="font-mono">{m.aromatic_proportion}</td><td className="font-mono">{m.rotatable_bonds}</td>
                                <td className="font-mono text-cyan-300">{m.esol_log_s.toFixed(6)}</td>
                                <td className="text-right">
                                  <button type="button" onClick={() => adminAction(() => apiFetch(`/drugxpert/admin/solubility-materials/${m.id}`, { auth: "admin", method: "DELETE" }), `Deleted ${m.name}.`)} className="text-rose-300"><Trash2 className="h-3.5 w-3.5" /></button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* ================= TAB 5: ABOUT & METHODOLOGY ================= */}
          {tab === "about" && (
            <div className="sx-card p-6 space-y-4 text-xs text-navy-200 leading-relaxed">
              <h2 className="text-lg font-bold text-white">About DrugXpert — HSP Compatibility &amp; Solubility Platform</h2>
              <p>
                DrugXpert combines three computational pharmaceutical formulation modules: <strong>Drug–Polymer HSP Compatibility</strong>, <strong>Compatible Solvents for Polymer</strong>, and the <strong>Combined Solubility Predictor</strong>.
              </p>
              <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-4 space-y-1.5 text-cyan-100">
                <div className="font-bold text-cyan-200">Hansen Solubility Parameter (HSP) Principle</div>
                <p className="font-mono text-[11px]">Ra = √[4(δD₁ − δD₂)² + (δP₁ − δP₂)² + (δH₁ − δH₂)²] &nbsp;|&nbsp; HSP Total = √(δD² + δP² + δH²)</p>
                <p>Lower Ra indicates closer dispersion (δD), polar (δP), and hydrogen-bonding (δH) affinity. When a polymer interaction radius (Ro) is published, RED = Ra/Ro &lt; 1.0 lies inside the Hansen solubility sphere.</p>
              </div>
              {method && (
                <div className="space-y-1">
                  <div className="font-bold text-white">Polymer–Solvent Literature Basis</div>
                  <p>{method.classification_method}</p>
                  <p className="text-navy-300">Reference: {method.reference}</p>
                </div>
              )}
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-amber-100">
                <strong>Transparency Note:</strong> Records tagged <em>ref dataset</em> and Combined Solubility starter materials originate from the supplied DrugXpert HTML reference templates and are editable in Admin Control. Always verify predicted compatibility and solubility experimentally.
              </div>
            </div>
          )}
        </div>
      </SubscriptionGate>
    </DashboardShell>
  );
}
