import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  OWNER,
  DISPLAY_NAME,
  filterQualifyingRepos,
  aggregateLanguages,
  parseNextLink,
  fetchProfileData,
  renderMetricsOverviewSvg,
  renderLanguagesSvg,
  validateSvg,
  mapWeatherCode,
  getIstTimeInfo,
  fetchDelhiWeather,
  renderDeskWeatherSvg,
} from './activity.mjs';

test('mapWeatherCode covers clear, cloudy, fog, rain, snow, storm, and invalid codes', () => {
  assert.deepEqual(mapWeatherCode(0), { condition: 'clear', label: 'Clear' });
  assert.deepEqual(mapWeatherCode(1), { condition: 'cloudy', label: 'Mostly Clear' });
  assert.deepEqual(mapWeatherCode(2), { condition: 'cloudy', label: 'Partly Cloudy' });
  assert.deepEqual(mapWeatherCode(3), { condition: 'cloudy', label: 'Overcast' });
  assert.deepEqual(mapWeatherCode(45), { condition: 'fog', label: 'Haze / Fog' });
  assert.deepEqual(mapWeatherCode(48), { condition: 'fog', label: 'Haze / Fog' });
  assert.deepEqual(mapWeatherCode(61), { condition: 'rain', label: 'Rain' });
  assert.deepEqual(mapWeatherCode(82), { condition: 'rain', label: 'Rain' });
  assert.deepEqual(mapWeatherCode(73), { condition: 'snow', label: 'Snow' });
  assert.deepEqual(mapWeatherCode(95), { condition: 'storm', label: 'Thunderstorm' });
  assert.deepEqual(mapWeatherCode(99), { condition: 'storm', label: 'Thunderstorm' });
  assert.deepEqual(mapWeatherCode(NaN), { condition: 'clear', label: 'Clear' });
  assert.deepEqual(mapWeatherCode(null), { condition: 'clear', label: 'Clear' });
});

test('getIstTimeInfo maps UTC timestamps into IST dawn, day, dusk, and night periods', () => {
  // 00:30 UTC == 06:00 IST (dawn)
  assert.deepEqual(getIstTimeInfo(new Date('2026-12-29T00:30:00Z')), {
    hours: 6,
    minutes: 0,
    formattedTime: '06:00 IST',
    period: 'dawn',
  });
  // 06:45 UTC == 12:15 IST (day)
  assert.deepEqual(getIstTimeInfo(new Date('2026-12-29T06:45:00Z')), {
    hours: 12,
    minutes: 15,
    formattedTime: '12:15 IST',
    period: 'day',
  });
  // 12:30 UTC == 18:00 IST (dusk)
  assert.deepEqual(getIstTimeInfo(new Date('2026-12-29T12:30:00Z')), {
    hours: 18,
    minutes: 0,
    formattedTime: '18:00 IST',
    period: 'dusk',
  });
  // 17:00 UTC == 22:30 IST (night)
  assert.deepEqual(getIstTimeInfo(new Date('2026-12-29T17:00:00Z')), {
    hours: 22,
    minutes: 30,
    formattedTime: '22:30 IST',
    period: 'night',
  });
});

test('fetchDelhiWeather handles valid Open-Meteo responses and offline fallback', async () => {
  const live = await fetchDelhiWeather({
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ current: { temperature_2m: 23.6, weather_code: 45 } }),
    }),
  });
  assert.deepEqual(live, {
    tempC: 24,
    weatherCode: 45,
    condition: 'fog',
    label: 'Haze / Fog',
    isFallback: false,
  });

  const httpFail = await fetchDelhiWeather({
    fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({}) }),
  });
  assert.equal(httpFail.isFallback, true);
  assert.equal(httpFail.label, 'Offline');
  assert.equal(httpFail.tempC, null);

  const networkFail = await fetchDelhiWeather({
    fetchImpl: async () => {
      throw new Error('ECONNRESET');
    },
  });
  assert.equal(networkFail.isFallback, true);
  assert.equal(networkFail.label, 'Offline');
});

test('renderDeskWeatherSvg produces crisp, accessible, reduced-motion SVG with XML escaping', () => {
  const now = new Date('2026-12-29T17:00:00Z');
  const svg = renderDeskWeatherSvg(
    { tempC: 14, weatherCode: 0, condition: 'clear', label: 'Clear & <Cool>', isFallback: false },
    now
  );
  validateSvg(svg);
  assert.ok(svg.includes('shape-rendering="crispEdges"'));
  assert.ok(svg.includes('prefers-reduced-motion: reduce'));
  assert.ok(svg.includes('Clear &amp; &lt;Cool&gt;'));
  assert.ok(!svg.includes('<Cool>'));
  assert.ok(svg.includes('22:30 IST'));
  assert.ok(svg.includes('DELHI, IN'));
});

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

