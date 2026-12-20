"use client";

import React from "react";

export const BrandLogo: React.FC<{ size?: "sm" | "md" | "lg"; showSubtitle?: boolean }> = ({
  size = "md",
  showSubtitle = false,
}) => {
  const box =
    size === "lg" ? "h-12 w-12 rounded-xl" : size === "sm" ? "h-8 w-8 rounded-lg" : "h-9 w-9 rounded-lg";
  const svgSize = size === "lg" ? 24 : size === "sm" ? 16 : 19;
  const text = size === "lg" ? "text-2xl" : size === "sm" ? "text-[15px]" : "text-base";

  return (
    <div className="flex items-center gap-2.5">
      {/* Precision geometric benzene / molecular emblem — custom SVG, not generic stock icon */}
      <div
        className={`${box} flex shrink-0 items-center justify-center border border-blue-400/35 bg-gradient-to-b from-navy-700 to-navy-900 shadow-3d-sm`}
      >
        <svg
          width={svgSize}
          height={svgSize}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <polygon
            points="12,2.5 20.2,7.25 20.2,16.75 12,21.5 3.8,16.75 3.8,7.25"
            stroke="#93c5fd"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <polygon
            points="12,6.8 16.5,9.4 16.5,14.6 12,17.2 7.5,14.6 7.5,9.4"
            stroke="#3b82f6"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="12" r="2.1" fill="#e0edff" />
        </svg>
      </div>
      <div className="leading-none">
        <div className={`${text} font-semibold tracking-tight text-white`}>
          Science Xpert<span className="text-blue-400">.AI</span>
        </div>
        {showSubtitle && (
          <div className="mt-1 text-[10px] font-medium uppercase tracking-[0.14em] text-navy-300">
            Pharma &amp; Research Workbench
          </div>
        )}
      </div>
    </div>
  );
};
