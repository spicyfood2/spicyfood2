// Build profile overview and language breakdown SVG cards from GitHub's APIs.

export const OWNER = 'spicyfood2';
export const DISPLAY_NAME = 'Bhavye';
export const EXCLUDED_REPOS = new Set(['spicyfood2']);

const MAX_PAGES = 20;
const REQUEST_TIMEOUT_MS = 30000;
const USER_AGENT = 'spicyfood2-profile';

const THEME = {
  bg: '#0d1117',
  panel: '#161b22',
  border: '#30363d',
  text: '#e6edf3',
  muted: '#8b949e',
  blue: '#58a6ff',
  green: '#3fb950',
  amber: '#d29922',
  barEmpty: '#21262d',
  fontSans: 'Segoe UI, Arial, sans-serif',
  fontMono: 'Consolas, monospace',
};

const LANG_COLORS = {
  Python: '#3572A5',
  TypeScript: '#3178C6',
  Kotlin: '#A97BFF',
  JavaScript: '#F1E05A',
  HTML: '#E34C26',
  CSS: '#563D7C',
  Rust: '#DEA584',
  Shell: '#89E051',
  'Jupyter Notebook': '#DA5B0B',
  Other: '#8b949e',
};

const FALLBACK_PALETTE = ['#58a6ff', '#3fb950', '#d29922', '#A97BFF', '#8b949e'];

const CONTRIBUTIONS_QUERY = `query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      totalRepositoryContributions
      contributionCalendar {
        totalContributions
      }
    }
  }
}`;

const isoDate = (date) => {
  const value = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(value.getTime())) throw new Error('Invalid date provided');
  return value.toISOString().slice(0, 10);
};

const toCount = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : 0);

const formatNumber = (value) => toCount(value).toLocaleString('en-US');

const langColor = (name, idx = 0) => LANG_COLORS[name] || FALLBACK_PALETTE[idx % FALLBACK_PALETTE.length];

export function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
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

export function aggregateLanguages(languageMaps, maxNamed = 5) {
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
    return { totalBytes: 0, languageCount: 0, categories: [] };
  }

  const top = sorted.slice(0, maxNamed).map(([name, bytes]) => ({ name, bytes }));
  const restBytes = sorted.slice(maxNamed).reduce((acc, [, b]) => acc + b, 0);
  if (restBytes > 0) {
    top.push({ name: 'Other', bytes: restBytes });
  }

  // Largest-remainder rounding keeps tenths summing to exactly 100.0%.
  const exactTenths = top.map((c) => (c.bytes * 1000) / totalBytes);
  const floors = exactTenths.map((v) => Math.floor(v));
  const remainder = 1000 - floors.reduce((a, b) => a + b, 0);
  const order = exactTenths
    .map((v, i) => ({ i, frac: v - floors[i] }))
    .sort((a, b) => (b.frac !== a.frac ? b.frac - a.frac : a.i - b.i));
  for (let k = 0; k < remainder; k += 1) {
    floors[order[k].i] += 1;
  }

  const categories = top.map((c, i) => ({
    name: c.name,
    bytes: c.bytes,
    percent: Number((floors[i] / 10).toFixed(1)),
  }));

  return { totalBytes, languageCount: sorted.length, categories };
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

function buildHeaders(token) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': USER_AGENT,
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function fetchJson(url, headers, fetchImpl, options = {}) {
  const res = await fetchImpl(url, {
    method: options.method || 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers,
    body: options.body,
  });
  if (!res.ok) throw new Error(`GitHub request failed (${res.status}): ${url}`);
  return { data: await res.json(), headers: res.headers };
}

async function fetchAllRepos(owner, headers, fetchImpl) {
  const allRepos = [];
  let nextUrl = `https://api.github.com/users/${encodeURIComponent(owner)}/repos?type=owner&per_page=100&page=1`;
  let pages = 0;

  while (nextUrl) {
    pages += 1;
    if (pages > MAX_PAGES) throw new Error('Repository pagination exceeded safety bound');
    const { data, headers: resHeaders } = await fetchJson(nextUrl, headers, fetchImpl);
    if (!Array.isArray(data)) throw new Error('Unexpected repos response');
    allRepos.push(...data);
    nextUrl = parseNextLink(resHeaders?.get?.('link') || null);
  }
  return allRepos;
}

