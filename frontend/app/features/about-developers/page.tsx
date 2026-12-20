"use client";

import React, { useEffect, useState } from "react";
import { Users, Mail, Building2 } from "lucide-react";
import { DashboardShell } from "@/components/DashboardShell";
import { apiFetch, BACKEND_ORIGIN } from "@/lib/api";

export default function AboutDevelopersPage() {
  const [devs, setDevs] = useState<any[]>([]);
  useEffect(() => {
    apiFetch<any[]>("/public/developers", { auth: "none" })
      .then((list) => setDevs(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);

  return (
    <DashboardShell featureSlug="about-developers" requireAuth={false}>
      <div className="space-y-6 max-w-5xl mx-auto">
        <div className="sx-card-3d p-7 text-center space-y-1.5">
          <div className="text-3xl mb-1">⚗</div>
          <h1 className="text-2xl font-bold text-white flex items-center justify-center gap-2">
            <Users className="h-6 w-6 text-cyan-400" /> About the Developers
          </h1>
          <p className="text-sm text-navy-200">
            The academic guidance and development behind ScienceXpert.AI.
          </p>
          <div className="text-xs text-cyan-300/90 font-medium">
            Smart Dilution. Precise Analysis. Reliable Research.
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {devs.map((d) => (
            <article key={d.id} className="sx-card-3d overflow-hidden flex flex-col">
              {d.photo_url ? (
                <div className="w-full h-96 bg-gradient-to-br from-slate-100 to-slate-200 p-3 border-b border-cyan-400/30 flex items-center justify-center">
                  <img
                    src={`${BACKEND_ORIGIN}${d.photo_url}`}
                    alt={d.name}
                    className="h-full w-full object-contain rounded-lg"
                  />
                </div>
              ) : (
                <div className="flex h-64 w-full items-center justify-center border-b border-cyan-400/25 bg-navy-900 text-5xl font-extrabold text-cyan-300">
                  {d.name?.[0] || "S"}
                </div>
              )}
              <div className="p-6 flex-1 flex flex-col space-y-2.5">
                <div>
                  <span className="inline-block rounded-full border border-cyan-400/40 bg-cyan-500/15 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-cyan-200">
                    {d.role_title}
                  </span>
                </div>
                <h2 className="text-xl font-bold text-white">{d.name}</h2>
                <div className="text-xs font-semibold text-cyan-300">
                  Software Developed: <span className="text-white">{d.software_developed}</span>
                </div>
                <p className="text-sm leading-relaxed text-navy-100/90 flex-1 whitespace-pre-wrap">
                  {d.bio}
                </p>
                {(d.organization || d.email) && (
                  <div className="flex flex-wrap gap-3 text-xs text-navy-300 pt-3 border-t border-navy-700/60">
                    {d.organization && (
                      <span className="inline-flex items-center gap-1.5">
                        <Building2 className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                        {d.organization}
                      </span>
                    )}
                    {d.email && (
                      <span className="inline-flex items-center gap-1.5">
                        <Mail className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                        {d.email}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>

        <div className="border-t border-navy-700/50 pt-5 text-center text-xs text-navy-300">
          <strong className="text-white">SCIENCEXPERT.AI</strong>
          <br />
          Designed for Pharmaceutical Research &amp; Learning
        </div>
      </div>
    </DashboardShell>
  );
}
