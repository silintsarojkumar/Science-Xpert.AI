"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Lock, ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";

const PREVIEW_SOLVENTS = [
  { name: "Dichloromethane (DCM)", cas: "75-09-2", d: 18.2, p: 6.3, h: 6.1 },
  { name: "Acetone", cas: "67-64-1", d: 15.5, p: 10.4, h: 7.0 },
  { name: "DMF", cas: "68-12-2", d: 17.4, p: 13.7, h: 11.3 },
  { name: "DMSO", cas: "67-68-5", d: 18.4, p: 16.4, h: 10.2 },
  { name: "Tetrahydrofuran (THF)", cas: "109-99-9", d: 16.8, p: 5.7, h: 8.0 },
  { name: "Water", cas: "7732-18-5", d: 15.5, p: 16.0, h: 42.3 },
];

const MODULES_LIST = [
  ["01", "DilutionXpert", "Stock prep, UV regression & ICH Q2(R2) validation"],
  ["02", "DrugXpert", "Hansen Solubility Parameters (Ra / RED) screening"],
  ["03", "ReviewWritingXpert", "Structured scientific review manuscript workspace"],
  ["04", "ResearchWritingXpert", "IMRaD experimental paper authoring studio"],
  ["05", "Book Chapter Writing Xpert", "Multi-section chapters, tables & captions"],
  ["06", "ThesisWritingXpert", "Long-form dissertation workspace & appendices"],
  ["07", "DiagramXpert", "Editable SVG scientific flowcharts & PNG export"],
  ["08", "ReferenceXpert", "Crossref DOI lookup, APA/Vancouver/Harvard/IEEE"],
  ["09", "AI & Plag Xpert", "Heuristic style stats & local n-gram similarity"],
  ["10", "PaperReadingXpert", "PDF extraction & document-grounded Q&A"],
  ["11", "PaperSettingXpert", "MCQ, Short, Long & Numerical exam generator"],
  ["12", "About the developers", "Platform authorship by Anmol Rajan"],
  ["13", "Help desk", "Persistent support tickets & admin workflow"],
  ["14", "Reviews & comments", "Community feedback & moderation log"],
  ["15", "Shree AI Assistant", "Voice/text assistant with validated tool layer"],
];

