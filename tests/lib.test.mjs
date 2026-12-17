import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withBase, toAbsoluteUrl } from '../src/lib/url.ts';
import { getReadingTime } from '../src/lib/readingTime.ts';
import { resolveOrderedProjects } from '../src/lib/projects.ts';
import { filterSearchItems } from '../src/lib/search.ts';
import {
  canDeleteProject,
  canEditMember,
  canEditProject,
  canEditUpdate,
  evaluatePrChanges,
  extractGithubLogin,
  findMemberByGithubLogin,
} from '../src/lib/ownership.ts';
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

test('ownership helpers resolve GitHub logins and enforce member/group rules', () => {
  assert.equal(extractGithubLogin('https://github.com/Nyctasha228/'), 'nyctasha228');
  assert.equal(extractGithubLogin('https://www.github.com/Oylancha'), 'oylancha');
  assert.equal(extractGithubLogin('https://github.com/Oylancha/DevCom'), null);

  const baseMembers = [
    { slug: 'islam-elmurzaev', githubUrl: 'https://github.com/Oylancha' },
    { slug: 'alina-nabiullina', githubUrl: 'https://github.com/Nyctasha228' },
  ];
  const baseProjects = [
    {
      slug: 'nenanmott',
      members: ['islam-elmurzaev'],
      assets: ['src/assets/projects/nenanmott-cover.jpg'],
    },
    {
      slug: 'roadcafe',
      members: ['islam-elmurzaev', 'alina-nabiullina'],
      assets: ['src/assets/projects/roadcafe-cover.png'],
    },
  ];
  const baseUpdates = [
    {
      slug: '2026-12-offscript-launch',
      authors: ['islam-elmurzaev'],
      assets: [],
    },
  ];

  assert.equal(findMemberByGithubLogin(baseMembers, 'nyctasha228'), 'alina-nabiullina');

  const alinaActor = { login: 'Nyctasha228', isAdmin: false, memberSlug: 'alina-nabiullina' };
  assert.equal(canEditMember(alinaActor, 'alina-nabiullina'), true);
  assert.equal(canEditMember(alinaActor, 'islam-elmurzaev'), false);
  assert.equal(canEditProject(alinaActor, { members: [{ member: 'islam-elmurzaev' }, { member: 'alina-nabiullina' }] }, false), true);
  assert.equal(canDeleteProject(alinaActor, { members: [{ member: 'islam-elmurzaev' }, { member: 'alina-nabiullina' }] }), false);
  assert.equal(canDeleteProject(alinaActor, { members: [{ member: 'alina-nabiullina' }] }), true);
  assert.equal(canEditUpdate(alinaActor, { authors: ['islam-elmurzaev'] }, false), false);
  assert.equal(canEditUpdate(alinaActor, { authors: ['alina-nabiullina'] }, true), true);

  // Admin can modify anything including site.json
  const adminRes = evaluatePrChanges({
    prAuthorLogin: 'Oylancha',
    repoOwnerLogin: 'Oylancha',
    baseMembers,
    baseProjects,
    baseUpdates,
    changedFiles: [{ filename: 'src/config/site.json', status: 'modified' }],
  });
  assert.equal(adminRes.allowed, true);

  // Member can update own profile, upload own avatar, edit group project, and publish own update
  const validMemberPr = evaluatePrChanges({
    prAuthorLogin: 'Nyctasha228',
    repoOwnerLogin: 'Oylancha',
    baseMembers,
    baseProjects,
    baseUpdates,
    changedFiles: [
      {
        filename: 'src/content/members/alina-nabiullina.yaml',
        status: 'modified',
        parsedMember: { githubUrl: 'https://github.com/Nyctasha228' },
      },
      { filename: 'src/assets/members/alina-nabiullina-avatar.webp', status: 'added' },
      {
        filename: 'src/content/projects/roadcafe.md',
        status: 'modified',
        parsedProject: {
          members: ['islam-elmurzaev', 'alina-nabiullina'],
          assets: ['src/assets/projects/roadcafe-cover.png', 'src/assets/projects/roadcafe-new.webp'],
        },
      },
      { filename: 'src/assets/projects/roadcafe-new.webp', status: 'added' },
      {
        filename: 'src/content/updates/2026-12-art-log.md',
        status: 'added',
        parsedUpdate: { authors: ['alina-nabiullina'], assets: [] },
      },
    ],
  });
  assert.equal(validMemberPr.allowed, true);

  // Member cannot edit site.json, workflows, another member, unowned project, unlink GitHub, or kick co-author
  const blockedPr = evaluatePrChanges({
    prAuthorLogin: 'Nyctasha228',
    repoOwnerLogin: 'Oylancha',
    baseMembers,
    baseProjects,
    baseUpdates,
    changedFiles: [
      { filename: 'src/config/site.json', status: 'modified' },
      { filename: '.github/workflows/deploy.yml', status: 'modified' },
      {
        filename: 'src/content/members/islam-elmurzaev.yaml',
        status: 'modified',
        parsedMember: { githubUrl: 'https://github.com/Oylancha' },
      },
      {
        filename: 'src/content/members/alina-nabiullina.yaml',
        status: 'modified',
        parsedMember: { githubUrl: 'https://github.com/someone-else' },
      },
      {
        filename: 'src/content/projects/roadcafe.md',
        status: 'modified',
        parsedProject: { members: ['alina-nabiullina'], assets: [] },
      },
      { filename: 'src/assets/projects/nenanmott-cover.jpg', status: 'removed' },
    ],
  });
  assert.equal(blockedPr.allowed, false);
  assert.equal(blockedPr.violations.length, 6);
});
