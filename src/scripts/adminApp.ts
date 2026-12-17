import {
  isValidSlug,
  parseMarkdownDocument,
  parseSimpleYaml,
  serializeMarkdownDocument,
  serializeSimpleYaml,
  slugify,
  type YamlValue,
} from '../lib/adminSerialization';
import {
  canDeleteProject,
  canDeleteUpdate,
  canEditMember,
  canEditProject,
  canEditUpdate,
  collectProjectAssets,
  collectUpdateAssets,
  evaluatePrChanges,
  findMemberByGithubLogin,
  type ActorContext,
  type ParsedPrFile,
} from '../lib/ownership';

interface EducationItem {
  degree: string;
  institution: string;
  period: string;
  note?: string;
}

interface LanguageItem {
  name: string;
  level: string;
}

interface HobbyItem {
  title: string;
  description: string;
}

interface MemberRecord {
  slug: string;
  originalSlug?: string;
  name: string;
  handle?: string;
  role: string;
  location?: string;
  focusAreas: string[];
  shortBio?: string;
  bio: string;
  story: string[];
  hobbies: HobbyItem[];
  avatar?: string;
  avatarPreviewUrl?: string;
  avatarAlt?: string;
  joinedYear: number;
  order: number;
  education: EducationItem[];
  languages: LanguageItem[];
  techStack: string[];
  links: {
    github?: string;
    linkedin?: string;
    website?: string;
    x?: string;
    itchio?: string;
    email?: string;
  };
}

interface GalleryRecord {
  type: 'image' | 'gif' | 'video';
  src: string;
  previewUrl?: string;
  alt: string;
  caption?: string;
}

interface ProjectRecord {
  slug: string;
  originalSlug?: string;
  title: string;
  tagline: string;
  category: 'games' | 'apps' | 'web-ai';
  ownership: 'collective' | 'member' | 'startup';
  ownershipNote?: string;
  status: 'active' | 'shipped' | 'in-development' | 'archived';
  year: number;
  version?: string;
  lookingFor: string[];
  demoEmbedUrl?: string;
  featured: boolean;
  featuredOrder?: number;
  coverImage: string;
  coverPreviewUrl?: string;
  coverAlt: string;
  gallery: GalleryRecord[];
  techStack: string[];
  members: Array<{ member: string; role: string }>;
  externalCollaborators: Array<{
    name: string;
    role: string;
    affiliation?: string;
    url?: string;
  }>;
  links: {
    live?: string;
    telegram?: string;
    github?: string;
    itchio?: string;
    appStore?: string;
    playStore?: string;
    website?: string;
    video?: string;
  };
  body: string;
}

interface UpdateRecord {
  slug: string;
  originalSlug?: string;
  title: string;
  description: string;
  publishedAt: string;
  type: 'devlog' | 'launch' | 'technical' | 'milestone';
  authors: string[];
  relatedProject?: string;
  tags: string[];
  coverImage?: string;
  coverPreviewUrl?: string;
  coverAlt?: string;
  draft: boolean;
  body: string;
}

interface SiteData {
  name: string;
  shortName: string;
  tagline: string;
  independenceNote: string;
  githubOrg: string;
  contactEmail?: string;
  contactFormEndpoint?: string;
  socials: Array<{ label: string; href: string }>;
  nav: Array<{ label: string; href: string }>;
  home: {
    heroTitle: string;
    heroTitlePrefix?: string;
    heroTitleItalic?: string;
    heroTitleSuffix?: string;
    heroSubtitle: string;
    primaryCtaLabel: string;
    primaryCtaHref: string;
    secondaryCtaLabel: string;
    secondaryCtaHref: string;
    heroProjectSlugs?: string[];
    featuredProjectSlugs?: string[];
    featuredLimit: number;
    showNowBuilding?: boolean;
    showLatestUpdate: boolean;
    showBuilders: boolean;
    showBottomCta: boolean;
    aboutTitle?: string;
    aboutTitleItalic?: string;
    aboutBody?: string;
    ctaTitle: string;
    ctaBody: string;
    ctaButtonLabel: string;
    i18n: {
      ru: Record<string, string>;
      tr: Record<string, string>;
    };
  };
}

interface PendingUpload {
  base64: string;
  mime: string;
  size: number;
  objectUrl: string;
}

interface AuthConfig {
  token: string;
  owner: string;
  repo: string;
  branch: string;
}

const STORAGE_KEY = 'devcom_admin_auth_v1';

const seedEl = document.getElementById('admin-seed');
const SEED = seedEl?.textContent ? JSON.parse(seedEl.textContent) : null;

const state = {
  mode: 'github' as 'github' | 'local',
  auth: {
    token: '',
    owner: SEED?.defaultOwner || 'Oylancha',
    repo: SEED?.defaultRepo || 'DevCom',
    branch: SEED?.defaultBranch || 'main',
  } as AuthConfig,
  actor: {
    login: 'local-preview',
    isAdmin: true,
    memberSlug: null as string | null,
  } as ActorContext,
  canPushBranches: true,
  activeTab: 'members' as 'members' | 'projects' | 'news' | 'homepage',
  members: [] as MemberRecord[],
  projects: [] as ProjectRecord[],
  updates: [] as UpdateRecord[],
  baseMembers: [] as MemberRecord[],
  baseProjects: [] as ProjectRecord[],
  baseUpdates: [] as UpdateRecord[],
  baselineSerialized: new Map<string, string>(),
  site: null as unknown as SiteData,
  selectedMemberSlug: '' as string,
  selectedProjectSlug: '' as string,
  selectedUpdateSlug: '' as string,
  deletedFiles: new Set<string>(),
  pendingUploads: new Map<string, PendingUpload>(),
  isDirty: false,
  isPublishing: false,
};

const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T | null;

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

function esc(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function decodeBase64Utf8(b64: string): string {
  const clean = String(b64 || '').replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(blob);
  });
}

async function processImageFile(
  file: File,
  maxDim = 1800
): Promise<{ base64: string; mime: string; ext: string; size: number; objectUrl: string }> {
  const url = URL.createObjectURL(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Invalid image file: ${file.name}`));
    };
    el.src = url;
  });

  try {
    const isGif = file.type === 'image/gif' || file.name.toLowerCase().endsWith('.gif');
    const maxSide = Math.max(img.naturalWidth, img.naturalHeight);
    const needsResize = maxSide > maxDim;
    const needsCompress = !isGif && (needsResize || file.size > 180_000);

    if (!needsCompress) {
      const base64 = await blobToBase64(file);
      const rawExt = (file.name.split('.').pop() || 'png').toLowerCase();
      const ext = ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(rawExt) ? rawExt : 'png';
      return { base64, mime: file.type || `image/${ext}`, ext, size: file.size, objectUrl: url };
    }

    const ratio = needsResize ? maxDim / maxSide : 1;
    const w = Math.max(1, Math.round(img.naturalWidth * ratio));
    const h = Math.max(1, Math.round(img.naturalHeight * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.drawImage(img, 0, 0, w, h);

    // Prefer compact WebP (~75-90% smaller than PNG), falling back to JPEG if unsupported
    const tryEncode = (mime: string, quality: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), mime, quality));

    let outBlob = await tryEncode('image/webp', 0.82);
    let outMime = 'image/webp';
    let outExt = 'webp';
    if (!outBlob || outBlob.type !== 'image/webp') {
      outBlob = await tryEncode('image/jpeg', 0.84);
      outMime = 'image/jpeg';
      outExt = 'jpg';
    }
    if (!outBlob) throw new Error('Image compression failed');

    if (!needsResize && outBlob.size >= file.size) {
      const base64 = await blobToBase64(file);
      const rawExt = (file.name.split('.').pop() || 'png').toLowerCase();
      const ext = ['png', 'jpg', 'jpeg', 'webp'].includes(rawExt) ? rawExt : 'png';
      return { base64, mime: file.type || `image/${ext}`, ext, size: file.size, objectUrl: url };
    }

    URL.revokeObjectURL(url);
    const outUrl = URL.createObjectURL(outBlob);
    const base64 = await blobToBase64(outBlob);
    return { base64, mime: outMime, ext: outExt, size: outBlob.size, objectUrl: outUrl };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

function resolveAssetRepoPath(relativePath: string, contentDir: 'members' | 'projects' | 'updates'): string {
  if (relativePath.startsWith('../../assets/')) {
    return `src/${relativePath.slice(6)}`;
  }
  return `src/content/${contentDir}/${relativePath}`;
}

function getPreviewUrl(
  relativePath: string | undefined,
  fallbackUrl: string | undefined,
  contentDir: 'members' | 'projects' | 'updates'
): string {
  if (!relativePath) return '';
  const repoPath = resolveAssetRepoPath(relativePath, contentDir);
  const pending = state.pendingUploads.get(repoPath);
  if (pending) return pending.objectUrl;
  if (fallbackUrl) return fallbackUrl;
  if (state.mode === 'github') {
    return `https://raw.githubusercontent.com/${encodeURIComponent(state.auth.owner)}/${encodeURIComponent(state.auth.repo)}/${encodeURIComponent(state.auth.branch)}/${repoPath}`;
  }
  return '';
}

function setBanner(
  text: string,
  variant: 'neutral' | 'success' | 'error' = 'neutral',
  links: Array<{ label: string; href: string }> = []
) {
  const banner = $('status-banner');
  if (!banner) return;
  const styles =
    variant === 'success'
      ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
      : variant === 'error'
        ? 'border-red-500/35 bg-red-500/12 text-red-600 dark:text-red-300'
        : 'border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]';
  banner.className = `flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs ${styles}`;
  banner.innerHTML = '';
  const msg = document.createElement('span');
  msg.textContent = text;
  banner.appendChild(msg);
  if (links.length > 0) {
    const wrap = document.createElement('div');
    wrap.className = 'flex flex-wrap gap-2';
    links.forEach((l) => {
      const a = document.createElement('a');
      a.href = l.href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.className = 'btn-press liquid-pill rounded-full px-3 py-1 font-mono text-[11px] font-medium text-[var(--text)]';
      a.textContent = `${l.label} ↗`;
      wrap.appendChild(a);
    });
    banner.appendChild(wrap);
  }
  banner.hidden = false;
}

function hideBanner() {
  const banner = $('status-banner');
  if (banner) banner.hidden = true;
}

function markDirty() {
  state.isDirty = true;
  updateToolbarCounts();
}

function updateToolbarCounts() {
  const cm = $('count-members');
  const cp = $('count-projects');
  const cn = $('count-news');
  if (cm) cm.textContent = String(state.members.length);
  if (cp) cp.textContent = String(state.projects.length);
  if (cn) cn.textContent = String(state.updates.length);

  const badge = $('dirty-badge');
  if (badge) {
    if (state.isDirty) {
      badge.textContent = 'Unsaved changes';
      badge.className =
        'rounded-full border border-amber-500/35 bg-amber-500/12 px-2.5 py-0.5 font-mono text-[11px] text-amber-700 dark:text-amber-300';
    } else {
      badge.textContent = 'Synced';
      badge.className =
        'rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-0.5 font-mono text-[11px] text-emerald-700 dark:text-emerald-300';
    }
  }

  const pushBtn = $<HTMLButtonElement>('push-git-btn');
  if (pushBtn) {
    const pushLabel = pushBtn.querySelector('span');
    if (pushLabel) {
      pushLabel.textContent = state.actor.isAdmin ? '↑ Push to Git' : '↑ Submit Changes (PR)';
    }
    const readOnlyMember =
      state.mode === 'github' && !state.actor.isAdmin && (!state.actor.memberSlug || !state.canPushBranches);
    pushBtn.disabled = state.mode === 'local' || state.isPublishing || readOnlyMember;
    pushBtn.title =
      state.mode === 'local'
        ? 'Sign in with a GitHub token to push changes to git.'
        : readOnlyMember
          ? 'Read-only: account must be a collaborator linked to a member profile.'
          : state.actor.isAdmin
            ? 'Commit and push changes directly to main'
            : 'Submit changes via Pull Request (auto-merges after validation)';
  }
}

