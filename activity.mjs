// Build the public profile charts (monthly contributions + public repo language donut).
// Run from the profile repo with GitHub Actions' built-in GITHUB_TOKEN.
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const OWNER = 'spicyfood2';
export const EXCLUDED_REPOS = new Set(['spicyfood2']);

const DAY = 86400000;
const MAX_PAGES = 20;
const iso = (date) => date.toISOString().slice(0, 10);

export function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function monthsFor(now) {
  return Array.from({ length: 12 }, (_, i) => {
    const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1));
    return {
      key: iso(first).slice(0, 7),
      name: first.toLocaleString('en-US', { timeZone: 'UTC', month: 'short' }),
      n: 0,
    };
  });
}

export function aggregate(days, now) {
  if (!Array.isArray(days)) throw new Error('Unexpected calendar data');
  const months = monthsFor(now);
  const from = months[0].key + '-01';
  const today = iso(now);
  const seen = new Set();

  for (const entry of days) {
    if (!entry || typeof entry !== 'object') throw new Error('Unexpected calendar data');
    const { date, contributionCount: n } = entry;
    if (
      typeof date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      Number.isNaN(Date.parse(date)) ||
      iso(new Date(date)) !== date ||
      !Number.isSafeInteger(n) ||
      n < 0 ||
      n > 1000000 ||
      seen.has(date)
    ) {
      throw new Error('Unexpected calendar data');
    }
    if (date < from || date > today) continue;
    seen.add(date);
    const bucket = months.find((m) => m.key === date.slice(0, 7));
    if (!bucket) throw new Error('Unexpected calendar month bucket');
    bucket.n += n;
  }

  const required = Math.floor((Date.parse(today) - Date.parse(from)) / DAY) + 1;
  if (seen.size !== required) {
    throw new Error('Incomplete calendar. Keeping the previous graph.');
  }
  return months;
}

export function filterQualifyingRepos(repos, owner = OWNER, excluded = EXCLUDED_REPOS) {
  if (!Array.isArray(repos)) throw new Error('Unexpected repository list');
  const ownerLower = owner.toLowerCase();
  const excludedLower = new Set([...excluded].map((n) => n.toLowerCase()));
  return repos.filter((repo) => {
    if (!repo || typeof repo !== 'object') return false;
    const repoOwner = repo.owner?.login?.toLowerCase();
    const repoName = typeof repo.name === 'string' ? repo.name.toLowerCase() : '';
    if (repoOwner !== ownerLower) return false;
    if (repo.private !== false) return false;
    if (repo.fork || repo.archived || repo.is_template || repo.mirror_url) return false;
    if (!repoName || excludedLower.has(repoName)) return false;
    return true;
  });
}

export function aggregateLanguages(languageMaps, maxNamed = 4) {
  if (!Array.isArray(languageMaps)) throw new Error('Unexpected language map list');
  const totals = new Map();

  for (const map of languageMaps) {
    if (!map || typeof map !== 'object' || Array.isArray(map)) {
      throw new Error('Unexpected repository language payload');
    }
    for (const [lang, bytes] of Object.entries(map)) {
      if (typeof lang !== 'string' || !lang.trim()) {
        throw new Error('Invalid language name');
      }
      if (!Number.isSafeInteger(bytes) || bytes < 0) {
        throw new Error(`Invalid byte count for ${lang}`);
      }
      if (bytes === 0) continue;
      totals.set(lang, (totals.get(lang) || 0) + bytes);
    }
  }

  const sorted = [...totals.entries()].sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return a[0].localeCompare(b[0]);
  });

  const totalBytes = sorted.reduce((acc, [, b]) => acc + b, 0);
  if (totalBytes === 0) {
    return { totalBytes: 0, categories: [] };
  }

  const top = sorted.slice(0, maxNamed).map(([name, bytes]) => ({ name, bytes }));
  const restBytes = sorted.slice(maxNamed).reduce((acc, [, b]) => acc + b, 0);
  if (restBytes > 0) {
    top.push({ name: 'Other', bytes: restBytes });
  }

  // Compute percentages once from totalBytes, preserving exact 100.0% sum via largest-remainder rounding to 0.1%.
  const exactTenths = top.map((c) => (c.bytes * 1000) / totalBytes);
  const floors = exactTenths.map((v) => Math.floor(v));
  let remainder = 1000 - floors.reduce((a, b) => a + b, 0);
  const order = exactTenths
    .map((v, i) => ({ i, frac: v - floors[i] }))
    .sort((a, b) => (b.frac !== a.frac ? b.frac - a.frac : a.i - b.i));
  for (let k = 0; k < remainder; k++) {
    floors[order[k].i] += 1;
  }

  const categories = top.map((c, i) => ({
    name: c.name,
    bytes: c.bytes,
    percent: Number((floors[i] / 10).toFixed(1)),
  }));

  return { totalBytes, categories };
}

