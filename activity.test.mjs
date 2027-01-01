import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  aggregateLanguages,
  fetchPublicLanguageData,
  filterQualifyingRepos,
  languageDonut,
  parseNextLink,
  validateSvg,
} from './activity.mjs';

test('filterQualifyingRepos excludes private, forks, archives, templates, mirrors, foreign owners, and profile repo', () => {
  const repos = [
    { name: 'upgrade-atlas', owner: { login: 'spicyfood2' }, private: false, fork: false, archived: false, is_template: false, mirror_url: null },
    { name: 'spicyfood2', owner: { login: 'spicyfood2' }, private: false, fork: false, archived: false, is_template: false, mirror_url: null },
    { name: 'secret', owner: { login: 'spicyfood2' }, private: true, fork: false, archived: false, is_template: false, mirror_url: null },
    { name: 'forked', owner: { login: 'spicyfood2' }, private: false, fork: true, archived: false, is_template: false, mirror_url: null },
    { name: 'old', owner: { login: 'spicyfood2' }, private: false, fork: false, archived: true, is_template: false, mirror_url: null },
    { name: 'tpl', owner: { login: 'spicyfood2' }, private: false, fork: false, archived: false, is_template: true, mirror_url: null },
    { name: 'mir', owner: { login: 'spicyfood2' }, private: false, fork: false, archived: false, is_template: false, mirror_url: 'https://example.com' },
    { name: 'other-owner', owner: { login: 'someoneelse' }, private: false, fork: false, archived: false, is_template: false, mirror_url: null },
  ];
  const kept = filterQualifyingRepos(repos);
  assert.deepEqual(kept.map((r) => r.name), ['upgrade-atlas']);
});

test('aggregateLanguages caps at 4 named + Other, rounds cleanly to 100.0%, and handles zero & single language', () => {
  const zero = aggregateLanguages([{}]);
  assert.equal(zero.totalBytes, 0);
  assert.deepEqual(zero.categories, []);

  const single = aggregateLanguages([{ Python: 12000 }]);
  assert.equal(single.totalBytes, 12000);
  assert.deepEqual(single.categories, [{ name: 'Python', bytes: 12000, percent: 100 }]);

  const multi = aggregateLanguages([
    { Python: 333, TypeScript: 333, Kotlin: 333, HTML: 100, CSS: 50, Shell: 50 },
  ]);
  assert.equal(multi.categories.length, 5);
  assert.equal(multi.categories[4].name, 'Other');
  assert.equal(multi.categories[4].bytes, 100);
  const sumPct = multi.categories.reduce((acc, c) => acc + c.percent, 0);
  assert.equal(Number(sumPct.toFixed(1)), 100.0);
});

test('languageDonut escapes XML and handles zero, single, and multi-language states cleanly', () => {
  const now = new Date('2026-12-29T12:00:00Z');

  const zeroSvg = languageDonut({ totalBytes: 0, categories: [], repoCount: 0 }, now);
  assert.ok(zeroSvg.includes('No language bytes recorded'));

  const singleSvg = languageDonut(
    { totalBytes: 5000, categories: [{ name: 'Jupyter Notebook', bytes: 5000, percent: 100.0 }], repoCount: 1 },
    now
  );
  assert.ok(singleSvg.includes('100.0%'));
  assert.ok(singleSvg.includes('Jupyter Notebook'));
  assert.ok(singleSvg.includes('public repo'));

  const escapedSvg = languageDonut(
    {
      totalBytes: 100,
      categories: [
        { name: 'C++ & <XML>', bytes: 60, percent: 60.0 },
        { name: 'Python', bytes: 40, percent: 40.0 },
      ],
      repoCount: 2,
    },
    now
  );
  assert.ok(escapedSvg.includes('C++ &amp; &lt;XML&gt;'));
  assert.ok(!escapedSvg.includes('<XML>'));
});