async function fetchGraphqlContributions(owner, headers, fetchImpl) {
  const { data } = await fetchJson(
    'https://api.github.com/graphql',
    { ...headers, 'Content-Type': 'application/json' },
    fetchImpl,
    {
      method: 'POST',
      body: JSON.stringify({ query: CONTRIBUTIONS_QUERY, variables: { login: owner } }),
    }
  );
  if (Array.isArray(data?.errors) && data.errors.length > 0) {
    throw new Error('GitHub GraphQL returned errors');
  }
  const col = data?.data?.user?.contributionsCollection;
  if (!col || typeof col !== 'object') {
    throw new Error('Unexpected GraphQL contributions payload');
  }
  return {
    source: 'graphql',
    totalContributions: toCount(col.contributionCalendar?.totalContributions),
    commits: toCount(col.totalCommitContributions),
    pullRequests: toCount(col.totalPullRequestContributions),
    issues: toCount(col.totalIssueContributions),
    repositories: toCount(col.totalRepositoryContributions),
  };
}

async function fetchPublicEventContributions(owner, headers, fetchImpl) {
  const url = `https://api.github.com/users/${encodeURIComponent(owner)}/events/public?per_page=100`;
  const { data } = await fetchJson(url, headers, fetchImpl);
  if (!Array.isArray(data)) throw new Error('Unexpected public events response');

  let commits = 0;
  let pullRequests = 0;
  let issues = 0;
  let repositories = 0;

  for (const event of data) {
    switch (event?.type) {
      case 'PushEvent':
        commits += 1;
        break;
      case 'PullRequestEvent':
        pullRequests += 1;
        break;
      case 'IssuesEvent':
        issues += 1;
        break;
      case 'CreateEvent':
        repositories += 1;
        break;
      default:
        break;
    }
  }

  return {
    source: 'public-events',
    totalContributions: commits + pullRequests + issues + repositories,
    commits,
    pullRequests,
    issues,
    repositories,
  };
}

function buildAchievements(profile, repoSummary, contributions, languages) {
  const starsAndForks = repoSummary.totalStars + repoSummary.totalForks;
  const contribDetail =
    contributions.source === 'graphql' ? '12m contributions' : 'Recent public events';

  return [
    {
      id: 'repos',
      label: 'Public Repos',
      value: formatNumber(profile.publicRepos),
      detail: `${formatNumber(repoSummary.count)} qualifying`,
      accent: THEME.blue,
    },
    {
      id: 'languages',
      label: 'Languages',
      value: formatNumber(languages.languageCount ?? languages.categories.length),
      detail: 'Across public code',
      accent: THEME.amber,
    },
    {
      id: 'contributions',
      label: 'Contributions',
      value: formatNumber(contributions.totalContributions),
      detail: contribDetail,
      accent: THEME.green,
    },
    {
      id: 'stars',
      label: 'Stars & Forks',
      value: formatNumber(starsAndForks),
      detail: `${formatNumber(repoSummary.totalStars)}★ · ${formatNumber(repoSummary.totalForks)} forks`,
      accent: THEME.amber,
    },
  ];
}

