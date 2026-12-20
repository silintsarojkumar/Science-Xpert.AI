import type { MetadataRoute } from "next";
import { fetchSeoConfig } from "@/lib/seo";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const seo = await fetchSeoConfig();
  const base = (seo.canonical_base_url || "http://127.0.0.1:3000").replace(/\/+$/, "");

  return {
    rules: {
      userAgent: "*",
      allow: seo.robots_index ? ["/", "/login", "/register", "/help-desk", "/reviews", "/features/about-developers"] : [],
      disallow: seo.robots_index ? ["/admin", "/admin/", "/profile", "/settings"] : ["/"],
    },
    sitemap: seo.sitemap_enabled ? `${base}/sitemap.xml` : undefined,
  };
}
