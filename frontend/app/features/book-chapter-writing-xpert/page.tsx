"use client";
import { AcademicWritingStudio } from "@/components/AcademicWritingStudio";

export default function BookChapterWritingXpertPage() {
  return (
    <AcademicWritingStudio
      moduleSlug="book-chapter-writing-xpert"
      moduleName="Book Chapter Writing Xpert"
      docType="book_chapter"
      subtitle="Structured scientific book chapter studio — Dashboard (DOCX/PDF/PPTX + word/page targets), Paper Collector, TOC Generator, Manuscript Writer, Reference Manager & Trust Report."
      placeholderTitle="e.g. Nanocarrier-Based Drug Delivery Systems: Principles, Design and Clinical Translation"
      defaultWordLimit={7000}
      defaultPages={20}
      wordPresets={[4000, 6000, 10000, 15000]}
      pagePresets={[12, 20, 30, 45]}
      defaultToc={[
        "1. Chapter Overview and Learning Objectives",
        "2. Introduction",
        "3. Fundamental Principles and Mechanisms",
        "4. Classification and Design Strategies",
        "5. Applications and Case Studies",
        "6. Challenges, Safety, and Regulatory Aspects",
        "7. Summary Tables and Figures",
        "8. Key Takeaways and Future Perspectives",
        "9. References",
      ]}
      sectionLibrary={[
        "Chapter Summary",
        "Learning Objectives",
        "Key Terms / Glossary",
        "Historical Background",
        "Mechanistic Overview",
        "Case Studies",
        "Industrial Perspective",
        "Safety & Toxicology",
        "Regulatory Guidelines",
        "Review Questions",
        "Future Outlook",
        "Acknowledgements",
      ]}
    />
  );
}