export async function fetchProfileData({
  owner = OWNER,
  token = process.env.GITHUB_TOKEN,
  fetchImpl = fetch,
  excluded = EXCLUDED_REPOS,
} = {}) {
  const headers = buildHeaders(token);
  const { data: rawProfile } = await fetchJson(
    `https://api.github.com/users/${encodeURIComponent(owner)}`,
    headers,
    fetchImpl
  );
  if (!rawProfile || typeof rawProfile !== 'object') {
    throw new Error('Unexpected GitHub user profile response');
  }

  const createdAt = typeof rawProfile.created_at === 'string' ? rawProfile.created_at : null;
  const parsedCreatedYear = createdAt ? new Date(createdAt).getUTCFullYear() : null;
  const profile = {
    login: typeof rawProfile.login === 'string' && rawProfile.login ? rawProfile.login : owner,
    name: DISPLAY_NAME,
    publicRepos: toCount(rawProfile.public_repos),
    followers: toCount(rawProfile.followers),
    following: toCount(rawProfile.following),
    createdAt,
    joinedYear: Number.isInteger(parsedCreatedYear) ? parsedCreatedYear : null,
  };

  const allRepos = await fetchAllRepos(owner, headers, fetchImpl);
  const qualifying = filterQualifyingRepos(allRepos, owner, excluded);
  const repoSummary = {
    count: qualifying.length,
    totalStars: qualifying.reduce((sum, r) => sum + toCount(r.stargazers_count), 0),
    totalForks: qualifying.reduce((sum, r) => sum + toCount(r.forks_count), 0),
  };

  const languageMaps = [];
  for (const repo of qualifying) {
    const langUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo.name)}/languages`;
    const { data } = await fetchJson(langUrl, headers, fetchImpl);
    languageMaps.push(data);
  }
  const languages = {
    repoCount: qualifying.length,
    ...aggregateLanguages(languageMaps, 5),
  };

  let contributions;
  if (token) {
    try {
      contributions = await fetchGraphqlContributions(owner, headers, fetchImpl);
    } catch {
      contributions = await fetchPublicEventContributions(owner, headers, fetchImpl);
    }
  } else {
    contributions = await fetchPublicEventContributions(owner, headers, fetchImpl);
  }

  const achievements = buildAchievements(profile, repoSummary, contributions, languages);

  return { profile, repos: repoSummary, contributions, achievements, languages };
}

function validateSvg(svg) {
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

function renderAchievementIcon(id, color) {
  switch (id) {
    case 'repos':
      return `<g fill="none" stroke="${color}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
        <path d="M3 2.5h8.5a1.5 1.5 0 0 1 1.5 1.5v9.5H4.5A1.5 1.5 0 0 1 3 12V2.5z"/>
        <path d="M3 11.5h10M6 5.5h4.5"/>
      </g>`;
    case 'languages':
      return `<g fill="none" stroke="${color}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
        <path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5M8.8 3.2 7.2 12.8"/>
      </g>`;
    case 'contributions':
      return `<g fill="${color}">
        <rect x="2" y="2" width="3.5" height="3.5" rx="0.8"/>
        <rect x="6.5" y="2" width="3.5" height="3.5" rx="0.8" opacity="0.55"/>
        <rect x="11" y="2" width="3.5" height="3.5" rx="0.8"/>
        <rect x="2" y="6.5" width="3.5" height="3.5" rx="0.8" opacity="0.4"/>
        <rect x="6.5" y="6.5" width="3.5" height="3.5" rx="0.8"/>
        <rect x="11" y="6.5" width="3.5" height="3.5" rx="0.8" opacity="0.7"/>
        <rect x="2" y="11" width="3.5" height="3.5" rx="0.8"/>
        <rect x="6.5" y="11" width="3.5" height="3.5" rx="0.8" opacity="0.7"/>
        <rect x="11" y="11" width="3.5" height="3.5" rx="0.8" opacity="0.4"/>
      </g>`;
    case 'stars':
      return `<path d="M8 1.6 9.9 5.5l4.3.6-3.1 3 .7 4.3L8 11.4l-3.8 2 .7-4.3-3.1-3 4.3-.6L8 1.6z" fill="${color}"/>`;
    default:
      return `<circle cx="8" cy="8" r="5" fill="${color}"/>`;
  }
}

export function renderLanguageIcon(langName) {
  const key = String(langName || '').trim();
  switch (key) {
    case 'Python':
      return `<g>
        <path d="M8 1.5c-2.6 0-2.5 1.1-2.5 1.1v1.8h2.6v.6H4.3S2 4.7 2 7.4c0 2.6 2 2.5 2 2.5h1.2V8.6s-.1-1.7 1.7-1.7h2.7s1.6 0 1.6-1.6V3.1S11.5 1.5 8 1.5zm-1.4 1a.6.6 0 1 1 0 1.2.6.6 0 0 1 0-1.2z" fill="#3572A5"/>
        <path d="M8 14.5c2.6 0 2.5-1.1 2.5-1.1v-1.8H7.9v-.6h3.8s2.3.3 2.3-2.4c0-2.6-2-2.5-2-2.5h-1.2v1.3s.1 1.7-1.7 1.7H6.4s-1.6 0-1.6 1.6v2.2S4.5 14.5 8 14.5zm1.4-1a.6.6 0 1 1 0-1.2.6.6 0 0 1 0 1.2z" fill="#d29922"/>
      </g>`;
    case 'TypeScript':
      return `<g>
        <rect x="1.5" y="1.5" width="13" height="13" rx="2.5" fill="#3178C6"/>
        <path d="M4.2 7h4.2v1.2H6.9v4.3H5.7V8.2H4.2V7zm5.1 4.2c.3.2.8.4 1.3.4.6 0 .9-.2.9-.6 0-.3-.2-.5-.9-.8-1-.3-1.5-.8-1.5-1.6 0-1 .8-1.7 2.1-1.7.6 0 1.1.1 1.5.3l-.3 1c-.3-.2-.7-.3-1.2-.3-.5 0-.8.2-.8.5 0 .3.2.5.9.8 1 .3 1.5.8 1.5 1.7 0 1-.8 1.7-2.2 1.7-.7 0-1.3-.2-1.7-.4l.4-1z" fill="#e6edf3"/>
      </g>`;
    case 'Kotlin':
      return `<g>
        <polygon points="2,2 14,2 8,8 14,14 2,14" fill="#A97BFF"/>
        <polygon points="2,2 8,2 2,8" fill="#58a6ff" opacity="0.65"/>
      </g>`;
    case 'JavaScript':
      return `<g>
        <rect x="1.5" y="1.5" width="13" height="13" rx="2.5" fill="#F1E05A"/>
        <path d="M6.4 6.8h1.3v3.8c0 1.3-.6 1.9-1.7 1.9-.5 0-.9-.1-1.2-.3l.3-1c.2.1.5.2.8.2.4 0 .5-.2.5-.8V6.8zm2.4 4.3c.3.2.8.4 1.4.4.6 0 .9-.2.9-.6 0-.3-.2-.5-.9-.8-1-.3-1.5-.8-1.5-1.6 0-1 .8-1.7 2.1-1.7.6 0 1.1.1 1.4.3l-.3 1c-.3-.2-.7-.3-1.2-.3-.5 0-.8.2-.8.5 0 .3.2.5.9.8 1 .3 1.5.8 1.5 1.7 0 1-.8 1.7-2.2 1.7-.7 0-1.3-.2-1.7-.4l.4-1z" fill="#0d1117"/>
      </g>`;
    case 'HTML':
      return `<g>
        <path d="M2.5 2h11l-1 10.6L8 14l-4.5-1.4L2.5 2z" fill="#E34C26"/>
        <path d="M5.1 4.6h5.8l-.2 1.4H6.5l.1 1.4h3.9l-.3 3.3L8 11.4l-2.2-.7-.1-1.6H7l.1.8.9.3.9-.3.1-1.2H5.4L5.1 4.6z" fill="#e6edf3"/>
      </g>`;
    case 'CSS':
      return `<g>
        <path d="M2.5 2h11l-1 10.6L8 14l-4.5-1.4L2.5 2z" fill="#563D7C"/>
        <path d="M5.1 4.6h5.8l-.3 1.4H6.5l-.1 1.3h3.9l-.3 3.4L8 11.4l-2.2-.7-.1-1.6H7l.1.8.9.3.9-.3.1-1.2H5.2l.2-1.4H5l.1-1.1z" fill="#e6edf3"/>
      </g>`;
    case 'Rust':
      return `<g fill="none" stroke="#DEA584" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="8" cy="8" r="5"/>
        <path d="M6.2 10.5v-5h2.3a1.4 1.4 0 0 1 0 2.8H6.2M8.3 8.3l1.7 2.2"/>
      </g>`;
    case 'Shell':
      return `<g>
        <rect x="1.5" y="2.5" width="13" height="11" rx="2" fill="#161b22" stroke="#89E051" stroke-width="1.2"/>
        <path d="M4.5 6.2 7 8l-2.5 1.8M8.2 10.2h3.3" fill="none" stroke="#89E051" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
      </g>`;
    case 'Jupyter Notebook':
      return `<g>
        <ellipse cx="8" cy="8" rx="4.5" ry="5.5" fill="none" stroke="#DA5B0B" stroke-width="1.6"/>
        <circle cx="11.5" cy="3.2" r="1.3" fill="#8b949e"/>
        <circle cx="4.2" cy="12.5" r="1.2" fill="#8b949e"/>
        <circle cx="4.5" cy="3.6" r="1" fill="#DA5B0B"/>
      </g>`;
    default:
      return `<g fill="none" stroke="#8b949e" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M5.5 4.5 2.2 8l3.3 3.5M10.5 4.5 13.8 8l-3.3 3.5M8.8 3.5 7.2 12.5"/>
      </g>`;
  }
}

export function renderMetricsOverviewSvg(data, now = new Date()) {
  const dateText = isoDate(now);
  const profile = data?.profile || {};
  const repos = data?.repos || {};
  const contributions = data?.contributions || {};
  const achievements = Array.isArray(data?.achievements) ? data.achievements.slice(0, 4) : [];

  const name = profile.name || DISPLAY_NAME;
  const login = profile.login || OWNER;
  const joinedLabel = Number.isInteger(profile.joinedYear) ? `Joined ${profile.joinedYear}` : 'Public profile';
  const contribSourceLabel =
    contributions.source === 'graphql' ? 'Past 12 months (GraphQL)' : 'Recent public events';

  const leftRows = [
    { label: 'Public Repos', value: formatNumber(profile.publicRepos), color: THEME.blue },
    { label: 'Followers', value: formatNumber(profile.followers), color: THEME.text },
    { label: 'Stars Earned', value: formatNumber(repos.totalStars), color: THEME.amber },
    { label: 'Forks', value: formatNumber(repos.totalForks), color: THEME.text },
    { label: 'Contributions', value: formatNumber(contributions.totalContributions), color: THEME.green },
  ];

  const leftRowsSvg = leftRows
    .map(
      (row, idx) => `<g transform="translate(36 ${98 + idx * 24})">
      <text x="0" y="0" font-size="13" fill="${THEME.muted}">${escapeXml(row.label)}</text>
      <text x="296" y="0" text-anchor="end" font-family="${THEME.fontMono}" font-size="13" font-weight="600" fill="${row.color}">${escapeXml(row.value)}</text>
    </g>`
    )
    .join('\n    ');

  const achievementsSvg = achievements
    .map(
      (item, idx) => `<g transform="translate(398 ${86 + idx * 36})">
      <rect x="0" y="0" width="346" height="30" rx="6" fill="${THEME.bg}" stroke="${THEME.border}" stroke-width="1"/>
      <g transform="translate(10 7)">
        ${renderAchievementIcon(item.id, item.accent || THEME.blue)}
      </g>
      <text x="34" y="19" font-size="12.5" font-weight="600" fill="${THEME.text}">${escapeXml(item.label)}</text>
      <text x="150" y="19" font-size="11.5" fill="${THEME.muted}">${escapeXml(item.detail || '')}</text>
      <text x="334" y="20" text-anchor="end" font-family="${THEME.fontMono}" font-size="13" font-weight="600" fill="${item.accent || THEME.blue}">${escapeXml(item.value)}</text>
    </g>`
    )
    .join('\n    ');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="780" height="250" viewBox="0 0 780 250" role="img" aria-labelledby="metrics-title metrics-desc">
  <title id="metrics-title">${escapeXml(name)} (@${escapeXml(login)}) GitHub metrics overview as of ${escapeXml(dateText)} UTC</title>
  <desc id="metrics-desc">Public profile stats, ${escapeXml(formatNumber(contributions.totalContributions))} contributions (${escapeXml(contribSourceLabel)}), and derived achievements.</desc>
  <rect x="1" y="1" width="778" height="248" rx="12" fill="${THEME.bg}" stroke="${THEME.border}" stroke-width="2"/>
  <g font-family="${THEME.fontSans}">
    <text x="24" y="34" font-size="19" font-weight="700" fill="${THEME.text}">${escapeXml(name)}<tspan dx="10" font-size="14" font-weight="400" font-family="${THEME.fontMono}" fill="${THEME.blue}">@${escapeXml(login)}</tspan></text>
    <text x="756" y="28" text-anchor="end" font-size="12" font-family="${THEME.fontMono}" fill="${THEME.muted}">${escapeXml(joinedLabel)}</text>
    <text x="756" y="44" text-anchor="end" font-size="11" font-family="${THEME.fontMono}" fill="${THEME.muted}">Updated ${escapeXml(dateText)} UTC</text>

    <line x1="20" y1="54" x2="760" y2="54" stroke="${THEME.border}" stroke-width="1"/>

    <rect x="20" y="64" width="332" height="166" rx="8" fill="${THEME.panel}" stroke="${THEME.border}" stroke-width="1"/>
    <text x="36" y="80" font-size="12" font-weight="600" fill="${THEME.muted}" letter-spacing="0.4">ACCOUNT &amp; CONTRIBUTIONS</text>
    ${leftRowsSvg}
    <text x="36" y="218" font-size="11" fill="${THEME.muted}">${escapeXml(formatNumber(contributions.commits))} commits · ${escapeXml(formatNumber(contributions.pullRequests))} PRs · ${escapeXml(contribSourceLabel)}</text>

    <rect x="382" y="64" width="378" height="166" rx="8" fill="${THEME.panel}" stroke="${THEME.border}" stroke-width="1"/>
    <text x="398" y="80" font-size="12" font-weight="600" fill="${THEME.muted}" letter-spacing="0.4">ACHIEVEMENTS</text>
    ${achievementsSvg}
  </g>
</svg>\n`;

  validateSvg(svg);
  return svg;
}

