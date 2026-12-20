"use client";
import { AcademicWritingStudio } from "@/components/AcademicWritingStudio";

export default function ThesisWritingXpertPage() {
  return (
    <AcademicWritingStudio
      moduleSlug="thesis-writing-xpert"
      moduleName="ThesisWritingXpert"
      docType="thesis"
      subtitle="Long-form dissertation & thesis studio — Dashboard (DOCX/PDF/PPTX + word/page targets), Paper Collector, TOC Generator, Manuscript Writer, Reference Manager & Trust Report."
      placeholderTitle="e.g. Development and Characterization of Targeted Polymeric Nanoparticles for Anticancer Therapy"
      defaultWordLimit={25000}
      defaultPages={80}
      wordPresets={[12000, 25000, 40000, 60000]}
      pagePresets={[40, 80, 120, 180]}
      integrityNotice="Include actual experimental thesis findings only. Upload your DOCX/PDF/PPTX notes or data sheets on the Dashboard for grounded drafting."
      defaultToc={[
        "Preliminary Pages (Declaration, Certificate, Acknowledgements)",
        "Abstract",
        "List of Tables, Figures and Abbreviations",
        "Chapter 1: Introduction",
        "Chapter 2: Comprehensive Literature Review",
        "Chapter 3: Research Gap, Aim and Objectives",
        "Chapter 4: Materials and Methodology",
        "Chapter 5: Results (User-Supplied Data)",
        "Chapter 6: Discussion",
        "Chapter 7: Conclusion and Future Scope",
        "References",
        "Appendices",
      ]}
      sectionLibrary={[
        "Dedication",
        "Certificate",
        "Declaration",
        "List of Abbreviations",
        "List of Figures",
        "List of Tables",
        "Aim & Specific Objectives",
        "Ethics Approval Note",
        "Validation Parameters",
        "Future Scope",
        "Publications from Thesis",
        "Appendices",
      ]}
    />
  );
}