export default function OpeningScreen() {
  const [tab, setTab] = useState<"hsp" | "dilution" | "modules">("hsp");
  // Real interactive C1*V1 = C2*V2 preview (PLGA / UV lab values)
  const [c1, setC1] = useState("1000");
  const [c2, setC2] = useState("20");
  const [v2, setV2] = useState("50");

  const dilutionPreview = useMemo(() => {
    const nc1 = Number(c1), nc2 = Number(c2), nv2 = Number(v2);
    if (!(nc1 > 0 && nc2 > 0 && nv2 > 0) || nc2 > nc1) return null;
    const v1 = (nc2 * nv2) / nc1;
    return { v1: v1.toFixed(3), diluent: (nv2 - v1).toFixed(3), df: (nc1 / nc2).toFixed(1) };
  }, [c1, c2, v2]);

  // Real PLGA 50:50 (17.6, 8.9, 10.7, Ro=9.6) Ra distances (Hansen 2007)
  const hspRows = useMemo(() => {
    const pd = 17.6, pp = 8.9, ph = 10.7, ro = 9.6;
    return PREVIEW_SOLVENTS.map((s) => {
      const ra = Math.sqrt(4 * (pd - s.d) ** 2 + (pp - s.p) ** 2 + (ph - s.h) ** 2);
      const red = ra / ro;
      const band = ra <= 4 ? "Excellent" : ra <= 8 ? "Good" : ra <= 12 ? "Moderate" : "Low";
      const cls =
        ra <= 4
          ? "text-emerald-300 bg-emerald-950/60 border-emerald-500/30"
          : ra <= 8
          ? "text-blue-300 bg-blue-950/60 border-blue-500/30"
          : ra <= 12
          ? "text-amber-300 bg-amber-950/60 border-amber-500/30"
          : "text-rose-300 bg-rose-950/60 border-rose-500/30";
      return { ...s, ra, red, band, cls };
    }).sort((a, b) => a.ra - b.ra);
  }, []);

  return (
    <div className="min-h-screen bg-navy-950 text-navy-50 flex flex-col">
      {/* Grounded Enterprise Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-navy-600/35 bg-navy-900/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-6">
          <BrandLogo size="md" showSubtitle />
          <div className="hidden items-center gap-6 text-xs font-medium text-navy-200 md:flex">
            <a href="#modules" className="hover:text-white transition-colors">Modules</a>
            <a href="#specifications" className="hover:text-white transition-colors">Methodology</a>
            <Link href="/features/about-developers" className="hover:text-white transition-colors">Developers</Link>
            <Link href="/help-desk" className="hover:text-white transition-colors">Help Desk</Link>
          </div>
          <div className="flex items-center gap-2.5">
            <Link href="/admin/login" className="hidden items-center gap-1.5 rounded-lg border border-navy-600/50 px-3 py-1.5 text-xs font-medium text-navy-200 hover:border-navy-400 hover:text-white sm:inline-flex">
              <ShieldCheck className="h-3.5 w-3.5 text-amber-300" />
              Admin
            </Link>
            <Link href="/login" className="sx-btn-navy text-xs py-1.5 px-3.5">
              Sign In
            </Link>
            <Link href="/register" className="sx-btn-primary text-xs py-1.5 px-3.5">
              Register
            </Link>
          </div>
        </div>
      </header>

      {/* Split Editorial Hero + Live Interactive Instrument Preview */}
      <section className="lab-grid-bg border-b border-navy-600/30">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-6 py-14 lg:grid-cols-12 lg:items-center lg:py-20">
          {/* Left editorial block */}
          <div className="lg:col-span-5 space-y-6">
            <div className="font-mono text-[11px] uppercase tracking-[0.16em] text-blue-300">
              Release 1.0 · Pharmaceutical &amp; Analytical Suite
            </div>
            <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl lg:text-[42px] lg:leading-[1.12]">
              Computational workbench for pharmaceutical research &amp; formulation.
            </h1>
            <p className="text-[15px] leading-relaxed text-navy-200">
              Science Xpert.AI unifies ICH Q2(R2) analytical calculations, Hansen Solubility
              Parameter (Ra) screening, structured IMRaD writing studios, Crossref reference
              formatting, PDF analysis, and the Shree AI Assistant in a single verified backend.
            </p>

            {/* Exact required 3 navigation actions */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link href="/login" className="sx-btn-primary px-5 py-2.5">
                User Login
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/register" className="sx-btn-navy px-5 py-2.5">
                User Registration
              </Link>
              <Link href="/admin/login" className="sx-btn-navy px-4 py-2.5 text-navy-200">
                <ShieldCheck className="h-4 w-4 text-amber-300" />
                Admin Login
              </Link>
            </div>

            {/* Grounded factual specification strip */}
            <div className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-navy-600/40 pt-5 text-xs sm:grid-cols-4 lg:grid-cols-2">
              <div>
                <div className="font-mono text-sm font-semibold text-white tabular-nums">15 Modules</div>
                <div className="text-navy-300">Exact workspace order</div>
              </div>
              <div>
                <div className="font-mono text-sm font-semibold text-white tabular-nums">12 / 20</div>
                <div className="text-navy-300">Seeded polymers / solvents</div>
              </div>
              <div>
                <div className="font-mono text-sm font-semibold text-white">ICH Q2(R2)</div>
                <div className="text-navy-300">NumPy / SciPy backend</div>
              </div>
              <div>
                <div className="font-mono text-sm font-semibold text-white">Email Auth</div>
                <div className="text-navy-300">bcrypt + JWT · No OTP</div>
              </div>
            </div>
          </div>

          {/* Right Live Interactive Instrument Console (real calculated data!) */}
          <div className="lg:col-span-7 perspective-scene">
            <div className="sx-card-3d overflow-hidden">
              {/* Instrument Window Bar */}
              <div className="flex items-center justify-between border-b border-navy-600/45 bg-navy-900 px-4 py-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-navy-600" />
                  <span className="h-2.5 w-2.5 rounded-full bg-navy-600" />
                  <span className="h-2.5 w-2.5 rounded-full bg-navy-600" />
                  <span className="ml-2 font-mono text-[11px] text-navy-300">
                    science-xpert-workbench · live preview
                  </span>
                </div>
                <div className="flex gap-1">
                  {([
                    ["hsp", "DrugXpert HSP"],
                    ["dilution", "DilutionXpert"],
                    ["modules", "Directory"],
                  ] as const).map(([id, label]) => (
                    <button
                      key={id}
                      onClick={() => setTab(id)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        tab === id
                          ? "bg-navy-700 text-white border border-blue-400/35"
                          : "text-navy-300 hover:text-white border border-transparent"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Tab 1: Real Hansen (2007) HSP Table */}
              {tab === "hsp" && (
                <div className="p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="text-navy-300">Polymer:</span>{" "}
                      <span className="font-semibold text-white">PLGA (50:50)</span>
                      <span className="ml-2 font-mono text-[11px] text-navy-300">
                        δD=17.6 · δP=8.9 · δH=10.7 · Ro=9.6 MPa⁰·⁵
                      </span>
                    </div>
                    <span className="font-mono text-[10px] text-navy-400">Hansen (2007)</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="sx-table">
                      <thead>
                        <tr>
                          <th>Solvent</th>
                          <th>CAS</th>
                          <th className="text-right">δD / δP / δH</th>
                          <th className="text-right">Ra</th>
                          <th className="text-right">RED</th>
                          <th className="text-right">Rank</th>
                        </tr>
                      </thead>
                      <tbody>
                        {hspRows.map((r) => (
                          <tr key={r.cas} className="hover:bg-navy-800/40">
                            <td className="font-medium text-white">{r.name}</td>
                            <td className="font-mono text-[11px] text-navy-300">{r.cas}</td>
                            <td className="text-right font-mono text-[11px] tabular-nums text-navy-200">
                              {r.d} / {r.p} / {r.h}
                            </td>
                            <td className="text-right font-mono font-semibold tabular-nums text-white">
                              {r.ra.toFixed(2)}
                            </td>
                            <td className="text-right font-mono tabular-nums text-navy-200">
                              {r.red.toFixed(2)}
                            </td>
                            <td className="text-right">
                              <span className={`sx-badge border text-[10px] ${r.cls}`}>{r.band}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="border-t border-navy-700/60 pt-2.5 font-mono text-[10.5px] text-navy-300">
                    Ra = √[4(δDₚ − δDₛ)² + (δPₚ − δPₛ)² + (δHₚ − δHₛ)²] · Sign in for full 20-solvent ranking &amp; admin CRUD.
                  </div>
                </div>
              )}

              {/* Tab 2: Real Interactive Dilution Preview */}
              {tab === "dilution" && (
                <div className="p-5 space-y-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">Quick Check — Stock Dilution (C₁V₁ = C₂V₂)</span>
                    <span className="font-mono text-[10px] text-navy-400">units: µg/mL &amp; mL</span>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="sx-label">Stock C₁</label>
                      <input type="number" className="sx-input font-mono text-xs tabular-nums" value={c1} onChange={(e) => setC1(e.target.value)} />
                    </div>
                    <div>
                      <label className="sx-label">Target C₂</label>
                      <input type="number" className="sx-input font-mono text-xs tabular-nums" value={c2} onChange={(e) => setC2(e.target.value)} />
                    </div>
                    <div>
                      <label className="sx-label">Final V₂</label>
                      <input type="number" className="sx-input font-mono text-xs tabular-nums" value={v2} onChange={(e) => setV2(e.target.value)} />
                    </div>
                  </div>
                  {dilutionPreview ? (
                    <div className="grid grid-cols-3 gap-3 rounded-lg border border-navy-600/45 bg-navy-950/75 p-4 text-center">
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-navy-300">Pipette V₁</div>
                        <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-blue-300">{dilutionPreview.v1} mL</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-navy-300">Diluent Vol</div>
                        <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-white">{dilutionPreview.diluent} mL</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-navy-300">Dilution Factor</div>
                        <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-300">{dilutionPreview.df}×</div>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-amber-500/35 bg-amber-950/30 p-3 text-xs text-amber-200">
                      Enter positive values with C₂ ≤ C₁.
                    </div>
                  )}
                  <div className="border-t border-navy-700/60 pt-2.5 text-[11px] text-navy-300">
                    Full module includes UV Beer–Lambert regression, Accuracy, Precision, LOD/LOQ, Robustness, Recharts plots &amp; PDF/Excel/PNG exports.
                  </div>
                </div>
              )}

              {/* Tab 3: Exact 15 Module Directory */}
              {tab === "modules" && (
                <div className="grid grid-cols-1 divide-y divide-navy-700/45 p-2 sm:grid-cols-2 sm:divide-y-0 sm:gap-x-3 sm:p-4 max-h-[330px] overflow-y-auto">
                  {MODULES_LIST.map(([num, name, desc]) => (
                    <div key={num} className="flex items-start gap-2.5 rounded-md px-2.5 py-2 hover:bg-navy-800/50">
                      <span className="font-mono text-[10px] tabular-nums text-blue-400 pt-0.5">{num}</span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">{name}</div>
                        <div className="text-[11px] text-navy-300 truncate">{desc}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Structured Module Index */}
      <section id="modules" className="mx-auto w-full max-w-7xl px-6 py-14">
        <div className="mb-6 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between border-b border-navy-700/60 pb-4">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-white">Platform Module Index</h2>
            <p className="text-xs text-navy-300">15 integrated workspaces in exact sidebar sequence</p>
          </div>
          <Link href="/register" className="text-xs font-medium text-blue-300 hover:underline">
            Create researcher account →
          </Link>
        </div>

        <div className="sx-card overflow-x-auto px-4 py-1">
          <table className="sx-table">
            <thead>
              <tr>
                <th className="w-12">#</th>
                <th>Module</th>
                <th>Research Function</th>
              </tr>
            </thead>
            <tbody>
              {MODULES_LIST.map(([num, name, desc]) => (
                <tr key={num} className="hover:bg-navy-800/35">
                  <td className="font-mono text-[11px] tabular-nums text-navy-400">{num}</td>
                  <td className="font-semibold text-white whitespace-nowrap">{name}</td>
                  <td className="text-navy-200">{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Methodology & Trust Strip */}
      <section id="specifications" className="border-t border-navy-700/50 bg-navy-900/50">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-6 py-12 md:grid-cols-3 text-xs">
          <div className="space-y-1.5">
            <div className="font-mono text-[10px] uppercase tracking-widest text-blue-300">Analytical Integrity</div>
            <div className="text-sm font-semibold text-white">No fabricated data or scores</div>
            <p className="text-navy-200 leading-relaxed">
              Calculations execute live via NumPy/SciPy. Similarity checks compare strictly against user-provided texts, and unverified DOIs are flagged explicitly.
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="font-mono text-[10px] uppercase tracking-widest text-blue-300">Security Architecture</div>
            <div className="text-sm font-semibold text-white">Role-based backend controls</div>
            <p className="text-navy-200 leading-relaxed">
              bcrypt password hashing, expiring single-use reset/verification tokens, separate admin JWT auth (no OTP), audit logging, and backend subscription gating.
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="font-mono text-[10px] uppercase tracking-widest text-blue-300">Verification &amp; Billing</div>
            <div className="text-sm font-semibold text-white">Transparent manual review</div>
            <p className="text-navy-200 leading-relaxed">
              INR plans (24-Hour, Weekly, Monthly, Yearly) activate only after verified payment approval — never on a frontend button click.
            </p>
          </div>
        </div>
      </section>

      <footer className="border-t border-navy-700/50 bg-navy-950 px-6 py-6">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-3 text-xs text-navy-300 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <Lock className="h-3.5 w-3.5 text-navy-400" />
            <span>Science Xpert.AI · Developed by <strong className="text-navy-100">Anmol Rajan</strong></span>
          </div>
          <div className="flex gap-5">
            <Link href="/features/about-developers" className="hover:text-white">About Developers</Link>
            <Link href="/help-desk" className="hover:text-white">Help Desk</Link>
            <Link href="/reviews" className="hover:text-white">Reviews</Link>
            <Link href="/admin/login" className="hover:text-white">Admin Console</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