export function parseNextLink(linkHeader) {
  if (!linkHeader) return null;
  for (const part of linkHeader.split(',')) {
    const match = part.match(/<([^>]+)>;\s*rel="next"/);
    if (!match) continue;
    const url = new URL(match[1]);
    if (url.origin !== 'https://api.github.com' || !/^\/users?\/[^/]+\/repos$/.test(url.pathname)) {
      throw new Error('Unexpected pagination URL origin or path');
    }
    return url.href;
  }
  return null;
}

export async function fetchCalendar(now, { token = process.env.GITHUB_TOKEN, fetchImpl = fetch } = {}) {
  if (!token) throw new Error('Use the GitHub Actions workflow to refresh the graph.');
  const query = `query Calendar($from:DateTime!, $to:DateTime!) {
    user(login:"${OWNER}") {
      contributionsCollection(from:$from, to:$to) {
        contributionCalendar { weeks { contributionDays { date contributionCount } } }
      }
    }
  }`;
  const variables = { from: monthsFor(now)[0].key + '-01T00:00:00Z', to: now.toISOString() };
  const res = await fetchImpl('https://api.github.com/graphql', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      'User-Agent': 'spicyfood2-profile',
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error('GitHub calendar request failed: ' + res.status);
  const result = await res.json();
  const weeks = result.data?.user?.contributionsCollection?.contributionCalendar?.weeks;
  if (result.errors?.length || !Array.isArray(weeks)) {
    throw new Error('GitHub calendar unavailable');
  }
  return weeks.flatMap((w) => w.contributionDays);
}

export async function fetchPublicLanguageData({
  owner = OWNER,
  token = process.env.GITHUB_TOKEN,
  fetchImpl = fetch,
  excluded = EXCLUDED_REPOS,
} = {}) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'spicyfood2-profile',
  };
  if (token) headers.Authorization = 'Bearer ' + token;

  const allRepos = [];
  let nextUrl = `https://api.github.com/users/${encodeURIComponent(owner)}/repos?type=owner&per_page=100&page=1`;
  let pages = 0;

  while (nextUrl) {
    pages += 1;
    if (pages > MAX_PAGES) throw new Error('Repository pagination exceeded safety bound');
    const res = await fetchImpl(nextUrl, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers,
    });
    if (!res.ok) throw new Error('GitHub repos request failed: ' + res.status);
    const batch = await res.json();
    if (!Array.isArray(batch)) throw new Error('Unexpected repos response');
    allRepos.push(...batch);
    nextUrl = parseNextLink(res.headers?.get?.('link') || null);
  }

  const qualifying = filterQualifyingRepos(allRepos, owner, excluded);
  const languageMaps = [];

  for (const repo of qualifying) {
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo.name)}/languages`;
    const res = await fetchImpl(url, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers,
    });
    if (!res.ok) throw new Error(`GitHub languages request failed for ${repo.name}: ${res.status}`);
    languageMaps.push(await res.json());
  }

  return {
    repoCount: qualifying.length,
    ...aggregateLanguages(languageMaps),
  };
}

export function graph(months, now) {
  const sum = months.reduce((total, m) => total + m.n, 0);
  const max = Math.max(1, ...months.map((m) => m.n));
  const top = 86;
  const base = 172;
  const points = months.map(({ n }, i) => [274 + i * 43, +(base - ((base - top) * n) / max).toFixed(2)]);
  const line = 'M' + points.map((p) => p.join(' ')).join(' L');
  const describe = months.map((m) => `${m.name} ${m.key.slice(0, 4)} ${m.n}`).join(', ');
  const currentMonthName = months[11].name;
  const dateText = iso(now);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="780" height="240" viewBox="0 0 780 240" role="img" aria-labelledby="heading detail">
  <title id="heading">${escapeXml(sum)} contributions across 12 UTC calendar months through ${escapeXml(dateText)}</title>
  <desc id="detail">Monthly totals from the public GitHub contribution calendar. ${escapeXml(currentMonthName)} is in progress. ${escapeXml(describe)}.</desc>
  <defs>
    <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
      <stop stop-color="#f5a623" stop-opacity=".38"/>
      <stop offset="1" stop-color="#f5a623" stop-opacity=".02"/>
    </linearGradient>
  </defs>
  <rect width="778" height="238" x="1" y="1" rx="14" fill="#0d0e11" stroke="#2a2f3b" stroke-width="2"/>
  <path d="M1 49H779M238 68V216" stroke="#232732" stroke-width="1.5"/>
  <circle cx="24" cy="25" r="5" fill="#e8453c"/><circle cx="42" cy="25" r="5" fill="#f5a623"/><circle cx="60" cy="25" r="5" fill="#596070"/>
  <g font-family="Consolas, monospace" font-size="16">
    <text x="86" y="31" fill="#f5a623">spicyfood2 <tspan fill="#8c92a0">~/github</tspan> $ <tspan fill="#f4f1ea">node activity.mjs</tspan></text>
    <text x="754" y="31" text-anchor="end" fill="#8c92a0">${escapeXml(dateText)} UTC</text>
  </g>
  <g font-family="Segoe UI, Arial, sans-serif">
    <text x="24" y="96" font-size="22" font-weight="600" fill="#f4f1ea">Contributions</text>
    <text x="22" y="156" font-size="${sum >= 100000 ? 38 : 56}" font-weight="700" fill="#f5a623">${escapeXml(sum.toLocaleString('en-US'))}</text>
    <text x="24" y="188" font-size="16" fill="#b4bac8">Last 12 UTC months</text>
    <text x="24" y="212" font-size="15" fill="#8c92a0">* ${escapeXml(currentMonthName)} in progress</text>
    <path d="M274 86H747M274 129H747M274 172H747" stroke="#2b3140" fill="none" stroke-dasharray="4 5"/>
    <path d="${line} L747 172H274Z" fill="url(#fill)"/>
    <path d="${line}" stroke="#f5a623" stroke-width="3" fill="none" stroke-linejoin="round"/>
    ${points
      .map(([x, y], i) => {
        const m = months[i];
        const ink = m.n ? '#f5a623' : '#8c92a0';
        const label = i === 11 ? `${m.name}*` : m.name;
        return `<g text-anchor="middle">
      <title>${escapeXml(m.name)} ${escapeXml(m.key.slice(0, 4))} · ${m.n} contributions${i === 11 ? ' (in progress)' : ''}</title>
      ${i === 11 ? `<circle cx="${x}" cy="${y}" r="11" fill="#e8453c" opacity=".24"/>` : ''}
      <circle cx="${x}" cy="${y}" r="${m.n ? 5 : 3.8}" fill="${i === 11 && m.n ? '#e8453c' : m.n ? '#f5a623' : '#4d5465'}" stroke="#0d0e11" stroke-width="1.5"/>
      ${m.n ? `<text x="${x}" y="${y - 13}" fill="#f4f1ea" font-size="${m.n >= 1000 ? 13 : 15}">${m.n}</text>` : ''}
      <text x="${x}" y="206" font-size="15" fill="${ink}">${escapeXml(label)}</text>
    </g>`;
      })
      .join('\n    ')}
  </g>
</svg>\n`;

  validateSvg(svg);
  return svg;
}