async function ghUserRequest(): Promise<{ login: string }> {
  const res = await fetch('https://api.github.com/user', {
    headers: {
      Authorization: `Bearer ${state.auth.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
  if (!res.ok) {
    throw new Error(`Could not identify GitHub account (${res.status}). Check your token.`);
  }
  return res.json();
}

// GitHub REST API client
async function ghRequest(endpoint: string, options: RequestInit = {}) {
  const { owner, repo, token } = state.auth;
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}${endpoint}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    let detail = '';
    try {
      const j = await res.json();
      detail = j.message || '';
    } catch {
      // ignore
    }
    const err = new Error(detail || `GitHub API error (${res.status})`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return res.json();
}

async function ghGetFileText(path: string): Promise<string> {
  const res = await ghRequest(
    `/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(state.auth.branch)}`
  );
  return decodeBase64Utf8(res.content);
}

function normalizeMember(slug: string, raw: Record<string, YamlValue>): MemberRecord {
  return {
    slug,
    originalSlug: slug,
    name: String(raw.name ?? ''),
    handle: raw.handle ? String(raw.handle) : '',
    role: String(raw.role ?? ''),
    location: raw.location ? String(raw.location) : '',
    focusAreas: Array.isArray(raw.focusAreas) ? raw.focusAreas.map(String) : ['Engineering'],
    shortBio: raw.shortBio ? String(raw.shortBio) : '',
    bio: String(raw.bio ?? ''),
    story: Array.isArray(raw.story) ? raw.story.map(String) : [],
    hobbies: Array.isArray(raw.hobbies)
      ? raw.hobbies.map((h) => ({
          title: String((h as Record<string, unknown>).title ?? ''),
          description: String((h as Record<string, unknown>).description ?? ''),
        }))
      : [],
    avatar: raw.avatar ? String(raw.avatar) : '',
    avatarAlt: raw.avatarAlt ? String(raw.avatarAlt) : '',
    joinedYear: Number(raw.joinedYear ?? new Date().getFullYear()),
    order: Number(raw.order ?? 99),
    education: Array.isArray(raw.education)
      ? raw.education.map((e) => ({
          degree: String((e as Record<string, unknown>).degree ?? ''),
          institution: String((e as Record<string, unknown>).institution ?? ''),
          period: String((e as Record<string, unknown>).period ?? ''),
          note: (e as Record<string, unknown>).note ? String((e as Record<string, unknown>).note) : '',
        }))
      : [],
    languages: Array.isArray(raw.languages)
      ? raw.languages.map((l) => ({
          name: String((l as Record<string, unknown>).name ?? ''),
          level: String((l as Record<string, unknown>).level ?? ''),
        }))
      : [],
    techStack: Array.isArray(raw.techStack) ? raw.techStack.map(String) : [],
    links: (typeof raw.links === 'object' && raw.links && !Array.isArray(raw.links)
      ? clone(raw.links)
      : {}) as MemberRecord['links'],
  };
}

function normalizeProject(
  slug: string,
  data: Record<string, YamlValue>,
  body: string
): ProjectRecord {
  return {
    slug,
    originalSlug: slug,
    title: String(data.title ?? ''),
    tagline: String(data.tagline ?? ''),
    category: (data.category as ProjectRecord['category']) || 'web-ai',
    ownership: (data.ownership as ProjectRecord['ownership']) || 'member',
    ownershipNote: data.ownershipNote ? String(data.ownershipNote) : '',
    status: (data.status as ProjectRecord['status']) || 'active',
    year: Number(data.year ?? new Date().getFullYear()),
    version: data.version ? String(data.version) : '',
    lookingFor: Array.isArray(data.lookingFor) ? data.lookingFor.map(String) : [],
    demoEmbedUrl: data.demoEmbedUrl ? String(data.demoEmbedUrl) : '',
    featured: Boolean(data.featured),
    featuredOrder: data.featuredOrder !== undefined ? Number(data.featuredOrder) : undefined,
    coverImage: String(data.coverImage ?? ''),
    coverAlt: String(data.coverAlt ?? ''),
    gallery: Array.isArray(data.gallery)
      ? data.gallery.map((g) => ({
          type: ((g as Record<string, unknown>).type as GalleryRecord['type']) || 'image',
          src: String((g as Record<string, unknown>).src ?? ''),
          alt: String((g as Record<string, unknown>).alt ?? ''),
          caption: (g as Record<string, unknown>).caption
            ? String((g as Record<string, unknown>).caption)
            : '',
        }))
      : [],
    techStack: Array.isArray(data.techStack) ? data.techStack.map(String) : [],
    members: Array.isArray(data.members)
      ? data.members.map((m) => ({
          member: String((m as Record<string, unknown>).member ?? ''),
          role: String((m as Record<string, unknown>).role ?? ''),
        }))
      : [],
    externalCollaborators: Array.isArray(data.externalCollaborators)
      ? data.externalCollaborators.map((c) => ({
          name: String((c as Record<string, unknown>).name ?? ''),
          role: String((c as Record<string, unknown>).role ?? ''),
          affiliation: (c as Record<string, unknown>).affiliation
            ? String((c as Record<string, unknown>).affiliation)
            : '',
          url: (c as Record<string, unknown>).url ? String((c as Record<string, unknown>).url) : '',
        }))
      : [],
    links: (typeof data.links === 'object' && data.links && !Array.isArray(data.links)
      ? clone(data.links)
      : {}) as ProjectRecord['links'],
    body,
  };
}

function normalizeUpdate(slug: string, data: Record<string, YamlValue>, body: string): UpdateRecord {
  return {
    slug,
    originalSlug: slug,
    title: String(data.title ?? ''),
    description: String(data.description ?? ''),
    publishedAt: String(data.publishedAt ?? new Date().toISOString().slice(0, 10)),
    type: (data.type as UpdateRecord['type']) || 'devlog',
    authors: Array.isArray(data.authors) ? data.authors.map(String) : [],
    relatedProject: data.relatedProject ? String(data.relatedProject) : '',
    tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
    coverImage: data.coverImage ? String(data.coverImage) : '',
    coverAlt: data.coverAlt ? String(data.coverAlt) : '',
    draft: Boolean(data.draft),
    body,
  };
}

async function loadFromGitHub() {
  const [userInfo, repoInfo] = await Promise.all([ghUserRequest(), ghRequest('')]);
  const canPushBranches = repoInfo.permissions ? Boolean(repoInfo.permissions.push) : true;
  const isOwnerOrAdmin =
    userInfo.login.toLowerCase() === state.auth.owner.toLowerCase() ||
    Boolean(repoInfo.permissions?.admin);
  const refRes = await ghRequest(`/git/ref/heads/${encodeURIComponent(state.auth.branch)}`);
  const treeRes = await ghRequest(`/git/trees/${refRes.object.sha}?recursive=1`);
  const blobs = ((treeRes.tree || []) as Array<{ path: string; type: string }>).filter(
    (t) => t.type === 'blob'
  );

  const memberFiles = blobs.filter((b) => /^src\/content\/members\/[^/]+\.ya?ml$/.test(b.path));
  const projectFiles = blobs.filter((b) => /^src\/content\/projects\/[^/]+\.md$/.test(b.path));
  const updateFiles = blobs.filter((b) => /^src\/content\/updates\/[^/]+\.md$/.test(b.path));

  const [siteText, members, projects, updates] = await Promise.all([
    ghGetFileText('src/config/site.json'),
    Promise.all(
      memberFiles.map(async (f) => {
        const slug = f.path.split('/').pop()!.replace(/\.ya?ml$/, '');
        return normalizeMember(slug, parseSimpleYaml(await ghGetFileText(f.path)));
      })
    ),
    Promise.all(
      projectFiles.map(async (f) => {
        const slug = f.path.split('/').pop()!.replace(/\.md$/, '');
        const parsed = parseMarkdownDocument(await ghGetFileText(f.path));
        return normalizeProject(slug, parsed.data, parsed.body);
      })
    ),
    Promise.all(
      updateFiles.map(async (f) => {
        const slug = f.path.split('/').pop()!.replace(/\.md$/, '');
        const parsed = parseMarkdownDocument(await ghGetFileText(f.path));
        return normalizeUpdate(slug, parsed.data, parsed.body);
      })
    ),
  ]);

  members.sort((a, b) => a.order - b.order);
  updates.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));

  const memberSlug = findMemberByGithubLogin(members, userInfo.login);

  return {
    site: JSON.parse(siteText) as SiteData,
    members,
    projects,
    updates,
    actor: {
      login: userInfo.login,
      isAdmin: isOwnerOrAdmin,
      memberSlug,
    } as ActorContext,
    canPushBranches,
  };
}

function loadLocalSeed() {
  return {
    site: clone(SEED.site) as SiteData,
    members: (clone(SEED.members) as MemberRecord[]).map((m) => ({
      ...m,
      originalSlug: m.slug,
      story: m.story ?? [],
      hobbies: m.hobbies ?? [],
      education: m.education ?? [],
      languages: m.languages ?? [],
      techStack: m.techStack ?? [],
      links: m.links ?? {},
    })),
    projects: (clone(SEED.projects) as ProjectRecord[]).map((p) => ({
      ...p,
      originalSlug: p.slug,
    })),
    updates: (clone(SEED.updates) as UpdateRecord[]).map((u) => ({
      ...u,
      originalSlug: u.slug,
    })),
    actor: {
      login: 'local-preview',
      isAdmin: true,
      memberSlug: null,
    } as ActorContext,
    canPushBranches: true,
  };
}

function normalizeSite(raw: SiteData): SiteData {
  const h = raw.home ?? ({} as SiteData['home']);
  return {
    ...raw,
    contactEmail: raw.contactEmail ?? '',
    contactFormEndpoint: raw.contactFormEndpoint ?? '',
    home: {
      heroTitle: h.heroTitle ?? 'Build beyond the brief',
      heroTitlePrefix: h.heroTitlePrefix ?? 'Build',
      heroTitleItalic: h.heroTitleItalic ?? 'beyond',
      heroTitleSuffix: h.heroTitleSuffix ?? 'the brief',
      heroSubtitle: h.heroSubtitle ?? '',
      primaryCtaLabel: h.primaryCtaLabel ?? 'Explore Projects →',
      primaryCtaHref: h.primaryCtaHref ?? '/projects/',
      secondaryCtaLabel: h.secondaryCtaLabel ?? 'Join the Collective ↗',
      secondaryCtaHref: h.secondaryCtaHref ?? '/contact/',
      heroProjectSlugs: Array.isArray(h.heroProjectSlugs) ? h.heroProjectSlugs : [],
      featuredProjectSlugs: Array.isArray(h.featuredProjectSlugs) ? h.featuredProjectSlugs : [],
      featuredLimit: Number(h.featuredLimit ?? 4),
      showNowBuilding: h.showNowBuilding ?? true,
      showLatestUpdate: h.showLatestUpdate ?? true,
      showBuilders: h.showBuilders ?? true,
      showBottomCta: h.showBottomCta ?? true,
      aboutTitle: h.aboutTitle ?? 'More than a team.',
      aboutTitleItalic: h.aboutTitleItalic ?? 'A collective.',
      aboutBody: h.aboutBody ?? '',
      ctaTitle: h.ctaTitle ?? '',
      ctaBody: h.ctaBody ?? '',
      ctaButtonLabel: h.ctaButtonLabel ?? 'Contact Us',
      i18n: {
        ru: h.i18n?.ru ?? {},
        tr: h.i18n?.tr ?? {},
      },
    },
  };
}

function serializeSiteData(site: SiteData): string {
  return `${JSON.stringify(site, null, 2)}\n`;
}

function serializeMemberRecord(m: MemberRecord): string {
  const yaml = serializeSimpleYaml({
    name: m.name,
    handle: m.handle || undefined,
    role: m.role,
    location: m.location || undefined,
    focusAreas: m.focusAreas,
    shortBio: m.shortBio || undefined,
    bio: m.bio,
    story: m.story.filter(Boolean),
    hobbies: m.hobbies.filter((h) => h.title || h.description) as unknown as YamlValue[],
    avatar: m.avatar || undefined,
    avatarAlt: m.avatar && m.avatarAlt ? m.avatarAlt : undefined,
    joinedYear: m.joinedYear,
    order: m.order,
    education: m.education.filter((e) => e.degree || e.institution) as unknown as YamlValue[],
    languages: m.languages.filter((l) => l.name) as unknown as YamlValue[],
    techStack: m.techStack,
    links: m.links as unknown as YamlValue,
  });
  return `${yaml}\n`;
}

function serializeProjectRecord(p: ProjectRecord): string {
  return serializeMarkdownDocument(
    {
      title: p.title,
      tagline: p.tagline,
      category: p.category,
      ownership: p.ownership,
      ownershipNote: p.ownershipNote || undefined,
      status: p.status,
      year: p.year,
      version: p.version || undefined,
      lookingFor: p.lookingFor,
      demoEmbedUrl: p.demoEmbedUrl || undefined,
      featured: p.featured,
      featuredOrder: p.featured ? p.featuredOrder : undefined,
      coverImage: p.coverImage,
      coverAlt: p.coverAlt,
      gallery: p.gallery.map((g) => ({
        type: g.type,
        src: g.src,
        alt: g.alt,
        ...(g.caption ? { caption: g.caption } : {}),
      })) as unknown as YamlValue[],
      techStack: p.techStack,
      members: p.members as unknown as YamlValue[],
      externalCollaborators: p.externalCollaborators as unknown as YamlValue[],
      links: p.links as unknown as YamlValue,
    },
    p.body
  );
}

function serializeUpdateRecord(u: UpdateRecord): string {
  return serializeMarkdownDocument(
    {
      title: u.title,
      description: u.description,
      publishedAt: u.publishedAt,
      type: u.type,
      authors: u.authors,
      relatedProject: u.relatedProject || undefined,
      tags: u.tags,
      coverImage: u.coverImage || undefined,
      coverAlt: u.coverImage && u.coverAlt ? u.coverAlt : undefined,
      draft: u.draft,
    },
    u.body
  );
}

function computeBaselineMap(
  site: SiteData,
  members: MemberRecord[],
  projects: ProjectRecord[],
  updates: UpdateRecord[]
): Map<string, string> {
  const map = new Map<string, string>();
  map.set('src/config/site.json', serializeSiteData(site));
  members.forEach((m) => map.set(`src/content/members/${m.slug}.yaml`, serializeMemberRecord(m)));
  projects.forEach((p) => map.set(`src/content/projects/${p.slug}.md`, serializeProjectRecord(p)));
  updates.forEach((u) => map.set(`src/content/updates/${u.slug}.md`, serializeUpdateRecord(u)));
  return map;
}

function applyReadOnlyLock(container: HTMLElement, message: string) {
  const notice = document.createElement('div');
  notice.className =
    'mb-4 rounded-2xl border border-amber-500/35 bg-amber-500/12 px-4 py-3 text-xs text-amber-700 dark:text-amber-300';
  notice.textContent = message;
  container.prepend(notice);
  container
    .querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement>(
      'input, select, textarea, button'
    )
    .forEach((ctrl) => {
      ctrl.disabled = true;
      ctrl.classList.add('opacity-60', 'cursor-not-allowed');
    });
}

function enterWorkspace(
  loaded: {
    site: SiteData;
    members: MemberRecord[];
    projects: ProjectRecord[];
    updates: UpdateRecord[];
    actor: ActorContext;
    canPushBranches: boolean;
  },
  mode: 'github' | 'local'
) {
  state.mode = mode;
  for (const item of state.pendingUploads.values()) URL.revokeObjectURL(item.objectUrl);
  state.pendingUploads.clear();
  state.deletedFiles.clear();
  state.site = normalizeSite(loaded.site);
  state.members = loaded.members;
  state.projects = loaded.projects;
  state.updates = loaded.updates;
  state.baseMembers = clone(loaded.members);
  state.baseProjects = clone(loaded.projects);
  state.baseUpdates = clone(loaded.updates);
  state.baselineSerialized = computeBaselineMap(state.site, state.members, state.projects, state.updates);
  state.actor = loaded.actor;
  state.canPushBranches = loaded.canPushBranches;

  const preferredMember =
    !loaded.actor.isAdmin && loaded.actor.memberSlug
      ? loaded.actor.memberSlug
      : loaded.members[0]?.slug ?? '';
  state.selectedMemberSlug = preferredMember;
  const preferredProject =
    !loaded.actor.isAdmin && loaded.actor.memberSlug
      ? loaded.projects.find((p) => p.members.some((pm) => pm.member === loaded.actor.memberSlug))?.slug
      : undefined;
  state.selectedProjectSlug = preferredProject ?? loaded.projects[0]?.slug ?? '';
  const preferredUpdate =
    !loaded.actor.isAdmin && loaded.actor.memberSlug
      ? loaded.updates.find((u) => u.authors.includes(loaded.actor.memberSlug!))?.slug
      : undefined;
  state.selectedUpdateSlug = preferredUpdate ?? loaded.updates[0]?.slug ?? '';
  state.isDirty = false;

  const modeBadge = $('mode-badge');
  if (modeBadge) {
    if (mode === 'local') {
      modeBadge.textContent = 'Local Preview';
    } else if (state.actor.isAdmin) {
      modeBadge.textContent = `Admin · @${state.actor.login}`;
    } else if (state.actor.memberSlug && state.canPushBranches) {
      modeBadge.textContent = `Member · @${state.actor.login} (PR mode)`;
    } else {
      modeBadge.textContent = `Read-only · @${state.actor.login}`;
    }
  }

  const addMemberBtn = $('add-member-btn');
  if (addMemberBtn) addMemberBtn.hidden = !state.actor.isAdmin;
  const canCreateContent = state.actor.isAdmin || (Boolean(state.actor.memberSlug) && state.canPushBranches);
  const addProjectBtn = $<HTMLButtonElement>('add-project-btn');
  if (addProjectBtn) addProjectBtn.disabled = !canCreateContent;
  const addNewsBtn = $<HTMLButtonElement>('add-news-btn');
  if (addNewsBtn) addNewsBtn.disabled = !canCreateContent;

  $('auth-view')!.hidden = true;
  $('app-view')!.hidden = false;
  hideBanner();
  if (mode === 'github' && !state.actor.isAdmin && !state.actor.memberSlug) {
    setBanner(
      `Signed in as @${state.actor.login}, which is not linked to any member YAML (links.github). All forms are read-only until @${state.auth.owner} links your GitHub account.`,
      'error'
    );
  }
  updateToolbarCounts();
  renderAll();
}

const INPUT_CLS =
  'w-full rounded-xl border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-2 text-sm text-[var(--text)] focus:border-[var(--accent)] focus:outline-none';
const LABEL_CLS = 'block text-xs font-medium text-[var(--text-muted)]';

function renderSidebarList(
  containerId: string,
  items: Array<{ slug: string; title: string; subtitle: string; locked?: boolean }>,
  selectedSlug: string,
  onSelect: (slug: string) => void
) {
  const el = $(containerId);
  if (!el) return;
  el.innerHTML = '';
  if (items.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'px-2 py-4 text-center text-xs text-[var(--text-muted)]';
    empty.textContent = 'No items yet.';
    el.appendChild(empty);
    return;
  }
  items.forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    const active = item.slug === selectedSlug;
    btn.className = `btn-press w-full rounded-2xl px-3 py-2.5 text-left transition-colors ${
      active
        ? 'liquid-recess border-[var(--accent-border)] text-[var(--text)]'
        : 'text-[var(--text-muted)] hover:bg-[var(--surface-muted)]/60 hover:text-[var(--text)]'
    }`;
    const lockPrefix = item.locked ? '🔒 ' : '';
    btn.innerHTML = `<div class="truncate text-xs font-semibold text-[var(--text)]">${lockPrefix}${esc(item.title || item.slug)}</div><div class="truncate font-mono text-[11px] text-[var(--text-muted)]">${esc(item.subtitle)}</div>`;
    btn.addEventListener('click', () => onSelect(item.slug));
    el.appendChild(btn);
  });
}

function renderMemberEditor() {
  renderSidebarList(
    'members-sidebar',
    state.members.map((m) => ({
      slug: m.slug,
      title: m.name,
      subtitle: m.role || m.slug,
      locked: state.mode === 'github' && !canEditMember(state.actor, m.slug),
    })),
    state.selectedMemberSlug,
    (slug) => {
      state.selectedMemberSlug = slug;
      renderMemberEditor();
    }
  );

  const root = $('member-editor');
  if (!root) return;
  const m = state.members.find((x) => x.slug === state.selectedMemberSlug);
  if (!m) {
    root.innerHTML = `<div class="liquid-glass rounded-3xl p-8 text-center text-sm text-[var(--text-muted)]">Select a member or click <strong>+ Add Member</strong>.</div>`;
    return;
  }

  const avatarUrl = getPreviewUrl(m.avatar, m.avatarPreviewUrl, 'members');
  const mInitials = m.name
    .split(' ')
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase() || '?';

  root.innerHTML = `
    <div class="space-y-5">
      <div class="liquid-glass flex flex-wrap items-center justify-between gap-3 rounded-3xl p-5">
        <div>
          <span class="font-mono text-[11px] text-[var(--accent)]">src/content/members/${esc(m.slug)}.yaml</span>
          <h2 class="text-lg font-semibold text-[var(--text)]">${esc(m.name || 'New Member')}</h2>
        </div>
        <button type="button" id="delete-member-btn" class="btn-press rounded-full border border-red-500/35 bg-red-500/10 px-4 py-1.5 text-xs font-medium text-red-600 dark:text-red-300">
          Delete Member
        </button>
      </div>

      <div class="liquid-glass space-y-4 rounded-3xl p-5 sm:p-6">
        <h3 class="text-sm font-semibold text-[var(--text)]">Profile Picture (Optional)</h3>
        <div class="flex flex-wrap items-center gap-4">
          <div class="liquid-recess flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl font-mono text-base font-bold text-[var(--accent)]">
            ${avatarUrl ? `<img src="${esc(avatarUrl)}" alt="${esc(m.avatarAlt || m.name)}" class="h-full w-full object-cover" />` : mInitials}
          </div>
          <div class="min-w-0 flex-1 space-y-2">
            <input id="m-avatar-file" type="file" accept="image/*" hidden />
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" id="m-avatar-upload" class="btn-press liquid-recess rounded-full px-4 py-1.5 text-xs font-medium text-[var(--text)]">
                ${avatarUrl ? 'Replace Photo' : 'Upload Photo'}
              </button>
              ${avatarUrl ? `<button type="button" id="m-avatar-remove" class="btn-press rounded-full border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs text-red-500">Remove</button>` : ''}
              <span class="font-mono text-[11px] text-[var(--text-muted)]">Auto-compressed (max 512px WebP)</span>
            </div>
            <input data-m="avatarAlt" type="text" placeholder="Photo alt text (optional, defaults to name)" value="${esc(m.avatarAlt ?? '')}" class="${INPUT_CLS} text-xs" />
          </div>
        </div>
      </div>

      <div class="liquid-glass space-y-4 rounded-3xl p-5 sm:p-6">
        <h3 class="text-sm font-semibold text-[var(--text)]">Identity &amp; Card Summary</h3>
        <div class="grid gap-4 sm:grid-cols-2">
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Name *</label>
            <input data-m="name" type="text" value="${esc(m.name)}" class="${INPUT_CLS}" />
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Slug (URL &amp; filename) *</label>
            <input data-m="slug" type="text" value="${esc(m.slug)}" class="${INPUT_CLS} font-mono" />
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Role *</label>
            <input data-m="role" type="text" value="${esc(m.role)}" class="${INPUT_CLS}" />
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Handle (optional)</label>
            <input data-m="handle" type="text" value="${esc(m.handle ?? '')}" placeholder="@handle" class="${INPUT_CLS} font-mono" />
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Location (optional)</label>
            <input data-m="location" type="text" value="${esc(m.location ?? '')}" class="${INPUT_CLS}" />
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div class="space-y-1">
              <label class="${LABEL_CLS}">Joined Year</label>
              <input data-m="joinedYear" type="number" value="${m.joinedYear}" class="${INPUT_CLS} font-mono" />
            </div>
            <div class="space-y-1">
              <label class="${LABEL_CLS}">Sort Order</label>
              <input data-m="order" type="number" value="${m.order}" class="${INPUT_CLS} font-mono" />
            </div>
          </div>
        </div>

        <div class="space-y-1">
          <label class="${LABEL_CLS}">Short Bio (for laconic member card)</label>
          <input data-m="shortBio" type="text" value="${esc(m.shortBio ?? '')}" class="${INPUT_CLS}" />
        </div>

        <div class="space-y-1">
          <label class="${LABEL_CLS}">Full Bio (shown on member page) *</label>
          <textarea data-m="bio" rows="3" class="${INPUT_CLS}">${esc(m.bio)}</textarea>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Focus Areas (comma-separated, min 1) *</label>
            <input data-m-csv="focusAreas" type="text" value="${esc(m.focusAreas.join(', '))}" class="${INPUT_CLS}" />
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Tech Stack (comma-separated)</label>
            <input data-m-csv="techStack" type="text" value="${esc(m.techStack.join(', '))}" class="${INPUT_CLS}" />
          </div>
        </div>
      </div>

      <div class="liquid-glass space-y-4 rounded-3xl p-5 sm:p-6">
        <h3 class="text-sm font-semibold text-[var(--text)]">Links</h3>
        <div class="grid gap-3 sm:grid-cols-2">
          ${(['github', 'linkedin', 'website', 'itchio', 'x', 'email'] as const)
            .map(
              (k) => `<div class="space-y-1">
              <label class="${LABEL_CLS}">${k}</label>
              <input data-m-link="${k}" type="${k === 'email' ? 'email' : 'url'}" value="${esc(m.links[k] ?? '')}" placeholder="${k === 'email' ? 'name@example.com' : 'https://...'}" class="${INPUT_CLS} font-mono text-xs" />
            </div>`
            )
            .join('')}
        </div>
      </div>

      <div class="liquid-glass space-y-4 rounded-3xl p-5 sm:p-6">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-semibold text-[var(--text)]">Education</h3>
          <button type="button" id="m-add-edu" class="btn-press liquid-recess rounded-full px-3 py-1 text-xs font-medium text-[var(--text)]">+ Add</button>
        </div>
        <div id="m-edu-list" class="space-y-3"></div>

        <div class="flex items-center justify-between border-t border-[var(--border)] pt-4">
          <h3 class="text-sm font-semibold text-[var(--text)]">Languages</h3>
          <button type="button" id="m-add-lang" class="btn-press liquid-recess rounded-full px-3 py-1 text-xs font-medium text-[var(--text)]">+ Add</button>
        </div>
        <div id="m-lang-list" class="space-y-2"></div>

        <div class="flex items-center justify-between border-t border-[var(--border)] pt-4">
          <h3 class="text-sm font-semibold text-[var(--text)]">Story Paragraphs</h3>
          <button type="button" id="m-add-story" class="btn-press liquid-recess rounded-full px-3 py-1 text-xs font-medium text-[var(--text)]">+ Add</button>
        </div>
        <div id="m-story-list" class="space-y-2"></div>

        <div class="flex items-center justify-between border-t border-[var(--border)] pt-4">
          <h3 class="text-sm font-semibold text-[var(--text)]">Hobbies &amp; Interests</h3>
          <button type="button" id="m-add-hobby" class="btn-press liquid-recess rounded-full px-3 py-1 text-xs font-medium text-[var(--text)]">+ Add</button>
        </div>
        <div id="m-hobby-list" class="space-y-2"></div>
      </div>
    </div>
  `;

  root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-m]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const key = inp.dataset.m as keyof MemberRecord;
      if (key === 'joinedYear' || key === 'order') {
        (m[key] as number) = parseInt(inp.value, 10) || 0;
      } else if (key === 'slug') {
        const next = slugify(inp.value);
        if (next && next !== m.slug) {
          if (m.originalSlug && !state.members.some((x) => x !== m && x.slug === m.originalSlug)) {
            state.deletedFiles.add(`src/content/members/${m.originalSlug}.yaml`);
          }
          const prev = m.slug;
          m.slug = next;
          state.selectedMemberSlug = next;
          state.projects.forEach((p) =>
            p.members.forEach((pm) => {
              if (pm.member === prev) pm.member = next;
            })
          );
          state.updates.forEach((u) => {
            u.authors = u.authors.map((a) => (a === prev ? next : a));
          });
        }
      } else {
        (m[key] as string) = inp.value;
      }
      markDirty();
      renderSidebarList(
        'members-sidebar',
        state.members.map((x) => ({ slug: x.slug, title: x.name, subtitle: x.role || x.slug })),
        state.selectedMemberSlug,
        (slug) => {
          state.selectedMemberSlug = slug;
          renderMemberEditor();
        }
      );
    });
  });

  root.querySelectorAll<HTMLInputElement>('[data-m-csv]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const key = inp.dataset.mCsv as 'focusAreas' | 'techStack';
      m[key] = inp.value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      markDirty();
    });
  });

  root.querySelectorAll<HTMLInputElement>('[data-m-link]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const key = inp.dataset.mLink as keyof MemberRecord['links'];
      const val = inp.value.trim();
      if (val) m.links[key] = val;
      else delete m.links[key];
      markDirty();
    });
  });

  const renderSubLists = () => {
    const eduList = $('m-edu-list')!;
    eduList.innerHTML = '';
    m.education.forEach((edu, idx) => {
      const row = document.createElement('div');
      row.className = 'liquid-recess grid gap-2 rounded-2xl p-3 sm:grid-cols-3';
      row.innerHTML = `
        <input type="text" placeholder="Degree" value="${esc(edu.degree)}" class="${INPUT_CLS} text-xs" data-f="degree" />
        <input type="text" placeholder="Institution" value="${esc(edu.institution)}" class="${INPUT_CLS} text-xs" data-f="institution" />
        <div class="flex gap-2">
          <input type="text" placeholder="Period" value="${esc(edu.period)}" class="${INPUT_CLS} text-xs" data-f="period" />
          <button type="button" class="btn-press rounded-lg px-2.5 text-xs text-red-500">×</button>
        </div>
        <input type="text" placeholder="Optional note" value="${esc(edu.note ?? '')}" class="${INPUT_CLS} text-xs sm:col-span-3" data-f="note" />
      `;
      row.querySelectorAll<HTMLInputElement>('input').forEach((i) => {
        i.addEventListener('input', () => {
          (edu as unknown as Record<string, string>)[i.dataset.f!] = i.value;
          markDirty();
        });
      });
      row.querySelector('button')!.addEventListener('click', () => {
        m.education.splice(idx, 1);
        markDirty();
        renderSubLists();
      });
      eduList.appendChild(row);
    });

    const langList = $('m-lang-list')!;
    langList.innerHTML = '';
    m.languages.forEach((lang, idx) => {
      const row = document.createElement('div');
      row.className = 'flex gap-2';
      row.innerHTML = `
        <input type="text" placeholder="Language" value="${esc(lang.name)}" class="${INPUT_CLS} text-xs" data-f="name" />
        <input type="text" placeholder="Level (e.g. Native, C1)" value="${esc(lang.level)}" class="${INPUT_CLS} text-xs" data-f="level" />
        <button type="button" class="btn-press liquid-recess rounded-xl px-3 text-xs text-red-500">×</button>
      `;
      row.querySelectorAll<HTMLInputElement>('input').forEach((i) => {
        i.addEventListener('input', () => {
          (lang as unknown as Record<string, string>)[i.dataset.f!] = i.value;
          markDirty();
        });
      });
      row.querySelector('button')!.addEventListener('click', () => {
        m.languages.splice(idx, 1);
        markDirty();
        renderSubLists();
      });
      langList.appendChild(row);
    });

    const storyList = $('m-story-list')!;
    storyList.innerHTML = '';
    m.story.forEach((para, idx) => {
      const row = document.createElement('div');
      row.className = 'flex gap-2';
      row.innerHTML = `
        <textarea rows="2" class="${INPUT_CLS} text-xs">${esc(para)}</textarea>
        <button type="button" class="btn-press liquid-recess self-start rounded-xl px-3 py-2 text-xs text-red-500">×</button>
      `;
      row.querySelector('textarea')!.addEventListener('input', (e) => {
        m.story[idx] = (e.target as HTMLTextAreaElement).value;
        markDirty();
      });
      row.querySelector('button')!.addEventListener('click', () => {
        m.story.splice(idx, 1);
        markDirty();
        renderSubLists();
      });
      storyList.appendChild(row);
    });

    const hobbyList = $('m-hobby-list')!;
    hobbyList.innerHTML = '';
    m.hobbies.forEach((h, idx) => {
      const row = document.createElement('div');
      row.className = 'flex flex-col gap-2 sm:flex-row';
      row.innerHTML = `
        <input type="text" placeholder="Title" value="${esc(h.title)}" class="${INPUT_CLS} text-xs sm:w-48" data-f="title" />
        <input type="text" placeholder="Description" value="${esc(h.description)}" class="${INPUT_CLS} text-xs" data-f="description" />
        <button type="button" class="btn-press liquid-recess rounded-xl px-3 py-2 text-xs text-red-500">×</button>
      `;
      row.querySelectorAll<HTMLInputElement>('input').forEach((i) => {
        i.addEventListener('input', () => {
          (h as unknown as Record<string, string>)[i.dataset.f!] = i.value;
          markDirty();
        });
      });
      row.querySelector('button')!.addEventListener('click', () => {
        m.hobbies.splice(idx, 1);
        markDirty();
        renderSubLists();
      });
      hobbyList.appendChild(row);
    });
  };

  renderSubLists();

  $('m-add-edu')!.addEventListener('click', () => {
    m.education.push({ degree: '', institution: '', period: '', note: '' });
    markDirty();
    renderSubLists();
  });
  $('m-add-lang')!.addEventListener('click', () => {
    m.languages.push({ name: '', level: '' });
    markDirty();
    renderSubLists();
  });
  $('m-add-story')!.addEventListener('click', () => {
    m.story.push('');
    markDirty();
    renderSubLists();
  });
  $('m-add-hobby')!.addEventListener('click', () => {
    m.hobbies.push({ title: '', description: '' });
    markDirty();
    renderSubLists();
  });

  $('m-avatar-upload')!.addEventListener('click', () => $<HTMLInputElement>('m-avatar-file')!.click());
  $<HTMLInputElement>('m-avatar-file')!.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      const processed = await processImageFile(file, 512);
      const repoPath = `src/assets/members/${m.slug || 'member'}-avatar.${processed.ext}`;
      if (m.avatar && m.avatar.startsWith('../../assets/members/')) {
        const oldPath = resolveAssetRepoPath(m.avatar, 'members');
        if (oldPath !== repoPath) state.deletedFiles.add(oldPath);
      }
      state.pendingUploads.set(repoPath, {
        base64: processed.base64,
        mime: processed.mime,
        size: processed.size,
        objectUrl: processed.objectUrl,
      });
      m.avatar = `../../assets/members/${repoPath.split('/').pop()}`;
      m.avatarPreviewUrl = processed.objectUrl;
      if (!m.avatarAlt) m.avatarAlt = m.name || 'Member photo';
      markDirty();
      setBanner(`Avatar compressed and staged (${(processed.size / 1024).toFixed(0)} KB).`, 'success');
      renderMemberEditor();
    } catch (err) {
      setBanner((err as Error).message, 'error');
    }
  });
  $('m-avatar-remove')?.addEventListener('click', () => {
    if (m.avatar && m.avatar.startsWith('../../assets/members/')) {
      const repoPath = resolveAssetRepoPath(m.avatar, 'members');
      state.pendingUploads.delete(repoPath);
      state.deletedFiles.add(repoPath);
    }
    m.avatar = '';
    m.avatarPreviewUrl = '';
    m.avatarAlt = '';
    markDirty();
    renderMemberEditor();
  });

  $('delete-member-btn')!.addEventListener('click', () => {
    const usedInProjects = state.projects.filter((p) => p.members.some((pm) => pm.member === m.slug));
    if (usedInProjects.length > 0) {
      setBanner(
        `Cannot delete "${m.name}": still credited on ${usedInProjects.map((p) => p.title).join(', ')}. Reassign or remove from those projects first.`,
        'error'
      );
      return;
    }
    if (m.originalSlug) state.deletedFiles.add(`src/content/members/${m.originalSlug}.yaml`);
    state.members = state.members.filter((x) => x !== m);
    state.selectedMemberSlug = state.members[0]?.slug ?? '';
    markDirty();
    renderMemberEditor();
  });

  if (state.mode === 'github' && !state.actor.isAdmin) {
    if (!canEditMember(state.actor, m.slug)) {
      applyReadOnlyLock(
        root,
        `Locked: Only ${m.name} or @${state.auth.owner} can edit this profile.`
      );
    } else {
      const delBtn = $('delete-member-btn');
      if (delBtn) delBtn.hidden = true;
      const slugInp = root.querySelector<HTMLInputElement>('[data-m="slug"]');
      if (slugInp) {
        slugInp.disabled = true;
        slugInp.title = 'Only repository admin can change member slugs.';
      }
      const ghInp = root.querySelector<HTMLInputElement>('[data-m-link="github"]');
      if (ghInp) {
        ghInp.disabled = true;
        ghInp.title = 'GitHub link controls login identity and cannot be changed here.';
      }
    }
  }
}

function renderProjectEditor() {
  renderSidebarList(
    'projects-sidebar',
    state.projects.map((p) => ({
      slug: p.slug,
      title: p.title,
      subtitle: `${p.category} · ${p.year}`,
      locked: state.mode === 'github' && !canEditProject(state.actor, p, !p.originalSlug),
    })),
    state.selectedProjectSlug,
    (slug) => {
      state.selectedProjectSlug = slug;
      renderProjectEditor();
    }
  );

  const root = $('project-editor');
  if (!root) return;
  const p = state.projects.find((x) => x.slug === state.selectedProjectSlug);
  if (!p) {
    root.innerHTML = `<div class="liquid-glass rounded-3xl p-8 text-center text-sm text-[var(--text-muted)]">Select a project or click <strong>+ Add Project</strong>.</div>`;
    return;
  }

  const coverUrl = getPreviewUrl(p.coverImage, p.coverPreviewUrl, 'projects');

  root.innerHTML = `
    <div class="space-y-5">
      <div class="liquid-glass flex flex-wrap items-center justify-between gap-3 rounded-3xl p-5">
        <div>
          <span class="font-mono text-[11px] text-[var(--accent)]">src/content/projects/${esc(p.slug)}.md</span>
          <h2 class="text-lg font-semibold text-[var(--text)]">${esc(p.title || 'New Project')}</h2>
        </div>
        <button type="button" id="delete-project-btn" class="btn-press rounded-full border border-red-500/35 bg-red-500/10 px-4 py-1.5 text-xs font-medium text-red-600 dark:text-red-300">
          Delete Project
        </button>
      </div>

      <div class="liquid-glass space-y-4 rounded-3xl p-5 sm:p-6">
        <h3 class="text-sm font-semibold text-[var(--text)]">Project Details</h3>
        <div class="grid gap-4 sm:grid-cols-2">
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Title *</label>
            <input data-p="title" type="text" value="${esc(p.title)}" class="${INPUT_CLS}" />
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Slug (URL &amp; filename) *</label>
            <input data-p="slug" type="text" value="${esc(p.slug)}" class="${INPUT_CLS} font-mono" />
          </div>
        </div>

        <div class="space-y-1">
          <div class="flex justify-between">
            <label class="${LABEL_CLS}">Tagline (max 160 chars) *</label>
            <span id="p-tagline-len" class="font-mono text-[11px] text-[var(--text-muted)]">${p.tagline.length}/160</span>
          </div>
          <input data-p="tagline" type="text" maxlength="160" value="${esc(p.tagline)}" class="${INPUT_CLS}" />
        </div>

        <div class="grid gap-4 sm:grid-cols-4">
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Category</label>
            <select data-p="category" class="${INPUT_CLS}">
              ${(['games', 'apps', 'web-ai'] as const)
                .map((c) => `<option value="${c}" ${p.category === c ? 'selected' : ''}>${c}</option>`)
                .join('')}
            </select>
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Ownership</label>
            <select data-p="ownership" class="${INPUT_CLS}">
              ${(['member', 'collective', 'startup'] as const)
                .map((o) => `<option value="${o}" ${p.ownership === o ? 'selected' : ''}>${o}</option>`)
                .join('')}
            </select>
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Status</label>
            <select data-p="status" class="${INPUT_CLS}">
              ${(['active', 'shipped', 'in-development', 'archived'] as const)
                .map((s) => `<option value="${s}" ${p.status === s ? 'selected' : ''}>${s}</option>`)
                .join('')}
            </select>
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Year</label>
            <input data-p="year" type="number" value="${p.year}" class="${INPUT_CLS} font-mono" />
          </div>
        </div>

        <div class="grid gap-4 sm:grid-cols-3">
          <div class="space-y-1 sm:col-span-2">
            <label class="${LABEL_CLS}">Ownership Note (optional)</label>
            <input data-p="ownershipNote" type="text" value="${esc(p.ownershipNote ?? '')}" class="${INPUT_CLS}" />
          </div>
          <div class="flex items-end gap-3">
            <label class="flex items-center gap-2 text-xs text-[var(--text)]">
              <input id="p-featured" type="checkbox" ${p.featured ? 'checked' : ''} />
              <span>Featured</span>
            </label>
            <input data-p="featuredOrder" type="number" placeholder="Order" value="${p.featuredOrder ?? ''}" class="${INPUT_CLS} w-20 font-mono text-xs" />
          </div>
        </div>

        <div class="grid gap-4 sm:grid-cols-3">
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Tech Stack (comma-separated, min 1) *</label>
            <input id="p-tech" type="text" value="${esc(p.techStack.join(', '))}" class="${INPUT_CLS}" />
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Version Tag (optional, e.g. v1.2)</label>
            <input data-p="version" type="text" placeholder="v1.0" value="${esc(p.version ?? '')}" class="${INPUT_CLS} font-mono text-xs" />
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Looking For Roles (comma-separated)</label>
            <input id="p-looking" type="text" placeholder="Sound Designer, 2D Artist" value="${esc(p.lookingFor.join(', '))}" class="${INPUT_CLS} text-xs" />
          </div>
        </div>

        <div class="space-y-1">
          <label class="${LABEL_CLS}">Interactive Demo Embed URL (optional HTML5 / itch embed)</label>
          <input data-p="demoEmbedUrl" type="url" placeholder="https://..." value="${esc(p.demoEmbedUrl ?? '')}" class="${INPUT_CLS} font-mono text-xs" />
        </div>
      </div>

      <div class="liquid-glass space-y-4 rounded-3xl p-5 sm:p-6">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-semibold text-[var(--text)]">Assigned Members *</h3>
          <button type="button" id="p-add-member" class="btn-press liquid-recess rounded-full px-3 py-1 text-xs font-medium text-[var(--text)]">+ Assign Member</button>
        </div>
        <div id="p-members-list" class="space-y-2"></div>
      </div>

      <div class="liquid-glass space-y-4 rounded-3xl p-5 sm:p-6">
        <h3 class="text-sm font-semibold text-[var(--text)]">Cover Image &amp; Gallery</h3>
        <div class="grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
          <div class="liquid-recess overflow-hidden rounded-2xl">
            ${coverUrl ? `<img src="${esc(coverUrl)}" alt="" class="aspect-video w-full object-cover" />` : `<div class="flex aspect-video items-center justify-center text-xs text-[var(--text-muted)]">No cover</div>`}
          </div>
          <div class="space-y-2.5">
            <input id="p-cover-file" type="file" accept="image/*" hidden />
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" id="p-cover-upload" class="btn-press liquid-recess rounded-full px-4 py-1.5 text-xs font-medium text-[var(--text)]">Upload Cover Image</button>
              <span class="font-mono text-[11px] text-[var(--text-muted)]">${esc(p.coverImage)}</span>
            </div>
            <input data-p="coverAlt" type="text" placeholder="Cover alt description *" value="${esc(p.coverAlt)}" class="${INPUT_CLS} text-xs" />
          </div>
        </div>

        <div class="border-t border-[var(--border)] pt-4">
          <div class="mb-2 flex items-center justify-between">
            <span class="text-xs font-medium text-[var(--text)]">Gallery Screenshots</span>
            <div>
              <input id="p-gallery-file" type="file" accept="image/*" multiple hidden />
              <button type="button" id="p-gallery-upload" class="btn-press liquid-recess rounded-full px-3 py-1 text-xs font-medium text-[var(--text)]">+ Upload Images</button>
            </div>
          </div>
          <div id="p-gallery-list" class="space-y-2"></div>
        </div>
      </div>

      <div class="liquid-glass space-y-4 rounded-3xl p-5 sm:p-6">
        <h3 class="text-sm font-semibold text-[var(--text)]">Links &amp; Markdown Body</h3>
        <div class="grid gap-3 sm:grid-cols-2">
          ${(['live', 'telegram', 'github', 'itchio', 'appStore', 'playStore', 'website', 'video'] as const)
            .map(
              (k) => `<div class="space-y-1">
              <label class="${LABEL_CLS}">${k}</label>
              <input data-p-link="${k}" type="url" value="${esc(p.links[k] ?? '')}" placeholder="https://..." class="${INPUT_CLS} font-mono text-xs" />
            </div>`
            )
            .join('')}
        </div>
        <div class="space-y-1">
          <label class="${LABEL_CLS}">Markdown Description</label>
          <textarea data-p="body" rows="8" class="${INPUT_CLS} font-mono text-xs">${esc(p.body)}</textarea>
        </div>
      </div>
    </div>
  `;

  root.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('[data-p]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const key = inp.dataset.p as keyof ProjectRecord;
      if (key === 'year') {
        p.year = parseInt(inp.value, 10) || new Date().getFullYear();
      } else if (key === 'featuredOrder') {
        p.featuredOrder = inp.value ? parseInt(inp.value, 10) : undefined;
      } else if (key === 'slug') {
        const next = slugify(inp.value);
        if (next && next !== p.slug) {
          const prev = p.slug;
          if (p.originalSlug && !state.projects.some((x) => x !== p && x.slug === p.originalSlug)) {
            state.deletedFiles.add(`src/content/projects/${p.originalSlug}.md`);
          }
          p.slug = next;
          state.selectedProjectSlug = next;
          if (state.site?.home) {
            state.site.home.featuredProjectSlugs = (state.site.home.featuredProjectSlugs ?? []).map((s) =>
              s === prev ? next : s
            );
            state.site.home.heroProjectSlugs = (state.site.home.heroProjectSlugs ?? []).map((s) =>
              s === prev ? next : s
            );
          }
          renderHomepageEditor();
        }
      } else {
        (p[key] as string) = inp.value;
      }
      if (key === 'tagline') {
        const len = $('p-tagline-len');
        if (len) len.textContent = `${p.tagline.length}/160`;
      }
      markDirty();
      renderSidebarList(
        'projects-sidebar',
        state.projects.map((x) => ({ slug: x.slug, title: x.title, subtitle: `${x.category} · ${x.year}` })),
        state.selectedProjectSlug,
        (slug) => {
          state.selectedProjectSlug = slug;
          renderProjectEditor();
        }
      );
    });
  });

  $<HTMLInputElement>('p-featured')!.addEventListener('change', (e) => {
    p.featured = (e.target as HTMLInputElement).checked;
    markDirty();
  });

  $<HTMLInputElement>('p-tech')!.addEventListener('input', (e) => {
    p.techStack = (e.target as HTMLInputElement).value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    markDirty();
  });

  $<HTMLInputElement>('p-looking')!.addEventListener('input', (e) => {
    p.lookingFor = (e.target as HTMLInputElement).value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    markDirty();
  });

  root.querySelectorAll<HTMLInputElement>('[data-p-link]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const k = inp.dataset.pLink as keyof ProjectRecord['links'];
      const val = inp.value.trim();
      if (val) p.links[k] = val;
      else delete p.links[k];
      markDirty();
    });
  });

  const baseProjSnapshot = p.originalSlug
    ? state.baseProjects.find((x) => x.slug === p.originalSlug)
    : undefined;
  const lockedCoAuthors = new Set(
    state.mode === 'github' && !state.actor.isAdmin && baseProjSnapshot
      ? baseProjSnapshot.members.map((bm) => bm.member)
      : []
  );

  const renderAssignedMembers = () => {
    const list = $('p-members-list')!;
    list.innerHTML = '';
    p.members.forEach((pm, idx) => {
      const row = document.createElement('div');
      row.className = 'flex flex-col gap-2 sm:flex-row';
      const isProtectedCoAuthor = lockedCoAuthors.has(pm.member);
      const opts = state.members
        .map(
          (m) =>
            `<option value="${esc(m.slug)}" ${pm.member === m.slug ? 'selected' : ''}>${esc(m.name)} (${esc(m.slug)})</option>`
        )
        .join('');
      row.innerHTML = `
        <select ${isProtectedCoAuthor ? 'disabled' : ''} class="${INPUT_CLS} text-xs sm:w-56">${opts}</select>
        <input type="text" placeholder="Role on project" value="${esc(pm.role)}" class="${INPUT_CLS} text-xs" />
        <button type="button" ${isProtectedCoAuthor ? 'disabled title="Existing co-contributors cannot be removed by members"' : ''} class="btn-press liquid-recess rounded-xl px-3 py-2 text-xs text-red-500 disabled:opacity-35">×</button>
      `;
      row.querySelector('select')!.addEventListener('change', (e) => {
        pm.member = (e.target as HTMLSelectElement).value;
        markDirty();
      });
      row.querySelector('input')!.addEventListener('input', (e) => {
        pm.role = (e.target as HTMLInputElement).value;
        markDirty();
      });
      row.querySelector('button')!.addEventListener('click', () => {
        if (isProtectedCoAuthor) return;
        p.members.splice(idx, 1);
        markDirty();
        renderAssignedMembers();
      });
      list.appendChild(row);
    });
  };
  renderAssignedMembers();

  $('p-add-member')!.addEventListener('click', () => {
    const fallbackMember = state.members[0]?.slug ?? '';
    p.members.push({ member: fallbackMember, role: 'Contributor' });
    markDirty();
    renderAssignedMembers();
  });

  const renderGallery = () => {
    const list = $('p-gallery-list')!;
    list.innerHTML = '';
    p.gallery.forEach((g, idx) => {
      const url = getPreviewUrl(g.src, g.previewUrl, 'projects');
      const row = document.createElement('div');
      row.className = 'liquid-recess flex flex-wrap items-center gap-3 rounded-2xl p-3';
      row.innerHTML = `
        ${url && g.type !== 'video' ? `<img src="${esc(url)}" alt="" class="h-14 w-24 rounded-lg object-cover" />` : ''}
        <div class="min-w-0 flex-1 space-y-1.5">
          <input type="text" placeholder="Alt text *" value="${esc(g.alt)}" class="${INPUT_CLS} text-xs" data-f="alt" />
          <input type="text" placeholder="Caption (optional)" value="${esc(g.caption ?? '')}" class="${INPUT_CLS} text-xs" data-f="caption" />
        </div>
        <button type="button" class="btn-press rounded-xl px-3 py-2 text-xs text-red-500">×</button>
      `;
      row.querySelectorAll<HTMLInputElement>('input').forEach((i) => {
        i.addEventListener('input', () => {
          (g as unknown as Record<string, string>)[i.dataset.f!] = i.value;
          markDirty();
        });
      });
      row.querySelector('button')!.addEventListener('click', () => {
        p.gallery.splice(idx, 1);
        markDirty();
        renderGallery();
      });
      list.appendChild(row);
    });
  };
  renderGallery();

  const coverFile = $<HTMLInputElement>('p-cover-file')!;
  $('p-cover-upload')!.addEventListener('click', () => coverFile.click());
  coverFile.addEventListener('change', async () => {
    const file = coverFile.files?.[0];
    coverFile.value = '';
    if (!file) return;
    try {
      const processed = await processImageFile(file);
      const repoPath = `src/assets/projects/${p.slug}-cover-${Date.now().toString(36)}.${processed.ext}`;
      state.pendingUploads.set(repoPath, {
        base64: processed.base64,
        mime: processed.mime,
        size: processed.size,
        objectUrl: processed.objectUrl,
      });
      p.coverImage = `../../assets/projects/${repoPath.split('/').pop()}`;
      p.coverPreviewUrl = processed.objectUrl;
      if (!p.coverAlt) p.coverAlt = `${p.title} cover image`;
      markDirty();
      renderProjectEditor();
    } catch (err) {
      setBanner((err as Error).message, 'error');
    }
  });

  const galFile = $<HTMLInputElement>('p-gallery-file')!;
  $('p-gallery-upload')!.addEventListener('click', () => galFile.click());
  galFile.addEventListener('change', async () => {
    const files = Array.from(galFile.files ?? []);
    galFile.value = '';
    for (const file of files) {
      try {
        const processed = await processImageFile(file);
        const repoPath = `src/assets/projects/${p.slug}-gal-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}.${processed.ext}`;
        state.pendingUploads.set(repoPath, {
          base64: processed.base64,
          mime: processed.mime,
          size: processed.size,
          objectUrl: processed.objectUrl,
        });
        p.gallery.push({
          type: 'image',
          src: `../../assets/projects/${repoPath.split('/').pop()}`,
          previewUrl: processed.objectUrl,
          alt: `${p.title} screenshot`,
          caption: '',
        });
      } catch (err) {
        setBanner((err as Error).message, 'error');
      }
    }
    markDirty();
    renderGallery();
  });

  $('delete-project-btn')!.addEventListener('click', () => {
    const removedSlug = p.slug;
    if (p.originalSlug) state.deletedFiles.add(`src/content/projects/${p.originalSlug}.md`);
    state.projects = state.projects.filter((x) => x !== p);
    if (state.site?.home) {
      state.site.home.featuredProjectSlugs = (state.site.home.featuredProjectSlugs ?? []).filter(
        (s) => s !== removedSlug
      );
      state.site.home.heroProjectSlugs = (state.site.home.heroProjectSlugs ?? []).filter(
        (s) => s !== removedSlug
      );
    }
    state.selectedProjectSlug = state.projects[0]?.slug ?? '';
    markDirty();
    renderProjectEditor();
    renderHomepageEditor();
  });

  if (state.mode === 'github' && !state.actor.isAdmin) {
    if (!canEditProject(state.actor, p, !p.originalSlug)) {
      applyReadOnlyLock(
        root,
        `Locked: You are not listed as a contributor on "${p.title}".`
      );
    } else if (!canDeleteProject(state.actor, baseProjSnapshot)) {
      const delBtn = $('delete-project-btn');
      if (delBtn) delBtn.hidden = true;
      const slugInp = root.querySelector<HTMLInputElement>('[data-p="slug"]');
      if (slugInp) {
        slugInp.disabled = true;
        slugInp.title = 'Shared group project slugs cannot be renamed by a single contributor.';
      }
    }
  }
}

function renderNewsEditor() {
  renderSidebarList(
    'news-sidebar',
    state.updates.map((u) => ({
      slug: u.slug,
      title: u.title,
      subtitle: `${u.publishedAt} · ${u.type}${u.draft ? ' · draft' : ''}`,
      locked: state.mode === 'github' && !canEditUpdate(state.actor, u, !u.originalSlug),
    })),
    state.selectedUpdateSlug,
    (slug) => {
      state.selectedUpdateSlug = slug;
      renderNewsEditor();
    }
  );

  const root = $('news-editor');
  if (!root) return;
  const u = state.updates.find((x) => x.slug === state.selectedUpdateSlug);
  if (!u) {
    root.innerHTML = `<div class="liquid-glass rounded-3xl p-8 text-center text-sm text-[var(--text-muted)]">Select a post or click <strong>+ Add News Post</strong>.</div>`;
    return;
  }

  const coverUrl = getPreviewUrl(u.coverImage, u.coverPreviewUrl, 'updates');

  root.innerHTML = `
    <div class="space-y-5">
      <div class="liquid-glass flex flex-wrap items-center justify-between gap-3 rounded-3xl p-5">
        <div>
          <span class="font-mono text-[11px] text-[var(--accent)]">src/content/updates/${esc(u.slug)}.md</span>
          <h2 class="text-lg font-semibold text-[var(--text)]">${esc(u.title || 'New Post')}</h2>
        </div>
        <button type="button" id="delete-news-btn" class="btn-press rounded-full border border-red-500/35 bg-red-500/10 px-4 py-1.5 text-xs font-medium text-red-600 dark:text-red-300">
          Delete Post
        </button>
      </div>

      <div class="liquid-glass space-y-4 rounded-3xl p-5 sm:p-6">
        <div class="grid gap-4 sm:grid-cols-2">
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Title *</label>
            <input data-u="title" type="text" value="${esc(u.title)}" class="${INPUT_CLS}" />
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Slug *</label>
            <input data-u="slug" type="text" value="${esc(u.slug)}" class="${INPUT_CLS} font-mono" />
          </div>
        </div>

        <div class="space-y-1">
          <div class="flex justify-between">
            <label class="${LABEL_CLS}">Description (max 200 chars) *</label>
            <span id="u-desc-len" class="font-mono text-[11px] text-[var(--text-muted)]">${u.description.length}/200</span>
          </div>
          <textarea data-u="description" rows="2" maxlength="200" class="${INPUT_CLS}">${esc(u.description)}</textarea>
        </div>

        <div class="grid gap-4 sm:grid-cols-4">
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Published Date *</label>
            <input data-u="publishedAt" type="date" value="${esc(u.publishedAt)}" class="${INPUT_CLS} font-mono" />
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Type</label>
            <select data-u="type" class="${INPUT_CLS}">
              ${(['devlog', 'launch', 'technical', 'milestone'] as const)
                .map((t) => `<option value="${t}" ${u.type === t ? 'selected' : ''}>${t}</option>`)
                .join('')}
            </select>
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Related Project (optional)</label>
            <select data-u="relatedProject" class="${INPUT_CLS}">
              <option value="">None</option>
              ${state.projects
                .map((p) => `<option value="${esc(p.slug)}" ${u.relatedProject === p.slug ? 'selected' : ''}>${esc(p.title)}</option>`)
                .join('')}
            </select>
          </div>
          <div class="flex items-end pb-2">
            <label class="flex items-center gap-2 text-xs text-[var(--text)]">
              <input id="u-draft" type="checkbox" ${u.draft ? 'checked' : ''} />
              <span>Draft (hidden)</span>
            </label>
          </div>
        </div>

        <div class="space-y-1.5">
          <label class="${LABEL_CLS}">Authors (min 1) *</label>
          <div class="flex flex-wrap gap-2">
            ${state.members
              .map(
                (m) => `<label class="liquid-recess flex cursor-pointer items-center gap-2 rounded-full px-3 py-1 text-xs text-[var(--text)]">
                  <input type="checkbox" data-u-author="${esc(m.slug)}" ${u.authors.includes(m.slug) ? 'checked' : ''} />
                  <span>${esc(m.name)}</span>
                </label>`
              )
              .join('')}
          </div>
        </div>

        <div class="space-y-1">
          <label class="${LABEL_CLS}">Tags (comma-separated)</label>
          <input id="u-tags" type="text" value="${esc(u.tags.join(', '))}" class="${INPUT_CLS}" />
        </div>

        <div class="grid gap-4 border-t border-[var(--border)] pt-4 sm:grid-cols-[180px_minmax(0,1fr)]">
          <div class="liquid-recess overflow-hidden rounded-2xl">
            ${coverUrl ? `<img src="${esc(coverUrl)}" alt="" class="aspect-video w-full object-cover" />` : `<div class="flex aspect-video items-center justify-center text-xs text-[var(--text-muted)]">Optional cover</div>`}
          </div>
          <div class="space-y-2">
            <input id="u-cover-file" type="file" accept="image/*" hidden />
            <div class="flex flex-wrap gap-2">
              <button type="button" id="u-cover-upload" class="btn-press liquid-recess rounded-full px-3.5 py-1.5 text-xs font-medium text-[var(--text)]">Upload Cover</button>
              ${u.coverImage ? `<button type="button" id="u-cover-clear" class="btn-press rounded-full px-3 py-1.5 text-xs text-red-500">Remove Cover</button>` : ''}
            </div>
            <input data-u="coverAlt" type="text" placeholder="Cover alt description" value="${esc(u.coverAlt ?? '')}" class="${INPUT_CLS} text-xs" />
          </div>
        </div>

        <div class="space-y-1">
          <label class="${LABEL_CLS}">Markdown Body</label>
          <textarea data-u="body" rows="10" class="${INPUT_CLS} font-mono text-xs">${esc(u.body)}</textarea>
        </div>
      </div>
    </div>
  `;

  root.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('[data-u]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const key = inp.dataset.u as keyof UpdateRecord;
      if (key === 'slug') {
        const next = slugify(inp.value);
        if (next && next !== u.slug) {
          if (u.originalSlug && !state.updates.some((x) => x !== u && x.slug === u.originalSlug)) {
            state.deletedFiles.add(`src/content/updates/${u.originalSlug}.md`);
          }
          u.slug = next;
          state.selectedUpdateSlug = next;
        }
      } else {
        (u[key] as string) = inp.value;
      }
      if (key === 'description') {
        const len = $('u-desc-len');
        if (len) len.textContent = `${u.description.length}/200`;
      }
      markDirty();
      renderSidebarList(
        'news-sidebar',
        state.updates.map((x) => ({
          slug: x.slug,
          title: x.title,
          subtitle: `${x.publishedAt} · ${x.type}${x.draft ? ' · draft' : ''}`,
        })),
        state.selectedUpdateSlug,
        (slug) => {
          state.selectedUpdateSlug = slug;
          renderNewsEditor();
        }
      );
    });
  });

  $<HTMLInputElement>('u-draft')!.addEventListener('change', (e) => {
    u.draft = (e.target as HTMLInputElement).checked;
    markDirty();
  });

  root.querySelectorAll<HTMLInputElement>('[data-u-author]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const id = cb.dataset.uAuthor!;
      if (cb.checked && !u.authors.includes(id)) u.authors.push(id);
      if (!cb.checked) u.authors = u.authors.filter((a) => a !== id);
      markDirty();
    });
  });

  $<HTMLInputElement>('u-tags')!.addEventListener('input', (e) => {
    u.tags = (e.target as HTMLInputElement).value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    markDirty();
  });

  const uFile = $<HTMLInputElement>('u-cover-file')!;
  $('u-cover-upload')!.addEventListener('click', () => uFile.click());
  uFile.addEventListener('change', async () => {
    const file = uFile.files?.[0];
    uFile.value = '';
    if (!file) return;
    try {
      const processed = await processImageFile(file);
      const repoPath = `src/assets/updates/${u.slug}-cover-${Date.now().toString(36)}.${processed.ext}`;
      state.pendingUploads.set(repoPath, {
        base64: processed.base64,
        mime: processed.mime,
        size: processed.size,
        objectUrl: processed.objectUrl,
      });
      u.coverImage = `../../assets/updates/${repoPath.split('/').pop()}`;
      u.coverPreviewUrl = processed.objectUrl;
      if (!u.coverAlt) u.coverAlt = u.title;
      markDirty();
      renderNewsEditor();
    } catch (err) {
      setBanner((err as Error).message, 'error');
    }
  });

  $('u-cover-clear')?.addEventListener('click', () => {
    u.coverImage = '';
    u.coverPreviewUrl = '';
    u.coverAlt = '';
    markDirty();
    renderNewsEditor();
  });

  $('delete-news-btn')!.addEventListener('click', () => {
    if (u.originalSlug) state.deletedFiles.add(`src/content/updates/${u.originalSlug}.md`);
    state.updates = state.updates.filter((x) => x !== u);
    state.selectedUpdateSlug = state.updates[0]?.slug ?? '';
    markDirty();
    renderNewsEditor();
  });

  if (state.mode === 'github' && !state.actor.isAdmin) {
    const baseUpdSnapshot = u.originalSlug
      ? state.baseUpdates.find((x) => x.slug === u.originalSlug)
      : undefined;
    if (!canEditUpdate(state.actor, u, !u.originalSlug)) {
      applyReadOnlyLock(
        root,
        `Locked: Only listed authors or @${state.auth.owner} can edit "${u.title}".`
      );
    } else {
      if (!canDeleteUpdate(state.actor, baseUpdSnapshot)) {
        const delBtn = $('delete-news-btn');
        if (delBtn) delBtn.hidden = true;
      }
      if (state.actor.memberSlug) {
        const ownAuthorCb = root.querySelector<HTMLInputElement>(
          `[data-u-author="${CSS.escape(state.actor.memberSlug)}"]`
        );
        if (ownAuthorCb) {
          ownAuthorCb.disabled = true;
          ownAuthorCb.title = 'You must remain listed as an author on your own update.';
        }
      }
    }
  }
}

function renderHomepageEditor() {
  const root = $('homepage-editor');
  if (!root || !state.site) return;
  const s = state.site;
  const h = s.home;

  root.innerHTML = `
    <div class="grid gap-6 lg:grid-cols-2">
      <div class="liquid-glass space-y-4 rounded-3xl p-5 sm:p-6">
        <h2 class="text-base font-semibold text-[var(--text)]">Site Identity &amp; Links</h2>
        <div class="grid gap-4 sm:grid-cols-2">
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Site Name</label>
            <input data-s="name" type="text" value="${esc(s.name)}" class="${INPUT_CLS}" />
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Header Brand Name</label>
            <input data-s="shortName" type="text" value="${esc(s.shortName)}" class="${INPUT_CLS}" />
          </div>
        </div>
        <div class="space-y-1">
          <label class="${LABEL_CLS}">Default Meta Description / Tagline</label>
          <textarea data-s="tagline" rows="2" class="${INPUT_CLS}">${esc(s.tagline)}</textarea>
        </div>
        <div class="space-y-1">
          <label class="${LABEL_CLS}">Footer Ownership / About Note</label>
          <textarea data-s="independenceNote" rows="2" class="${INPUT_CLS}">${esc(s.independenceNote)}</textarea>
        </div>
        <div class="space-y-1">
          <label class="${LABEL_CLS}">GitHub Repository URL</label>
          <input data-s="githubOrg" type="url" value="${esc(s.githubOrg)}" class="${INPUT_CLS} font-mono text-xs" />
        </div>
        <div class="grid gap-3 sm:grid-cols-2">
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Contact Email (fallback intake)</label>
            <input data-s="contactEmail" type="email" value="${esc(s.contactEmail ?? '')}" class="${INPUT_CLS} font-mono text-xs" />
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Form Endpoint (optional Formspree/Worker URL)</label>
            <input data-s="contactFormEndpoint" type="url" placeholder="https://formspree.io/f/..." value="${esc(s.contactFormEndpoint ?? '')}" class="${INPUT_CLS} font-mono text-xs" />
          </div>
        </div>

        <div class="border-t border-[var(--border)] pt-3">
          <div class="mb-2 flex items-center justify-between">
            <span class="text-xs font-medium text-[var(--text)]">Footer Social Links</span>
            <button type="button" id="s-add-social" class="btn-press liquid-recess rounded-full px-3 py-1 text-xs text-[var(--text)]">+ Add Link</button>
          </div>
          <div id="s-socials-list" class="space-y-2"></div>
        </div>
      </div>

      <div class="liquid-glass space-y-4 rounded-3xl p-5 sm:p-6">
        <h2 class="text-base font-semibold text-[var(--text)]">Main Page Hero &amp; Sections (EN)</h2>
        <div class="grid gap-3 sm:grid-cols-3">
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Hero Prefix</label>
            <input data-h="heroTitlePrefix" type="text" value="${esc(h.heroTitlePrefix ?? 'Build')}" class="${INPUT_CLS}" />
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Hero Italic Accent</label>
            <input data-h="heroTitleItalic" type="text" value="${esc(h.heroTitleItalic ?? 'beyond')}" class="${INPUT_CLS}" />
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Hero Suffix</label>
            <input data-h="heroTitleSuffix" type="text" value="${esc(h.heroTitleSuffix ?? 'the brief')}" class="${INPUT_CLS}" />
          </div>
        </div>
        <div class="space-y-1">
          <label class="${LABEL_CLS}">Hero Subtitle (EN)</label>
          <textarea data-h="heroSubtitle" rows="2" class="${INPUT_CLS}">${esc(h.heroSubtitle)}</textarea>
        </div>
        <div class="grid gap-3 sm:grid-cols-2">
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Primary Button Label (EN)</label>
            <input data-h="primaryCtaLabel" type="text" value="${esc(h.primaryCtaLabel)}" class="${INPUT_CLS}" />
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Primary Button Path</label>
            <input data-h="primaryCtaHref" type="text" value="${esc(h.primaryCtaHref)}" class="${INPUT_CLS} font-mono text-xs" />
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Secondary Button Label (EN)</label>
            <input data-h="secondaryCtaLabel" type="text" value="${esc(h.secondaryCtaLabel)}" class="${INPUT_CLS}" />
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Secondary Button Path</label>
            <input data-h="secondaryCtaHref" type="text" value="${esc(h.secondaryCtaHref)}" class="${INPUT_CLS} font-mono text-xs" />
          </div>
        </div>

        <div class="grid gap-3 border-t border-[var(--border)] pt-3 sm:grid-cols-2">
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Featured Projects Limit</label>
            <input data-h="featuredLimit" type="number" min="1" max="12" value="${h.featuredLimit}" class="${INPUT_CLS} font-mono" />
          </div>
          <div class="flex flex-col justify-center gap-2 pt-2 text-xs text-[var(--text)]">
            <label class="flex items-center gap-2"><input type="checkbox" data-h-bool="showNowBuilding" ${h.showNowBuilding !== false ? 'checked' : ''} /> Show Now Building Strip</label>
            <label class="flex items-center gap-2"><input type="checkbox" data-h-bool="showLatestUpdate" ${h.showLatestUpdate ? 'checked' : ''} /> Show Latest Update</label>
            <label class="flex items-center gap-2"><input type="checkbox" data-h-bool="showBuilders" ${h.showBuilders ? 'checked' : ''} /> Show Collective / About Section</label>
            <label class="flex items-center gap-2"><input type="checkbox" data-h-bool="showBottomCta" ${h.showBottomCta ? 'checked' : ''} /> Show Bottom CTA</label>
          </div>
        </div>

        <div class="space-y-2 border-t border-[var(--border)] pt-3">
          <div class="grid gap-3 sm:grid-cols-2">
            <div class="space-y-1">
              <label class="${LABEL_CLS}">About Heading (EN)</label>
              <input data-h="aboutTitle" type="text" value="${esc(h.aboutTitle ?? 'More than a team.')}" class="${INPUT_CLS}" />
            </div>
            <div class="space-y-1">
              <label class="${LABEL_CLS}">About Italic Accent (EN)</label>
              <input data-h="aboutTitleItalic" type="text" value="${esc(h.aboutTitleItalic ?? 'A collective.')}" class="${INPUT_CLS}" />
            </div>
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">About Description (EN)</label>
            <textarea data-h="aboutBody" rows="2" class="${INPUT_CLS}">${esc(h.aboutBody ?? '')}</textarea>
          </div>
        </div>

        <div class="space-y-2 border-t border-[var(--border)] pt-3">
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Bottom CTA Title (EN)</label>
            <input data-h="ctaTitle" type="text" value="${esc(h.ctaTitle)}" class="${INPUT_CLS}" />
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Bottom CTA Description (EN)</label>
            <textarea data-h="ctaBody" rows="2" class="${INPUT_CLS}">${esc(h.ctaBody)}</textarea>
          </div>
          <div class="space-y-1">
            <label class="${LABEL_CLS}">Bottom CTA Button Label (EN)</label>
            <input data-h="ctaButtonLabel" type="text" value="${esc(h.ctaButtonLabel)}" class="${INPUT_CLS}" />
          </div>
        </div>
      </div>

      <div class="liquid-glass space-y-4 rounded-3xl p-5 sm:p-6 lg:col-span-2">
        <div>
          <h2 class="text-base font-semibold text-[var(--text)]">Main Page Projects Selection</h2>
          <p class="mt-0.5 text-xs text-[var(--text-muted)]">
            Choose and reorder which projects appear in the Hero Collage (up to 4 cards) and the Featured Projects Grid on the main page. Leaving a list empty falls back to Featured projects.
          </p>
        </div>
        <div class="grid gap-4 md:grid-cols-2">
          <div class="liquid-recess space-y-3 rounded-2xl p-4">
            <div class="flex items-center justify-between">
              <h3 class="font-mono text-xs font-semibold uppercase text-[var(--accent)]">Hero Collage (Top Right, max 4)</h3>
              <button type="button" id="h-hero-clear" class="text-[11px] text-[var(--text-muted)] hover:text-[var(--text)]">Clear</button>
            </div>
            <div id="h-hero-projects-list" class="space-y-1.5"></div>
          </div>
          <div class="liquid-recess space-y-3 rounded-2xl p-4">
            <div class="flex items-center justify-between">
              <h3 class="font-mono text-xs font-semibold uppercase text-[var(--accent)]">Featured Projects Section</h3>
              <button type="button" id="h-feat-clear" class="text-[11px] text-[var(--text-muted)] hover:text-[var(--text)]">Clear</button>
            </div>
            <div id="h-feat-projects-list" class="space-y-1.5"></div>
          </div>
        </div>
      </div>

      <div class="liquid-glass space-y-4 rounded-3xl p-5 sm:p-6 lg:col-span-2">
        <h2 class="text-base font-semibold text-[var(--text)]">Russian &amp; Turkish Main Page Copy</h2>
        <div class="grid gap-4 md:grid-cols-2">
          ${(['ru', 'tr'] as const)
            .map(
              (lang) => `<div class="liquid-recess space-y-3 rounded-2xl p-4">
              <h3 class="font-mono text-xs font-semibold uppercase text-[var(--accent)]">${lang}</h3>
              <div class="grid grid-cols-3 gap-2">
                <div class="space-y-1">
                  <label class="${LABEL_CLS}">Hero Prefix</label>
                  <input data-hi="${lang}:hero-title-prefix" type="text" value="${esc(h.i18n[lang]['hero-title-prefix'] ?? '')}" class="${INPUT_CLS} text-xs" />
                </div>
                <div class="space-y-1">
                  <label class="${LABEL_CLS}">Italic Word</label>
                  <input data-hi="${lang}:hero-title-italic" type="text" value="${esc(h.i18n[lang]['hero-title-italic'] ?? '')}" class="${INPUT_CLS} text-xs" />
                </div>
                <div class="space-y-1">
                  <label class="${LABEL_CLS}">Hero Suffix</label>
                  <input data-hi="${lang}:hero-title-suffix" type="text" value="${esc(h.i18n[lang]['hero-title-suffix'] ?? '')}" class="${INPUT_CLS} text-xs" />
                </div>
              </div>
              <div class="space-y-1">
                <label class="${LABEL_CLS}">Hero Subtitle</label>
                <textarea data-hi="${lang}:hero-subtitle" rows="2" class="${INPUT_CLS} text-xs">${esc(h.i18n[lang]['hero-subtitle'] ?? '')}</textarea>
              </div>
              <div class="grid grid-cols-2 gap-2">
                <div class="space-y-1">
                  <label class="${LABEL_CLS}">Primary CTA</label>
                  <input data-hi="${lang}:hero-cta-projects" type="text" value="${esc(h.i18n[lang]['hero-cta-projects'] ?? '')}" class="${INPUT_CLS} text-xs" />
                </div>
                <div class="space-y-1">
                  <label class="${LABEL_CLS}">Secondary CTA</label>
                  <input data-hi="${lang}:hero-cta-contact" type="text" value="${esc(h.i18n[lang]['hero-cta-contact'] ?? '')}" class="${INPUT_CLS} text-xs" />
                </div>
              </div>
              <div class="grid grid-cols-2 gap-2">
                <div class="space-y-1">
                  <label class="${LABEL_CLS}">About Heading</label>
                  <input data-hi="${lang}:about-title" type="text" value="${esc(h.i18n[lang]['about-title'] ?? '')}" class="${INPUT_CLS} text-xs" />
                </div>
                <div class="space-y-1">
                  <label class="${LABEL_CLS}">About Italic</label>
                  <input data-hi="${lang}:about-italic" type="text" value="${esc(h.i18n[lang]['about-italic'] ?? '')}" class="${INPUT_CLS} text-xs" />
                </div>
              </div>
              <div class="space-y-1">
                <label class="${LABEL_CLS}">About Body</label>
                <textarea data-hi="${lang}:about-body" rows="2" class="${INPUT_CLS} text-xs">${esc(h.i18n[lang]['about-body'] ?? '')}</textarea>
              </div>
              <div class="space-y-1">
                <label class="${LABEL_CLS}">Bottom CTA Title</label>
                <input data-hi="${lang}:cta-title" type="text" value="${esc(h.i18n[lang]['cta-title'] ?? '')}" class="${INPUT_CLS} text-xs" />
              </div>
              <div class="space-y-1">
                <label class="${LABEL_CLS}">Bottom CTA Body</label>
                <textarea data-hi="${lang}:cta-body" rows="2" class="${INPUT_CLS} text-xs">${esc(h.i18n[lang]['cta-body'] ?? '')}</textarea>
              </div>
            </div>`
            )
            .join('')}
        </div>
      </div>
    </div>
  `;

  const renderSlugPicker = (
    containerId: string,
    key: 'heroProjectSlugs' | 'featuredProjectSlugs',
    maxCount?: number
  ) => {
    const el = $(containerId);
    if (!el) return;
    const validSlugs = new Set(state.projects.map((p) => p.slug));
    h[key] = (h[key] ?? []).filter((slug) => validSlugs.has(slug));
    const selected = h[key]!;
    const bySlug = new Map(state.projects.map((p) => [p.slug, p]));

    el.innerHTML = '';

    // Selected items first (ordered), then unselected items
    const orderedSlugs = [
      ...selected,
      ...state.projects.map((p) => p.slug).filter((slug) => !selected.includes(slug)),
    ];

    orderedSlugs.forEach((slug) => {
      const proj = bySlug.get(slug);
      if (!proj) return;
      const selIdx = selected.indexOf(slug);
      const isSelected = selIdx !== -1;

      const row = document.createElement('div');
      row.className =
        'flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-solid)]/60 px-3 py-2 text-xs';
      row.innerHTML = `
        <label class="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
          <input type="checkbox" ${isSelected ? 'checked' : ''} />
          <span class="truncate font-medium text-[var(--text)]">${esc(proj.title)}</span>
          <span class="shrink-0 font-mono text-[10px] text-[var(--text-muted)]">${esc(proj.category)}</span>
        </label>
        <div class="flex shrink-0 items-center gap-1">
          ${
            isSelected
              ? `<span class="mr-1 font-mono text-[10px] text-[var(--accent)]">#${selIdx + 1}</span>
                 <button type="button" data-move="-1" ${selIdx === 0 ? 'disabled' : ''} class="liquid-recess rounded-md px-1.5 py-0.5 text-[11px] text-[var(--text)] disabled:opacity-35" aria-label="Move up">↑</button>
                 <button type="button" data-move="1" ${selIdx === selected.length - 1 ? 'disabled' : ''} class="liquid-recess rounded-md px-1.5 py-0.5 text-[11px] text-[var(--text)] disabled:opacity-35" aria-label="Move down">↓</button>`
              : ''
          }
        </div>
      `;

      row.querySelector<HTMLInputElement>('input')!.addEventListener('change', (e) => {
        const checked = (e.target as HTMLInputElement).checked;
        if (checked) {
          if (maxCount && h[key]!.length >= maxCount) {
            (e.target as HTMLInputElement).checked = false;
            setBanner(`Hero Collage supports at most ${maxCount} projects. Uncheck one first.`, 'error');
            return;
          }
          h[key] = [...h[key]!, slug];
        } else {
          h[key] = h[key]!.filter((s) => s !== slug);
        }
        markDirty();
        renderSlugPicker(containerId, key, maxCount);
      });

      row.querySelectorAll<HTMLButtonElement>('[data-move]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const dir = Number(btn.dataset.move);
          const nextIdx = selIdx + dir;
          if (nextIdx < 0 || nextIdx >= h[key]!.length) return;
          const copy = [...h[key]!];
          [copy[selIdx], copy[nextIdx]] = [copy[nextIdx], copy[selIdx]];
          h[key] = copy;
          markDirty();
          renderSlugPicker(containerId, key, maxCount);
        });
      });

      el.appendChild(row);
    });
  };

  renderSlugPicker('h-hero-projects-list', 'heroProjectSlugs', 4);
  renderSlugPicker('h-feat-projects-list', 'featuredProjectSlugs');

  $('h-hero-clear')?.addEventListener('click', () => {
    h.heroProjectSlugs = [];
    markDirty();
    renderSlugPicker('h-hero-projects-list', 'heroProjectSlugs', 4);
  });

  $('h-feat-clear')?.addEventListener('click', () => {
    h.featuredProjectSlugs = [];
    markDirty();
    renderSlugPicker('h-feat-projects-list', 'featuredProjectSlugs');
  });

  root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-s]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const k = inp.dataset.s as 'name' | 'shortName' | 'tagline' | 'independenceNote' | 'githubOrg' | 'contactEmail' | 'contactFormEndpoint';
      s[k] = inp.value;
      markDirty();
    });
  });

  root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-h]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const k = inp.dataset.h as keyof SiteData['home'];
      if (k === 'featuredLimit') {
        h.featuredLimit = Math.max(1, parseInt(inp.value, 10) || 4);
      } else {
        (h[k] as string) = inp.value;
        if (k === 'heroTitlePrefix' || k === 'heroTitleItalic' || k === 'heroTitleSuffix') {
          h.heroTitle = [h.heroTitlePrefix, h.heroTitleItalic, h.heroTitleSuffix].filter(Boolean).join(' ');
        }
      }
      markDirty();
    });
  });

  root.querySelectorAll<HTMLInputElement>('[data-h-bool]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const k = cb.dataset.hBool as 'showNowBuilding' | 'showLatestUpdate' | 'showBuilders' | 'showBottomCta';
      h[k] = cb.checked;
      markDirty();
    });
  });

  root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-hi]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const [lang, key] = inp.dataset.hi!.split(':') as ['ru' | 'tr', string];
      h.i18n[lang][key] = inp.value;
      markDirty();
    });
  });

  const renderSocials = () => {
    const list = $('s-socials-list')!;
    list.innerHTML = '';
    s.socials.forEach((soc, idx) => {
      const row = document.createElement('div');
      row.className = 'flex gap-2';
      row.innerHTML = `
        <input type="text" placeholder="Label" value="${esc(soc.label)}" class="${INPUT_CLS} text-xs sm:w-32" data-f="label" />
        <input type="url" placeholder="https://..." value="${esc(soc.href)}" class="${INPUT_CLS} font-mono text-xs" data-f="href" />
        <button type="button" class="btn-press liquid-recess rounded-xl px-3 text-xs text-red-500">×</button>
      `;
      row.querySelectorAll<HTMLInputElement>('input').forEach((i) => {
        i.addEventListener('input', () => {
          (soc as Record<string, string>)[i.dataset.f!] = i.value;
          markDirty();
        });
      });
      row.querySelector('button')!.addEventListener('click', () => {
        s.socials.splice(idx, 1);
        markDirty();
        renderSocials();
      });
      list.appendChild(row);
    });
  };
  renderSocials();

  $('s-add-social')!.addEventListener('click', () => {
    s.socials.push({ label: 'GitHub', href: 'https://' });
    markDirty();
    renderSocials();
  });

  if (state.mode === 'github' && !state.actor.isAdmin) {
    applyReadOnlyLock(
      root,
      `Admin only — only @${state.auth.owner} can edit site settings and homepage layout.`
    );
  }
}

function renderAll() {
  renderMemberEditor();
  renderProjectEditor();
  renderNewsEditor();
  renderHomepageEditor();
  updateToolbarCounts();
}

function validateBeforePush(): string | null {
  const memberIds = new Set<string>();
  for (const m of state.members) {
    if (!isValidSlug(m.slug)) return `Invalid member slug: "${m.slug}". Use lowercase a-z, 0-9, and hyphens.`;
    if (memberIds.has(m.slug)) return `Duplicate member slug: "${m.slug}".`;
    memberIds.add(m.slug);
    if (!m.name.trim() || !m.role.trim() || !m.bio.trim()) {
      return `Member "${m.slug}" requires name, role, and bio.`;
    }
    if (m.focusAreas.length === 0) return `Member "${m.slug}" needs at least 1 focus area.`;
  }

  const projectIds = new Set<string>();
  for (const p of state.projects) {
    if (!isValidSlug(p.slug)) return `Invalid project slug: "${p.slug}".`;
    if (projectIds.has(p.slug)) return `Duplicate project slug: "${p.slug}".`;
    projectIds.add(p.slug);
    if (!p.title.trim() || !p.tagline.trim()) return `Project "${p.slug}" requires title and tagline.`;
    if (p.tagline.length > 160) return `Project "${p.slug}" tagline exceeds 160 characters.`;
    if (!p.coverImage.trim() || !p.coverAlt.trim()) return `Project "${p.slug}" requires a cover image and cover alt text.`;
    if (p.techStack.length === 0) return `Project "${p.slug}" needs at least 1 tech stack item.`;
    if (p.members.length === 0) return `Project "${p.slug}" needs at least 1 assigned member.`;
    for (const pm of p.members) {
      if (!memberIds.has(pm.member)) return `Project "${p.slug}" references missing member "${pm.member}".`;
    }
  }

  const updateIds = new Set<string>();
  for (const u of state.updates) {
    if (!isValidSlug(u.slug)) return `Invalid news slug: "${u.slug}".`;
    if (updateIds.has(u.slug)) return `Duplicate news slug: "${u.slug}".`;
    updateIds.add(u.slug);
    if (!u.title.trim() || !u.description.trim()) return `Post "${u.slug}" requires title and description.`;
    if (u.description.length > 200) return `Post "${u.slug}" description exceeds 200 characters.`;
    if (u.authors.length === 0) return `Post "${u.slug}" needs at least 1 author.`;
    for (const a of u.authors) {
      if (!memberIds.has(a)) return `Post "${u.slug}" references missing author "${a}".`;
    }
    if (u.relatedProject && !projectIds.has(u.relatedProject)) {
      return `Post "${u.slug}" references missing project "${u.relatedProject}".`;
    }
  }

  return null;
}

async function pushToGitHub() {
  if (state.mode !== 'github' || state.isPublishing) return;
  const validationErr = validateBeforePush();
  if (validationErr) {
    setBanner(validationErr, 'error');
    return;
  }

  const { owner, repo, branch } = state.auth;
  const currentSerialized = computeBaselineMap(state.site, state.members, state.projects, state.updates);
  const activePaths = new Set<string>(currentSerialized.keys());

  const filesToWrite: Array<{ path: string; content: string; encoding: 'utf-8' | 'base64' }> = [];
  for (const [imgPath, item] of state.pendingUploads.entries()) {
    filesToWrite.push({ path: imgPath, content: item.base64, encoding: 'base64' });
  }
  for (const [filePath, text] of currentSerialized.entries()) {
    if (state.baselineSerialized.get(filePath) !== text) {
      filesToWrite.push({ path: filePath, content: text, encoding: 'utf-8' });
    }
  }

  const candidateDeletes = Array.from(state.deletedFiles).filter((delPath) => !activePaths.has(delPath));
  if (filesToWrite.length === 0 && candidateDeletes.length === 0) {
    setBanner('No changes to push.');
    return;
  }

  if (!state.actor.isAdmin) {
    const memberByPath = new Map(state.members.map((m) => [`src/content/members/${m.slug}.yaml`, m]));
    const projectByPath = new Map(state.projects.map((p) => [`src/content/projects/${p.slug}.md`, p]));
    const updateByPath = new Map(state.updates.map((u) => [`src/content/updates/${u.slug}.md`, u]));

    const changedFiles: ParsedPrFile[] = filesToWrite.map((f) => {
      const status = state.baselineSerialized.has(f.path) ? 'modified' : 'added';
      const entry: ParsedPrFile = { filename: f.path, status };
      const m = memberByPath.get(f.path);
      if (m) entry.parsedMember = { githubUrl: m.links.github };
      const p = projectByPath.get(f.path);
      if (p) entry.parsedProject = { members: p.members.map((pm) => pm.member), assets: collectProjectAssets(p) };
      const u = updateByPath.get(f.path);
      if (u) entry.parsedUpdate = { authors: u.authors, assets: collectUpdateAssets(u) };
      return entry;
    });

    for (const delPath of candidateDeletes) {
      changedFiles.push({ filename: delPath, status: 'removed' });
    }

    const ownershipCheck = evaluatePrChanges({
      prAuthorLogin: state.actor.login,
      repoOwnerLogin: owner,
      baseMembers: state.baseMembers.map((m) => ({
        slug: m.slug,
        githubUrl: m.links.github,
        avatar: m.avatar,
      })),
      baseProjects: state.baseProjects.map((p) => ({
        slug: p.slug,
        members: p.members.map((pm) => pm.member),
        assets: collectProjectAssets(p),
      })),
      baseUpdates: state.baseUpdates.map((u) => ({
        slug: u.slug,
        authors: u.authors,
        assets: collectUpdateAssets(u),
      })),
      changedFiles,
    });

    if (!ownershipCheck.allowed) {
      setBanner(`Cannot submit: ${ownershipCheck.violations.join(' ')}`, 'error');
      return;
    }
  }

  state.isPublishing = true;
  updateToolbarCounts();
  try {
    setBanner('Checking branch HEAD on GitHub...');
    const refRes = await ghRequest(`/git/ref/heads/${encodeURIComponent(branch)}`);
    const headSha = refRes.object.sha as string;
    const commitRes = await ghRequest(`/git/commits/${headSha}`);
    const baseTreeSha = commitRes.tree.sha as string;
    const treeRes = await ghRequest(`/git/trees/${baseTreeSha}?recursive=1`);
    const existingPaths = new Set(
      ((treeRes.tree || []) as Array<{ path: string; type: string }>)
        .filter((t) => t.type === 'blob')
        .map((t) => t.path)
    );

    const treeEntries: Array<{
      path: string;
      mode: '100644';
      type: 'blob';
      sha: string | null;
    }> = [];

    for (let i = 0; i < filesToWrite.length; i += 1) {
      const item = filesToWrite[i];
      setBanner(`Uploading files to GitHub (${i + 1} / ${filesToWrite.length})...`);
      const blobRes = await ghRequest('/git/blobs', {
        method: 'POST',
        body: JSON.stringify({ content: item.content, encoding: item.encoding }),
      });
      treeEntries.push({ path: item.path, mode: '100644', type: 'blob', sha: blobRes.sha });
    }

    for (const delPath of candidateDeletes) {
      if (existingPaths.has(delPath)) {
        treeEntries.push({ path: delPath, mode: '100644', type: 'blob', sha: null });
      }
    }

    if (treeEntries.length === 0) {
      setBanner('No repository file changes detected.');
      return;
    }

    setBanner(state.actor.isAdmin ? 'Creating commit and pushing to branch...' : 'Creating commit and Pull Request...');
    const newTree = await ghRequest('/git/trees', {
      method: 'POST',
      body: JSON.stringify({ base_tree: baseTreeSha, tree: treeEntries }),
    });

    const newCommit = await ghRequest('/git/commits', {
      method: 'POST',
      body: JSON.stringify({
        message: `Update content via Offscript Admin by @${state.actor.login} (${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC)`,
        tree: newTree.sha,
        parents: [headSha],
      }),
    });

    const liveUrl =
      repo.toLowerCase() === `${owner.toLowerCase()}.github.io`
        ? `https://${owner.toLowerCase()}.github.io/`
        : `https://${owner.toLowerCase()}.github.io/${encodeURIComponent(repo)}/`;

    if (state.actor.isAdmin) {
      await ghRequest(`/git/refs/heads/${encodeURIComponent(branch)}`, {
        method: 'PATCH',
        body: JSON.stringify({ sha: newCommit.sha, force: false }),
      });

      state.members.forEach((m) => (m.originalSlug = m.slug));
      state.projects.forEach((p) => (p.originalSlug = p.slug));
      state.updates.forEach((u) => (u.originalSlug = u.slug));
      state.baseMembers = clone(state.members);
      state.baseProjects = clone(state.projects);
      state.baseUpdates = clone(state.updates);
      state.baselineSerialized = currentSerialized;
      state.deletedFiles.clear();
      state.pendingUploads.clear();
      state.isDirty = false;

      setBanner(
        'Pushed directly to main. GitHub Actions will rebuild and deploy the updated site shortly.',
        'success',
        [
          { label: 'Commit', href: `https://github.com/${owner}/${repo}/commit/${newCommit.sha}` },
          { label: 'Actions', href: `https://github.com/${owner}/${repo}/actions` },
          { label: 'Live Site', href: liveUrl },
        ]
      );
    } else {
      const branchName = `member/${slugify(state.actor.login) || 'contributor'}-${Date.now().toString(36)}`;
      await ghRequest('/git/refs', {
        method: 'POST',
        body: JSON.stringify({ ref: `refs/heads/${branchName}`, sha: newCommit.sha }),
      });

      const changedList = [
        ...filesToWrite.map((f) => `- \`${f.path}\``),
        ...candidateDeletes.filter((d) => existingPaths.has(d)).map((d) => `- \`${d}\` (deleted)`),
      ].join('\n');

      const prRes = await ghRequest('/pulls', {
        method: 'POST',
        body: JSON.stringify({
          title: `Update Offscript content by @${state.actor.login}`,
          head: branchName,
          base: branch,
          body: `Submitted via Offscript Admin by \`@${state.actor.login}\` (\`${state.actor.memberSlug}\`).\n\n### Changed files\n${changedList}`,
        }),
      });

      state.deletedFiles.clear();
      state.pendingUploads.clear();
      state.isDirty = false;

      setBanner(
        `Submitted PR #${prRes.number}. GitHub will validate, auto-merge, and redeploy within ~1–2 minutes.`,
        'success',
        [
          { label: `PR #${prRes.number}`, href: prRes.html_url },
          { label: 'Actions', href: `https://github.com/${owner}/${repo}/actions` },
          { label: 'Live Site', href: liveUrl },
        ]
      );
    }
  } catch (err) {
    const e = err as Error & { status?: number };
    const msg =
      e.status === 401 || e.status === 403
        ? 'Invalid token or missing repository write permission (Collaborators need Classic token with public_repo).'
        : e.message || 'Push failed.';
    setBanner(`Push failed: ${msg}`, 'error');
  } finally {
    state.isPublishing = false;
    updateToolbarCounts();
  }
}

function switchTab(tab: 'members' | 'projects' | 'news' | 'homepage') {
  state.activeTab = tab;
  if (tab === 'homepage') {
    renderHomepageEditor();
  }
  document.querySelectorAll<HTMLButtonElement>('[data-admin-tab]').forEach((btn) => {
    const active = btn.dataset.adminTab === tab;
    btn.setAttribute('aria-selected', String(active));
    btn.classList.toggle('bg-[var(--surface-elevated)]', active);
    btn.classList.toggle('font-semibold', active);
    btn.classList.toggle('text-[var(--text)]', active);
    btn.classList.toggle('shadow-xs', active);
    btn.classList.toggle('font-medium', !active);
    btn.classList.toggle('text-[var(--text-muted)]', !active);
  });
  document.querySelectorAll<HTMLElement>('[data-admin-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.adminPanel !== tab;
  });
}

