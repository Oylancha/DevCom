export interface SearchItem {
  type: 'project' | 'member' | 'update';
  title: string;
  subtitle: string;
  tags: string[];
  url: string;
}

export function filterSearchItems(items: SearchItem[], rawQuery: string, limit = 12): SearchItem[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return items.slice(0, limit);
  const terms = q.split(/\s+/).filter(Boolean);

  const scored = items
    .map((item) => {
      const titleLow = item.title.toLowerCase();
      const subLow = item.subtitle.toLowerCase();
      const tagsLow = item.tags.join(' ').toLowerCase();
      const allMatched = terms.every(
        (t) => titleLow.includes(t) || subLow.includes(t) || tagsLow.includes(t)
      );
      if (!allMatched) return null;

      let score = 0;
      if (titleLow.startsWith(q)) score += 10;
      else if (titleLow.includes(q)) score += 6;
      if (tagsLow.includes(q)) score += 4;
      if (subLow.includes(q)) score += 2;
      return { item, score };
    })
    .filter((entry): entry is { item: SearchItem; score: number } => Boolean(entry));

  scored.sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title));
  return scored.slice(0, limit).map((e) => e.item);
}