const LANG_PALETTE = ['#e8453c', '#f5a623', '#f4f1ea', '#7b8cde', '#6c7486'];

export function languageDonut({ totalBytes, categories, repoCount = 0 }, now) {
  const dateText = iso(now);
  const cx = 114;
  const cy = 96;
  const r = 56;
  const strokeWidth = 22;
  const circumference = 2 * Math.PI * r;

  const descParts = categories.map((c) => `${c.name} ${c.percent.toFixed(1)}%`).join(', ');
  const repoLabel = `${repoCount} public ${repoCount === 1 ? 'project' : 'projects'}`;

  let rings = '';
  let legend = '';

  if (totalBytes === 0 || categories.length === 0) {
    rings = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#2a2f3b" stroke-width="${strokeWidth}"/>
    <text x="${cx}" y="${cy + 5}" text-anchor="middle" font-size="15" fill="#8c92a0">No data</text>`;
    legend = `<text x="218" y="96" font-size="17" fill="#f4f1ea">No language bytes recorded in qualifying public repositories yet.</text>
    <text x="218" y="124" font-size="15" fill="#8c92a0">Excludes forks, archives, templates, mirrors, and this profile repo.</text>`;
  } else if (categories.length === 1) {
    const only = categories[0];
    const color = LANG_PALETTE[0];
    rings = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="${strokeWidth}">
      <title>${escapeXml(only.name)}: 100.0%</title>
    </circle>
    <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="22" font-weight="700" fill="#f4f1ea">${repoCount}</text>
    <text x="${cx}" y="${cy + 18}" text-anchor="middle" font-size="14" fill="#8c92a0">${repoCount === 1 ? 'public repo' : 'public repos'}</text>`;
    legend = `<g transform="translate(218 68)">
      <rect x="0" y="0" width="14" height="14" rx="4" fill="${color}"/>
      <text x="24" y="13" font-size="18" font-weight="600" fill="#f4f1ea">${escapeXml(only.name)}</text>
      <text x="24" y="40" font-size="16" fill="#f5a623">100.0% of code bytes across ${escapeXml(repoLabel)}</text>
    </g>`;
  } else {
    let offset = 0;
    const segments = categories.map((cat, idx) => {
      const color = LANG_PALETTE[idx % LANG_PALETTE.length];
      const frac = cat.bytes / totalBytes;
      const segLen = +(frac * circumference).toFixed(2);
      const gap = 2.5;
      const dashLen = Math.max(1, +(segLen - gap).toFixed(2));
      const dashOffset = +(-offset).toFixed(2);
      offset += segLen;
      return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-dasharray="${dashLen} ${circumference.toFixed(2)}" stroke-dashoffset="${dashOffset}" transform="rotate(-90 ${cx} ${cy})">
      <title>${escapeXml(cat.name)}: ${cat.percent.toFixed(1)}%</title>
    </circle>`;
    });
    rings = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#1b1f29" stroke-width="${strokeWidth}"/>
    ${segments.join('\n    ')}
    <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="22" font-weight="700" fill="#f4f1ea">${repoCount}</text>
    <text x="${cx}" y="${cy + 18}" text-anchor="middle" font-size="14" fill="#8c92a0">${repoCount === 1 ? 'public repo' : 'public repos'}</text>`;

    legend = categories
      .map((cat, idx) => {
        const color = LANG_PALETTE[idx % LANG_PALETTE.length];
        const col = idx < 3 ? 0 : 1;
        const row = idx < 3 ? idx : idx - 3;
        const x = 218 + col * 276;
        const y = 62 + row * 34;
        return `<g transform="translate(${x} ${y})">
      <rect x="0" y="0" width="14" height="14" rx="3.5" fill="${color}"/>
      <text x="22" y="13" font-size="17" font-weight="600" fill="#f4f1ea">${escapeXml(cat.name)}</text>
      <text x="246" y="13" text-anchor="end" font-family="Consolas, monospace" font-size="16" fill="#b4bac8">${cat.percent.toFixed(1)}%</text>
    </g>`;
      })
      .join('\n    ');
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="780" height="192" viewBox="0 0 780 192" role="img" aria-labelledby="lang-title lang-desc">
  <title id="lang-title">Language byte share across ${escapeXml(repoLabel)} as of ${escapeXml(dateText)} UTC</title>
  <desc id="lang-desc">Share of code by bytes in public repositories owned by spicyfood2 (clockwise from top): ${escapeXml(descParts || 'no data')}.</desc>
  <rect width="778" height="190" x="1" y="1" rx="14" fill="#0d0e11" stroke="#2a2f3b" stroke-width="2"/>
  <g font-family="Segoe UI, Arial, sans-serif">
    <text x="218" y="38" font-size="20" font-weight="600" fill="#f4f1ea">Languages</text>
    <text x="754" y="37" text-anchor="end" font-family="Consolas, monospace" font-size="15" fill="#8c92a0">${escapeXml(dateText)} UTC</text>
    ${rings}
    ${legend}
    <text x="218" y="174" font-size="15" fill="#8c92a0">Share of code by bytes in my public projects.</text>
  </g>
</svg>\n`;

  validateSvg(svg);
  return svg;
}

export function validateSvg(svg) {
  if (typeof svg !== 'string' || !svg.startsWith('<svg ') || !svg.trimEnd().endsWith('</svg>')) {
    throw new Error('Generated SVG is malformed');
  }
  if (
    svg.includes('NaN') ||
    svg.includes('undefined') ||
    /<script\b|<foreignobject\b|\bon[a-z]+\s*=|(?:href|src)\s*=\s*["']\s*javascript:/i.test(svg)
  ) {
    throw new Error('Generated SVG contains invalid values or disallowed elements');
  }
}

export async function runRefresh({ now = new Date(), token = process.env.GITHUB_TOKEN, fetchImpl = fetch } = {}) {
  const [days, langData] = await Promise.all([
    fetchCalendar(now, { token, fetchImpl }),
    fetchPublicLanguageData({ token, fetchImpl }),
  ]);

  const months = aggregate(days, now);
  const activitySvg = graph(months, now);
  const languagesSvg = languageDonut(langData, now);

  await writeFile(new URL('./assets/activity.svg', import.meta.url), activitySvg, 'utf8');
  await writeFile(new URL('./assets/languages.svg', import.meta.url), languagesSvg, 'utf8');

  const totalContributions = months.reduce((acc, m) => acc + m.n, 0);
  console.log(
    `Rendered 12 UTC months (${totalContributions} contributions) and ${langData.categories.length} language categories across ${langData.repoCount} public repos through ${iso(now)}`
  );
  return { months, langData };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await runRefresh();
}
