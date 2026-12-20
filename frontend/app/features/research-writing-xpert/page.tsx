"use client";
import { AcademicWritingStudio } from "@/components/AcademicWritingStudio";

export default function ResearchWritingXpertPage() {
  return (
    <AcademicWritingStudio
      moduleSlug="research-writing-xpert"
      moduleName="ResearchWritingXpert"
      docType="research"
      subtitle="IMRaD scientific research paper studio — Dashboard (DOCX/PDF/PPTX + word/page targets), Paper Collector, TOC Generator, Manuscript Writer, Reference Manager & Trust Report."
      placeholderTitle="e.g. Formulation and In Vitro Evaluation of Solid Lipid Nanoparticles for Curcumin"
      defaultWordLimit={4000}
      defaultPages={12}
      wordPresets={[2000, 3500, 5000, 8000]}
      pagePresets={[6, 10, 15, 25]}
      integrityNotice="Enter your own experimental Results only (or upload your DOCX/PDF/PPTX lab data on the Dashboard). Never fabricate experimental values or p-values."
      defaultToc={[
        "1. Abstract and Keywords",
        "2. Introduction and Rationale",
        "3. Literature Review",
        "4. Materials and Methodology",
        "5. Results (User-Supplied Data)",
        "6. Discussion",
        "7. Conclusion",
        "8. References",
      ]}
      sectionLibrary={[
        "Abstract",
        "Keywords",
        "Research Objectives",
        "Hypotheses",
        "Materials & Reagents",
        "Experimental Design",
        "Statistical Analysis",
        "Characterization Results",
        "Stability Studies",
        "Limitations",
        "Conflict of Interest",
        "Funding & Acknowledgements",
        "Supplementary Material",
      ]}
    />
  );
}