export function renderLanguagesSvg(langData, now = new Date()) {
  const dateText = isoDate(now);
  const categories = Array.isArray(langData?.categories) ? langData.categories : [];
  const totalBytes = toCount(langData?.totalBytes);
  const repoCount = toCount(langData?.repoCount);
  const repoLabel = `${repoCount} qualifying ${repoCount === 1 ? 'repo' : 'repos'}`;
  const descParts = categories.map((c) => `${c.name} ${Number(c.percent).toFixed(1)}%`).join(', ');

  const barX = 24;
  const barY = 72;
  const barW = 732;
  const barH = 14;

  let barSvg = '';
  let legendSvg = '';

  if (totalBytes === 0 || categories.length === 0) {
    barSvg = `<rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="7" fill="${THEME.barEmpty}"/>`;
    legendSvg = `<text x="24" y="130" font-size="14" fill="${THEME.text}">No language bytes recorded in qualifying public repositories yet.</text>
    <text x="24" y="156" font-size="12" fill="${THEME.muted}">Excludes forks, archives, templates, mirrors, and this profile repository.</text>`;
  } else {
    let cursor = 0;
    const segments = categories.map((cat, idx) => {
      const color = langColor(cat.name, idx);
      const isLast = idx === categories.length - 1;
      const segW = isLast ? Math.max(2, barW - cursor) : Math.max(2, Math.round((cat.bytes / totalBytes) * barW));
      const x = barX + cursor;
      cursor += segW;
      return `<rect x="${x}" y="${barY}" width="${Math.max(0, Math.min(segW, barX + barW - x))}" height="${barH}" fill="${color}">
        <title>${escapeXml(cat.name)}: ${Number(cat.percent).toFixed(1)}%</title>
      </rect>`;
    });

    barSvg = `<clipPath id="lang-bar-clip">
      <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="7"/>
    </clipPath>
    <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="7" fill="${THEME.barEmpty}"/>
    <g clip-path="url(#lang-bar-clip)">
      ${segments.join('\n      ')}
    </g>`;

    legendSvg = categories
      .slice(0, 6)
      .map((cat, idx) => {
        const color = langColor(cat.name, idx);
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const x = 24 + col * 372;
        const y = 104 + row * 29;
        return `<g transform="translate(${x} ${y})">
      <rect x="0" y="0" width="356" height="24" rx="5" fill="${THEME.panel}" stroke="${THEME.border}" stroke-width="1"/>
      <g transform="translate(8 4)">
        ${renderLanguageIcon(cat.name)}
      </g>
      <circle cx="32" cy="12" r="3.5" fill="${color}"/>
      <text x="42" y="16" font-size="12.5" font-weight="600" fill="${THEME.text}">${escapeXml(cat.name)}</text>
      <text x="346" y="16" text-anchor="end" font-family="${THEME.fontMono}" font-size="12.5" fill="${THEME.muted}">${Number(cat.percent).toFixed(1)}%</text>
    </g>`;
      })
      .join('\n    ');
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="780" height="210" viewBox="0 0 780 210" role="img" aria-labelledby="langs-title langs-desc">
  <title id="langs-title">Languages across ${escapeXml(repoLabel)} as of ${escapeXml(dateText)} UTC</title>
  <desc id="langs-desc">Share of code by bytes in public repositories owned by ${escapeXml(OWNER)}: ${escapeXml(descParts || 'no data')}.</desc>
  <rect x="1" y="1" width="778" height="208" rx="12" fill="${THEME.bg}" stroke="${THEME.border}" stroke-width="2"/>
  <g font-family="${THEME.fontSans}">
    <text x="24" y="34" font-size="17" font-weight="700" fill="${THEME.text}">Most Used Languages</text>
    <text x="24" y="52" font-size="12" fill="${THEME.muted}">Byte share across ${escapeXml(repoLabel)}</text>
    <text x="756" y="34" text-anchor="end" font-family="${THEME.fontMono}" font-size="11.5" fill="${THEME.muted}">Updated ${escapeXml(dateText)} UTC</text>

    ${barSvg}
    ${legendSvg}

    <text x="24" y="198" font-size="11" fill="${THEME.muted}">Source: GitHub Languages API · Excludes forks, archives, templates, mirrors, and this profile repo.</text>
  </g>
</svg>\n`;

  validateSvg(svg);
  return svg;
}