test('aggregateLanguages caps at 5 named + Other, rounds cleanly to 100.0%, and handles zero & single language', () => {
  const zero = aggregateLanguages([{}]);
  assert.equal(zero.totalBytes, 0);
  assert.equal(zero.languageCount, 0);
  assert.deepEqual(zero.categories, []);

  const single = aggregateLanguages([{ Python: 12000 }]);
  assert.equal(single.totalBytes, 12000);
  assert.equal(single.languageCount, 1);
  assert.deepEqual(single.categories, [{ name: 'Python', bytes: 12000, percent: 100 }]);

  const multi = aggregateLanguages([
    { Python: 300, TypeScript: 250, Kotlin: 200, JavaScript: 100, HTML: 80, CSS: 40, Shell: 30 },
  ]);
  assert.equal(multi.languageCount, 7);
  assert.equal(multi.categories.length, 6);
  assert.equal(multi.categories[5].name, 'Other');
  assert.equal(multi.categories[5].bytes, 70);
  const sumPct = multi.categories.reduce((acc, c) => acc + c.percent, 0);
  assert.equal(Number(sumPct.toFixed(1)), 100.0);
});

test('parseNextLink pins api.github.com origin and rejects unexpected origins or paths', () => {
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
});

test('fetchProfileData supports GraphQL contributions with token and falls back to public events', async () => {
  const makeFetch = ({ graphqlOk = true } = {}) => async (url) => {
    if (url === 'https://api.github.com/users/spicyfood2') {
      return {
        ok: true,
        headers: new Map(),
        json: async () => ({
          login: 'spicyfood2',
          name: 'Bhavye',
          public_repos: 5,
          followers: 12,
          following: 4,
          created_at: '2024-03-10T00:00:00Z',
        }),
      };
    }
    if (url.includes('/repos?type=owner') && url.endsWith('&page=1')) {
      return {
        ok: true,
        headers: new Map([
          ['link', '<https://api.github.com/users/spicyfood2/repos?type=owner&per_page=100&page=2>; rel="next"'],
        ]),
        json: async () => [
          { name: 'upgrade-atlas', owner: { login: 'spicyfood2' }, private: false, fork: false, archived: false, is_template: false, mirror_url: null, stargazers_count: 7, forks_count: 2 },
        ],
      };
    }
    if (url.includes('/repos?type=owner') && url.endsWith('&page=2')) {
      return {
        ok: true,
        headers: new Map(),
        json: async () => [
          { name: 'framepick', owner: { login: 'spicyfood2' }, private: false, fork: false, archived: false, is_template: false, mirror_url: null, stargazers_count: 3, forks_count: 1 },
          { name: 'spicyfood2', owner: { login: 'spicyfood2' }, private: false, fork: false, archived: false, is_template: false, mirror_url: null, stargazers_count: 99, forks_count: 99 },
        ],
      };
    }
    if (url.includes('/upgrade-atlas/languages')) {
      return { ok: true, headers: new Map(), json: async () => ({ Python: 8000 }) };
    }
    if (url.includes('/framepick/languages')) {
      return { ok: true, headers: new Map(), json: async () => ({ Kotlin: 2000 }) };
    }
    if (url === 'https://api.github.com/graphql') {
      if (!graphqlOk) return { ok: false, status: 401, headers: new Map(), json: async () => ({}) };
      return {
        ok: true,
        headers: new Map(),
        json: async () => ({
          data: {
            user: {
              contributionsCollection: {
                totalCommitContributions: 120,
                totalPullRequestContributions: 15,
                totalIssueContributions: 6,
                totalRepositoryContributions: 4,
                contributionCalendar: { totalContributions: 145 },
              },
            },
          },
        }),
      };
    }
    if (url.includes('/events/public')) {
      return {
        ok: true,
        headers: new Map(),
        json: async () => [
          { type: 'PushEvent' },
          { type: 'PushEvent' },
          { type: 'PullRequestEvent' },
          { type: 'IssuesEvent' },
        ],
      };
    }
    return { ok: false, status: 500, headers: new Map(), json: async () => ({}) };
  };

  const withGraphql = await fetchProfileData({ token: 'fake-token', fetchImpl: makeFetch({ graphqlOk: true }) });
  assert.equal(withGraphql.profile.name, DISPLAY_NAME);
  assert.equal(withGraphql.profile.login, OWNER);
  assert.equal(withGraphql.repos.count, 2);
  assert.equal(withGraphql.repos.totalStars, 10);
  assert.equal(withGraphql.repos.totalForks, 3);
  assert.equal(withGraphql.contributions.source, 'graphql');
  assert.equal(withGraphql.contributions.totalContributions, 145);

  const fallbackOnErr = await fetchProfileData({ token: 'bad-token', fetchImpl: makeFetch({ graphqlOk: false }) });
  assert.equal(fallbackOnErr.contributions.source, 'public-events');
  assert.equal(fallbackOnErr.contributions.totalContributions, 4);

  const noToken = await fetchProfileData({ token: '', fetchImpl: makeFetch({ graphqlOk: true }) });
  assert.equal(noToken.contributions.source, 'public-events');
  assert.equal(noToken.contributions.totalContributions, 4);
});