function bindEvents() {
  $('toggle-token-vis')?.addEventListener('click', () => {
    const inp = $<HTMLInputElement>('token-input')!;
    inp.type = inp.type === 'password' ? 'text' : 'password';
  });

  $('auth-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = $('auth-error')!;
    const loginBtn = $<HTMLButtonElement>('login-btn')!;
    errBox.hidden = true;

    const token = $<HTMLInputElement>('token-input')!.value.trim();
    const owner = $<HTMLInputElement>('repo-owner')!.value.trim();
    const repo = $<HTMLInputElement>('repo-name')!.value.trim();
    const branch = $<HTMLInputElement>('repo-branch')!.value.trim() || 'main';

    if (!token) {
      errBox.textContent = 'Enter a GitHub access token.';
      errBox.hidden = false;
      return;
    }

    state.auth = { token, owner, repo, branch };
    loginBtn.disabled = true;
    loginBtn.textContent = 'Connecting...';
    try {
      const loaded = await loadFromGitHub();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.auth));
      enterWorkspace(loaded, 'github');
    } catch (err) {
      errBox.textContent = (err as Error).message || 'Could not connect to GitHub.';
      errBox.hidden = false;
    } finally {
      loginBtn.disabled = false;
      loginBtn.textContent = 'Sign in with GitHub';
    }
  });

  $('local-preview-btn')?.addEventListener('click', () => {
    enterWorkspace(loadLocalSeed(), 'local');
  });

  document.querySelectorAll<HTMLButtonElement>('[data-admin-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchTab(btn.dataset.adminTab as typeof state.activeTab);
    });
  });

  $('push-git-btn')?.addEventListener('click', pushToGitHub);

  $('reload-btn')?.addEventListener('click', async () => {
    try {
      const loaded = state.mode === 'github' ? await loadFromGitHub() : loadLocalSeed();
      enterWorkspace(loaded, state.mode);
      setBanner('Reloaded latest data.', 'success');
    } catch (err) {
      setBanner(`Reload failed: ${(err as Error).message}`, 'error');
    }
  });

  $('logout-btn')?.addEventListener('click', () => {
    localStorage.removeItem(STORAGE_KEY);
    state.auth.token = '';
    $<HTMLInputElement>('token-input')!.value = '';
    $('app-view')!.hidden = true;
    $('auth-view')!.hidden = false;
    hideBanner();
  });

  $('add-member-btn')?.addEventListener('click', () => {
    let slug = 'new-member';
    let i = 2;
    while (state.members.some((m) => m.slug === slug)) slug = `new-member-${i++}`;
    state.members.push({
      slug,
      name: 'New Member',
      role: 'Developer',
      focusAreas: ['Web'],
      bio: 'Independent builder at Offscript.',
      shortBio: 'Independent builder at Offscript.',
      story: [],
      hobbies: [],
      joinedYear: new Date().getFullYear(),
      order: state.members.length + 1,
      education: [],
      languages: [],
      techStack: [],
      links: {},
    });
    state.selectedMemberSlug = slug;
    markDirty();
    renderMemberEditor();
  });

  $('add-project-btn')?.addEventListener('click', () => {
    let slug = 'new-project';
    let i = 2;
    while (state.projects.some((p) => p.slug === slug)) slug = `new-project-${i++}`;
    const defaultMember =
      (!state.actor.isAdmin && state.actor.memberSlug) || state.members[0]?.slug || '';
    state.projects.push({
      slug,
      title: 'New Project',
      tagline: 'Short project summary under 160 characters.',
      category: 'web-ai',
      ownership: 'member',
      status: 'active',
      year: new Date().getFullYear(),
      lookingFor: [],
      featured: false,
      coverImage: state.projects[0]?.coverImage || '../../assets/projects/noxciyn-cover.png',
      coverPreviewUrl: state.projects[0]?.coverPreviewUrl,
      coverAlt: 'Project cover image',
      gallery: [],
      techStack: ['TypeScript'],
      members: defaultMember ? [{ member: defaultMember, role: 'Creator' }] : [],
      externalCollaborators: [],
      links: {},
      body: '### Overview\n\nDescribe the project here.',
    });
    state.selectedProjectSlug = slug;
    markDirty();
    renderProjectEditor();
  });

  $('add-news-btn')?.addEventListener('click', () => {
    const today = new Date().toISOString().slice(0, 10);
    let slug = `${today}-update`;
    let i = 2;
    while (state.updates.some((u) => u.slug === slug)) slug = `${today}-update-${i++}`;
    const defaultAuthor =
      (!state.actor.isAdmin && state.actor.memberSlug) || state.members[0]?.slug;
    state.updates.push({
      slug,
      title: 'New Update',
      description: 'Short summary of this announcement or devlog.',
      publishedAt: today,
      type: 'devlog',
      authors: defaultAuthor ? [defaultAuthor] : [],
      tags: ['update'],
      draft: false,
      body: 'Write your update in Markdown here.',
    });
    state.selectedUpdateSlug = slug;
    markDirty();
    renderNewsEditor();
  });

  window.addEventListener('beforeunload', (e) => {
    if (state.isDirty) {
      e.preventDefault();
    }
  });
}

async function init() {
  bindEvents();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<AuthConfig>;
      if (saved.token) {
        state.auth = {
          token: saved.token,
          owner: saved.owner || state.auth.owner,
          repo: saved.repo || state.auth.repo,
          branch: saved.branch || state.auth.branch,
        };
        $<HTMLInputElement>('token-input')!.value = state.auth.token;
        $<HTMLInputElement>('repo-owner')!.value = state.auth.owner;
        $<HTMLInputElement>('repo-name')!.value = state.auth.repo;
        $<HTMLInputElement>('repo-branch')!.value = state.auth.branch;

        const btn = $<HTMLButtonElement>('login-btn')!;
        btn.disabled = true;
        btn.textContent = 'Connecting...';
        try {
          const loaded = await loadFromGitHub();
          enterWorkspace(loaded, 'github');
        } catch (err) {
          const errBox = $('auth-error')!;
          errBox.textContent = `Session restore failed: ${(err as Error).message}`;
          errBox.hidden = false;
        } finally {
          btn.disabled = false;
          btn.textContent = 'Sign in with GitHub';
        }
      }
    }
  } catch {
    // ignore
  }
}

init();
