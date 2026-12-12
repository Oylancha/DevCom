# DevCom

Static website for an independent software & game collective built with **Astro 5**, **Tailwind CSS v4**, and **TypeScript**, designed for zero-backend deployment on **GitHub Pages**.

## Local Development

```bash
npm install
npm run dev       # http://localhost:4321
npm test          # Run pure helper unit tests
npm run check     # Validate TypeScript & Zod content schemas
npm run build     # Build static output into ./dist
npm run preview   # Preview built ./dist locally
```

To test a GitHub Pages subpath build locally (e.g. `https://oylancha.github.io/DevCom/`):

```bash
SITE_URL="https://oylancha.github.io" BASE_PATH="/DevCom" npm run build
npm run preview
```

## Updating Content (No Layout Edits Needed)

1. **Brand & Links:** Edit `src/config/site.ts`.
2. **Add a Member:** Create `src/content/members/<member-slug>.yaml` with `name`, `role`, `focusAreas`, `bio`, `joinedYear`, `order`, and `links`.
3. **Add a Project:** Create `src/content/projects/<project-slug>.md` with `title`, `tagline`, `category` (`games` | `apps` | `web-ai`), `ownership` (`collective` | `member` | `startup`), `status`, `year`, `coverImage`, `techStack`, `members` (referencing member IDs), optional `externalCollaborators`, and `links`.
4. **Publish a Devlog / Update:** Create `src/content/updates/<date-slug>.md` with `title`, `description`, `publishedAt`, `type` (`devlog` | `launch` | `technical` | `milestone`), `authors`, optional `relatedProject`, and optional `coverImage`.

Run `npm run check` before pushing to catch any missing fields or broken member/project references at build time.

## GitHub Pages Deployment

1. Push to `main` — [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) runs `npm test`, `npm run check`, and `npm run build`, then deploys `./dist`.
2. In your GitHub repository, open **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions** (one-time setup).
3. If using a custom domain, set repository variables `SITE_URL` and `BASE_PATH` (`/`) under **Settings → Secrets and variables → Actions → Variables**.
