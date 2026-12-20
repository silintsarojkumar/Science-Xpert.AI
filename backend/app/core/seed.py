from sqlalchemy import inspect, text
from sqlalchemy.orm import Session

from app.config.settings import settings
from app.core.database import Base, engine, logger
from app.models.models import (
    AdminAccount,
    AppConfig,
    DeveloperProfile,
    DrugHsp,
    Feature,
    FeatureBriefing,
    PaymentMethod,
    Polymer,
    SoftwareMessage,
    SolubilityMaterial,
    Solvent,
    SubscriptionPlan,
)
from app.security.auth import hash_password

# Exact 15 sidebar features in MANDATORY sequence from prompt section 14.3
FEATURES_SEED = [
    {
        "slug": "dilutionxpert",
        "name": "DilutionXpert",
        "display_order": 1,
        "route": "/features/dilutionxpert",
        "icon": "Beaker",
        "is_protected": True,
        "category": "Analytical Chemistry",
        "briefing": {
            "what_it_does": "Performs pharmaceutical dilution, stock preparation, UV calibration curve regression, and ICH-aligned analytical method validation (Accuracy, Precision, LOD/LOQ, Robustness) with real PDF, Excel, and PNG exports.",
            "scientific_purpose": "Eliminates manual calculation errors during analytical method development, UV-Vis spectrophotometry calibration, and validation reporting.",
            "input_requirements": "Concentrations, volumes, dilution factors, experimental UV absorbance datasets, replicate recovery/assay measurements, and robustness factor levels.",
            "output_description": "Structured calculation tables, linear regression equation with R², %RSD, %Recovery, LOD/LOQ values, interactive calibration plots, and downloadable PDF/Excel/PNG reports.",
            "research_use_case": "Ideal for QC analysts, formulation scientists, and postgraduate scholars validating UV spectrophotometric or HPLC sample prep methods.",
        },
    },
    {
        "slug": "drugxpert",
        "name": "DrugXpert",
        "display_order": 2,
        "route": "/features/drugxpert",
        "icon": "Atom",
        "is_protected": True,
        "category": "Formulation Science",
        "briefing": {
            "what_it_does": "Evaluates polymer–solvent compatibility using Hansen Solubility Parameters (HSP) and the exact Ra distance formula with searchable polymer and solvent databases.",
            "scientific_purpose": "Predicts miscibility and solubility suitability for polymeric drug delivery systems, solid dispersions, films, and nanoparticles.",
            "input_requirements": "Selection of polymer and solvent (or custom δD, δP, δH values in MPa^0.5).",
            "output_description": "Calculated Ra distance, component differences (ΔδD, ΔδP, ΔδH), RED ratio when Ro is published, ranked compatibility table, and scientific interpretation.",
            "research_use_case": "Selecting green or optimal solvents for electrospinning, film coating, microsphere preparation, and amorphous solid dispersions.",
        },
    },
    {
        "slug": "review-writing-xpert",
        "name": "ReviewWritingXpert",
        "display_order": 3,
        "route": "/features/review-writing-xpert",
        "icon": "BookOpen",
        "is_protected": True,
        "category": "Academic Writing",
        "briefing": {
            "what_it_does": "Structured scientific review article workspace covering topic scoping, objectives, outline planning, literature summaries, section editing, and export.",
            "scientific_purpose": "Organizes comprehensive narrative or systematic reviews while preventing fabricated citations.",
            "input_requirements": "Review topic, research objectives, real literature notes, and section drafts.",
            "output_description": "Organized multi-section review manuscript draft, editable outline, and downloadable PDF/Text export.",
            "research_use_case": "Preparing pharmaceutical or biomedical review manuscripts for peer-reviewed journals.",
        },
    },
    {
        "slug": "research-writing-xpert",
        "name": "ResearchWritingXpert",
        "display_order": 4,
        "route": "/features/research-writing-xpert",
        "icon": "FileText",
        "is_protected": True,
        "category": "Academic Writing",
        "briefing": {
            "what_it_does": "End-to-end IMRaD scientific research paper workspace (Abstract, Introduction, Literature Review, Methodology, Results, Discussion, Conclusion, References).",
            "scientific_purpose": "Enforces rigorous scientific structure grounded strictly in user-supplied experimental data.",
            "input_requirements": "Research topic, objectives, research questions, experimental methods, and real results.",
            "output_description": "Versioned, editable manuscript saved to the database with structured PDF/Markdown export.",
            "research_use_case": "Drafting original experimental research articles for journal submission.",
        },
    },
    {
        "slug": "book-chapter-writing-xpert",
        "name": "Book Chapter Writing Xpert",
        "display_order": 5,
        "route": "/features/book-chapter-writing-xpert",
        "icon": "Library",
        "is_protected": True,
        "category": "Academic Writing",
        "briefing": {
            "what_it_does": "Academic book chapter studio supporting chapter outlines, subsections, structured tables, figure captions, references, and conclusions.",
            "scientific_purpose": "Streamlines authoritative multi-section scientific chapter authoring with consistent hierarchy.",
            "input_requirements": "Chapter title, topic, subsection plan, table entries, and figure caption notes.",
            "output_description": "Saved book chapter manuscript with structured table/figure lists and printable export.",
            "research_use_case": "Contributing chapters to edited pharmaceutical, chemistry, or life-science volumes.",
        },
    },
    {
        "slug": "thesis-writing-xpert",
        "name": "ThesisWritingXpert",
        "display_order": 6,
        "route": "/features/thesis-writing-xpert",
        "icon": "GraduationCap",
        "is_protected": True,
        "category": "Academic Writing",
        "briefing": {
            "what_it_does": "Comprehensive academic thesis workspace managing Title, Abstract, Introduction, Literature Review, Research Gap, Objectives, Methodology, Results, Discussion, Conclusion, References, and Appendices.",
            "scientific_purpose": "Maintains academic coherence and section traceability across long-form dissertations.",
            "input_requirements": "Thesis title, research gap statement, objectives, experimental data, and chapter text.",
            "output_description": "Complete structured thesis workspace persisted in the database with formatted export.",
            "research_use_case": "M.Pharm, M.Sc., and Ph.D. scholars organizing and drafting dissertations.",
        },
    },
    {
        "slug": "diagram-xpert",
        "name": "DiagramXpert",
        "display_order": 7,
        "route": "/features/diagram-xpert",
        "icon": "GitBranch",
        "is_protected": True,
        "category": "Visualization",
        "briefing": {
            "what_it_does": "Interactive scientific flowchart, research workflow, and experimental process diagram builder with editable nodes, connections, live SVG preview, and PNG/SVG export.",
            "scientific_purpose": "Creates clear, publication-ready schematic workflows directly from structured descriptions.",
            "input_requirements": "Structured workflow steps, node types (start/process/decision/output), and edge connections.",
            "output_description": "Crisp vector SVG diagram preview downloadable as high-resolution PNG or SVG.",
            "research_use_case": "Illustrating formulation processes, extraction protocols, and experimental study designs.",
        },
    },
    {
        "slug": "reference-xpert",
        "name": "ReferenceXpert",
        "display_order": 8,
        "route": "/features/reference-xpert",
        "icon": "BookmarkCheck",
        "is_protected": True,
        "category": "Academic Tools",
        "briefing": {
            "what_it_does": "Manages verified references, imports metadata via Crossref DOI lookup when online, organizes collections, and formats citations in APA, Vancouver, Harvard, and IEEE styles.",
            "scientific_purpose": "Produces accurate, standards-compliant bibliographies while clearly flagging unverified references.",
            "input_requirements": "DOI identifier or manual bibliographic metadata (title, authors, year, journal, volume, pages).",
            "output_description": "Formatted in-text citations, ordered bibliography, and database-persisted reference library.",
            "research_use_case": "Building error-free reference lists for papers, theses, and grant proposals.",
        },
    },
    {
        "slug": "ai-plag-xpert",
        "name": "AI & Plag Xpert",
        "display_order": 9,
        "route": "/features/ai-plag-xpert",
        "icon": "ShieldAlert",
        "is_protected": True,
        "category": "Integrity & QA",
        "briefing": {
            "what_it_does": "Performs transparent heuristic writing-pattern analysis and real local n-gram/cosine similarity comparison against user-supplied reference texts or uploaded documents, with PDF report export.",
            "scientific_purpose": "Assists researchers in checking text overlap and stylistic uniformity while clearly distinguishing heuristic metrics from conclusive AI detection or external plagiarism indexes.",
            "input_requirements": "Draft manuscript text (or uploaded TXT/PDF) and optional source comparison texts.",
            "output_description": "Sentence-level overlap highlights, quantitative lexical statistics, honest methodology disclaimers, and PDF report.",
            "research_use_case": "Pre-submission self-check for paraphrasing quality and overlap with reference excerpts.",
        },
    },
    {
        "slug": "paper-reading-xpert",
        "name": "PaperReadingXpert",
        "display_order": 10,
        "route": "/features/paper-reading-xpert",
        "icon": "FileSearch",
        "is_protected": True,
        "category": "Literature Analysis",
        "briefing": {
            "what_it_does": "Uploads and parses real PDF research papers to extract Abstract, Introduction, Methodology, Results, Conclusion, Key Findings, Limitations, Table mentions, and Research Questions with grounded Q&A.",
            "scientific_purpose": "Accelerates accurate critical reading strictly grounded in the uploaded document text.",
            "input_requirements": "PDF research article (validated for file type, size, and readability) and optional questions.",
            "output_description": "Structured section-by-section summary, extracted highlights, and grounded answers citing exact document passages.",
            "research_use_case": "Rapidly evaluating literature during review writing and experimental planning.",
        },
    },
    {
        "slug": "paper-setting-xpert",
        "name": "PaperSettingXpert",
        "display_order": 11,
        "route": "/features/paper-setting-xpert",
        "icon": "ClipboardList",
        "is_protected": True,
        "category": "Academic Assessment",
        "briefing": {
            "what_it_does": "Builds structured examination question papers with MCQs, Short Answer, Long Answer, and Scientific Numerical questions, exact marks distribution validation, editable answer keys, and PDF export.",
            "scientific_purpose": "Supports educators in assembling balanced, verified scientific assessments.",
            "input_requirements": "Subject, course, topic, difficulty level, question types, marks per question, and question content.",
            "output_description": "Formatted question paper PDF, separate answer key PDF, and marks blueprint summary.",
            "research_use_case": "Preparing university pharmacy, chemistry, and life-science internal or semester exams.",
        },
    },
    {
        "slug": "about-developers",
        "name": "About the developers",
        "display_order": 12,
        "route": "/features/about-developers",
        "icon": "Users",
        "is_protected": False,
        "category": "Platform Info",
        "briefing": {
            "what_it_does": "Presents verified developer profiles, software mission, architecture overview, and credits managed through the Admin Control Panel.",
            "scientific_purpose": "Provides transparency regarding platform authorship, scientific accountability, and contact information.",
            "input_requirements": "None (viewable by all users; editable by administrators).",
            "output_description": "Developer profile cards, genuine uploaded photographs, and ScienceXpert.AI platform summary.",
            "research_use_case": "Reviewing platform authorship and academic citation/attribution details.",
        },
    },
    {
        "slug": "help-desk",
        "name": "Help desk",
        "display_order": 13,
        "route": "/help-desk",
        "icon": "LifeBuoy",
        "is_protected": False,
        "category": "Support",
        "briefing": {
            "what_it_does": "Allows users to submit support, technical, scientific, or subscription queries directly into the database with status tracking and admin email notification hooks.",
            "scientific_purpose": "Ensures reliable researcher support and issue traceability.",
            "input_requirements": "Name, email, subject, category, and detailed query message.",
            "output_description": "Ticket reference confirmation, live status updates, and administrator responses.",
            "research_use_case": "Reporting technical issues, requesting solvent/polymer additions, or asking payment questions.",
        },
    },
    {
        "slug": "reviews-comments",
        "name": "Reviews & comments",
        "display_order": 14,
        "route": "/reviews",
        "icon": "MessageSquareHeart",
        "is_protected": False,
        "category": "Community",
        "briefing": {
            "what_it_does": "Collects user reviews, ratings, comments, and scientific feature feedback persisted in the database and surfaced to administrators.",
            "scientific_purpose": "Drives continuous scientific and usability improvement based on researcher feedback.",
            "input_requirements": "Name, email, feedback type, rating, and comment text.",
            "output_description": "Published community feedback list and admin notification record.",
            "research_use_case": "Sharing experience with analytical modules or suggesting new scientific workflows.",
        },
    },
    {
        "slug": "shree-ai-assistant",
        "name": "Shree AI Assistant",
        "display_order": 15,
        "route": "/features/shree-ai-assistant",
        "icon": "Sparkles",
        "is_protected": True,
        "category": "AI Research Assistant",
        "briefing": {
            "what_it_does": "Centralized context-aware AI research assistant with text chat, voice conversation (Web Speech API), 'Hey Shree' wake-word listening when active, and validated software control tools across all modules.",
            "scientific_purpose": "Explains calculations, HSP compatibility, graphs, and research workflows while executing authorized navigation and scientific helper tools.",
            "input_requirements": "Text or voice scientific queries and optional active feature context.",
            "output_description": "Structured scientific explanations, spoken responses, conversation history, and safe tool actions.",
            "research_use_case": "Interactive laboratory companion during formulation, UV validation, and manuscript preparation.",
        },
    },
]

