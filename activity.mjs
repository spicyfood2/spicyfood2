// Build the public profile graph. Run from the profile repo with the workflow's GITHUB_TOKEN.
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const DAY = 86400000;
const iso = date => date.toISOString().slice(0, 10);

export function monthsFor(now) {
  return Array.from({ length: 12 }, (_, i) => {
    const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1));
    return { key: iso(first).slice(0, 7), name: first.toLocaleString('en-US', { timeZone: 'UTC', month: 'short' }), n: 0 };
  });
}

export function aggregate(days, now) {
  const months = monthsFor(now);
  const from = months[0].key + '-01';
  const seen = new Set();
  for (const { date, contributionCount: n } of days) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || iso(new Date(date)) !== date ||
        !Number.isSafeInteger(n) || n < 0 || n > 1000000 || seen.has(date)) {
      throw new Error('Unexpected calendar data');
    }
    if (date < from || date > iso(now)) continue;
    seen.add(date);
    months.find(m => m.key === date.slice(0,7)).n += n;
  }
  const required = Math.floor((Date.parse(iso(now)) - Date.parse(from)) / DAY) + 1;
  if (seen.size !== required) throw new Error('Incomplete calendar. Keeping the previous graph.');
  return months;
}

async function fetchCalendar(now) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error('Use the GitHub Actions workflow to refresh the graph.');
  const query = `query Calendar($from:DateTime!, $to:DateTime!) {
    user(login:"spicyfood2") {
      contributionsCollection(from:$from, to:$to) {
        contributionCalendar { weeks { contributionDays { date contributionCount } } }
      }
    }
  }`;
  const variables = { from: monthsFor(now)[0].key + '-01T00:00:00Z', to: now.toISOString() };
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'User-Agent': 'spicyfood2-profile' },
    body: JSON.stringify({ query, variables })
  });
  if (!res.ok) throw new Error('GitHub calendar request failed: ' + res.status);
  const result = await res.json();
  const weeks = result.data?.user?.contributionsCollection?.contributionCalendar?.weeks;
  if (result.errors?.length || !Array.isArray(weeks)) throw new Error('GitHub calendar unavailable');
  return weeks.flatMap(w => w.contributionDays);
}

export function graph(months, now) {
  const sum = months.reduce((total,m) => total + m.n, 0);
  const max = Math.max(1, ...months.map(m => m.n));
  const top = 88, base = 175;
  const points = months.map(({n}, i) => [318 + i * 49, +(base - (base-top) * n / max).toFixed(2)]);
  const line = 'M' + points.map(p => p.join(' ')).join(' L');
  const describe = months.map(m => m.name + ' ' + m.key.slice(0,4) + ' ' + m.n).join(', ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="238" viewBox="0 0 900 238" role="img" aria-labelledby="heading detail">
  <title id="heading">${sum} contributions across 12 calendar months through ${iso(now)}</title>
  <desc id="detail">Monthly totals from the public GitHub contribution calendar. The final month is in progress. ${describe}.</desc>
  <defs>
    <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
      <stop stop-color="#68efbb" stop-opacity=".42"/>
      <stop offset="1" stop-color="#68efbb" stop-opacity=".025"/>
    </linearGradient>
  </defs>
  <rect width="898" height="236" x="1" y="1" rx="16" fill="#0a171e" stroke="#27474c" stroke-width="2"/>
  <path d="M1 49H899M275 70V212" stroke="#223d44" stroke-width="1.5"/>
  <circle cx="24" cy="25" r="5" fill="#ff9389"/><circle cx="42" cy="25" r="5" fill="#f3c876"/><circle cx="60" cy="25" r="5" fill="#6ce6b0"/>
  <g font-family="Consolas, monospace" font-size="17">
    <text x="88" y="31" fill="#86e6c4">spicyfood2 <tspan fill="#99b6be">~/github</tspan> $ <tspan fill="#dcecee">node activity.mjs</tspan></text>
    <text x="873" y="31" text-anchor="end" fill="#a9c5ca">${iso(now)}</text>
  </g>
  <g font-family="Segoe UI, Arial, sans-serif">
    <text x="28" y="99" font-size="22" font-weight="600" fill="#e9f8f6">Contributions</text>
    <text x="26" y="163" font-size="${sum >= 100000 ? 39 : 62}" font-weight="700" fill="#81edc4">${sum.toLocaleString('en-US')}</text>
    <text x="29" y="201" font-size="18" fill="#a9c5ca">Last 12 months</text>
    <path d="M318 88H857M318 131.5H857M318 175H857" stroke="#33505a" fill="none" stroke-dasharray="4 5"/>
    <path d="${line} L857 175H318Z" fill="url(#fill)"/>
    <path d="${line}" stroke="#6ce5b9" stroke-width="3" fill="none" stroke-linejoin="round"/>
    ${points.map(([x,y],i) => {
      const m = months[i];
      const ink = m.n ? '#84efc4' : '#95b2ba';
      return `<g text-anchor="middle">
      <title>${m.name} ${m.key.slice(0,4)} · ${m.n}</title>
      ${i === 11 ? `<circle cx="${x}" cy="${y}" r="11" fill="#6ce5b9" opacity=".16"/>` : ''}
      <circle cx="${x}" cy="${y}" r="${m.n ? 5 : 3.5}" fill="${m.n ? '#95f8d2' : '#446b6f'}" stroke="#0a171e" stroke-width="1.5"/>
      ${m.n ? `<text x="${x}" y="${y-13}" fill="#ddfff2" font-size="${m.n>=1000 ? 12 : 16}">${m.n}</text>` : ''}
      <text x="${x}" y="206" font-size="16" fill="${ink}">${m.name}</text>
    </g>`;
    }).join('\n    ')}
  </g>
</svg>\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const now = new Date();
  const months = aggregate(await fetchCalendar(now), now);
  const svg = graph(months, now);
  await writeFile(new URL('./assets/activity.svg', import.meta.url), svg);
  console.log('Rendered 12 calendar months through ' + iso(now));
}
