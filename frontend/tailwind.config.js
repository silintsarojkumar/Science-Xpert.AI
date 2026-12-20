/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./layouts/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Refined architectural deep navy palette inspired by Schrödinger Maestro / Benchling
        navy: {
          950: "#060b16",
          900: "#0a1222",
          850: "#0e182d",
          800: "#122038",
          750: "#172744",
          700: "#1d3154",
          600: "#273f6b",
          500: "#355387",
          400: "#5373a8",
          300: "#829bc4",
          200: "#adc0de",
          100: "#d4e0f2",
          50: "#eef3fa",
        },
        // Restrained scientific accent (cobalt / instrument blue)
        accent: {
          600: "#1d4ed8",
          500: "#2563eb",
          400: "#3b82f6",
          300: "#60a5fa",
          200: "#93c5fd",
        },
        // Keep cyan tokens mapped to muted slate-teal so existing module badges stay tasteful
        cyan: {
          glow: "#38bdf8",
          600: "#0284c7",
          500: "#0ea5e9",
          400: "#38bdf8",
          300: "#7dd3fc",
          200: "#bae6fd",
        },
      },
      boxShadow: {
        // Physical anodized 3D elevation — zero cheap neon halo
        '3d-sm': '0 1px 2px rgba(2, 6, 18, 0.55), 0 4px 10px -4px rgba(2, 6, 18, 0.55), inset 0 1px 0 rgba(212, 224, 242, 0.08)',
        '3d': '0 2px 4px rgba(2, 6, 18, 0.45), 0 10px 26px -10px rgba(2, 6, 18, 0.75), inset 0 1px 0 rgba(212, 224, 242, 0.09), inset 0 -1px 0 rgba(0, 0, 0, 0.35)',
        '3d-lg': '0 6px 14px rgba(2, 6, 18, 0.55), 0 22px 42px -16px rgba(2, 6, 18, 0.85), inset 0 1px 0 rgba(212, 224, 242, 0.12), inset 0 -2px 0 rgba(0, 0, 0, 0.4)',
        '3d-btn': '0 1px 0 rgba(255, 255, 255, 0.18) inset, 0 2px 0 #153478, 0 6px 14px -4px rgba(2, 6, 18, 0.65)',
        '3d-btn-active': '0 1px 2px rgba(0, 0, 0, 0.5) inset',
        'glow-cyan': '0 4px 14px -4px rgba(37, 99, 235, 0.45)',
        'glow-blue': '0 6px 20px -6px rgba(37, 99, 235, 0.5)',
      },
      backgroundImage: {
        'navy-card': 'linear-gradient(180deg, rgba(20, 34, 60, 0.92) 0%, rgba(12, 22, 41, 0.96) 100%)',
        'navy-card-hover': 'linear-gradient(180deg, rgba(25, 42, 74, 0.96) 0%, rgba(15, 27, 49, 0.98) 100%)',
        'navy-gloss': 'linear-gradient(180deg, rgba(255, 255, 255, 0.05) 0%, rgba(255, 255, 255, 0) 55%)',
      },
      fontFamily: {
        sans: ['"Segoe UI"', 'Inter', 'system-ui', '-apple-system', 'Roboto', 'sans-serif'],
        mono: ['"Cascadia Code"', '"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
};
