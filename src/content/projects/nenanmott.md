---
title: "NenanMott"
tagline: "Offline-first Chechen language learning app with custom SRS, Cyrillic/Latin mapping, and neural TTS."
category: "apps"
ownership: "member"
ownershipNote: "100% independently owned and engineered by Islam Elmurzaev."
status: "active"
year: 2026
featured: true
featuredOrder: 1
coverImage: "../../assets/projects/nenanmott-cover.jpg"
coverAlt: "NenanMott Chechen language learning emblem and wordmark"
techStack:
  - "Flutter / Dart"
  - "Telegram Mini App"
  - "SQLite (sqflite)"
  - "Firebase"
  - "Python"
  - "Hugging Face TTS"
members:
  - member: "islam-elmurzaev"
    role: "Creator, Architecture & Engineering"
links:
  telegram: "https://t.me/NenanMottAppBot/app"
  live: "https://nenan-mott.vercel.app/"
  github: "https://github.com/Oylancha/NenanMott_architecture"
---

**NenanMott** is an independent capstone project built to fill the gap in digital educational tools for the Chechen language, delivering an offline-first experience across Telegram Mini App, web, and mobile.

### System Architecture & Data Flow

- **Offline-First Local Processing:** The Flutter client stores progress in a local SQLite database (`sqflite`) and updates review intervals instantaneously through a `SpacedRepetitionService`.
- **Neural TTS Bridge:** Connects asynchronously to a custom Hugging Face endpoint (`mms-tts-che`) built on Massively Multilingual Speech (MMS), caching returned MP3 byte streams locally to eliminate repeat network calls.
- **Encrypted Cloud Sync:** Encrypted SQLite backups sync to Firebase Storage tied to the user's Google Auth UID.

### Engineering Challenges & Research Focus

- **Custom Spaced Repetition System (SRS):** Interval scheduling moves vocabulary through progressive mastery states (`newWord` → `learning` → `reviewing` → `learned`).
- **Real-Time Orthography Mapping:** An `AlphabetProvider` maps dictionary entries seamlessly between Cyrillic (`Нохчийн`) and Latin (`Noxçiyn`) scripts.
- **Next Steps:** Migrating the TTS microservice to an on-device lightweight model for 100% offline speech synthesis and building a custom Chechen NLP lemmatizer for Caucasian language pipelines.
