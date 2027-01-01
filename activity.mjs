// Orchestrate fetching live Delhi weather and GitHub profile metrics to render profile SVGs.
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import {
  fetchDelhiWeather,
  getIstTimeInfo,
  mapWeatherCode,
  renderDeskWeatherSvg,
} from './desk-weather.mjs';
import {
  OWNER,
  DISPLAY_NAME,
  EXCLUDED_REPOS,
  escapeXml,
  filterQualifyingRepos,
  aggregateLanguages,
  parseNextLink,
  fetchProfileData,
  renderLanguageIcon,
  renderMetricsOverviewSvg,
  renderLanguagesSvg,
} from './metrics-cards.mjs';

export {
  OWNER,
  DISPLAY_NAME,
  EXCLUDED_REPOS,
  escapeXml,
  filterQualifyingRepos,
  aggregateLanguages,
  parseNextLink,
  fetchProfileData,
  renderLanguageIcon,
  renderMetricsOverviewSvg,
  renderLanguagesSvg,
  fetchDelhiWeather,
  getIstTimeInfo,
  mapWeatherCode,
  renderDeskWeatherSvg,
};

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

export async function runRefresh({
  now = new Date(),
  token = process.env.GITHUB_TOKEN,
  fetchImpl = fetch,
} = {}) {
  const [weather, profileData] = await Promise.all([
    fetchDelhiWeather({ fetchImpl }),
    fetchProfileData({ owner: OWNER, token, fetchImpl, excluded: EXCLUDED_REPOS }),
  ]);

  const deskWeatherSvg = renderDeskWeatherSvg(weather, now);
  const metricsOverviewSvg = renderMetricsOverviewSvg(profileData, now);
  const languagesSvg = renderLanguagesSvg(profileData.languages, now);

  validateSvg(deskWeatherSvg);
  validateSvg(metricsOverviewSvg);
  validateSvg(languagesSvg);

  await Promise.all([
    writeFile(new URL('./assets/desk-weather.svg', import.meta.url), deskWeatherSvg, 'utf8'),
    writeFile(new URL('./assets/metrics-overview.svg', import.meta.url), metricsOverviewSvg, 'utf8'),
    writeFile(new URL('./assets/languages.svg', import.meta.url), languagesSvg, 'utf8'),
  ]);

  const dateText = now.toISOString().slice(0, 10);
  const weatherLabel =
    weather.isFallback || weather.tempC === null ? weather.label : `${weather.tempC}°C ${weather.label}`;
  console.log(
    `Refreshed 3 SVGs on ${dateText}: ${weatherLabel}, ${profileData.repos.count} qualifying repos, ${profileData.languages.languageCount} languages, ${profileData.contributions.totalContributions} contributions (${profileData.contributions.source})`
  );

  return { weather, profileData };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await runRefresh();
}
