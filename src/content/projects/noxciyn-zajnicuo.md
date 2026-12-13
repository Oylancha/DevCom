---
title: "NoxčiynŽajničuö"
tagline: "Crowdsourced Chechen literary translation platform with bilingual reading, glossaries, and consensus voting."
category: "web-ai"
ownership: "member"
ownershipNote: "100% independently owned and engineered by Islam Elmurzaev."
status: "in-development"
year: 2026
featured: false
coverImage: "../../assets/projects/noxciyn-cover.png"
coverAlt: "NoxčiynŽajničuö public library interface showcasing Chechen literary translation platform"
gallery:
  - type: "image"
    src: "../../assets/projects/noxciyn-structure.png"
    alt: "Book chapter structure and consensus progress dialog inside NoxčiynŽajničuö"
    caption: "Chapter breakdown, consensus progress, and direct download/reader actions."
  - type: "image"
    src: "../../assets/projects/noxciyn-workspace.png"
    alt: "Paragraph-by-paragraph bilingual translation workspace with Wilson confidence scoring"
    caption: "Collaborative translation workspace with proposal history and confidence scores."
  - type: "image"
    src: "../../assets/projects/noxciyn-glossary.png"
    alt: "Terminology glossary and termbase dialog for standardizing literary names and concepts"
    caption: "Shared terminology glossary keeping characters, places, and cultural concepts consistent."
  - type: "image"
    src: "../../assets/projects/noxciyn-admin.png"
    alt: "Platform administration and consensus telemetry dashboard"
    caption: "Role delegation, member reputation tiers, and consensus engine audit trail."
techStack:
  - "FastAPI"
  - "PostgreSQL"
  - "SQLAlchemy (Async)"
  - "Redis & Celery"
  - "Docker Compose"
  - "Vanilla JavaScript"
members:
  - member: "islam-elmurzaev"
    role: "Creator & Full-Stack Engineer"
links:
  live: "https://nb-phi-seven.vercel.app/"
---

**NoxčiynŽajničuö** was built to address the shortage of books translated into Chechen. Machine translation alone yields only rough drafts for literary prose—missing idioms, tone, and cultural context—while translating an entire book solo takes months. The platform lets a community start from an automated draft and refine it paragraph by paragraph into polished literary Chechen.

### How It Works

- **Automated Book Ingestion:** Upload a book or prepare it with the included CLI tool; the platform detects chapters, splits aligned paragraphs, and seeds initial drafts.
- **Bilingual Reader & Workspace:** Readers inspect source and target text side by side, while contributors propose edits, manage a shared terminology glossary, and draw from translation memory.
- **Reputation-Weighted Consensus:** Suggestions pass through reputation-weighted voting; once quorum and confidence thresholds are met, the winning translation locks in as canonical.
- **Multi-Format Exports:** Finished books export cleanly to EPUB, PDF, FB2, HTML, and localization formats including TMX and JSON.

### Under the Hood

Built with **FastAPI** and async **SQLAlchemy** on **PostgreSQL**, backed by **Redis** and **Celery** for consensus sweeps and book exports. Authentication uses HttpOnly JWT cookies with rotating refresh tokens, sensitive user data uses AES-256-GCM encryption with blind indexing, and the Docker Compose stack pairs with a lightweight frontend localized in English, Russian, and Chechen.
