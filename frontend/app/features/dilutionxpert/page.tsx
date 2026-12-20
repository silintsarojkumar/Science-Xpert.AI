"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Beaker,
  Download,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  Image as ImageIcon,
  Loader2,
  Mic,
  MicOff,
  Sparkles,
  Upload,
} from "lucide-react";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { DashboardShell } from "@/components/DashboardShell";
import { SubscriptionGate } from "@/components/SubscriptionGate";
import { useShree } from "@/contexts/ShreeContext";
import { apiFetch, downloadBlob, exportSvgElementToPng } from "@/lib/api";

type MainTab = "question" | "stock" | "uv" | "validation";
type ValSubTab = "accuracy" | "precision" | "lodloq" | "robustness" | "summary";

interface UvRowInput {
  concentration: string;
  abs1: string;
  abs2: string;
  abs3: string;
}

interface ProcessedUvRow {
  concentration: number;
  readings: number[];
  mean: number;
  sd: number;
  rsd: number;
  predicted: number;
  residual: number;
}

interface UvStats {
  slope: number;
  intercept: number;
  r2: number;
}

const MAIN_TABS: { id: MainTab; label: string }[] = [
  { id: "question", label: "1. Question Analysis" },
  { id: "stock", label: "2. Stock Preparation & Dilution" },
  { id: "uv", label: "3. UV Calibration Curve" },
  { id: "validation", label: "4. Method Validation" },
];

const VAL_TABS: { id: ValSubTab; label: string }[] = [
  { id: "accuracy", label: "1. Accuracy (80/100/120%)" },
  { id: "precision", label: "2. Precision (Inter/Intraday)" },
  { id: "lodloq", label: "3. LOD / LOQ" },
  { id: "robustness", label: "4. Robustness" },
  { id: "summary", label: "5. Final Validation Table (15-Col)" },
];

const MASS_TO_UG: Record<string, number> = {
  g: 1_000_000,
  mg: 1_000,
  "µg": 1,
  ng: 0.001,
};

const VALIDATION_LEVELS = [80, 100, 120] as const;

const fmt = (n: number | null | undefined, digits = 4): string => {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return Number(n).toFixed(digits).replace(/\.?0+$/, (m) => (m.startsWith(".") ? "" : m));
};

const fmtFixed = (n: number | null | undefined, digits = 5): string => {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return Number(n).toFixed(digits);
};

const vMean = (arr: number[]) => arr.reduce((s, x) => s + x, 0) / arr.length;
const vSD = (arr: number[]) => {
  if (arr.length < 2) return NaN;
  const m = vMean(arr);
  return Math.sqrt(arr.reduce((s, x) => s + (x - m) ** 2, 0) / (arr.length - 1));
};

const INITIAL_UV_ROWS: UvRowInput[] = [
  { concentration: "2", abs1: "0.112", abs2: "0.114", abs3: "0.111" },
  { concentration: "4", abs1: "0.214", abs2: "0.216", abs3: "0.212" },
  { concentration: "6", abs1: "0.318", abs2: "0.320", abs3: "0.317" },
  { concentration: "8", abs1: "0.422", abs2: "0.420", abs3: "0.425" },
  { concentration: "10", abs1: "0.525", abs2: "0.528", abs3: "0.523" },
];

