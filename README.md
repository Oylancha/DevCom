# Offscript — Independent Developer & Game Collective

[![Deploy to GitHub Pages](https://github.com/Oylancha/DevCom/actions/workflows/deploy.yml/badge.svg)](https://github.com/Oylancha/DevCom/actions/workflows/deploy.yml)
![Astro 5](https://img.shields.io/badge/Astro-5-121212?logo=astro&logoColor=white)
![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-2142B8?logo=tailwindcss&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-green)

**Offscript** is the portfolio, roster, and devlog hub for an independent collective of software engineers, mobile builders, and game makers building apps, games, and web platforms—built with **Astro 5**, **Tailwind CSS v4**, and **TypeScript** for zero-backend deployment on **GitHub Pages**.

**Live site:** [oylancha.github.io/DevCom/](https://oylancha.github.io/DevCom/) · **Admin CMS:** [oylancha.github.io/DevCom/admin/](https://oylancha.github.io/DevCom/admin/) · **RSS:** [rss.xml](https://oylancha.github.io/DevCom/rss.xml)

---

## Features

- **Editorial Paper & Cobalt Grid Design:** Warm archival paper canvas (`#f6f5f1`) with dark mode toggle, major/minor drafting grid lines, royal cobalt italic serif accents, tilted hero showcase stickers, and color-themed project bento cards.
- **Trilingual UI (`EN · RU · TR`):** Client-side language switching across navigation, home copy, member bios, stories, education, and project taglines persisted in `localStorage`.
- **Transparent Ownership & Dedicated Member Pages:** Every project explicitly credits creators and ownership (`member`, `collective`, `startup`), while member cards link to dedicated profile pages with bios, stories, hobbies, stacks, and optional profile avatars.
- **Built-in GitHub Admin Panel (`/admin/`):** Manage members (including profile pictures), projects, devlogs, main-page featured projects, and homepage copy directly in the browser using a GitHub Fine-grained PAT (`Contents: Read and write`) with atomic commits via the Git Data API—or explore in Local Preview mode.
- **Automatic Image Compression:** Browser uploads compress automatically to WebP before commit, and `npm run compress-images` runs via `prebuild` using `sharp` to keep repo assets compact.

---

## Quick Start

```bash
npm install
npm run dev              # Start local dev server (http://localhost:4321)
npm run compress-images  # Optimize images in src/assets/ and public/
npm test                 # Run unit & serialization tests
npm run check            # Validate TypeScript & Astro Zod content schemas
npm run build            # Compresses assets & builds ./dist
npm run preview          # Preview production ./dist locally
```

To test a GitHub Pages subpath build locally:

```bash
SITE_URL="https://oylancha.github.io" BASE_PATH="/DevCom" npm run build
npm run preview
```

---

## Project Structure

```text
src/
├── assets/
│   ├── collective/       # Collective discipline artwork
│   ├── members/          # Optional compressed member profile avatars
│   └── projects/         # Project cover images & gallery screenshots
├── components/           # Header, Footer, ProjectCard, MediaGallery, ShareBar
├── config/
│   ├── site.json         # Editable site metadata, homepage copy & featured slugs
│   └── site.ts           # Typed re-export of site configuration
├── content/
│   ├── members/*.yaml    # Member profiles (YAML)
│   ├── projects/*.md     # Project showcases (Markdown + frontmatter)
│   └── updates/*.md      # Devlogs & milestone updates (Markdown)
├── i18n/translations.ts  # EN / RU / TR UI dictionaries
├── layouts/BaseLayout.astro
├── pages/                # Home, Projects, Members, Updates, Contact, Admin, RSS
├── scripts/adminApp.ts   # GitHub CMS client + WebP upload compressor
└── styles/global.css     # Paper drafting system + Admin Liquid Glass tokens
```

---

## Content Management

### Option 1: Browser Admin Panel (`/admin/`)

1. Generate a GitHub **Fine-grained Personal Access Token** scoped to `Oylancha/DevCom` with **Repository permissions → Contents: Read and write**.
2. Open `/admin/`, enter your token, edit **Members**, **Projects**, **News & Updates**, or **Main Page & Site** (including selecting and reordering which projects appear in the homepage hero and bento grid).
3. Click **Push to Git**—all content and compressed images commit atomically and trigger an automatic GitHub Pages rebuild.

### Option 2: Local Files

- **Add a Member:** Create `src/content/members/<slug>.yaml` (`name`, `role`, `focusAreas`, `bio`, `joinedYear`, optional `avatar`, `links`).
- **Add a Project:** Create `src/content/projects/<slug>.md` (`title`, `tagline`, `category`, `ownership`, `status`, `year`, `coverImage`, `techStack`, `members`).
- **Publish an Update:** Create `src/content/updates/<slug>.md` (`title`, `description`, `publishedAt`, `type`, `authors`).

---

## Deployment (GitHub Pages)

- Pushing to `main` runs [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) (`npm test`, `npm run check`, `npm run build`) and deploys `./dist`.
- In **Settings → Pages → Build and deployment**, keep **Source** set to **GitHub Actions**.
- If connecting a purchased custom domain, configure `SITE_URL` (`https://yourdomain.com`) and `BASE_PATH` (`/`) under **Settings → Secrets and variables → Actions → Variables**, and add `public/CNAME`.