# Literature HSP values sourced from Hansen, C.M. (2007), "Hansen Solubility Parameters: A User's Handbook", 2nd Ed., CRC Press.
# Values are in MPa^0.5 (cal/cm^3)^0.5 * 2.0455. Marked clearly with reference citations.
POLYMERS_SEED = [
    ("PLGA (50:50)", "POL-PLGA5050", 17.6, 8.9, 10.7, 9.6, "Biodegradable Polyester", "Hansen (2007) / Drug Delivery Literature (representative 50:50 PLGA)"),
    ("PLA (Polylactic Acid)", "POL-PLA", 18.6, 9.9, 6.0, 10.7, "Biodegradable Polyester", "Hansen (2007), Hansen Solubility Parameters: A User's Handbook, 2nd Ed."),
    ("PCL (Polycaprolactone)", "POL-PCL", 17.7, 6.2, 7.8, 7.0, "Biodegradable Polyester", "Hansen (2007) / Polymer Handbook literature values"),
    ("PVP (Polyvinylpyrrolidone)", "POL-PVP", 18.1, 10.0, 11.5, 11.0, "Hydrophilic Excipient", "Hansen (2007), Hansen Solubility Parameters: A User's Handbook, 2nd Ed."),
    ("HPMC (Hydroxypropyl Methylcellulose)", "POL-HPMC", 18.0, 15.0, 13.5, 11.5, "Cellulosic Polymer", "Hansen (2007) / Pharmaceutical Excipient HSP Literature"),
    ("Ethyl Cellulose", "POL-EC", 18.0, 7.0, 8.5, 9.5, "Cellulosic Polymer", "Hansen (2007) / Coating Polymer HSP Reference"),
    ("PMMA (Poly(methyl methacrylate))", "POL-PMMA", 18.6, 10.5, 5.1, 8.6, "Acrylic Polymer", "Hansen (2007), Table A.2 Polymer HSP Data"),
    ("Polystyrene (PS)", "POL-PS", 21.3, 5.8, 4.3, 12.7, "Thermoplastic", "Hansen (2007), Table A.2 Polymer HSP Data"),
    ("PEG (Polyethylene Glycol)", "POL-PEG", 17.0, 10.0, 13.0, 9.0, "Hydrophilic Polymer", "Hansen (2007) / Formulation Reference"),
    ("PVA (Polyvinyl Alcohol)", "POL-PVA", 17.0, 9.0, 18.0, 10.0, "Hydrophilic Polymer", "Hansen (2007) / Polymer Solubility Literature"),
    ("Cellulose Acetate", "POL-CA", 18.6, 12.7, 11.0, 7.6, "Cellulosic Polymer", "Hansen (2007), Table A.2 Polymer HSP Data"),
    ("Chitosan", "POL-CHIT", 19.0, 14.0, 17.0, 9.5, "Biopolymer", "Hansen (2007) / Biopolymer HSP Literature"),
    # Additional polymers supplied in DrugXpert index.html reference template (editable in Admin)
    ("PVP K30", "POL-PVPK30", 17.80, 12.20, 10.80, None, "Hydrophilic Excipient", "DrugXpert index.html Reference Dataset (verify experimentally)"),
    ("Soluplus", "POL-SOLUPLUS", 18.40, 10.80, 12.50, None, "Amphiphilic Graft Copolymer", "DrugXpert index.html Reference Dataset (verify experimentally)"),
    ("PEG 6000", "POL-PEG6000", 17.10, 9.20, 12.00, None, "Hydrophilic Polymer", "DrugXpert index.html Reference Dataset (verify experimentally)"),
    ("Poloxamer 188", "POL-P188", 16.90, 7.80, 10.90, None, "Surfactant Block Copolymer", "DrugXpert index.html Reference Dataset (verify experimentally)"),
    ("Poloxamer 407", "POL-P407", 17.20, 7.60, 10.70, None, "Surfactant Block Copolymer", "DrugXpert index.html Reference Dataset (verify experimentally)"),
    ("HPMC E15LV", "POL-HPMCE15", 17.00, 8.50, 11.80, None, "Cellulosic Polymer", "DrugXpert index.html Reference Dataset (verify experimentally)"),
]