test('renderMetricsOverviewSvg and renderLanguagesSvg render real data, icons, and empty/single states', () => {
  const now = new Date('2026-12-29T12:00:00Z');
  const overviewSvg = renderMetricsOverviewSvg(
    {
      profile: { login: 'spicyfood2', name: 'Bhavye', publicRepos: 4, followers: 9, joinedYear: 2024 },
      repos: { count: 4, totalStars: 5, totalForks: 1 },
      contributions: { source: 'graphql', totalContributions: 88, commits: 72, pullRequests: 10 },
      achievements: [
        { id: 'repos', label: 'Public Repos', value: '4', detail: '4 qualifying', accent: '#58a6ff' },
        { id: 'languages', label: 'Languages', value: '3', detail: 'Across public code', accent: '#d29922' },
      ],
    },
    now
  );
  validateSvg(overviewSvg);
  assert.ok(overviewSvg.includes('Bhavye'));
  assert.ok(overviewSvg.includes('@spicyfood2'));
  assert.ok(overviewSvg.includes('88'));
  assert.ok(overviewSvg.includes('Joined 2024'));

  const zeroLangSvg = renderLanguagesSvg({ totalBytes: 0, categories: [], repoCount: 0 }, now);
  validateSvg(zeroLangSvg);
  assert.ok(zeroLangSvg.includes('No language bytes recorded'));

  const singleLangSvg = renderLanguagesSvg(
    { totalBytes: 5000, categories: [{ name: 'Python', bytes: 5000, percent: 100 }], repoCount: 1 },
    now
  );
  validateSvg(singleLangSvg);
  assert.ok(singleLangSvg.includes('Python'));
  assert.ok(singleLangSvg.includes('100.0%'));
  assert.ok(singleLangSvg.includes('1 qualifying repo'));

  const multiLangSvg = renderLanguagesSvg(
    {
      totalBytes: 1000,
      categories: [
        { name: 'Python', bytes: 600, percent: 60 },
        { name: 'JavaScript', bytes: 250, percent: 25 },
        { name: 'TypeScript', bytes: 150, percent: 15 },
      ],
      repoCount: 3,
    },
    now
  );
  validateSvg(multiLangSvg);
  assert.ok(multiLangSvg.includes('JavaScript'));
  assert.ok(multiLangSvg.includes('TypeScript'));
  assert.ok(multiLangSvg.includes('<path '));
});

test('validateSvg rejects disallowed elements, handlers, protocols, NaN, and undefined', () => {
  assert.throws(() => validateSvg('<svg xmlns="http://www.w3.org/2000/svg"><SCRIPT>alert(1)</SCRIPT></svg>'));
  assert.throws(() => validateSvg('<svg xmlns="http://www.w3.org/2000/svg"><foreignObject/></svg>'));
  assert.throws(() => validateSvg('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'));
  assert.throws(() => validateSvg('<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)">x</a></svg>'));
  assert.throws(() => validateSvg('<svg xmlns="http://www.w3.org/2000/svg"><text>NaN</text></svg>'));
  assert.throws(() => validateSvg('<svg xmlns="http://www.w3.org/2000/svg"><text>undefined</text></svg>'));
  assert.doesNotThrow(() =>
    validateSvg('<svg xmlns="http://www.w3.org/2000/svg"><text>JavaScript: 25.0%</text></svg>')
  );
});

test('all committed SVGs pass validateSvg and have exact bijection with README image references', () => {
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
  assert.ok(svgs.length === 3, `Expected 3 profile SVGs, found ${svgs.length}: ${svgs.join(', ')}`);
  for (const svgPath of svgs) {
    const content = readFileSync(svgPath, 'utf8');
    validateSvg(content);
  }

  const readme = readFileSync('README.md', 'utf8');
  const imgPaths = [...readme.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)]
    .map((m) => m[1])
    .filter((p) => !/^https?:\/\//.test(p))
    .sort();
  assert.deepEqual(svgs, imgPaths, 'Committed assets/*.svg must match README image references exactly');
  for (const rel of imgPaths) {
    assert.ok(existsSync(rel), `Missing README image asset: ${rel}`);
  }
});

test('no PII leaks across README, scripts, and generated SVGs', () => {
  const emailRe = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  const phoneRe = /(?<!\w)(?:\+91[\s-]?\d{5}[\s-]?\d{5}|\+?\d{1,3}[\s.-]\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4})(?!\w)/g;
  const streetRe = /\b\d{1,5}\s+(?:[A-Z][a-z]+\s+){1,2}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr)\b/g;

  const files = [
    'README.md',
    'activity.mjs',
    'desk-weather.mjs',
    'metrics-cards.mjs',
    'assets/desk-weather.svg',
    'assets/metrics-overview.svg',
    'assets/languages.svg',
  ];

  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    const emails = (content.match(emailRe) || []).filter(
      (addr) => !addr.toLowerCase().endsWith('@users.noreply.github.com')
    );
    assert.deepEqual(emails, [], `Unexpected email address in ${file}: ${emails.join(', ')}`);
    assert.deepEqual(content.match(phoneRe) || [], [], `Unexpected phone number in ${file}`);
    assert.deepEqual(content.match(streetRe) || [], [], `Unexpected street address in ${file}`);
  }
});
