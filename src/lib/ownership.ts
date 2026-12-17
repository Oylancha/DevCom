export interface ActorContext {
  login: string;
  isAdmin: boolean;
  memberSlug: string | null;
}

export interface BaseMemberOwnership {
  slug: string;
  githubUrl?: string;
  avatar?: string;
}

export interface BaseProjectOwnership {
  slug: string;
  members: string[];
  assets: string[];
}

export interface BaseUpdateOwnership {
  slug: string;
  authors: string[];
  assets: string[];
}

export interface ParsedPrFile {
  filename: string;
  status: 'added' | 'modified' | 'removed' | 'renamed';
  previousFilename?: string;
  parsedMember?: { githubUrl?: string };
  parsedProject?: { members: string[]; assets: string[] };
  parsedUpdate?: { authors: string[]; assets: string[] };
}

export interface EvaluatePrInput {
  prAuthorLogin: string;
  repoOwnerLogin: string;
  baseMembers: BaseMemberOwnership[];
  baseProjects: BaseProjectOwnership[];
  baseUpdates: BaseUpdateOwnership[];
  changedFiles: ParsedPrFile[];
}

export interface EvaluatePrResult {
  allowed: boolean;
  actor: ActorContext;
  violations: string[];
}

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif)$/i;
const MEMBER_FILE_RE = /^src\/content\/members\/([^/]+)\.ya?ml$/;
const PROJECT_FILE_RE = /^src\/content\/projects\/([^/]+)\.md$/;
const UPDATE_FILE_RE = /^src\/content\/updates\/([^/]+)\.md$/;
const MEMBER_ASSET_RE = /^src\/assets\/members\/([^/]+)$/;
const PROJECT_ASSET_RE = /^src\/assets\/projects\/([^/]+)$/;
const UPDATE_ASSET_RE = /^src\/assets\/updates\/([^/]+)$/;

/** Extracts a normalized lowercase GitHub username from a profile URL. */
export function extractGithubLogin(url?: string): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  const match = trimmed.match(/^https?:\/\/(?:www\.)?github\.com\/([a-zA-Z0-9-]+)\/?$/);
  if (!match) return null;
  const login = match[1].toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(login) && !/^[a-z0-9]$/.test(login)) {
    return null;
  }
  return login;
}

/** Finds the member slug whose `links.github` URL resolves to `login`. */
export function findMemberByGithubLogin(
  members: Array<{ slug: string; links?: { github?: string }; githubUrl?: string }>,
  login: string
): string | null {
  const target = login.trim().toLowerCase();
  if (!target) return null;
  for (const m of members) {
    const candidate = extractGithubLogin(m.links?.github ?? m.githubUrl);
    if (candidate === target) return m.slug;
  }
  return null;
}

export function canEditMember(actor: ActorContext, memberSlug: string): boolean {
  return actor.isAdmin || (actor.memberSlug !== null && actor.memberSlug === memberSlug);
}

export function canEditProject(
  actor: ActorContext,
  project: { members: Array<{ member: string }> },
  isNew: boolean
): boolean {
  if (actor.isAdmin) return true;
  if (!actor.memberSlug) return false;
  return isNew || project.members.some((m) => m.member === actor.memberSlug);
}

export function canDeleteProject(
  actor: ActorContext,
  baseProject?: { members: Array<{ member: string }> }
): boolean {
  if (actor.isAdmin) return true;
  if (!actor.memberSlug) return false;
  if (!baseProject) return true;
  return (
    baseProject.members.length > 0 &&
    baseProject.members.every((m) => m.member === actor.memberSlug)
  );
}

export function canEditUpdate(
  actor: ActorContext,
  update: { authors: string[] },
  isNew: boolean
): boolean {
  if (actor.isAdmin) return true;
  if (!actor.memberSlug) return false;
  return isNew || update.authors.includes(actor.memberSlug);
}