DRUGS_HSP_SEED = [
    ("Deflazacort", "DRG-DEFLAZACORT", 18.20, 7.10, 9.60, "DrugXpert index.html Reference Dataset (verify experimentally)"),
    ("Artemether", "DRG-ARTEMETHER", 18.10, 5.20, 8.10, "DrugXpert index.html Reference Dataset (verify experimentally)"),
    ("Curcumin", "DRG-CURCUMIN", 19.30, 8.40, 10.20, "DrugXpert index.html Reference Dataset (verify experimentally)"),
    ("Resveratrol", "DRG-RESVERATROL", 20.10, 10.20, 12.80, "DrugXpert index.html Reference Dataset (verify experimentally)"),
]

SOLUBILITY_MATERIALS_SEED = [
    ("Demo Drug A", 2.50, 300.0, 0.40, 3.0, "Starter template from DrugXpert Combined Solubility HTML (editable in Admin)"),
    ("Demo Material B", 1.20, 600.0, 0.10, 8.0, "Starter template from DrugXpert Combined Solubility HTML (editable in Admin)"),
    ("Demo Material C", 1.80, 450.0, 0.25, 5.0, "Starter template from DrugXpert Combined Solubility HTML (editable in Admin)"),
]

# Hansen (2007) Appendix A.1 Solvent HSP values (MPa^0.5)
SOLVENTS_SEED = [
    ("Water", "7732-18-5", 15.5, 16.0, 42.3, 18.0, 100.0, "Polar Protic", "Hansen (2007), Appendix A.1"),
    ("Ethanol", "64-17-5", 15.8, 8.8, 19.4, 58.5, 78.4, "Alcohol", "Hansen (2007), Appendix A.1"),
    ("Methanol", "67-56-1", 15.1, 12.3, 22.3, 40.7, 64.7, "Alcohol", "Hansen (2007), Appendix A.1"),
    ("Isopropanol (IPA)", "67-63-0", 15.8, 6.1, 16.4, 76.8, 82.6, "Alcohol", "Hansen (2007), Appendix A.1"),
    ("Acetone", "67-64-1", 15.5, 10.4, 7.0, 74.0, 56.0, "Ketone", "Hansen (2007), Appendix A.1"),
    ("Dichloromethane (DCM)", "75-09-2", 18.2, 6.3, 6.1, 63.9, 39.6, "Halogenated", "Hansen (2007), Appendix A.1"),
    ("Chloroform", "67-66-3", 17.8, 3.1, 5.7, 80.7, 61.2, "Halogenated", "Hansen (2007), Appendix A.1"),
    ("DMSO (Dimethyl Sulfoxide)", "67-68-5", 18.4, 16.4, 10.2, 71.3, 189.0, "Polar Aprotic", "Hansen (2007), Appendix A.1"),
    ("DMF (N,N-Dimethylformamide)", "68-12-2", 17.4, 13.7, 11.3, 77.0, 153.0, "Polar Aprotic", "Hansen (2007), Appendix A.1"),
    ("Ethyl Acetate", "141-78-6", 15.8, 5.3, 7.2, 98.5, 77.1, "Ester", "Hansen (2007), Appendix A.1"),
    ("Tetrahydrofuran (THF)", "109-99-9", 16.8, 5.7, 8.0, 81.7, 66.0, "Ether", "Hansen (2007), Appendix A.1"),
    ("Acetonitrile", "75-05-8", 15.3, 18.0, 6.1, 52.6, 81.6, "Nitrile", "Hansen (2007), Appendix A.1"),
    ("Hexane", "110-54-3", 14.9, 0.0, 0.0, 131.6, 68.7, "Alkane", "Hansen (2007), Appendix A.1"),
    ("Toluene", "108-88-3", 18.0, 1.4, 2.0, 106.8, 110.6, "Aromatic", "Hansen (2007), Appendix A.1"),
    ("Acetic Acid", "64-19-7", 14.5, 8.0, 13.5, 57.1, 118.1, "Carboxylic Acid", "Hansen (2007), Appendix A.1"),
    ("Propylene Glycol", "57-55-6", 16.8, 9.4, 23.3, 73.6, 188.2, "Polyol", "Hansen (2007), Appendix A.1"),
    ("Glycerol", "56-81-5", 17.4, 12.1, 29.3, 73.3, 290.0, "Polyol", "Hansen (2007), Appendix A.1"),
    ("1,4-Dioxane", "123-91-1", 19.0, 1.8, 7.4, 85.7, 101.1, "Ether", "Hansen (2007), Appendix A.1"),
    ("NMP (N-Methyl-2-pyrrolidone)", "872-50-4", 18.0, 12.3, 7.2, 96.5, 202.0, "Polar Aprotic", "Hansen (2007), Appendix A.1"),
    ("Methyl Ethyl Ketone (MEK)", "78-93-3", 16.0, 9.0, 5.1, 90.1, 79.6, "Ketone", "Hansen (2007), Appendix A.1"),
]