test('fetchPublicLanguageData follows Link pagination and rejects HTTP failures', async () => {
  const fakeFetch = async (url) => {
    if (url.endsWith('&page=1')) {
      return {
        ok: true,
        status: 200,
        headers: new Map([['link', '<https://api.github.com/users/spicyfood2/repos?type=owner&per_page=100&page=2>; rel="next"']]),
        json: async () => [
          { name: 'upgrade-atlas', owner: { login: 'spicyfood2' }, private: false, fork: false, archived: false, is_template: false, mirror_url: null },
        ],
      };
    }
    if (url.endsWith('&page=2')) {
      return {
        ok: true,
        status: 200,
        headers: new Map(),
        json: async () => [
          { name: 'framepick', owner: { login: 'spicyfood2' }, private: false, fork: false, archived: false, is_template: false, mirror_url: null },
          { name: 'spicyfood2', owner: { login: 'spicyfood2' }, private: false, fork: false, archived: false, is_template: false, mirror_url: null },
        ],
      };
    }
    if (url.includes('/upgrade-atlas/languages')) {
      return { ok: true, status: 200, headers: new Map(), json: async () => ({ Python: 8000 }) };
    }
    if (url.includes('/framepick/languages')) {
      return { ok: true, status: 200, headers: new Map(), json: async () => ({ Kotlin: 2000 }) };
    }
    return { ok: false, status: 500, headers: new Map(), json: async () => ({}) };
  };

  const result = await fetchPublicLanguageData({ fetchImpl: fakeFetch, token: 'fake' });
  assert.equal(result.repoCount, 2);
  assert.equal(result.totalBytes, 10000);
  assert.deepEqual(
    result.categories.map((c) => [c.name, c.percent]),
    [
      ['Python', 80],
      ['Kotlin', 20],
    ]
  );

  // Failing request throws cleanly
  await assert.rejects(
    () =>
      fetchPublicLanguageData({
        token: 'fake',
        fetchImpl: async () => ({ ok: false, status: 503, headers: new Map(), json: async () => ({}) }),
      }),
    /failed: 503/
  );
});

test('parseNextLink pins api.github.com origin and validateSvg rejects mixed-case scripts', () => {
  assert.throws(
    () => parseNextLink('<https://evil.example/users/spicyfood2/repos?page=2>; rel="next"'),
    /Unexpected pagination URL/
  );
  assert.throws(
    () => parseNextLink('<https://api.github.com/gists?page=2>; rel="next"'),
    /Unexpected pagination URL/
  );
  assert.equal(
    parseNextLink('<https://api.github.com/users/spicyfood2/repos?page=2>; rel="next"'),
    'https://api.github.com/users/spicyfood2/repos?page=2'
  );
  assert.throws(() => validateSvg('<svg><SCRIPT>alert(1)</SCRIPT></svg>'));
  assert.throws(() => validateSvg('<svg onload="alert(1)"></svg>'));
  assert.throws(() => validateSvg('<svg><a href="javascript:alert(1)">x</a></svg>'));
  // Literal language label "JavaScript: 10.0%" in <title> must be accepted.
  const jsSvg = languageDonut(
    {
      totalBytes: 1000,
      categories: [
        { name: 'Python', bytes: 900, percent: 90.0 },
        { name: 'JavaScript', bytes: 100, percent: 10.0 },
      ],
      repoCount: 2,
    },
    new Date('2026-12-29T00:00:00Z')
  );
  assert.ok(jsSvg.includes('JavaScript'));
});

test('all committed SVGs pass validateSvg, have no orphan files or stale names, and resolve from README', () => {
  function walkSvgs(dir) {
    const found = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) found.push(...walkSvgs(full));
      else if (entry.name.endsWith('.svg')) found.push(full.replaceAll('\\', '/'));
    }
    return found.sort();
  }

  const svgs = walkSvgs('assets');
  assert.ok(svgs.length >= 6, 'Expected profile SVG assets to be present');
  for (const svgPath of svgs) {
    const content = readFileSync(svgPath, 'utf8');
    validateSvg(content);
    assert.ok(!/bhavye/i.test(content), `Stale handle found in ${svgPath}`);
  }

  const readme = readFileSync('README.md', 'utf8');
  assert.ok(!/bhavye/i.test(readme), 'Stale handle found in README.md');
  const imgPaths = [...readme.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)]
    .map((m) => m[1])
    .filter((p) => !/^https?:\/\//.test(p))
    .sort();
  assert.deepEqual(svgs, imgPaths, 'Committed assets/*.svg must match README image references exactly (no orphan SVGs)');
  for (const rel of imgPaths) {
    assert.ok(existsSync(rel), `Missing README image asset: ${rel}`);
  }
});
