import type { Metadata } from "next";
import "./globals.css";
import { AuthProvider } from "@/contexts/AuthContext";
import { ShreeProvider } from "@/contexts/ShreeContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { fetchSeoConfig } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const seo = await fetchSeoConfig();
  const baseUrl = seo.canonical_base_url?.startsWith("http")
    ? seo.canonical_base_url
    : "http://127.0.0.1:3000";

  const verification: Metadata["verification"] = {};
  if (seo.google_site_verification) verification.google = seo.google_site_verification;
  if (seo.bing_site_verification) {
    verification.other = { "msvalidate.01": seo.bing_site_verification };
  }

  return {
    metadataBase: new URL(baseUrl),
    title: {
      default: seo.site_title,
      template: seo.title_template || "%s | Science Xpert.AI",
    },
    description: seo.meta_description,
    keywords: seo.meta_keywords
      ? seo.meta_keywords.split(",").map((k) => k.trim()).filter(Boolean)
      : undefined,
    authors: seo.author ? [{ name: seo.author }] : undefined,
    alternates: {
      canonical: "/",
    },
    robots: {
      index: seo.robots_index,
      follow: seo.robots_follow,
    },
    openGraph: {
      type: "website",
      title: seo.og_title || seo.site_title,
      description: seo.og_description || seo.meta_description,
      siteName: seo.organization_name || "Science Xpert.AI",
      url: baseUrl,
      images: seo.og_image_url ? [{ url: seo.og_image_url }] : undefined,
    },
    twitter: {
      card: (seo.twitter_card === "summary" ? "summary" : "summary_large_image"),
      title: seo.og_title || seo.site_title,
      description: seo.og_description || seo.meta_description,
      images: seo.og_image_url ? [seo.og_image_url] : undefined,
    },
    verification: Object.keys(verification).length ? verification : undefined,
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const seo = await fetchSeoConfig();
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: seo.organization_name || "Science Xpert.AI",
    applicationCategory: seo.application_category || "ScientificApplication",
    operatingSystem: "Web",
    description: seo.meta_description,
    author: {
      "@type": "Person",
      name: seo.author || "Anmol Rajan",
    },
    url: seo.canonical_base_url,
  };

  return (
    <html lang="en" className="dark">
      <body className="font-sans antialiased">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <ThemeProvider>
          <AuthProvider>
            <ShreeProvider>{children}</ShreeProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
