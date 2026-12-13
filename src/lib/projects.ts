import type { CollectionEntry } from 'astro:content';

export type OwnershipType = 'collective' | 'member' | 'startup';
export type ProjectCategory = 'games' | 'apps' | 'web-ai';
export type ProjectStatus = 'active' | 'shipped' | 'in-development' | 'archived';

export const OWNERSHIP_META: Record<
  OwnershipType,
  { label: string; shortLabel: string; description: string }
> = {
  collective: {
    label: 'Collective Project',
    shortLabel: 'Collective',
    description: 'Jointly built and shared by collective members.',
  },
  member: {
    label: 'Member Project',
    shortLabel: 'Member Owned',
    description: '100% independently owned by its member creator(s).',
  },
  startup: {
    label: 'Co-founded / Startup',
    shortLabel: 'Startup',
    description: 'Independent startup venture co-founded by a collective member.',
  },
};

export const CATEGORY_LABELS: Record<ProjectCategory, string> = {
  games: 'Games',
  apps: 'Apps',
  'web-ai': 'Web & AI',
};

export const CATEGORY_SHORT_PILLS: Record<ProjectCategory, string> = {
  games: 'GAMES',
  apps: 'APPS',
  'web-ai': 'WEB',
};

export const STATUS_LABELS: Record<ProjectStatus, string> = {
  active: 'Active',
  shipped: 'Shipped',
  'in-development': 'In Development',
  archived: 'Archived',
};

export const UPDATE_TYPE_LABELS: Record<
  CollectionEntry<'updates'>['data']['type'],
  string
> = {
  devlog: 'Devlog',
  launch: 'Launch',
  technical: 'Technical',
  milestone: 'Milestone',
};

export interface ProjectVisualTheme {
  stickerBg: string;
  stickerPill: string;
  bentoBg: string;
  isDarkBento: boolean;
  statusPill: string;
  tagPill: string;
  arrowBtn: string;
  deviceKind: 'scene' | 'phone' | 'tablet';
}

const SLUG_THEMES: Record<string, ProjectVisualTheme> = {
  roadcafe: {
    stickerBg: 'bg-[#EB4E27]',
    stickerPill: 'bg-[#FEE2E2] text-[#B91C1C]',
    bentoBg: 'bg-[#121216] dark:bg-[#0B0C10] border-white/10',
    isDarkBento: true,
    statusPill: 'bg-[#BBF7D0] text-[#14532D]',
    tagPill: 'bg-white/12 text-white border border-white/15',
    arrowBtn: 'bg-white text-[#121212]',
    deviceKind: 'scene',
  },
  nenanmott: {
    stickerBg: 'bg-[#A855F7]',
    stickerPill: 'bg-[#F3E8FF] text-[#6B21A8]',
    bentoBg: 'bg-[#EDE2FD] dark:bg-[#231B38]',
    isDarkBento: false,
    statusPill: 'bg-[#DDD6FE] text-[#4C1D95] dark:bg-[#4C1D95] dark:text-[#EDE9FE]',
    tagPill: 'bg-white/90 text-[#121212] border border-black/10 dark:bg-white/15 dark:text-white dark:border-white/15',
    arrowBtn: 'bg-white text-[#121212]',
    deviceKind: 'phone',
  },
  'noxciyn-zajnicuo': {
    stickerBg: 'bg-[#2563EB]',
    stickerPill: 'bg-[#DBEAFE] text-[#1D4ED8]',
    bentoBg: 'bg-[#D5F4DF] dark:bg-[#142A20]',
    isDarkBento: false,
    statusPill: 'bg-[#FEF08A] text-[#713F12] dark:bg-[#854D0E] dark:text-[#FEF08A]',
    tagPill: 'bg-white/90 text-[#121212] border border-black/10 dark:bg-white/15 dark:text-white dark:border-white/15',
    arrowBtn: 'bg-white text-[#121212]',
    deviceKind: 'tablet',
  },
  'ikies-tr': {
    stickerBg: 'bg-[#60A5FA]',
    stickerPill: 'bg-[#E0F2FE] text-[#0369A1]',
    bentoBg: 'bg-[#D7ECFB] dark:bg-[#142536]',
    isDarkBento: false,
    statusPill: 'bg-[#BAE6FD] text-[#075985] dark:bg-[#0C4A6E] dark:text-[#BAE6FD]',
    tagPill: 'bg-white/90 text-[#121212] border border-black/10 dark:bg-white/15 dark:text-white dark:border-white/15',
    arrowBtn: 'bg-white text-[#121212]',
    deviceKind: 'tablet',
  },
  'bulat-architect': {
    stickerBg: 'bg-[#F59E0B]',
    stickerPill: 'bg-[#FEF3C7] text-[#92400E]',
    bentoBg: 'bg-[#F4E9D7] dark:bg-[#272018]',
    isDarkBento: false,
    statusPill: 'bg-[#FDE68A] text-[#78350F] dark:bg-[#78350F] dark:text-[#FDE68A]',
    tagPill: 'bg-white/90 text-[#121212] border border-black/10 dark:bg-white/15 dark:text-white dark:border-white/15',
    arrowBtn: 'bg-white text-[#121212]',
    deviceKind: 'tablet',
  },
};

const CATEGORY_FALLBACKS: Record<ProjectCategory, ProjectVisualTheme> = {
  games: SLUG_THEMES.roadcafe,
  apps: SLUG_THEMES.nenanmott,
  'web-ai': SLUG_THEMES['ikies-tr'],
};

export function getProjectVisualTheme(
  slug: string,
  category: ProjectCategory
): ProjectVisualTheme {
  return SLUG_THEMES[slug] ?? CATEGORY_FALLBACKS[category];
}

export function resolveOrderedProjects(
  allProjects: CollectionEntry<'projects'>[],
  configuredSlugs: readonly string[] | undefined,
  limit?: number
): CollectionEntry<'projects'>[] {
  if (configuredSlugs && configuredSlugs.length > 0) {
    const bySlug = new Map(allProjects.map((p) => [p.id, p]));
    const picked = configuredSlugs
      .map((slug) => bySlug.get(slug))
      .filter((p): p is CollectionEntry<'projects'> => Boolean(p));
    if (picked.length > 0) {
      return typeof limit === 'number' ? picked.slice(0, limit) : picked;
    }
  }
  const fallback = sortProjects(allProjects).filter((p) => p.data.featured);
  const pool = fallback.length > 0 ? fallback : sortProjects(allProjects);
  return typeof limit === 'number' ? pool.slice(0, limit) : pool;
}

export function sortProjects(
  projects: CollectionEntry<'projects'>[]
): CollectionEntry<'projects'>[] {
  return [...projects].sort((a, b) => {
    if (a.data.featured !== b.data.featured) {
      return a.data.featured ? -1 : 1;
    }
    if (a.data.featured && b.data.featured) {
      const orderA = a.data.featuredOrder ?? 99;
      const orderB = b.data.featuredOrder ?? 99;
      if (orderA !== orderB) return orderA - orderB;
    }
    if (b.data.year !== a.data.year) return b.data.year - a.data.year;
    return a.data.title.localeCompare(b.data.title);
  });
}

export function getProjectsForMember(
  projects: CollectionEntry<'projects'>[],
  memberId: string
): Array<{ project: CollectionEntry<'projects'>; role: string }> {
  const result: Array<{ project: CollectionEntry<'projects'>; role: string }> = [];
  for (const project of sortProjects(projects)) {
    const credit = project.data.members.find((m) => m.member.id === memberId);
    if (credit) {
      result.push({ project, role: credit.role });
    }
  }
  return result;
}