PLANS_SEED = [
    ("24h", "24-Hour Subscription", 24, 49.0, "Full access to all Science Xpert.AI scientific modules for 24 hours.", 1),
    ("weekly", "Weekly Subscription", 24 * 7, 199.0, "Full access for 7 days including DilutionXpert, DrugXpert, Writing tools & Shree AI.", 2),
    ("monthly", "Monthly Subscription", 24 * 30, 499.0, "Full monthly research workspace access with priority support.", 3),
    ("yearly", "Yearly Subscription", 24 * 365, 3999.0, "Best value annual institutional/individual license for all 15 modules.", 4),
]


def init_db_and_seed(db: Session) -> None:
    Base.metadata.create_all(bind=engine)

    # Safe idempotent column additions for existing databases
    try:
        cols = {c["name"] for c in inspect(engine).get_columns("admin_accounts")}
        if "admin_role" not in cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE admin_accounts ADD COLUMN admin_role VARCHAR(40) NOT NULL DEFAULT 'super_admin'"))
            logger.info("Migrated admin_accounts: added admin_role column (default='super_admin').")
    except Exception as exc:
        logger.warning("Could not inspect/migrate admin_role column: %s", type(exc).__name__)

    try:
        f_cols = {c["name"] for c in inspect(engine).get_columns("features")}
        if "daily_limit" not in f_cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE features ADD COLUMN daily_limit INTEGER NULL"))
            logger.info("Migrated features: added daily_limit column (default=NULL/unlimited).")
    except Exception as exc:
        logger.warning("Could not inspect/migrate features.daily_limit column: %s", type(exc).__name__)

    # Seed exact 15 features + briefings
    for fdata in FEATURES_SEED:
        feat = db.query(Feature).filter(Feature.slug == fdata["slug"]).first()
        if not feat:
            feat = Feature(
                slug=fdata["slug"],
                name=fdata["name"],
                display_order=fdata["display_order"],
                route=fdata["route"],
                icon=fdata["icon"],
                is_enabled=True,
                is_core=True,
                is_protected=fdata["is_protected"],
                category=fdata["category"],
            )
            db.add(feat)
            db.flush()
        if not feat.briefing:
            b = fdata["briefing"]
            db.add(FeatureBriefing(feature_id=feat.id, **b))

    # App configuration defaults
    defaults = [
        (
            "subscription_settings",
            {"enabled": False, "currency": "INR", "message": "Upgrade to unlock full scientific research capabilities."},
            "Master ON/OFF switch for subscription enforcement across protected modules.",
        ),
        (
            "theme_settings",
            {"theme_name": "Navy Blue 3D", "primary_hex": "#2563eb", "accent_hex": "#3b82f6", "bg_hex": "#070d19"},
            "Global UI theme settings managed by admin.",
        ),
        (
            "seo_settings",
            {
                "site_title": "Science Xpert.AI — Pharmaceutical & Scientific Research Workbench",
                "title_template": "%s | Science Xpert.AI",
                "meta_description": "Precision analytical chemistry, DilutionXpert ICH Q2(R2) method validation, DrugXpert Hansen Solubility Parameters (Ra), academic writing workspaces, and Shree AI Assistant.",
                "meta_keywords": "Science Xpert.AI, pharmaceutical research software, DilutionXpert, DrugXpert, Hansen solubility parameters, Ra calculator, UV calibration curve, ICH Q2 R2 validation, academic writing, reference manager",
                "author": "Anmol Rajan",
                "canonical_base_url": "http://localhost:3000",
                "robots_index": True,
                "robots_follow": True,
                "og_title": "Science Xpert.AI — Scientific Research & Formulation Platform",
                "og_description": "Unified pharmaceutical research workstation with validated DilutionXpert calculations, DrugXpert HSP screening, academic writing studios, and Shree AI.",
                "og_image_url": "",
                "twitter_card": "summary_large_image",
                "google_site_verification": "",
                "bing_site_verification": "",
                "organization_name": "Science Xpert.AI",
                "application_category": "ScientificApplication",
                "sitemap_enabled": True,
                "custom_head_note": "",
            },
            "Global SEO metadata, Open Graph, robots directives, and structured data settings.",
        ),
        (
            "ai_settings",
            {
                "provider": "none",
                "model": "",
                "base_url": "",
                "api_key_enc": "",
                "temperature": 0.3,
                "max_tokens": 1024,
            },
            "Admin-managed LLM provider configuration and Fernet-encrypted API key for Shree AI.",
        ),
        (
            "voice_settings",
            {
                "voice_enabled": True,
                "welcome_voice_enabled": True,
                "wake_word_enabled": True,
                "spoken_replies_enabled": True,
                "welcome_template": "Welcome {name} to the Science Xpert.AI.",
                "speech_rate": 0.98,
                "speech_pitch": 1.05,
                "preferred_gender": "female",
            },
            "Admin ON/OFF master controls for browser voice assistant features.",
        ),
    ]
    for key, val, desc in defaults:
        if not db.query(AppConfig).filter(AppConfig.key == key).first():
            db.add(AppConfig(key=key, value_json=val, description=desc))

    # Subscription plans
    for code, name, hours, amt, desc, order in PLANS_SEED:
        if not db.query(SubscriptionPlan).filter(SubscriptionPlan.code == code).first():
            db.add(
                SubscriptionPlan(
                    code=code,
                    name=name,
                    duration_hours=hours,
                    amount_inr=amt,
                    description=desc,
                    is_active=True,
                    display_order=order,
                )
            )

    # Default active payment method (UPI details specified in prompt section 11)
    if db.query(PaymentMethod).count() == 0:
        db.add(
            PaymentMethod(
                method_type="upi",
                label="Primary UPI Payment",
                upi_id=settings.DEFAULT_UPI_ID,
                account_holder=settings.DEFAULT_UPI_HOLDER,
                notes="Send payment via any UPI app and submit your 12-digit UTR/transaction reference for admin verification.",
                is_active=True,
            )
        )

    # Developer profiles from about_developers.html (fully editable by Admin)
    if db.query(DeveloperProfile).count() == 0:
        db.add(
            DeveloperProfile(
                name="Prof. (Dr.) Ashish Baldi",
                software_developed="ScienceXpert.AI",
                role_title="Project Guide — Academic Mentor",
                organization="Maharaja Ranjit Singh Punjab Technical University, Bathinda.",
                email=None,
                bio=(
                    "An academician and researcher whose mentorship supports scientific curiosity, "
                    "pharmaceutical learning and research innovation. His guidance encourages students "
                    "to approach research with critical thinking, discipline and a commitment to academic excellence."
                ),
                photo_filename="dev_guide_baldi.jpg",
                display_order=1,
            )
        )
        db.add(
            DeveloperProfile(
                name="Anmol Rajan",
                software_developed="ScienceXpert.AI",
                role_title="Software Developer — M.Pharm (Pharmaceutics)",
                organization="ScienceXpert.AI",
                email="anmolthakur85011@gmail.com",
                bio=(
                    "Developer of ScienceXpert.AI. Developed ScienceXpert.AI as a research-oriented tool "
                    "to bring stock preparation, dilution calculations, UV calibration and analytical "
                    "method-validation workflows together in one accessible platform for pharmaceutical "
                    "students and researchers."
                ),
                photo_filename="dev_anmol_rajan.jpg",
                display_order=2,
            )
        )

    # Welcome announcement
    if db.query(SoftwareMessage).count() == 0:
        db.add(
            SoftwareMessage(
                title="Welcome to Science Xpert.AI",
                content="Explore DilutionXpert, DrugXpert, academic writing studios, PaperReadingXpert, ReferenceXpert, and Shree AI Assistant. All calculations execute live on the scientific backend.",
                message_type="info",
                is_active=True,
            )
        )

    # Seed Polymers
    for name, ident, dd, dp, dh, ro, cat, ref in POLYMERS_SEED:
        if not db.query(Polymer).filter(Polymer.identifier == ident).first():
            db.add(
                Polymer(
                    name=name,
                    identifier=ident,
                    delta_d=dd,
                    delta_p=dp,
                    delta_h=dh,
                    ro=ro,
                    category=cat,
                    reference_source=ref,
                    is_verified_literature=not ref.startswith("DrugXpert index.html"),
                )
            )

    # Seed Drugs (HSP Compatibility)
    for name, ident, dd, dp, dh, ref in DRUGS_HSP_SEED:
        if not db.query(DrugHsp).filter(DrugHsp.identifier == ident).first():
            db.add(
                DrugHsp(
                    name=name,
                    identifier=ident,
                    delta_d=dd,
                    delta_p=dp,
                    delta_h=dh,
                    reference_source=ref,
                    is_verified_literature=False,
                )
            )

    # Seed Combined Solubility Starter Materials
    for name, log_p, mw, ap, rb, notes in SOLUBILITY_MATERIALS_SEED:
        if not db.query(SolubilityMaterial).filter(SolubilityMaterial.name == name).first():
            db.add(
                SolubilityMaterial(
                    name=name,
                    log_p=log_p,
                    mw=mw,
                    aromatic_proportion=ap,
                    rotatable_bonds=rb,
                    notes=notes,
                )
            )

    # Seed Solvents
    for name, ident, dd, dp, dh, mv, bp, cls, ref in SOLVENTS_SEED:
        if not db.query(Solvent).filter(Solvent.identifier == ident).first():
            db.add(
                Solvent(
                    name=name,
                    identifier=ident,
                    delta_d=dd,
                    delta_p=dp,
                    delta_h=dh,
                    molar_volume=mv,
                    boiling_point_c=bp,
                    chemical_class=cls,
                    reference_source=ref,
                    is_verified_literature=True,
                )
            )

    # Optional env-configured initial admin (NO hardcoded password in code!)
    if settings.INITIAL_ADMIN_EMAIL and settings.INITIAL_ADMIN_PASSWORD:
        existing_admin = (
            db.query(AdminAccount)
            .filter(AdminAccount.email == settings.INITIAL_ADMIN_EMAIL.lower())
            .first()
        )
        if not existing_admin:
            db.add(
                AdminAccount(
                    full_name=settings.INITIAL_ADMIN_NAME or "System Administrator",
                    email=settings.INITIAL_ADMIN_EMAIL.lower(),
                    password_hash=hash_password(settings.INITIAL_ADMIN_PASSWORD),
                    admin_role="super_admin",
                    is_active=True,
                )
            )
            logger.info("Initialized admin account from environment variables.")

    db.commit()