export function canDeleteUpdate(
  actor: ActorContext,
  baseUpdate?: { authors: string[] }
): boolean {
  if (actor.isAdmin) return true;
  if (!actor.memberSlug) return false;
  if (!baseUpdate) return true;
  return (
    baseUpdate.authors.length > 0 &&
    baseUpdate.authors.every((a) => a === actor.memberSlug)
  );
}

function normalizeAssetPath(rawPath: string, folder: 'projects' | 'updates' | 'members'): string {
  const clean = rawPath.trim().replace(/^\.\//, '');
  if (clean.startsWith('../../assets/')) {
    return `src/${clean.slice(6)}`;
  }
  if (clean.startsWith('src/assets/')) return clean;
  return `src/content/${folder}/${clean}`;
}

export function collectProjectAssets(project: {
  coverImage?: string;
  gallery?: Array<{ type?: string; src?: string; poster?: string }>;
}): string[] {
  const assets: string[] = [];
  if (project.coverImage) assets.push(normalizeAssetPath(project.coverImage, 'projects'));
  for (const item of project.gallery ?? []) {
    if (item.type !== 'video' && item.src) {
      assets.push(normalizeAssetPath(item.src, 'projects'));
    }
    if (item.poster) {
      assets.push(normalizeAssetPath(item.poster, 'projects'));
    }
  }
  return Array.from(new Set(assets));
}

export function collectUpdateAssets(update: { coverImage?: string }): string[] {
  if (!update.coverImage) return [];
  return [normalizeAssetPath(update.coverImage, 'updates')];
}

/** Validates whether a PR's file changes conform to Offscript's member ownership rules. */
export function evaluatePrChanges(input: EvaluatePrInput): EvaluatePrResult {
  const login = input.prAuthorLogin.trim();
  const loginLower = login.toLowerCase();
  const isAdmin = loginLower === input.repoOwnerLogin.trim().toLowerCase();
  const memberSlug = findMemberByGithubLogin(input.baseMembers, login);
  const actor: ActorContext = { login, isAdmin, memberSlug };

  if (isAdmin) {
    return { allowed: true, actor, violations: [] };
  }

  if (!memberSlug) {
    return {
      allowed: false,
      actor,
      violations: [
        `GitHub account @${login} is not linked to any member profile in src/content/members/*.yaml (links.github). Ask @${input.repoOwnerLogin} to link your GitHub URL first.`,
      ],
    };
  }

  const baseProjectMap = new Map(input.baseProjects.map((p) => [p.slug, p]));
  const baseUpdateMap = new Map(input.baseUpdates.map((u) => [u.slug, u]));
  const violations: string[] = [];
  const referencedProjectAssets = new Set<string>();
  const referencedUpdateAssets = new Set<string>();

  for (const p of input.baseProjects) {
    if (p.members.includes(memberSlug)) {
      p.assets.forEach((a) => referencedProjectAssets.add(a));
    }
  }
  for (const u of input.baseUpdates) {
    if (u.authors.includes(memberSlug)) {
      u.assets.forEach((a) => referencedUpdateAssets.add(a));
    }
  }

  // First pass: validate content files and collect assets referenced by allowed project/update writes
  for (const file of input.changedFiles) {
    const memberMatch = file.filename.match(MEMBER_FILE_RE);
    if (memberMatch) {
      const targetSlug = memberMatch[1];
      if (file.status !== 'modified' || targetSlug !== memberSlug) {
        violations.push(
          `Cannot ${file.status} member file "${file.filename}". You may only modify your own profile (${memberSlug}.yaml).`
        );
        continue;
      }
      if (file.previousFilename && file.previousFilename !== file.filename) {
        violations.push(`Cannot rename member file "${file.previousFilename}" to "${file.filename}".`);
        continue;
      }
      const nextLogin = extractGithubLogin(file.parsedMember?.githubUrl);
      if (nextLogin !== loginLower) {
        violations.push(
          `Member profile "${file.filename}" must keep links.github pointing to https://github.com/${login} so you do not lock yourself out.`
        );
      }
      continue;
    }

    const projectMatch = file.filename.match(PROJECT_FILE_RE);
    if (projectMatch) {
      const targetSlug = projectMatch[1];
      if (file.status === 'renamed') {
        const prevMatch = file.previousFilename?.match(PROJECT_FILE_RE);
        if (!prevMatch) {
          violations.push(`Invalid project rename from "${file.previousFilename}" to "${file.filename}".`);
          continue;
        }
        const prevBase = baseProjectMap.get(prevMatch[1]);
        if (!prevBase || prevBase.members.length === 0 || !prevBase.members.every((m) => m === memberSlug)) {
          violations.push(
            `Cannot rename project "${file.previousFilename}"; only solo projects owned solely by ${memberSlug} can be renamed.`
          );
          continue;
        }
        if (!file.parsedProject?.members.includes(memberSlug)) {
          violations.push(`Renamed project "${file.filename}" must still list "${memberSlug}" in members.`);
          continue;
        }
        file.parsedProject.assets.forEach((a) => referencedProjectAssets.add(a));
        continue;
      }

      if (file.status === 'added') {
        if (baseProjectMap.has(targetSlug)) {
          violations.push(`Project "${targetSlug}" already exists.`);
          continue;
        }
        if (!file.parsedProject?.members.includes(memberSlug)) {
          violations.push(`New project "${file.filename}" must include "${memberSlug}" in members.`);
          continue;
        }
        file.parsedProject.assets.forEach((a) => referencedProjectAssets.add(a));
        continue;
      }

      if (file.status === 'modified') {
        const baseProj = baseProjectMap.get(targetSlug);
        if (!baseProj || !baseProj.members.includes(memberSlug)) {
          violations.push(
            `Cannot edit "${file.filename}" because "${memberSlug}" is not listed as a contributor on main.`
          );
          continue;
        }
        const nextMembers = file.parsedProject?.members ?? [];
        if (!nextMembers.includes(memberSlug)) {
          violations.push(`Cannot remove yourself ("${memberSlug}") from "${file.filename}".`);
          continue;
        }
        const missingCoAuthors = baseProj.members.filter((m) => !nextMembers.includes(m));
        if (missingCoAuthors.length > 0) {
          violations.push(
            `Cannot remove existing co-contributor(s) (${missingCoAuthors.join(', ')}) from shared project "${file.filename}".`
          );
          continue;
        }
        file.parsedProject?.assets.forEach((a) => referencedProjectAssets.add(a));
        continue;
      }

      if (file.status === 'removed') {
        const baseProj = baseProjectMap.get(targetSlug);
        if (
          !baseProj ||
          baseProj.members.length === 0 ||
          !baseProj.members.every((m) => m === memberSlug)
        ) {
          violations.push(
            `Cannot delete "${file.filename}". Only projects where "${memberSlug}" is the sole contributor can be deleted.`
          );
        }
        continue;
      }
    }

    const updateMatch = file.filename.match(UPDATE_FILE_RE);
    if (updateMatch) {
      const targetSlug = updateMatch[1];
      if (file.status === 'renamed') {
        const prevMatch = file.previousFilename?.match(UPDATE_FILE_RE);
        const prevBase = prevMatch ? baseUpdateMap.get(prevMatch[1]) : undefined;
        if (
          !prevBase ||
          prevBase.authors.length === 0 ||
          !prevBase.authors.every((a) => a === memberSlug)
        ) {
          violations.push(`Cannot rename update "${file.previousFilename}" to "${file.filename}".`);
          continue;
        }
        if (!file.parsedUpdate?.authors.includes(memberSlug)) {
          violations.push(`Renamed update "${file.filename}" must list "${memberSlug}" as an author.`);
          continue;
        }
        file.parsedUpdate.assets.forEach((a) => referencedUpdateAssets.add(a));
        continue;
      }

      if (file.status === 'added') {
        if (!file.parsedUpdate?.authors.includes(memberSlug)) {
          violations.push(`New update "${file.filename}" must list "${memberSlug}" in authors.`);
          continue;
        }
        file.parsedUpdate.assets.forEach((a) => referencedUpdateAssets.add(a));
        continue;
      }

      if (file.status === 'modified') {
        const baseUpd = baseUpdateMap.get(targetSlug);
        if (!baseUpd || !baseUpd.authors.includes(memberSlug)) {
          violations.push(
            `Cannot edit "${file.filename}" because "${memberSlug}" is not listed as an author on main.`
          );
          continue;
        }
        if (!file.parsedUpdate?.authors.includes(memberSlug)) {
          violations.push(`Updated post "${file.filename}" must keep "${memberSlug}" in authors.`);
          continue;
        }
        file.parsedUpdate.assets.forEach((a) => referencedUpdateAssets.add(a));
        continue;
      }

      if (file.status === 'removed') {
        const baseUpd = baseUpdateMap.get(targetSlug);
        if (
          !baseUpd ||
          baseUpd.authors.length === 0 ||
          !baseUpd.authors.every((a) => a === memberSlug)
        ) {
          violations.push(
            `Cannot delete "${file.filename}". Only posts authored solely by "${memberSlug}" can be deleted.`
          );
        }
        continue;
      }
    }
  }

  // Second pass: validate assets & reject any other file paths
  for (const file of input.changedFiles) {
    if (
      MEMBER_FILE_RE.test(file.filename) ||
      PROJECT_FILE_RE.test(file.filename) ||
      UPDATE_FILE_RE.test(file.filename)
    ) {
      continue;
    }

    const memberAssetMatch = file.filename.match(MEMBER_ASSET_RE);
    if (memberAssetMatch) {
      const baseName = memberAssetMatch[1];
      if (!baseName.startsWith(`${memberSlug}-`) || !IMAGE_EXT_RE.test(baseName)) {
        violations.push(
          `Member image "${file.filename}" must start with "${memberSlug}-" and use a valid image extension.`
        );
      }
      if (file.previousFilename && !file.previousFilename.startsWith(`src/assets/members/${memberSlug}-`)) {
        violations.push(`Cannot move or overwrite "${file.previousFilename}".`);
      }
      continue;
    }

    const projectAssetMatch = file.filename.match(PROJECT_ASSET_RE);
    if (projectAssetMatch) {
      if (!IMAGE_EXT_RE.test(projectAssetMatch[1])) {
        violations.push(`Project asset "${file.filename}" must be an image file.`);
        continue;
      }
      const usedByUnowned = input.baseProjects.some(
        (p) => !p.members.includes(memberSlug) && p.assets.includes(file.filename)
      );
      if (usedByUnowned) {
        violations.push(
          `Cannot modify or delete "${file.filename}" because it belongs to another member's project.`
        );
        continue;
      }
      if (file.status !== 'removed' && !referencedProjectAssets.has(file.filename)) {
        violations.push(
          `Uploaded asset "${file.filename}" is not referenced by any project you own in this PR.`
        );
      }
      continue;
    }

    const updateAssetMatch = file.filename.match(UPDATE_ASSET_RE);
    if (updateAssetMatch) {
      if (!IMAGE_EXT_RE.test(updateAssetMatch[1])) {
        violations.push(`Update asset "${file.filename}" must be an image file.`);
        continue;
      }
      const usedByUnowned = input.baseUpdates.some(
        (u) => !u.authors.includes(memberSlug) && u.assets.includes(file.filename)
      );
      if (usedByUnowned) {
        violations.push(
          `Cannot modify or delete "${file.filename}" because it belongs to another author's update.`
        );
        continue;
      }
      if (file.status !== 'removed' && !referencedUpdateAssets.has(file.filename)) {
        violations.push(
          `Uploaded asset "${file.filename}" is not referenced by any update you authored in this PR.`
        );
      }
      continue;
    }

    violations.push(
      `File "${file.filename}" is restricted to repository admin (@${input.repoOwnerLogin}).`
    );
  }

  return {
    allowed: violations.length === 0,
    actor,
    violations,
  };
}
