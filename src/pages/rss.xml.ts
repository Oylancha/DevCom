import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { getCollection } from 'astro:content';
import { SITE } from '../config/site';
import { withBase } from '../lib/url';

export async function GET(context: APIContext) {
  const updates = await getCollection('updates', ({ data }) => !data.draft);
  const sorted = [...updates].sort(
    (a, b) => b.data.publishedAt.getTime() - a.data.publishedAt.getTime()
  );

  return rss({
    title: `${SITE.name} — Updates & Devlogs`,
    description: SITE.tagline,
    site: context.site ?? 'https://oylancha.github.io',
    items: sorted.map((post) => ({
      title: post.data.title,
      pubDate: post.data.publishedAt,
      description: post.data.description,
      link: withBase(`/updates/${post.id}/`),
    })),
  });
}
