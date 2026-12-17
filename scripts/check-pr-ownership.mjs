import fs from 'node:fs/promises';
import path from 'node:path';
import { parseMarkdownDocument, parseSimpleYaml } from '../src/lib/adminSerialization.ts';
import {
  collectProjectAssets,
  collectUpdateAssets,
  evaluatePrChanges,
} from '../src/lib/ownership.ts';

function decodeBase64Utf8(b64) {
  return Buffer.from(b64.replace(/\n/g, ''), 'base64').toString('utf8');
}

async function ghGet(url, token) {
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
  if (!res.ok) {
    throw new Error(`GitHub API ${res.status} for ${url}: ${await res.text()}`);
  }
  return res.json();
}

async function fetchPrFiles(owner, repo, prNumber, token) {
  const all = [];
  for (let page = 1; page <= 10; page += 1) {
    const chunk = await ghGet(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${prNumber}/files?per_page=100&page=${page}`,
      token
    );
    all.push(...chunk);
    if (chunk.length < 100) break;
  }
  return all;
}

async function fetchHeadFileText(owner, repo, filePath, headSha, token) {
  const encodedPath = filePath.split('/').map(encodeURIComponent).join('/');
  const res = await ghGet(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(headSha)}`,
    token
  );
  if (res.content) return decodeBase64Utf8(res.content);
  if (res.download_url) {
    const raw = await fetch(res.download_url);
    if (!raw.ok) throw new Error(`Failed to fetch ${filePath}: ${raw.status}`);
    return raw.text();
  }
  throw new Error(`Missing content for ${filePath}`);
}

async function loadBaseContent(cwd) {
  const membersDir = path.join(cwd, 'src/content/members');
  const projectsDir = path.join(cwd, 'src/content/projects');
  const updatesDir = path.join(cwd, 'src/content/updates');

  const [memberFiles, projectFiles, updateFiles] = await Promise.all([
    fs.readdir(membersDir).catch(() => []),
    fs.readdir(projectsDir).catch(() => []),
    fs.readdir(updatesDir).catch(() => []),
  ]);

  const baseMembers = await Promise.all(
    memberFiles
      .filter((f) => /\.ya?ml$/.test(f))
      .map(async (f) => {
        const slug = f.replace(/\.ya?ml$/, '');
        const parsed = parseSimpleYaml(await fs.readFile(path.join(membersDir, f), 'utf8'));
        const links = parsed.links && typeof parsed.links === 'object' ? parsed.links : {};
        return {
          slug,
          githubUrl: typeof links.github === 'string' ? links.github : undefined,
          avatar: typeof parsed.avatar === 'string' ? parsed.avatar : undefined,
        };
      })
  );

  const baseProjects = await Promise.all(
    projectFiles
      .filter((f) => f.endsWith('.md'))
      .map(async (f) => {
        const slug = f.replace(/\.md$/, '');
        const parsed = parseMarkdownDocument(await fs.readFile(path.join(projectsDir, f), 'utf8'));
        const rawMembers = Array.isArray(parsed.data.members) ? parsed.data.members : [];
        return {
          slug,
          members: rawMembers
            .map((m) => (m && typeof m === 'object' ? String(m.member ?? '') : ''))
            .filter(Boolean),
          assets: collectProjectAssets({
            coverImage:
              typeof parsed.data.coverImage === 'string' ? parsed.data.coverImage : undefined,
            gallery: Array.isArray(parsed.data.gallery) ? parsed.data.gallery : [],
          }),
        };
      })
  );

  const baseUpdates = await Promise.all(
    updateFiles
      .filter((f) => f.endsWith('.md'))
      .map(async (f) => {
        const slug = f.replace(/\.md$/, '');
        const parsed = parseMarkdownDocument(await fs.readFile(path.join(updatesDir, f), 'utf8'));
        const rawAuthors = Array.isArray(parsed.data.authors) ? parsed.data.authors : [];
        return {
          slug,
          authors: rawAuthors.map(String).filter(Boolean),
          assets: collectUpdateAssets({
            coverImage:
              typeof parsed.data.coverImage === 'string' ? parsed.data.coverImage : undefined,
          }),
        };
      })
  );

  return { baseMembers, baseProjects, baseUpdates };
}

async function main() {
  const asJson = process.argv.includes('--json');
  const token = process.env.GITHUB_TOKEN;
  const fullRepo = process.env.GITHUB_REPOSITORY;
  const prNumber = process.env.PR_NUMBER;

  if (!token || !fullRepo || !prNumber) {
    throw new Error('Missing required env vars: GITHUB_TOKEN, GITHUB_REPOSITORY, PR_NUMBER');
  }
  const [owner, repo] = fullRepo.split('/');
  if (!owner || !repo) throw new Error(`Invalid GITHUB_REPOSITORY: ${fullRepo}`);

  const pr = await ghGet(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${prNumber}`,
    token
  );
  const prFiles = await fetchPrFiles(owner, repo, prNumber, token);
  const headSha = pr.head.sha;
  const prAuthorLogin = pr.user?.login ?? '';

  const { baseMembers, baseProjects, baseUpdates } = await loadBaseContent(process.cwd());

  const changedFiles = await Promise.all(
    prFiles.map(async (f) => {
      const entry = {
        filename: f.filename,
        status: f.status,
        previousFilename: f.previous_filename,
      };
      if (f.status === 'removed') return entry;

      if (/^src\/content\/members\/[^/]+\.ya?ml$/.test(f.filename)) {
        try {
          const raw = await fetchHeadFileText(owner, repo, f.filename, headSha, token);
          const parsed = parseSimpleYaml(raw);
          const links = parsed.links && typeof parsed.links === 'object' ? parsed.links : {};
          entry.parsedMember = {
            githubUrl: typeof links.github === 'string' ? links.github : undefined,
          };
        } catch {
          entry.parsedMember = {};
        }
      } else if (/^src\/content\/projects\/[^/]+\.md$/.test(f.filename)) {
        try {
          const raw = await fetchHeadFileText(owner, repo, f.filename, headSha, token);
          const parsed = parseMarkdownDocument(raw);
          const rawMembers = Array.isArray(parsed.data.members) ? parsed.data.members : [];
          entry.parsedProject = {
            members: rawMembers
              .map((m) => (m && typeof m === 'object' ? String(m.member ?? '') : ''))
              .filter(Boolean),
            assets: collectProjectAssets({
              coverImage:
                typeof parsed.data.coverImage === 'string' ? parsed.data.coverImage : undefined,
              gallery: Array.isArray(parsed.data.gallery) ? parsed.data.gallery : [],
            }),
          };
        } catch {
          entry.parsedProject = { members: [], assets: [] };
        }
      } else if (/^src\/content\/updates\/[^/]+\.md$/.test(f.filename)) {
        try {
          const raw = await fetchHeadFileText(owner, repo, f.filename, headSha, token);
          const parsed = parseMarkdownDocument(raw);
          const rawAuthors = Array.isArray(parsed.data.authors) ? parsed.data.authors : [];
          entry.parsedUpdate = {
            authors: rawAuthors.map(String).filter(Boolean),
            assets: collectUpdateAssets({
              coverImage:
                typeof parsed.data.coverImage === 'string' ? parsed.data.coverImage : undefined,
            }),
          };
        } catch {
          entry.parsedUpdate = { authors: [], assets: [] };
        }
      }

      return entry;
    })
  );

  const result = evaluatePrChanges({
    prAuthorLogin,
    repoOwnerLogin: owner,
    baseMembers,
    baseProjects,
    baseUpdates,
    changedFiles,
  });

  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = [
      `## Ownership Gate (${result.allowed ? 'Passed' : 'Requires Admin Review'})`,
      `- **PR Author:** \`@${result.actor.login}\``,
      `- **Resolved Member Slug:** \`${result.actor.memberSlug ?? 'none'}\``,
      `- **Admin:** \`${result.actor.isAdmin}\``,
      '',
      ...(result.violations.length > 0
        ? ['### Violations', ...result.violations.map((v) => `- ${v}`)]
        : ['All modified files are within the author’s ownership boundaries.']),
    ];
    await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
  }

  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.allowed) {
    console.log(`Ownership Gate passed for @${result.actor.login} (${result.actor.memberSlug ?? 'admin'}).`);
  } else {
    console.error(`Ownership Gate blocked PR #${prNumber} by @${result.actor.login}:`);
    for (const v of result.violations) console.error(` - ${v}`);
  }

  if (!result.allowed) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
