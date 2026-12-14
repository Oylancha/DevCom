import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withBase, toAbsoluteUrl } from '../src/lib/url.ts';
import { getReadingTime } from '../src/lib/readingTime.ts';
import { resolveOrderedProjects } from '../src/lib/projects.ts';
import { filterSearchItems } from '../src/lib/search.ts';
import {
  isValidSlug,
  parseMarkdownDocument,
  parseSimpleYaml,
  serializeMarkdownDocument,
  serializeSimpleYaml,
  slugify,
} from '../src/lib/adminSerialization.ts';

test('withBase handles root base correctly', () => {
  assert.equal(withBase('/', '/'), '/');
  assert.equal(withBase('/projects/', '/'), '/projects/');
  assert.equal(withBase('projects/', '/'), '/projects/');
  assert.equal(withBase('/members/islam-elmurzaev/', '/'), '/members/islam-elmurzaev/');
  assert.equal(withBase('https://github.com/gaithameer004-dotcom/DevCom', '/'), 'https://github.com/gaithameer004-dotcom/DevCom');
  assert.equal(withBase('mailto:islam.elmurzaev.2004@gmail.com', '/'), 'mailto:islam.elmurzaev.2004@gmail.com');
  assert.equal(withBase('#top', '/'), '#top');
});

test('withBase handles subpath base without double-prefixing', () => {
  assert.equal(withBase('/', '/DevCom/'), '/DevCom/');
  assert.equal(withBase('/', '/DevCom'), '/DevCom/');
  assert.equal(withBase('/projects/', '/DevCom/'), '/DevCom/projects/');
  assert.equal(withBase('/members/islam-elmurzaev/', '/DevCom'), '/DevCom/members/islam-elmurzaev/');
  assert.equal(withBase('/DevCom/_astro/cover.webp', '/DevCom/'), '/DevCom/_astro/cover.webp');
  assert.equal(withBase('/DevCom', '/DevCom/'), '/DevCom');
});

test('toAbsoluteUrl produces canonical and OG URLs cleanly', () => {
  const site = 'https://gaithameer004-dotcom.github.io';
  assert.equal(
    toAbsoluteUrl('/og-default.png', site, '/DevCom/'),
    'https://gaithameer004-dotcom.github.io/DevCom/og-default.png'
  );
  assert.equal(
    toAbsoluteUrl('/DevCom/_astro/cover.webp', site, '/DevCom/'),
    'https://gaithameer004-dotcom.github.io/DevCom/_astro/cover.webp'
  );
  assert.equal(
    toAbsoluteUrl('/projects/nenanmott/', site, '/'),
    'https://gaithameer004-dotcom.github.io/projects/nenanmott/'
  );
  assert.equal(
    toAbsoluteUrl('https://cdn.github.io/card.png', site, '/DevCom/'),
    'https://cdn.github.io/card.png'
  );
});

test('getReadingTime handles empty, short, and multi-minute posts', () => {
  assert.equal(getReadingTime(''), '1 min read');
  assert.equal(getReadingTime('# Hello\n\nShort devlog update.'), '1 min read');
  const words350 = Array.from({ length: 350 }, () => 'builder').join(' ');
  assert.equal(getReadingTime(words350), '2 min read');
});

test('adminSerialization round-trips member YAML and project/update Markdown', () => {
  assert.equal(isValidSlug('islam-elmurzaev'), true);
  assert.equal(isValidSlug('Bad Slug!'), false);
  assert.equal(slugify('Noxčiyn Žajničuö 2'), 'nox-iyn-ajni-uo-2');

  const memberRaw = fs.readFileSync(
    path.join(process.cwd(), 'src/content/members/islam-elmurzaev.yaml'),
    'utf8'
  );
  const memberParsed = parseSimpleYaml(memberRaw);
  assert.equal(memberParsed.name, 'Islam Elmurzaev');
  assert.equal(memberParsed.joinedYear, 2026);
  assert.ok(Array.isArray(memberParsed.education) && memberParsed.education.length === 3);
  assert.equal(memberParsed.links.github, 'https://github.com/Oylancha');

  const memberRoundTrip = parseSimpleYaml(serializeSimpleYaml(memberParsed));
  assert.deepEqual(memberRoundTrip, memberParsed);

  const projectRaw = fs.readFileSync(
    path.join(process.cwd(), 'src/content/projects/roadcafe.md'),
    'utf8'
  );
  const projectParsed = parseMarkdownDocument(projectRaw);
  assert.equal(projectParsed.data.title, 'RoadCafe (Byte & Bite)');
  assert.equal(projectParsed.data.featured, true);
  assert.ok(Array.isArray(projectParsed.data.gallery) && projectParsed.data.gallery.length === 3);
  assert.ok(projectParsed.body.includes('Raycast Interaction System'));

  const projectRoundTrip = parseMarkdownDocument(
    serializeMarkdownDocument(projectParsed.data, projectParsed.body)
  );
  assert.deepEqual(projectRoundTrip, projectParsed);
});

test('resolveOrderedProjects honors configured order and falls back to featured', () => {
  const sample = [
    { id: 'a', data: { title: 'A', featured: false, year: 2025 } },
    { id: 'b', data: { title: 'B', featured: true, featuredOrder: 2, year: 2025 } },
    { id: 'c', data: { title: 'C', featured: true, featuredOrder: 1, year: 2026 } },
  ];
  assert.deepEqual(
    resolveOrderedProjects(sample, ['a', 'b'], 4).map((p) => p.id),
    ['a', 'b']
  );
  assert.deepEqual(
    resolveOrderedProjects(sample, [], 4).map((p) => p.id),
    ['c', 'b']
  );
});

test('filterSearchItems scores title, tags, and multi-word queries', () => {
  const index = [
    { type: 'project', title: 'RoadCafe', subtitle: 'Godot cafe game', tags: ['Godot', 'games', 'Sound Designer'], url: '/projects/roadcafe/' },
    { type: 'member', title: 'Islam Elmurzaev', subtitle: 'Full-Stack Developer', tags: ['Flutter', 'Godot'], url: '/members/islam-elmurzaev/' },
    { type: 'update', title: 'Launch Update', subtitle: 'First release post', tags: ['launch'], url: '/updates/launch/' },
  ];
  assert.equal(filterSearchItems(index, 'road').length, 1);
  assert.equal(filterSearchItems(index, 'godot game')[0].title, 'RoadCafe');
  assert.equal(filterSearchItems(index, 'sound')[0].title, 'RoadCafe');
  assert.equal(filterSearchItems(index, '').length, 3);
});