export default function DilutionXpertPage() {
  const { setContextData, askShree, effectiveVoiceEnabled } = useShree();
  const [tab, setTab] = useState<MainTab>("stock");
  const [valTab, setValTab] = useState<ValSubTab>("accuracy");
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const chartContainerRef = useRef<HTMLDivElement>(null);

  // ===== Tab 1: Question Analysis + Voice =====
  const [question, setQuestion] = useState(
    "Prepare 50 mL of 20 µg/mL solution from 1000 µg/mL stock. C1=1000 C2=20 V2=50"
  );
  const [qRes, setQRes] = useState<any>(null);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<any>(null);

  // ===== Tab 2: Stock Preparation & Dilution (4 linked sub-sections) =====
  const [primary, setPrimary] = useState({
    analyte: "Paracetamol",
    quantity: "10",
    massUnit: "mg",
    volumeMl: "10",
    solvent: "Methanol",
  });
  const [secondary, setSecondary] = useState({ c1: "1000", c2: "100", v2: "50" });
  const [tertiary, setTertiary] = useState({ c1: "100", c2: "10", v2: "50" });
  const [plan, setPlan] = useState({
    source: "Primary" as "Primary" | "Secondary" | "Tertiary",
    targetUnit: "µg/mL" as "µg/mL" | "mg/mL",
    finalVolumeMl: "10",
    targetsCsv: "2, 4, 6, 8, 10",
  });

  // ===== Tab 3: UV Calibration Curve (Triplicate) =====
  const [uvCount, setUvCount] = useState<number>(5);
  const [uvRows, setUvRows] = useState<UvRowInput[]>(INITIAL_UV_ROWS);
  const [uvWavelength, setUvWavelength] = useState("272");
  const [uvData, setUvData] = useState<ProcessedUvRow[]>([]);
  const [uvStats, setUvStats] = useState<UvStats | null>(null);
  const [uploadStatus, setUploadStatus] = useState("");
  const [busyImport, setBusyImport] = useState(false);

  // ===== Tab 4: Method Validation (4 calculations -> 15-col summary) =====
  const [accInputs, setAccInputs] = useState<Record<number, [string, string, string]>>({
    80: ["", "", ""],
    100: ["", "", ""],
    120: ["", "", ""],
  });
  const [accResult, setAccResult] = useState<{
    nominal: number;
    rows: {
      level: number;
      concentration: number;
      abs: number[];
      recovery: number[];
      mean: number;
      sd: number;
      accuracy: number;
    }[];
  } | null>(null);
  const [accSourceNote, setAccSourceNote] = useState("Calculate the UV calibration curve first to auto-fill the 100% level.");

  const [precInputs, setPrecInputs] = useState<{
    Interday: Record<number, [string, string, string]>;
    Intraday: Record<number, [string, string, string]>;
  }>({
    Interday: { 80: ["", "", ""], 100: ["", "", ""], 120: ["", "", ""] },
    Intraday: { 80: ["", "", ""], 100: ["", "", ""], 120: ["", "", ""] },
  });
  const [precResult, setPrecResult] = useState<
    Record<
      "Interday" | "Intraday",
      Record<number, { abs: number[]; concentrations: number[]; mean: number; sd: number; rsd: number }>
    > | null
  >(null);

  const [lodLoqResult, setLodLoqResult] = useState<{
    slope: number;
    rows: { level: number; sigma: number; lod: number; loq: number }[];
  } | null>(null);

  const [robMeta, setRobMeta] = useState({
    parameter: "Wavelength",
    nominal: "272",
    low: "270",
    high: "274",
    unit: "nm",
  });
  const [robInputs, setRobInputs] = useState<
    Record<number, { low: [string, string, string]; high: [string, string, string] }>
  >({
    80: { low: ["", "", ""], high: ["", "", ""] },
    100: { low: ["", "", ""], high: ["", "", ""] },
    120: { low: ["", "", ""], high: ["", "", ""] },
  });
  const [robResult, setRobResult] = useState<{
    parameter: string;
    nominalSetting: string;
    lowSetting: string;
    highSetting: string;
    unit: string;
    rows: {
      level: number;
      baselineMean: number;
      low: { mean: number; sd: number; rsd: number; difference: number };
      high: { mean: number; sd: number; rsd: number; difference: number };
    }[];
  } | null>(null);

  // ===== Derived Stock Calculations (live C1V1 = C2V2) =====
  const primaryConcUg = useMemo(() => {
    const qty = Number(primary.quantity);
    const vol = Number(primary.volumeMl);
    const factor = MASS_TO_UG[primary.massUnit] ?? 1000;
    if (!(qty > 0) || !(vol > 0)) return NaN;
    return (qty * factor) / vol;
  }, [primary]);

  const secondaryCalc = useMemo(() => {
    const c1 = Number(secondary.c1);
    const c2 = Number(secondary.c2);
    const v2 = Number(secondary.v2);
    if (!(c1 > 0) || !(c2 > 0) || !(v2 > 0) || c2 > c1) return null;
    const v1 = (c2 * v2) / c1;
    return { c1, c2, v2, v1, diluent: v2 - v1, df: c1 / c2 };
  }, [secondary]);

  const tertiaryCalc = useMemo(() => {
    const c1 = Number(tertiary.c1);
    const c2 = Number(tertiary.c2);
    const v2 = Number(tertiary.v2);
    if (!(c1 > 0) || !(c2 > 0) || !(v2 > 0) || c2 > c1) return null;
    const v1 = (c2 * v2) / c1;
    return { c1, c2, v2, v1, diluent: v2 - v1, df: c1 / c2 };
  }, [tertiary]);

  const dilutionPlanRows = useMemo(() => {
    const srcUg =
      plan.source === "Primary"
        ? primaryConcUg
        : plan.source === "Secondary"
        ? Number(secondary.c2)
        : Number(tertiary.c2);
    const finalV = Number(plan.finalVolumeMl);
    if (!(srcUg > 0) || !(finalV > 0)) return { error: "Set a valid source stock concentration and final make-up volume.", rows: [] as any[], srcConcDisplay: NaN };

    const srcInTargetUnit = plan.targetUnit === "mg/mL" ? srcUg / 1000 : srcUg;
    const targets = plan.targetsCsv
      .split(/[,;\s]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (!targets.length) return { error: "Enter comma-separated positive target concentrations.", rows: [] as any[], srcConcDisplay: srcInTargetUnit };

    const rows = targets.map((t) => {
      if (t > srcInTargetUnit) {
        return { target: t, v1: NaN, diluent: NaN, df: NaN, invalid: `Exceeds source (${fmt(srcInTargetUnit)} ${plan.targetUnit})` };
      }
      const v1 = (t * finalV) / srcInTargetUnit;
      return { target: t, v1, diluent: finalV - v1, df: srcInTargetUnit / t, invalid: "" };
    });
    return { error: "", rows, srcConcDisplay: srcInTargetUnit };
  }, [plan, primaryConcUg, secondary.c2, tertiary.c2]);

  // Share context with Shree assistant
  useEffect(() => {
    setContextData({
      active_tab: tab,
      primary_stock_ug_ml: Number.isFinite(primaryConcUg) ? primaryConcUg : null,
      uv_stats: uvStats,
      has_accuracy: Boolean(accResult),
      has_precision: Boolean(precResult),
      has_lodloq: Boolean(lodLoqResult),
      has_robustness: Boolean(robResult),
    });
  }, [tab, primaryConcUg, uvStats, accResult, precResult, lodLoqResult, robResult, setContextData]);

  // Auto-fill 100% accuracy readings from the middle UV calibration level whenever uvData changes
  const autoFill100 = (rows: ProcessedUvRow[]) => {
    if (!rows.length) {
      setAccSourceNote("Calculate the UV calibration curve first to auto-fill the 100% level.");
      return;
    }
    const sorted = [...rows].sort((a, b) => a.concentration - b.concentration);
    const mid = sorted[Math.floor((sorted.length - 1) / 2)];
    if (!mid.readings || mid.readings.length < 3) {
      setAccSourceNote(
        `Middle level (${mid.concentration} µg/mL) needs 3 absorbance readings to auto-fill 100%.`
      );
      return;
    }
    setAccInputs((prev) => ({
      ...prev,
      100: [String(mid.readings[0]), String(mid.readings[1]), String(mid.readings[2])],
    }));
    setAccSourceNote(
      `100% auto-filled from middle UV calibration level: ${mid.concentration} µg/mL (original triplicate readings).`
    );
  };

  // Voice recognition for Tab 1 (respects effectiveVoiceEnabled)
  const toggleMic = () => {
    if (!effectiveVoiceEnabled) {
      setErr("Voice input is disabled in your voice settings or by the administrator.");
      return;
    }
    const w = window as any;
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechRec) {
      setErr("Speech recognition is not supported in this browser. Type your question instead.");
      return;
    }
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    setErr("");
    const rec = new SpeechRec();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.onresult = (e: any) => {
      const txt = e.results?.[0]?.[0]?.transcript || "";
      if (txt) setQuestion((prev) => (prev ? `${prev} ${txt}` : txt));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  // ===== Tab 3 UV handlers =====
  const applyUvRowCount = (count: number) => {
    const safe = Math.max(2, Math.min(30, Math.floor(count || 5)));
    setUvCount(safe);
    setUvRows((prev) => {
      if (prev.length >= safe) return prev.slice(0, safe);
      const extra = Array.from({ length: safe - prev.length }, () => ({
        concentration: "",
        abs1: "",
        abs2: "",
        abs3: "",
      }));
      return [...prev, ...extra];
    });
  };

  const handleImportUvFile = async (file: File) => {
    setErr("");
    setUploadStatus("");
    setBusyImport(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await apiFetch<{
        filename: string;
        count: number;
        rows: { concentration: number; readings: number[] }[];
      }>("/dilutionxpert/import-uv-file", { method: "POST", body: fd });
      const mapped: UvRowInput[] = res.rows.map((r) => ({
        concentration: String(r.concentration),
        abs1: r.readings[0] !== undefined ? String(r.readings[0]) : "",
        abs2: r.readings[1] !== undefined ? String(r.readings[1]) : "",
        abs3: r.readings[2] !== undefined ? String(r.readings[2]) : "",
      }));
      setUvRows(mapped);
      setUvCount(mapped.length);
      setUploadStatus(`Imported ${res.count} concentration groups from ${res.filename}. Review values before calculating.`);
    } catch (e: any) {
      setErr(e?.message || "Failed to import UV data file.");
    } finally {
      setBusyImport(false);
    }
  };

  const calculateUvRegression = async () => {
    setErr("");
    setNotice("");
    try {
      const parsed: { concentration: number; readings: number[] }[] = [];
      for (const r of uvRows) {
        const c = Number(r.concentration);
        const raw = [r.abs1, r.abs2, r.abs3]
          .map((x) => x.trim())
          .filter((x) => x !== "")
          .map(Number);
        if (!Number.isFinite(c) || c <= 0) continue;
        if (raw.length < 2 || raw.some((v) => !Number.isFinite(v) || v < 0)) {
          throw new Error(`Concentration ${r.concentration} µg/mL needs at least 2 valid non-negative absorbance readings.`);
        }
        parsed.push({ concentration: c, readings: raw });
      }
      if (parsed.length < 2) {
        throw new Error("Enter at least 2 valid concentration rows with duplicate/triplicate absorbance readings.");
      }

      const x = parsed.map((d) => d.concentration);
      const y = parsed.map((d) => vMean(d.readings));
      const n = x.length;
      const mx = x.reduce((a, b) => a + b, 0) / n;
      const my = y.reduce((a, b) => a + b, 0) / n;
      const ssx = x.reduce((s, v) => s + (v - mx) ** 2, 0);
      if (!ssx) throw new Error("Concentrations must not all be identical.");
      const slope = x.reduce((s, v, i) => s + (v - mx) * (y[i] - my), 0) / ssx;
      const intercept = my - slope * mx;
      const ssTot = y.reduce((s, v) => s + (v - my) ** 2, 0);
      const ssRes = y.reduce((s, v, i) => s + (v - (slope * x[i] + intercept)) ** 2, 0);
      const r2 = ssTot ? 1 - ssRes / ssTot : NaN;

      const processed: ProcessedUvRow[] = parsed
        .map((d, i) => {
          const mean = y[i];
          const sd = vSD(d.readings);
          const rsd = mean ? (sd / mean) * 100 : NaN;
          const predicted = slope * x[i] + intercept;
          return {
            ...d,
            mean,
            sd,
            rsd,
            predicted,
            residual: mean - predicted,
          };
        })
        .sort((a, b) => a.concentration - b.concentration);

      setUvData(processed);
      setUvStats({ slope, intercept, r2 });
      autoFill100(processed);
      setNotice("UV calibration curve calculated. Middle level triplicate readings synced to Validation → Accuracy (100%).");

      // Best-effort save to backend calculation history
      apiFetch("/dilutionxpert/uv-calibration", {
        method: "POST",
        body: JSON.stringify({
          concentrations: processed.map((p) => p.concentration),
          absorbances: processed.map((p) => Number(p.mean.toFixed(6))),
          wavelength_nm: uvWavelength ? Number(uvWavelength) : null,
        }),
      }).catch(() => {});
    } catch (e: any) {
      setErr(e?.message || "UV calibration failed.");
    }
  };

  // Inverse calibration x = (y - c) / m
  const vInverse = (abs: number) => {
    if (!uvStats || !Number.isFinite(uvStats.slope) || uvStats.slope === 0) {
      throw new Error("Calculate the UV calibration curve first.");
    }
    return (abs - uvStats.intercept) / uvStats.slope;
  };

  // ===== Tab 4 Validation Calculations =====
  const calcAccuracy = () => {
    setErr("");
    setNotice("");
    try {
      if (!uvStats || !uvData.length) throw new Error("Calculate the UV calibration curve first.");
      const sorted = [...uvData].sort((a, b) => a.concentration - b.concentration);
      const nominal = sorted[Math.floor((sorted.length - 1) / 2)].concentration;
      if (!(nominal > 0)) throw new Error("Middle calibration concentration is invalid.");

      const rows = VALIDATION_LEVELS.map((level) => {
        const target = (nominal * level) / 100;
        const vals = accInputs[level].map((v) => v.trim());
        if (vals.some((v) => v === "")) {
          throw new Error(`Enter all 3 absorbance readings for ${level}%.`);
        }
        const abs = vals.map(Number);
        if (abs.some((v) => !Number.isFinite(v) || v < 0)) {
          throw new Error(`Invalid non-negative absorbance at ${level}%.`);
        }
        const recovery = abs.map(vInverse);
        const mean = vMean(recovery);
        const sd = vSD(recovery);
        const accuracy = (mean / target) * 100;
        return { level, concentration: target, abs, recovery, mean, sd, accuracy };
      });
      setAccResult({ nominal, rows });
      setNotice("Accuracy calculated and pushed to the 15-column Final Validation Table.");
    } catch (e: any) {
      setErr(e?.message || "Accuracy calculation failed.");
    }
  };

  const calcPrecision = () => {
    setErr("");
    setNotice("");
    try {
      if (!accResult) throw new Error("Calculate Accuracy first so the 80/100/120% concentrations are defined.");
      const res: any = { Interday: {}, Intraday: {} };
      for (const study of ["Interday", "Intraday"] as const) {
        for (const level of VALIDATION_LEVELS) {
          const raw = precInputs[study][level].map((x) => x.trim());
          if (raw.some((x) => x === "")) {
            throw new Error(`Enter all 3 ${study} absorbance readings for ${level}%.`);
          }
          const abs = raw.map(Number);
          if (abs.some((v) => !Number.isFinite(v) || v < 0)) {
            throw new Error(`Invalid ${study} absorbance reading at ${level}%.`);
          }
          const concentrations = abs.map(vInverse);
          const mean = vMean(concentrations);
          const sd = vSD(concentrations);
          const rsd = mean !== 0 ? (sd / Math.abs(mean)) * 100 : NaN;
          res[study][level] = { abs, concentrations, mean, sd, rsd };
        }
      }
      setPrecResult(res);
      setNotice("Interday & Intraday precision calculated and pushed to the Final Validation Table.");
    } catch (e: any) {
      setErr(e?.message || "Precision calculation failed.");
    }
  };

  const calcLodLoq = () => {
    setErr("");
    setNotice("");
    try {
      if (!uvStats || !uvData.length) throw new Error("Calculate UV calibration first.");
      if (!accResult) throw new Error("Calculate Accuracy first so triplicate readings at 80/100/120% exist.");
      const slope = Math.abs(uvStats.slope);
      if (!(slope > 0)) throw new Error("A valid non-zero calibration slope is required.");
      const rows = accResult.rows.map((r) => {
        const sigma = vSD(r.abs);
        if (!Number.isFinite(sigma) || sigma <= 0) {
          throw new Error(`Absorbance SD at ${r.level}% must be greater than zero.`);
        }
        return { level: r.level, sigma, lod: (3.3 * sigma) / slope, loq: (10 * sigma) / slope };
      });
      setLodLoqResult({ slope, rows });
      setNotice("Exploratory level-wise LOD & LOQ computed and added to the Final Validation Table.");
    } catch (e: any) {
      setErr(e?.message || "LOD/LOQ calculation failed.");
    }
  };

  const calcRobustness = () => {
    setErr("");
    setNotice("");
    try {
      if (!accResult) throw new Error("Calculate Accuracy first — its triplicates supply the nominal baseline.");
      const { parameter, nominal, low, high, unit } = robMeta;
      if (!nominal.trim() || !low.trim() || !high.trim() || !unit.trim()) {
        throw new Error("Enter nominal, low, high settings and their unit.");
      }
      if (low === nominal || high === nominal || low === high) {
        throw new Error("Low, nominal, and high settings must be distinct.");
      }
      const rows = VALIDATION_LEVELS.map((level) => {
        const baseline = accResult.rows.find((r) => r.level === level);
        if (!baseline || !Number.isFinite(baseline.mean) || baseline.mean === 0) {
          throw new Error(`Invalid nominal baseline at ${level}%.`);
        }
        const out: any = { level, baselineMean: baseline.mean };
        for (const cond of ["low", "high"] as const) {
          const raw = robInputs[level][cond].map((x) => x.trim());
          if (raw.some((x) => x === "")) {
            throw new Error(`Enter all 3 ${cond}-setting readings for ${level}%.`);
          }
          const nums = raw.map(Number);
          if (nums.some((v) => !Number.isFinite(v) || v < 0)) {
            throw new Error(`Invalid robustness absorbance at ${level}% (${cond}).`);
          }
          const recovered = nums.map(vInverse);
          const mean = vMean(recovered);
          const sd = vSD(recovered);
          const rsd = mean !== 0 ? (sd / Math.abs(mean)) * 100 : NaN;
          const difference = ((mean - baseline.mean) / baseline.mean) * 100;
          out[cond] = { mean, sd, rsd, difference };
        }
        return out;
      });
      setRobResult({ parameter, nominalSetting: nominal, lowSetting: low, highSetting: high, unit, rows });
      setNotice("Robustness comparison calculated and pushed to the Final Validation Table.");
    } catch (e: any) {
      setErr(e?.message || "Robustness calculation failed.");
    }
  };

  // ===== Combined 15-column Export Helpers =====
  const FINAL_VAL_HEADERS = [
    "Concentration",
    "Abs 1",
    "Abs 2",
    "Abs 3",
    "Recovery 1",
    "Recovery 2",
    "Recovery 3",
    "Mean",
    "Standard deviation",
    "Accuracy (%)",
    "Interday Precision (%RSD)",
    "Intraday Precision (%RSD)",
    "LOD (µg/mL)",
    "LOQ (µg/mL)",
    "Robustness (%)",
  ];

  const getFinalValRows = (): any[][] => {
    if (!accResult) return [];
    return accResult.rows.map((row) => {
      const inter = precResult ? fmtFixed(precResult.Interday[row.level].rsd, 3) : "—";
      const intra = precResult ? fmtFixed(precResult.Intraday[row.level].rsd, 3) : "—";
      const lr = lodLoqResult?.rows.find((x) => x.level === row.level);
      const rb = robResult?.rows.find((x) => x.level === row.level);
      const robustStr = rb
        ? `Low: ${fmtFixed(rb.low.difference, 3)}%; High: ${fmtFixed(rb.high.difference, 3)}%`
        : "—";
      return [
        `${row.level}% (${fmt(row.concentration, 4)} µg/mL)`,
        fmtFixed(row.abs[0], 6),
        fmtFixed(row.abs[1], 6),
        fmtFixed(row.abs[2], 6),
        fmtFixed(row.recovery[0], 5),
        fmtFixed(row.recovery[1], 5),
        fmtFixed(row.recovery[2], 5),
        fmtFixed(row.mean, 5),
        fmtFixed(row.sd, 5),
        `${fmtFixed(row.accuracy, 3)}%`,
        inter,
        intra,
        lr ? fmtFixed(lr.lod, 6) : "—",
        lr ? fmtFixed(lr.loq, 6) : "—",
        robustStr,
      ];
    });
  };

  const downloadCsv = (filename: string, headers: string[], rows: any[][]) => {
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\r\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const exportBackend = async (
    fmtType: "pdf" | "excel",
    title: string,
    headers: string[],
    rows: any[][],
    metadata?: [string, string][]
  ) => {
    setErr("");
    try {
      const path = fmtType === "pdf" ? "/dilutionxpert/export/pdf" : "/dilutionxpert/export/excel";
      const ext = fmtType === "pdf" ? "pdf" : "xlsx";
      await downloadBlob(path, `dilutionxpert-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.${ext}`, {
        method: "POST",
        body: JSON.stringify({
          title,
          subtitle: "DilutionXpert — Analytical Method Development & Validation Report",
          headers,
          rows,
          metadata,
        }),
      });
    } catch (e: any) {
      setErr(e?.message || "Export failed.");
    }
  };

  const exportChartPng = () => {
    const svg = chartContainerRef.current?.querySelector("svg");
    if (svg) exportSvgElementToPng(svg as SVGSVGElement, "dilutionXpert_Calibration_HighRes.png");
  };

  return (
    <DashboardShell featureSlug="dilutionxpert">
      <SubscriptionGate>
        <div className="space-y-5">
          {/* Header */}
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <h1 className="text-2xl font-bold text-white flex items-center gap-2">
                <Beaker className="h-6 w-6 text-cyan-400" /> DilutionXpert
              </h1>
              <p className="text-sm text-navy-200">
                Primary / Secondary / Tertiary stock dilution, triplicate UV calibration regression, replicate audit &amp; linked 15-column validation suite
              </p>
            </div>
            <button
              type="button"
              onClick={() => askShree(`Explain the active DilutionXpert tab (${tab}) and my latest calculation results.`)}
              className="sx-btn-navy text-xs shrink-0"
            >
              <Sparkles className="h-4 w-4 text-cyan-300" /> Ask Shree
            </button>
          </div>

          {/* 4 Main Tabs */}
          <div className="flex flex-wrap gap-2">
            {MAIN_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setErr("");
                  setNotice("");
                  if (t.id === "validation" && uvData.length) autoFill100(uvData);
                }}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition border ${
                  tab === t.id
                    ? "border-cyan-400 bg-cyan-500/20 text-cyan-200 shadow-3d-sm"
                    : "border-navy-600/50 bg-navy-900/70 text-navy-200 hover:border-navy-400"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {err && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-xs text-rose-200">
              {err}
            </div>
          )}
          {notice && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-200">
              {notice}
            </div>
          )}

          {/* ================= TAB 1: QUESTION ANALYSIS ================= */}
          {tab === "question" && (
            <div className="sx-card p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-white">1. Scientific Question Analysis</h2>
                <button
                  type="button"
                  onClick={toggleMic}
                  className={`sx-btn-navy text-xs px-3 py-1.5 ${listening ? "border-rose-400 text-rose-200" : ""}`}
                >
                  {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5 text-cyan-300" />}
                  {listening ? "Stop Speaking" : "Speak Question"}
                </button>
              </div>
              <textarea
                rows={4}
                className="sx-input text-sm"
                placeholder="Describe your stock preparation, dilution, or UV validation question..."
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setErr("");
                    setBusy(true);
                    try {
                      const res = await apiFetch("/dilutionxpert/question-analysis", {
                        method: "POST",
                        body: JSON.stringify({ question }),
                      });
                      setQRes(res);
                    } catch (e: any) {
                      setErr(e?.message || "Question analysis failed.");
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="sx-btn-primary text-xs"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Analyze Question
                </button>
                <button
                  type="button"
                  onClick={() => setTab("stock")}
                  className="sx-btn-navy text-xs"
                >
                  Continue to Stock Preparation <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {qRes && (
                <div className="rounded-xl border border-cyan-400/35 bg-navy-950/70 p-4 space-y-2 text-xs">
                  <div className="text-sm font-bold text-cyan-300">Detected Topic: {qRes.detected_topic}</div>
                  <div>
                    <span className="text-navy-300">Recommended Section:</span>{" "}
                    <strong className="text-white">{qRes.recommended_section}</strong>
                  </div>
                  <div>
                    <span className="text-navy-300">Formula:</span>{" "}
                    <code className="text-emerald-300">{qRes.formula_hint}</code>
                  </div>
                  <ul className="list-disc pl-5 text-navy-100 space-y-1">
                    {(qRes.workflow_steps || []).map((st: string, i: number) => (
                      <li key={i}>{st}</li>
                    ))}
                  </ul>
                  {qRes.auto_calculation?.stock_preparation_note && (
                    <div className="mt-2 rounded-lg border border-emerald-400/40 bg-emerald-500/10 p-3 text-emerald-100">
                      <strong>Calculated Note:</strong> {qRes.auto_calculation.stock_preparation_note}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ================= TAB 2: STOCK PREPARATION & DILUTION ================= */}
          {tab === "stock" && (
            <div className="space-y-5">
              {/* 1. Primary Stock */}
              <div className="sx-card p-5 space-y-4">
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <FlaskConical className="h-4 w-4 text-cyan-400" /> 1. Primary Stock Preparation
                </h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <div>
                    <label className="sx-label">Analyte / Drug</label>
                    <input className="sx-input text-xs" value={primary.analyte} onChange={(e) => setPrimary({ ...primary, analyte: e.target.value })} />
                  </div>
                  <div>
                    <label className="sx-label">Quantity</label>
                    <input type="number" step="any" className="sx-input text-xs" value={primary.quantity} onChange={(e) => setPrimary({ ...primary, quantity: e.target.value })} />
                  </div>
                  <div>
                    <label className="sx-label">Mass Unit</label>
                    <select className="sx-input text-xs" value={primary.massUnit} onChange={(e) => setPrimary({ ...primary, massUnit: e.target.value })}>
                      <option value="g">g</option>
                      <option value="mg">mg</option>
                      <option value="µg">µg</option>
                      <option value="ng">ng</option>
                    </select>
                  </div>
                  <div>
                    <label className="sx-label">Final Volume (mL)</label>
                    <input type="number" step="any" className="sx-input text-xs" value={primary.volumeMl} onChange={(e) => setPrimary({ ...primary, volumeMl: e.target.value })} />
                  </div>
                  <div>
                    <label className="sx-label">Solvent / Diluent</label>
                    <input className="sx-input text-xs" value={primary.solvent} onChange={(e) => setPrimary({ ...primary, solvent: e.target.value })} />
                  </div>
                </div>
                {Number.isFinite(primaryConcUg) ? (
                  <div className="rounded-xl border border-cyan-500/35 bg-cyan-500/10 p-3 text-xs text-cyan-100">
                    Dissolve <strong>{primary.quantity} {primary.massUnit}</strong> of <strong>{primary.analyte || "analyte"}</strong> in{" "}
                    <strong>{primary.solvent || "diluent"}</strong> and make up to <strong>{primary.volumeMl} mL</strong> → Primary Stock:{" "}
                    <strong className="text-white">{fmt(primaryConcUg, 4)} µg/mL</strong> ({fmt(primaryConcUg / 1000, 5)} mg/mL)
                  </div>
                ) : (
                  <div className="text-xs text-amber-300">Enter positive quantity and volume to calculate Primary Stock concentration.</div>
                )}
              </div>

              {/* 2. Secondary & 3. Tertiary Stocks */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <div className="sx-card p-5 space-y-3">
                  <h2 className="text-base font-bold text-white">2. Secondary Stock Preparation (C₁V₁ = C₂V₂)</h2>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="sx-label">C₁ (µg/mL)</label>
                      <input type="number" step="any" className="sx-input text-xs" value={secondary.c1} onChange={(e) => setSecondary({ ...secondary, c1: e.target.value })} />
                    </div>
                    <div>
                      <label className="sx-label">C₂ (µg/mL)</label>
                      <input type="number" step="any" className="sx-input text-xs" value={secondary.c2} onChange={(e) => setSecondary({ ...secondary, c2: e.target.value })} />
                    </div>
                    <div>
                      <label className="sx-label">V₂ (mL)</label>
                      <input type="number" step="any" className="sx-input text-xs" value={secondary.v2} onChange={(e) => setSecondary({ ...secondary, v2: e.target.value })} />
                    </div>
                  </div>
                  {Number.isFinite(primaryConcUg) && (
                    <button
                      type="button"
                      onClick={() => setSecondary((s) => ({ ...s, c1: String(Number(primaryConcUg.toFixed(4))) }))}
                      className="text-[11px] text-cyan-300 hover:underline"
                    >
                      Use Primary Stock C₁ ({fmt(primaryConcUg, 3)} µg/mL)
                    </button>
                  )}
                  {secondaryCalc ? (
                    <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs text-emerald-100">
                      Pipette <strong>{fmt(secondaryCalc.v1, 4)} mL</strong> of C₁ + <strong>{fmt(secondaryCalc.diluent, 4)} mL</strong> diluent →{" "}
                      <strong>{secondaryCalc.v2} mL</strong> at <strong>{secondaryCalc.c2} µg/mL</strong> (DF = {fmt(secondaryCalc.df, 2)}×)
                    </div>
                  ) : (
                    <div className="text-xs text-amber-300">Ensure C₁ ≥ C₂ &gt; 0 and V₂ &gt; 0.</div>
                  )}
                </div>

                <div className="sx-card p-5 space-y-3">
                  <h2 className="text-base font-bold text-white">3. Tertiary Stock Preparation (C₁V₁ = C₂V₂)</h2>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="sx-label">C₁ (µg/mL)</label>
                      <input type="number" step="any" className="sx-input text-xs" value={tertiary.c1} onChange={(e) => setTertiary({ ...tertiary, c1: e.target.value })} />
                    </div>
                    <div>
                      <label className="sx-label">C₂ (µg/mL)</label>
                      <input type="number" step="any" className="sx-input text-xs" value={tertiary.c2} onChange={(e) => setTertiary({ ...tertiary, c2: e.target.value })} />
                    </div>
                    <div>
                      <label className="sx-label">V₂ (mL)</label>
                      <input type="number" step="any" className="sx-input text-xs" value={tertiary.v2} onChange={(e) => setTertiary({ ...tertiary, v2: e.target.value })} />
                    </div>
                  </div>
                  {secondaryCalc && (
                    <button
                      type="button"
                      onClick={() => setTertiary((t) => ({ ...t, c1: String(secondaryCalc.c2) }))}
                      className="text-[11px] text-cyan-300 hover:underline"
                    >
                      Use Secondary Stock C₂ ({secondaryCalc.c2} µg/mL)
                    </button>
                  )}
                  {tertiaryCalc ? (
                    <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs text-emerald-100">
                      Pipette <strong>{fmt(tertiaryCalc.v1, 4)} mL</strong> of C₁ + <strong>{fmt(tertiaryCalc.diluent, 4)} mL</strong> diluent →{" "}
                      <strong>{tertiaryCalc.v2} mL</strong> at <strong>{tertiaryCalc.c2} µg/mL</strong> (DF = {fmt(tertiaryCalc.df, 2)}×)
                    </div>
                  ) : (
                    <div className="text-xs text-amber-300">Ensure C₁ ≥ C₂ &gt; 0 and V₂ &gt; 0.</div>
                  )}
                </div>
              </div>

              {/* 4. Dilution Planning */}
              <div className="sx-card p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-white">4. Multi-Level Dilution Planning</h2>
                  {dilutionPlanRows.rows.length > 0 && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          exportBackend(
                            "pdf",
                            "Dilution Plan",
                            [`Target Conc (${plan.targetUnit})`, "Stock Vol V1 (mL)", "Diluent Vol (mL)", "Dilution Factor"],
                            dilutionPlanRows.rows.map((r) => [
                              r.target,
                              r.invalid ? r.invalid : fmt(r.v1, 4),
                              r.invalid ? "—" : fmt(r.diluent, 4),
                              r.invalid ? "—" : `${fmt(r.df, 2)}×`,
                            ]),
                            [
                              ["Source Stock", `${plan.source} (${fmt(dilutionPlanRows.srcConcDisplay, 4)} ${plan.targetUnit})`],
                              ["Final Volume", `${plan.finalVolumeMl} mL`],
                            ]
                          )
                        }
                        className="sx-btn-navy px-2.5 py-1 text-xs"
                      >
                        <Download className="h-3.5 w-3.5" /> PDF
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          exportBackend(
                            "excel",
                            "Dilution Plan",
                            [`Target Conc (${plan.targetUnit})`, "Stock Vol V1 (mL)", "Diluent Vol (mL)", "Dilution Factor"],
                            dilutionPlanRows.rows.map((r) => [
                              r.target,
                              r.invalid ? r.invalid : fmt(r.v1, 4),
                              r.invalid ? "—" : fmt(r.diluent, 4),
                              r.invalid ? "—" : `${fmt(r.df, 2)}×`,
                            ])
                          )
                        }
                        className="sx-btn-navy px-2.5 py-1 text-xs"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="sx-label">Source Stock</label>
                    <select className="sx-input text-xs" value={plan.source} onChange={(e) => setPlan({ ...plan, source: e.target.value as any })}>
                      <option value="Primary">Primary ({Number.isFinite(primaryConcUg) ? `${fmt(primaryConcUg, 2)} µg/mL` : "—"})</option>
                      <option value="Secondary">Secondary ({secondary.c2 || "—"} µg/mL)</option>
                      <option value="Tertiary">Tertiary ({tertiary.c2 || "—"} µg/mL)</option>
                    </select>
                  </div>
                  <div>
                    <label className="sx-label">Target Unit</label>
                    <select className="sx-input text-xs" value={plan.targetUnit} onChange={(e) => setPlan({ ...plan, targetUnit: e.target.value as any })}>
                      <option value="µg/mL">µg/mL</option>
                      <option value="mg/mL">mg/mL</option>
                    </select>
                  </div>
                  <div>
                    <label className="sx-label">Final Make-up Vol (mL)</label>
                    <input type="number" step="any" className="sx-input text-xs" value={plan.finalVolumeMl} onChange={(e) => setPlan({ ...plan, finalVolumeMl: e.target.value })} />
                  </div>
                  <div>
                    <label className="sx-label">Target Concentrations (comma-sep)</label>
                    <input className="sx-input text-xs" placeholder="2, 4, 6, 8, 10" value={plan.targetsCsv} onChange={(e) => setPlan({ ...plan, targetsCsv: e.target.value })} />
                  </div>
                </div>

                {dilutionPlanRows.error ? (
                  <div className="text-xs text-amber-300">{dilutionPlanRows.error}</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-navy-700 text-navy-300">
                        <tr>
                          <th className="py-2 pr-3">Target Conc ({plan.targetUnit})</th>
                          <th className="py-2 pr-3">Stock Vol V₁ (mL)</th>
                          <th className="py-2 pr-3">Diluent Vol (mL)</th>
                          <th className="py-2">Dilution Factor</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-navy-800/70">
                        {dilutionPlanRows.rows.map((r, i) => (
                          <tr key={i}>
                            <td className="py-2 pr-3 font-semibold text-white">{r.target}</td>
                            {r.invalid ? (
                              <td colSpan={3} className="py-2 text-rose-300">{r.invalid}</td>
                            ) : (
                              <>
                                <td className="py-2 pr-3 font-mono text-cyan-300">{fmt(r.v1, 4)}</td>
                                <td className="py-2 pr-3 font-mono text-navy-100">{fmt(r.diluent, 4)}</td>
                                <td className="py-2 font-mono text-emerald-300">{fmt(r.df, 2)}×</td>
                              </>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================= TAB 3: UV CALIBRATION CURVE ================= */}
          {tab === "uv" && (
            <div className="space-y-5">
              {/* File Imports */}
              <div className="sx-card p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-white">Upload UV Report or Enter Triplicate Readings</h2>
                    <p className="text-xs text-navy-300">Supports UV instrument PDF reports, Excel (.xlsx/.xlsm), CSV, or manual triplicate input.</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <label className="sx-btn-navy cursor-pointer text-xs py-1.5 px-3">
                      {busyImport ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5 text-cyan-300" />}
                      Upload UV PDF Report
                      <input
                        type="file"
                        accept=".pdf,application/pdf"
                        className="hidden"
                        disabled={busyImport}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleImportUvFile(f);
                          e.target.value = "";
                        }}
                      />
                    </label>
                    <label className="sx-btn-navy cursor-pointer text-xs py-1.5 px-3">
                      <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-300" />
                      Excel / CSV Import
                      <input
                        type="file"
                        accept=".csv,.xlsx,.xlsm"
                        className="hidden"
                        disabled={busyImport}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleImportUvFile(f);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  </div>
                </div>
                {uploadStatus && (
                  <div className="rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-100">
                    {uploadStatus}
                  </div>
                )}

                {/* Controls */}
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <label className="sx-label">Standards Count (2–30)</label>
                    <input
                      type="number"
                      min={2}
                      max={30}
                      className="sx-input text-xs w-28"
                      value={uvCount}
                      onChange={(e) => applyUvRowCount(Number(e.target.value))}
                    />
                  </div>
                  <div>
                    <label className="sx-label">Wavelength (nm)</label>
                    <input
                      type="number"
                      className="sx-input text-xs w-28"
                      value={uvWavelength}
                      onChange={(e) => setUvWavelength(e.target.value)}
                    />
                  </div>
                  <button type="button" onClick={calculateUvRegression} className="sx-btn-primary text-xs">
                    Calculate UV Calibration Curve
                  </button>
                </div>

                {/* Triplicate Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-navy-700 text-navy-300">
                      <tr>
                        <th className="py-2 pr-2 w-10">#</th>
                        <th className="py-2 pr-2">Concentration (µg/mL)</th>
                        <th className="py-2 pr-2">Abs 1 (AU)</th>
                        <th className="py-2 pr-2">Abs 2 (AU)</th>
                        <th className="py-2">Abs 3 (AU)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-navy-800/60">
                      {uvRows.map((row, i) => (
                        <tr key={i}>
                          <td className="py-1.5 pr-2 text-navy-400">{i + 1}</td>
                          <td className="py-1.5 pr-2">
                            <input
                              type="number"
                              step="any"
                              className="sx-input text-xs py-1.5"
                              value={row.concentration}
                              onChange={(e) => {
                                const next = [...uvRows];
                                next[i] = { ...next[i], concentration: e.target.value };
                                setUvRows(next);
                              }}
                            />
                          </td>
                          {(["abs1", "abs2", "abs3"] as const).map((k) => (
                            <td key={k} className="py-1.5 pr-2">
                              <input
                                type="number"
                                step="any"
                                className="sx-input text-xs py-1.5"
                                value={row[k]}
                                onChange={(e) => {
                                  const next = [...uvRows];
                                  next[i] = { ...next[i], [k]: e.target.value };
                                  setUvRows(next);
                                }}
                              />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Regression Output + Precision Audit + Chart */}
              {uvStats && uvData.length > 0 && (
                <>
                  <div className="sx-card p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-base font-bold text-white">Calibration Results &amp; Replicate Precision Audit</h2>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={exportChartPng} className="sx-btn-navy px-2.5 py-1 text-xs">
                          <ImageIcon className="h-3.5 w-3.5" /> High-Res PNG
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            exportBackend(
                              "excel",
                              "UV Calibration Triplicate",
                              ["Concentration (µg/mL)", "Mean Abs (AU)", "Replicates", "SD", "%RSD", "Predicted", "Residual"],
                              uvData.map((d) => [
                                d.concentration,
                                fmtFixed(d.mean, 6),
                                d.readings.join("; "),
                                fmtFixed(d.sd, 6),
                                fmtFixed(d.rsd, 3),
                                fmtFixed(d.predicted, 6),
                                fmtFixed(d.residual, 6),
                              ]),
                              [
                                ["Equation", `y = ${uvStats.slope.toFixed(6)}x ${uvStats.intercept >= 0 ? "+" : "−"} ${Math.abs(uvStats.intercept).toFixed(6)}`],
                                ["R²", uvStats.r2.toFixed(6)],
                              ]
                            )
                          }
                          className="sx-btn-navy px-2.5 py-1 text-xs"
                        >
                          <FileSpreadsheet className="h-3.5 w-3.5" /> Excel (.xlsx)
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            exportBackend(
                              "pdf",
                              "UV Calibration Curve Report",
                              ["Concentration (µg/mL)", "Mean Abs (AU)", "Readings Retained", "SD", "%RSD", "Predicted", "Residual"],
                              uvData.map((d) => [
                                d.concentration,
                                fmtFixed(d.mean, 6),
                                d.readings.length,
                                fmtFixed(d.sd, 6),
                                `${fmtFixed(d.rsd, 3)}%`,
                                fmtFixed(d.predicted, 6),
                                fmtFixed(d.residual, 6),
                              ]),
                              [
                                ["Equation", `y = ${uvStats.slope.toFixed(6)}x ${uvStats.intercept >= 0 ? "+" : "−"} ${Math.abs(uvStats.intercept).toFixed(6)}`],
                                ["Slope (m)", uvStats.slope.toFixed(6)],
                                ["Intercept (c)", uvStats.intercept.toFixed(6)],
                                ["R²", uvStats.r2.toFixed(6)],
                                ["Wavelength (nm)", uvWavelength || "—"],
                              ]
                            )
                          }
                          className="sx-btn-navy px-2.5 py-1 text-xs"
                        >
                          <Download className="h-3.5 w-3.5" /> PDF Report
                        </button>
                      </div>
                    </div>

                    <div className="rounded-lg bg-navy-950/75 border border-cyan-500/35 p-3 font-mono text-sm text-cyan-300">
                      y = {uvStats.slope.toFixed(6)}x {uvStats.intercept >= 0 ? "+" : "−"} {Math.abs(uvStats.intercept).toFixed(6)} &nbsp;|&nbsp; R² = {uvStats.r2.toFixed(6)}
                    </div>

                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                      {/* Mean Table */}
                      <div className="overflow-x-auto rounded-lg border border-navy-700/60 p-3">
                        <div className="text-xs font-bold text-white mb-2">Concentration &amp; Mean Absorbance</div>
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-navy-700 text-navy-300">
                            <tr>
                              <th className="py-1.5">Concentration (µg/mL)</th>
                              <th className="py-1.5">Mean Absorbance (AU)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-navy-800/60">
                            {uvData.map((d) => (
                              <tr key={d.concentration}>
                                <td className="py-1.5 font-semibold text-white">{fmt(d.concentration, 4)}</td>
                                <td className="py-1.5 font-mono text-cyan-200">{fmtFixed(d.mean, 6)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Precision Audit Table */}
                      <div className="overflow-x-auto rounded-lg border border-navy-700/60 p-3">
                        <div className="text-xs font-bold text-white mb-2">Replicate Precision Audit</div>
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-navy-700 text-navy-300">
                            <tr>
                              <th className="py-1.5 pr-2">Conc</th>
                              <th className="py-1.5 pr-2">Retained</th>
                              <th className="py-1.5 pr-2">SD</th>
                              <th className="py-1.5 pr-2">%RSD</th>
                              <th className="py-1.5 pr-2">Predicted</th>
                              <th className="py-1.5">Residual</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-navy-800/60">
                            {uvData.map((d) => (
                              <tr key={d.concentration}>
                                <td className="py-1.5 pr-2 font-semibold text-white">{fmt(d.concentration, 3)}</td>
                                <td className="py-1.5 pr-2 text-emerald-300">{d.readings.length}</td>
                                <td className="py-1.5 pr-2 font-mono">{fmtFixed(d.sd, 6)}</td>
                                <td className="py-1.5 pr-2 font-mono">{fmtFixed(d.rsd, 3)}%</td>
                                <td className="py-1.5 pr-2 font-mono text-navy-200">{fmtFixed(d.predicted, 5)}</td>
                                <td className="py-1.5 font-mono text-amber-200">{fmtFixed(d.residual, 5)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 text-xs">
                      <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 p-3 text-cyan-100">
                        <strong>Why were readings retained?</strong> All detected valid readings are retained — no reading is deleted arbitrarily just to improve R². Replicates may only be excluded after documented review under a predefined SOP (e.g., confirmed transcription or instrument fault).
                      </div>
                      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-amber-100">
                        <strong>Note:</strong> R² alone does not prove linearity. Always review residuals, precision (%RSD), calibration range, and applicable validation criteria.
                      </div>
                    </div>
                  </div>

                  {/* Chart */}
                  <div ref={chartContainerRef} className="sx-card p-5">
                    <h3 className="text-sm font-bold text-white mb-3">
                      UV Calibration Plot (Mean Experimental Absorbance vs Regression Line)
                    </h3>
                    <div className="h-80 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart data={uvData} margin={{ top: 10, right: 20, bottom: 20, left: 10 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#182c5e" />
                          <XAxis
                            dataKey="concentration"
                            stroke="#91abf0"
                            label={{ value: "Concentration (µg/mL)", position: "insideBottom", offset: -10, fill: "#91abf0", fontSize: 12 }}
                          />
                          <YAxis
                            stroke="#91abf0"
                            label={{ value: "Mean Absorbance (AU)", angle: -90, position: "insideLeft", fill: "#91abf0", fontSize: 12 }}
                          />
                          <Tooltip contentStyle={{ backgroundColor: "#0a132c", border: "1px solid #22d3ee", borderRadius: 12 }} />
                          <Line type="linear" dataKey="predicted" stroke="#f0a45b" strokeWidth={2.5} dot={false} name="Linear Regression" />
                          <Scatter dataKey="mean" fill="#55eff0" name="Mean Absorbance" />
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* ================= TAB 4: METHOD VALIDATION (5 LINKED SUB-TABS) ================= */}
          {tab === "validation" && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {VAL_TABS.map((vt) => (
                  <button
                    key={vt.id}
                    type="button"
                    onClick={() => {
                      setValTab(vt.id);
                      setErr("");
                      if (vt.id === "accuracy" && uvData.length) autoFill100(uvData);
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold border transition ${
                      valTab === vt.id
                        ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                        : "border-navy-700 bg-navy-900/70 text-navy-200 hover:border-navy-500"
                    }`}
                  >
                    {vt.label}
                  </button>
                ))}
              </div>

              {/* 4.1 Accuracy */}
              {valTab === "accuracy" && (
                <div className="sx-card p-5 space-y-4">
                  <div>
                    <h2 className="text-base font-bold text-white">1. Accuracy (% Recovery — 80%, 100%, 120%)</h2>
                    <p className="text-xs text-cyan-200 mt-1">{accSourceNote}</p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-navy-700 text-navy-300">
                        <tr>
                          <th className="py-2 pr-3">Level</th>
                          <th className="py-2 pr-3">Target Conc (µg/mL)</th>
                          <th className="py-2 pr-2">Abs 1</th>
                          <th className="py-2 pr-2">Abs 2</th>
                          <th className="py-2">Abs 3</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-navy-800/60">
                        {VALIDATION_LEVELS.map((lv) => {
                          const sorted = [...uvData].sort((a, b) => a.concentration - b.concentration);
                          const nominal = sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)].concentration : NaN;
                          const target = Number.isFinite(nominal) ? (nominal * lv) / 100 : NaN;
                          const isAuto = lv === 100;
                          return (
                            <tr key={lv}>
                              <td className="py-2 pr-3 font-bold text-white">{lv}%</td>
                              <td className="py-2 pr-3 font-mono text-cyan-300">
                                {Number.isFinite(target) ? fmt(target, 4) : "Calc UV first"}
                              </td>
                              {[0, 1, 2].map((idx) => (
                                <td key={idx} className="py-2 pr-2">
                                  <input
                                    type="number"
                                    step="any"
                                    readOnly={isAuto}
                                    className={`sx-input text-xs py-1.5 ${isAuto ? "opacity-75 bg-navy-950/90 cursor-not-allowed" : ""}`}
                                    placeholder={isAuto ? "Auto from UV" : `Abs ${idx + 1}`}
                                    value={accInputs[lv][idx]}
                                    onChange={(e) => {
                                      if (isAuto) return;
                                      const next: [string, string, string] = [...accInputs[lv]] as any;
                                      next[idx] = e.target.value;
                                      setAccInputs((prev) => ({ ...prev, [lv]: next }));
                                    }}
                                  />
                                </td>
                              ))}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={calcAccuracy} className="sx-btn-primary text-xs">
                      Calculate Accuracy
                    </button>
                    {accResult && (
                      <button type="button" onClick={() => setValTab("precision")} className="sx-btn-navy text-xs">
                        Next: Precision <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  {accResult && (
                    <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs text-emerald-100">
                      Nominal 100% level: <strong>{accResult.nominal} µg/mL</strong>. Recovery computed via inverse regression x = (y − c) / m across all 3 levels.
                    </div>
                  )}
                </div>
              )}

              {/* 4.2 Precision */}
              {valTab === "precision" && (
                <div className="sx-card p-5 space-y-4">
                  <div>
                    <h2 className="text-base font-bold text-white">2. Precision (Interday &amp; Intraday Matrix)</h2>
                    <p className="text-xs text-navy-300">Enter triplicate absorbance readings for Interday (Day 1–3) and Intraday (Time 1–3) across 80%, 100%, and 120%.</p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs min-w-[760px]">
                      <thead className="border-b border-navy-700 text-navy-300">
                        <tr>
                          <th className="py-2 pr-3 w-48">Study</th>
                          {VALIDATION_LEVELS.map((lv) => (
                            <th key={lv} className="py-2 px-2">{lv}% (Abs 1, 2, 3)</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-navy-800/60">
                        {(["Interday", "Intraday"] as const).map((study) => (
                          <tr key={study}>
                            <td className="py-2.5 pr-3 font-semibold text-white">
                              {study === "Interday" ? "Interday — Day 1, 2, 3" : "Intraday — Time 1, 2, 3"}
                            </td>
                            {VALIDATION_LEVELS.map((lv) => (
                              <td key={lv} className="py-2.5 px-2">
                                <div className="grid grid-cols-3 gap-1.5">
                                  {[0, 1, 2].map((idx) => (
                                    <input
                                      key={idx}
                                      type="number"
                                      step="any"
                                      placeholder={`A${idx + 1}`}
                                      className="sx-input text-xs py-1.5 px-2"
                                      value={precInputs[study][lv][idx]}
                                      onChange={(e) => {
                                        const next: [string, string, string] = [...precInputs[study][lv]] as any;
                                        next[idx] = e.target.value;
                                        setPrecInputs((prev) => ({
                                          ...prev,
                                          [study]: { ...prev[study], [lv]: next },
                                        }));
                                      }}
                                    />
                                  ))}
                                </div>
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <button type="button" onClick={calcPrecision} className="sx-btn-primary text-xs">
                    Calculate Interday &amp; Intraday Precision
                  </button>
                  {precResult && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                      {(["Interday", "Intraday"] as const).map((study) => (
                        <div key={study} className="rounded-lg border border-navy-700/60 bg-navy-950/60 p-3 space-y-1">
                          <div className="font-bold text-cyan-300">{study} Precision (%RSD)</div>
                          {VALIDATION_LEVELS.map((lv) => (
                            <div key={lv} className="flex justify-between">
                              <span className="text-navy-300">{lv}% level:</span>
                              <span className="font-mono text-white">{fmtFixed(precResult[study][lv].rsd, 3)}%</span>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 4.3 LOD / LOQ */}
              {valTab === "lodloq" && (
                <div className="sx-card p-5 space-y-4">
                  <div>
                    <h2 className="text-base font-bold text-white">3. Level-Wise LOD / LOQ (3.3σ/S &amp; 10σ/S)</h2>
                    <p className="text-xs text-navy-300">
                      Uses calibration slope S = |m| and triplicate absorbance SD (σ) at each Accuracy level (80%, 100%, 120%).
                    </p>
                  </div>
                  <button type="button" onClick={calcLodLoq} className="sx-btn-primary text-xs">
                    Calculate LOD &amp; LOQ
                  </button>
                  {lodLoqResult && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
                        {lodLoqResult.rows.map((r) => (
                          <div key={r.level} className="rounded-lg border border-cyan-500/35 bg-navy-950/70 p-3 space-y-1">
                            <div className="font-bold text-white">{r.level}% Level (σ = {fmtFixed(r.sigma, 6)} AU)</div>
                            <div className="text-cyan-300 font-mono">LOD: {fmtFixed(r.lod, 6)} µg/mL</div>
                            <div className="text-emerald-300 font-mono">LOQ: {fmtFixed(r.loq, 6)} µg/mL</div>
                          </div>
                        ))}
                      </div>
                      <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-100">
                        <strong>Important Exploratory Note:</strong> These are exploratory level-wise estimates based on triplicate absorbance SD at each accuracy level. They are not conventional independently validated method LOD/LOQ values. For thesis or regulatory reporting, verify LOQ experimentally using an appropriate low-level/blank or regression-based approach.
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 4.4 Robustness */}
              {valTab === "robustness" && (
                <div className="sx-card p-5 space-y-4">
                  <h2 className="text-base font-bold text-white">4. Robustness (Low &amp; High Setting vs Nominal Accuracy Mean)</h2>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    <div>
                      <label className="sx-label">Parameter</label>
                      <select className="sx-input text-xs" value={robMeta.parameter} onChange={(e) => setRobMeta({ ...robMeta, parameter: e.target.value })}>
                        <option>Wavelength</option>
                        <option>Solvent composition</option>
                        <option>pH</option>
                        <option>Temperature</option>
                        <option>Flow rate</option>
                        <option>Other</option>
                      </select>
                    </div>
                    <div>
                      <label className="sx-label">Nominal</label>
                      <input className="sx-input text-xs" value={robMeta.nominal} onChange={(e) => setRobMeta({ ...robMeta, nominal: e.target.value })} />
                    </div>
                    <div>
                      <label className="sx-label">Low Setting</label>
                      <input className="sx-input text-xs" value={robMeta.low} onChange={(e) => setRobMeta({ ...robMeta, low: e.target.value })} />
                    </div>
                    <div>
                      <label className="sx-label">High Setting</label>
                      <input className="sx-input text-xs" value={robMeta.high} onChange={(e) => setRobMeta({ ...robMeta, high: e.target.value })} />
                    </div>
                    <div>
                      <label className="sx-label">Unit</label>
                      <input className="sx-input text-xs" value={robMeta.unit} onChange={(e) => setRobMeta({ ...robMeta, unit: e.target.value })} />
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs min-w-[660px]">
                      <thead className="border-b border-navy-700 text-navy-300">
                        <tr>
                          <th className="py-2 pr-3 w-20">Level</th>
                          <th className="py-2 px-2">Low setting — Abs 1, 2, 3</th>
                          <th className="py-2 px-2">High setting — Abs 1, 2, 3</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-navy-800/60">
                        {VALIDATION_LEVELS.map((lv) => (
                          <tr key={lv}>
                            <td className="py-2 pr-3 font-bold text-white">{lv}%</td>
                            {(["low", "high"] as const).map((cond) => (
                              <td key={cond} className="py-2 px-2">
                                <div className="grid grid-cols-3 gap-1.5">
                                  {[0, 1, 2].map((idx) => (
                                    <input
                                      key={idx}
                                      type="number"
                                      step="any"
                                      placeholder={`A${idx + 1}`}
                                      className="sx-input text-xs py-1.5 px-2"
                                      value={robInputs[lv][cond][idx]}
                                      onChange={(e) => {
                                        const next: [string, string, string] = [...robInputs[lv][cond]] as any;
                                        next[idx] = e.target.value;
                                        setRobInputs((prev) => ({
                                          ...prev,
                                          [lv]: { ...prev[lv], [cond]: next },
                                        }));
                                      }}
                                    />
                                  ))}
                                </div>
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <button type="button" onClick={calcRobustness} className="sx-btn-primary text-xs">
                    Calculate Robustness
                  </button>
                  {robResult && (
                    <div className="overflow-x-auto rounded-lg border border-navy-700/60 p-3">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-navy-700 text-navy-300">
                          <tr>
                            <th className="py-1.5 pr-2">Level</th>
                            <th className="py-1.5 pr-2">Nominal Mean</th>
                            <th className="py-1.5 pr-2">Low Mean</th>
                            <th className="py-1.5 pr-2">Low Change (%)</th>
                            <th className="py-1.5 pr-2">High Mean</th>
                            <th className="py-1.5">High Change (%)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-navy-800/60">
                          {robResult.rows.map((r) => (
                            <tr key={r.level}>
                              <td className="py-1.5 pr-2 font-bold text-white">{r.level}%</td>
                              <td className="py-1.5 pr-2 font-mono">{fmtFixed(r.baselineMean, 5)}</td>
                              <td className="py-1.5 pr-2 font-mono">{fmtFixed(r.low.mean, 5)}</td>
                              <td className="py-1.5 pr-2 font-mono text-cyan-300">{fmtFixed(r.low.difference, 3)}%</td>
                              <td className="py-1.5 pr-2 font-mono">{fmtFixed(r.high.mean, 5)}</td>
                              <td className="py-1.5 font-mono text-emerald-300">{fmtFixed(r.high.difference, 3)}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* 4.5 Combined 15-Column Final Validation Table */}
              {valTab === "summary" && (
                <div className="sx-card p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-white">5. Combined Final Method Validation Table (15 Columns)</h2>
                      <p className="text-xs text-navy-300">Auto-populated from Accuracy, Precision, LOD/LOQ, and Robustness calculations.</p>
                    </div>
                    {accResult && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => downloadCsv("dilutionXpert_Method_Validation.csv", FINAL_VAL_HEADERS, getFinalValRows())}
                          className="sx-btn-navy px-2.5 py-1.5 text-xs"
                        >
                          <FileText className="h-3.5 w-3.5" /> CSV
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            exportBackend("excel", "Method Validation Final Table", FINAL_VAL_HEADERS, getFinalValRows(), [
                              ["Nominal 100%", `${accResult.nominal} µg/mL`],
                              ["UV Slope", uvStats ? uvStats.slope.toFixed(6) : "—"],
                              ["UV Intercept", uvStats ? uvStats.intercept.toFixed(6) : "—"],
                            ])
                          }
                          className="sx-btn-navy px-2.5 py-1.5 text-xs"
                        >
                          <FileSpreadsheet className="h-3.5 w-3.5" /> Excel (.xlsx)
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            exportBackend("pdf", "Final Method Validation Table", FINAL_VAL_HEADERS, getFinalValRows(), [
                              ["Nominal 100%", `${accResult.nominal} µg/mL`],
                              ["Robustness Parameter", robResult ? `${robResult.parameter} (${robResult.lowSetting}/${robResult.nominalSetting}/${robResult.highSetting} ${robResult.unit})` : "—"],
                            ])
                          }
                          className="sx-btn-primary px-2.5 py-1.5 text-xs"
                        >
                          <Download className="h-3.5 w-3.5" /> PDF Report
                        </button>
                      </div>
                    )}
                  </div>

                  {!accResult ? (
                    <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-4 text-xs text-amber-100">
                      First calculate <strong>Accuracy</strong>. Then calculate Precision, LOD/LOQ, and Robustness — all 15 columns fill automatically.
                    </div>
                  ) : (
                    <>
                      <div className="overflow-x-auto rounded-lg border border-navy-700/70">
                        <table className="w-full text-left text-[11px] min-w-[1300px]">
                          <thead className="bg-navy-950/90 border-b border-navy-700 text-cyan-200">
                            <tr>
                              {FINAL_VAL_HEADERS.map((h) => (
                                <th key={h} className="py-2.5 px-2.5 whitespace-nowrap font-semibold">
                                  {h}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-navy-800/60">
                            {getFinalValRows().map((row, ri) => (
                              <tr key={ri} className="hover:bg-navy-900/50">
                                {row.map((val, ci) => (
                                  <td key={ci} className={`py-2.5 px-2.5 whitespace-nowrap ${ci === 0 ? "font-bold text-white" : "font-mono text-navy-100"}`}>
                                    {val}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <p className="text-[11px] text-navy-300 leading-relaxed">
                        Recovery 1–3 are concentrations computed individually using x = (y − c) / m. Mean and sample SD use those 3 recovered concentrations. Accuracy (%) = mean recovered / nominal × 100. Interday &amp; Intraday %RSD are reported separately. Level-wise LOD/LOQ values are exploratory estimates based on triplicate absorbance SD (not independently validated limits). Robustness compares low/high setting percentage change against nominal Accuracy mean.
                      </p>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

        </div>
      </SubscriptionGate>
    </DashboardShell>
  );
}
