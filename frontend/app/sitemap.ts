import type { MetadataRoute } from "next";
import { fetchSeoConfig } from "@/lib/seo";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const seo = await fetchSeoConfig();
  if (!seo.sitemap_enabled) return [];

  const base = (seo.canonical_base_url || "http://127.0.0.1:3000").replace(/\/+$/, "");
  const now = new Date();
  const publicRoutes = [
    { path: "/", priority: 1.0 },
    { path: "/login", priority: 0.7 },
    { path: "/register", priority: 0.8 },
    { path: "/features/about-developers", priority: 0.6 },
    { path: "/help-desk", priority: 0.6 },
    { path: "/reviews", priority: 0.6 },
    { path: "/subscription", priority: 0.7 },
  ];

  return publicRoutes.map((r) => ({
    url: `${base}${r.path}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: r.priority,
  }));
}
