export interface SeoConfig {
  site_title: string;
  title_template: string;
  meta_description: string;
  meta_keywords: string;
  author: string;
  canonical_base_url: string;
  robots_index: boolean;
  robots_follow: boolean;
  og_title: string;
  og_description: string;
  og_image_url: string;
  twitter_card: string;
  google_site_verification: string;
  bing_site_verification: string;
  organization_name: string;
  application_category: string;
  sitemap_enabled: boolean;
}

export const FALLBACK_SEO: SeoConfig = {
  site_title: "Science Xpert.AI — Pharmaceutical & Scientific Research Workbench",
  title_template: "%s | Science Xpert.AI",
  meta_description:
    "Precision analytical chemistry, DilutionXpert ICH Q2(R2) method validation, DrugXpert Hansen Solubility Parameters (Ra), academic writing workspaces, and Shree AI Assistant.",
  meta_keywords:
    "Science Xpert.AI, pharmaceutical research software, DilutionXpert, DrugXpert, Hansen solubility parameters, Ra calculator, UV calibration curve, ICH Q2 R2 validation",
  author: "Anmol Rajan",
  canonical_base_url: process.env.NEXT_PUBLIC_SITE_URL || "http://127.0.0.1:3000",
  robots_index: true,
  robots_follow: true,
  og_title: "Science Xpert.AI — Scientific Research & Formulation Platform",
  og_description:
    "Unified pharmaceutical research workstation with validated DilutionXpert calculations, DrugXpert HSP screening, academic writing studios, and Shree AI.",
  og_image_url: "",
  twitter_card: "summary_large_image",
  google_site_verification: "",
  bing_site_verification: "",
  organization_name: "Science Xpert.AI",
  application_category: "ScientificApplication",
  sitemap_enabled: true,
};

export async function fetchSeoConfig(): Promise<SeoConfig> {
  const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000/api/v1";
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`${apiBase}/public/seo`, {
      next: { revalidate: 60 },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return FALLBACK_SEO;
    const data = await res.json();
    return { ...FALLBACK_SEO, ...data };
  } catch {
    return FALLBACK_SEO;
  }
}
