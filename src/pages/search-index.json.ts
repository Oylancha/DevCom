import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { sortProjects } from '../lib/projects';
import type { SearchItem } from '../lib/search';
import { withBase } from '../lib/url';

export const GET: APIRoute = async () => {
  const [projects, members, updates] = await Promise.all([
    getCollection('projects'),
    getCollection('members'),
    getCollection('updates', ({ data }) => !data.draft),
  ]);

  const items: SearchItem[] = [
    ...sortProjects(projects).map((p) => ({
      type: 'project' as const,
      title: p.data.title,
      subtitle: p.data.tagline,
      tags: [
        p.data.category,
        p.data.status,
        ...(p.data.version ? [p.data.version] : []),
        ...p.data.lookingFor,
        ...p.data.techStack,
      ],
      url: withBase(`/projects/${p.id}/`),
    })),
    ...[...members]
      .sort((a, b) => a.data.order - b.data.order)
      .map((m) => ({
        type: 'member' as const,
        title: m.data.name,
        subtitle: m.data.role,
        tags: [...m.data.focusAreas, ...m.data.techStack, m.data.location ?? ''].filter(Boolean),
        url: withBase(`/members/${m.id}/`),
      })),
    ...[...updates]
      .sort((a, b) => b.data.publishedAt.getTime() - a.data.publishedAt.getTime())
      .map((u) => ({
        type: 'update' as const,
        title: u.data.title,
        subtitle: u.data.description,
        tags: [u.data.type, ...u.data.tags],
        url: withBase(`/updates/${u.id}/`),
      })),
  ];

  return new Response(JSON.stringify(items), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
