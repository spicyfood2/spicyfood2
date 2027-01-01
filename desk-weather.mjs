// Build a pixel-art developer desk SVG showing real-time Delhi weather and IST day/night cycle.

export const DELHI_COORDS = { lat: 28.6139, lon: 77.2090 };

const OPEN_METEO_URL =
  'https://api.open-meteo.com/v1/forecast?latitude=28.6139&longitude=77.2090&current=temperature_2m,weather_code,is_day&timezone=Asia%2FKolkata';
const IST_OFFSET_MS = 330 * 60_000;
const FETCH_TIMEOUT_MS = 15_000;

const SKY_PALETTES = {
  dawn: ['#2a2342', '#4c355c', '#8c4b62', '#d4745a', '#f2a663'],
  day: ['#2864a8', '#3c80c4', '#5aa0dc', '#82beef', '#b6dcf8'],
  dusk: ['#1a1b36', '#3c254d', '#7c3453', '#c85b46', '#f0944d'],
  night: ['#090c18', '#0e1428', '#151e38', '#1d294a', '#26345c'],
};

const STORM_SKY = ['#131622', '#1b2030', '#23293d', '#2d354c', '#363f59'];
const RAIN_SKY = ['#1c2434', '#263144', '#314056', '#3d4f68', '#4c607a'];

const RAIN_CODES = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82]);
const SNOW_CODES = new Set([71, 73, 75, 77, 85, 86]);
const STORM_CODES = new Set([95, 96, 99]);

const OFFLINE_WEATHER = {
  tempC: null,
  weatherCode: 0,
  condition: 'clear',
  label: 'Offline',
  isFallback: true,
};

export function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function getIstTimeInfo(now = new Date()) {
  const safeNow = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  // Shift epoch by +5:30 and read UTC fields so host timezone never affects IST calculation.
  const ist = new Date(safeNow.getTime() + IST_OFFSET_MS);
  const hours = ist.getUTCHours();
  const minutes = ist.getUTCMinutes();
  const formattedTime = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')} IST`;

  let period = 'night';
  if (hours >= 5 && hours <= 7) period = 'dawn';
  else if (hours >= 8 && hours <= 16) period = 'day';
  else if (hours >= 17 && hours <= 19) period = 'dusk';

  return { hours, minutes, formattedTime, period };
}

export function mapWeatherCode(code) {
  if (typeof code !== 'number' || !Number.isFinite(code)) {
    return { condition: 'clear', label: 'Clear' };
  }
  if (code === 0) return { condition: 'clear', label: 'Clear' };
  if (code === 1) return { condition: 'cloudy', label: 'Mostly Clear' };
  if (code === 2) return { condition: 'cloudy', label: 'Partly Cloudy' };
  if (code === 3) return { condition: 'cloudy', label: 'Overcast' };
  if (code === 45 || code === 48) return { condition: 'fog', label: 'Haze / Fog' };
  if (RAIN_CODES.has(code)) return { condition: 'rain', label: 'Rain' };
  if (SNOW_CODES.has(code)) return { condition: 'snow', label: 'Snow' };
  if (STORM_CODES.has(code)) return { condition: 'storm', label: 'Thunderstorm' };
  return { condition: 'clear', label: 'Clear' };
}

export async function fetchDelhiWeather({ fetchImpl = fetch } = {}) {
  try {
    const res = await fetchImpl(OPEN_METEO_URL, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return { ...OFFLINE_WEATHER };

    const data = await res.json();
    const current = data?.current;
    const temp = current?.temperature_2m;
    const weatherCode = current?.weather_code;
    if (
      typeof temp !== 'number' ||
      !Number.isFinite(temp) ||
      typeof weatherCode !== 'number' ||
      !Number.isFinite(weatherCode)
    ) {
      return { ...OFFLINE_WEATHER };
    }

    return {
      tempC: Math.round(temp),
      weatherCode,
      ...mapWeatherCode(weatherCode),
      isFallback: false,
    };
  } catch {
    return { ...OFFLINE_WEATHER };
  }
}

function normalizeWeather(weather) {
  if (!weather || typeof weather !== 'object') return { ...OFFLINE_WEATHER };
  if (weather.isFallback) return { ...OFFLINE_WEATHER };

  const mapped = mapWeatherCode(weather.weatherCode);
  const condition =
    typeof weather.condition === 'string' && weather.condition ? weather.condition : mapped.condition;
  const label = typeof weather.label === 'string' && weather.label ? weather.label : mapped.label;
  const tempC =
    typeof weather.tempC === 'number' && Number.isFinite(weather.tempC)
      ? Math.round(weather.tempC)
      : null;

  return { tempC, condition, label, isFallback: false };
}

function getSkyBands(period, condition) {
  if (condition === 'storm') return STORM_SKY;
  if (condition === 'rain' && period !== 'night') return RAIN_SKY;
  return SKY_PALETTES[period] || SKY_PALETTES.night;
}

function renderSkyBands(bands) {
  const bandHeight = 26;
  return bands
    .map((color, i) => `<rect x="36" y="${22 + i * bandHeight}" width="330" height="${bandHeight + 1}" fill="${color}"/>`)
    .join('\n      ');
}

function renderCelestial(period, condition) {
  if (condition === 'storm') return '';
  if (period === 'night') {
    const stars = [
      [62, 42, '0s'],
      [102, 34, '0.7s'],
      [148, 52, '1.3s'],
      [196, 36, '0.4s'],
      [238, 56, '1.8s'],
      [278, 38, '1.1s'],
      [338, 58, '0.2s'],
      [88, 72, '1.5s'],
      [216, 74, '0.9s'],
      [318, 78, '2.0s'],
    ];
    const starRects = stars
      .map(
        ([x, y, delay]) =>
          `<rect x="${x}" y="${y}" width="3" height="3" fill="#f4f1ea" class="star" style="animation-delay:${delay}"/>`
      )
      .join('\n      ');

    return `${starRects}
      <g>
        <rect x="292" y="42" width="18" height="18" fill="#f4e6b2"/>
        <rect x="296" y="38" width="10" height="4" fill="#f4e6b2"/>
        <rect x="296" y="60" width="10" height="4" fill="#f4e6b2"/>
        <rect x="288" y="46" width="4" height="10" fill="#f4e6b2"/>
        <rect x="310" y="46" width="4" height="10" fill="#f4e6b2"/>
        <rect x="300" y="40" width="14" height="18" fill="#0e1428"/>
        <rect x="298" y="44" width="6" height="10" fill="#0e1428"/>
      </g>`;
  }

  const sunConfig = {
    dawn: { x: 268, y: 94, core: '#ffe29a', outer: '#f7a55b', halo: '#f28b50' },
    day: { x: 274, y: 46, core: '#fff7c2', outer: '#ffd86b', halo: '#f5be4f' },
    dusk: { x: 108, y: 98, core: '#ffd08a', outer: '#f0814c', halo: '#d95b43' },
  };
  const sun = sunConfig[period] || sunConfig.day;
  const opacity = condition === 'rain' || condition === 'fog' ? '0.45' : '1';

  return `<g opacity="${opacity}">
        <rect x="${sun.x - 6}" y="${sun.y - 6}" width="36" height="36" fill="${sun.halo}" opacity="0.22"/>
        <rect x="${sun.x}" y="${sun.y}" width="24" height="24" fill="${sun.outer}"/>
        <rect x="${sun.x + 4}" y="${sun.y - 4}" width="16" height="4" fill="${sun.outer}"/>
        <rect x="${sun.x + 4}" y="${sun.y + 24}" width="16" height="4" fill="${sun.outer}"/>
        <rect x="${sun.x - 4}" y="${sun.y + 4}" width="4" height="16" fill="${sun.outer}"/>
        <rect x="${sun.x + 24}" y="${sun.y + 4}" width="4" height="16" fill="${sun.outer}"/>
        <rect x="${sun.x + 4}" y="${sun.y + 4}" width="16" height="16" fill="${sun.core}"/>
      </g>`;
}

function renderPixelCloud(x, y, fill, shadow) {
  return `<g>
        <rect x="${x + 12}" y="${y}" width="28" height="8" fill="${fill}"/>
        <rect x="${x + 4}" y="${y + 8}" width="48" height="10" fill="${fill}"/>
        <rect x="${x}" y="${y + 12}" width="56" height="8" fill="${fill}"/>
        <rect x="${x + 4}" y="${y + 18}" width="48" height="4" fill="${shadow}"/>
      </g>`;
}

function renderDelhiSkyline(period) {
  const isLit = period === 'night' || period === 'dusk';
  const farColor = period === 'day' ? '#4f6d8c' : period === 'dawn' ? '#473654' : period === 'dusk' ? '#33223e' : '#101524';
  const nearColor = period === 'day' ? '#2c3d52' : period === 'dawn' ? '#2a2236' : period === 'dusk' ? '#1e1628' : '#090c14';

  const far = `<g fill="${farColor}">
        <rect x="36" y="114" width="24" height="38"/>
        <rect x="64" y="102" width="20" height="50"/>
        <rect x="92" y="118" width="30" height="34"/>
        <rect x="130" y="96" width="18" height="56"/>
        <rect x="152" y="108" width="26" height="44"/>
        <rect x="218" y="106" width="24" height="46"/>
        <rect x="248" y="94" width="22" height="58"/>
        <rect x="276" y="110" width="30" height="42"/>
        <rect x="314" y="100" width="20" height="52"/>
        <rect x="340" y="112" width="26" height="40"/>
      </g>`;

  // Stylized pixel India Gate & Qutub-inspired spire nestled in the foreground skyline.
  const near = `<g fill="${nearColor}">
        <rect x="36" y="126" width="34" height="26"/>
        <rect x="74" y="118" width="22" height="34"/>
        <rect x="82" y="112" width="6" height="6"/>
        <rect x="102" y="130" width="26" height="22"/>
        <rect x="134" y="116" width="12" height="36"/>
        <rect x="136" y="100" width="8" height="16"/>
        <rect x="138" y="88" width="4" height="12"/>
        <rect x="152" y="128" width="22" height="24"/>
        <rect x="178" y="120" width="36" height="32"/>
        <rect x="186" y="116" width="20" height="4"/>
        <rect x="220" y="126" width="30" height="26"/>
        <rect x="256" y="118" width="28" height="34"/>
        <rect x="262" y="112" width="10" height="6"/>
        <rect x="290" y="128" width="32" height="24"/>
        <rect x="328" y="116" width="38" height="36"/>
      </g>
      <rect x="190" y="130" width="12" height="22" fill="${farColor}"/>`;

  if (!isLit) return `${far}\n      ${near}`;

  const lights = [
    [44, 134], [54, 134], [80, 126], [88, 134], [112, 138],
    [160, 136], [228, 134], [240, 140], [264, 128], [274, 136],
    [300, 136], [336, 126], [348, 134], [336, 140],
  ];
  const windowPixels = lights
    .map(([x, y]) => `<rect x="${x}" y="${y}" width="3" height="3" fill="#f5a623" opacity="0.85"/>`)
    .join('\n      ');

  return `${far}\n      ${near}\n      ${windowPixels}`;
}

function renderWeatherOverlay(condition, period) {
  if (condition === 'cloudy') {
    const fill = period === 'night' ? '#2c3650' : period === 'dusk' ? '#7b5b72' : '#d8e3f0';
    const shadow = period === 'night' ? '#1f273c' : period === 'dusk' ? '#563e52' : '#a9bdd4';
    return `<g class="cloud-slow">${renderPixelCloud(56, 38, fill, shadow)}</g>
      <g class="cloud-slower">${renderPixelCloud(182, 54, fill, shadow)}</g>
      <g class="cloud-slow">${renderPixelCloud(278, 34, fill, shadow)}</g>`;
  }

  if (condition === 'fog') {
    const tint = period === 'night' ? '#6c7a96' : '#d9dde6';
    return `<g opacity="0.34" class="cloud-slower">
        <rect x="20" y="96" width="360" height="10" fill="${tint}"/>
        <rect x="30" y="112" width="350" height="12" fill="${tint}"/>
        <rect x="16" y="130" width="368" height="10" fill="${tint}"/>
      </g>
      <g opacity="0.22" class="cloud-slow">
        <rect x="36" y="76" width="330" height="8" fill="${tint}"/>
      </g>`;
  }

  if (condition === 'rain' || condition === 'storm') {
    const isStorm = condition === 'storm';
    const cloudFill = isStorm ? '#282f42' : '#536278';
    const cloudShadow = isStorm ? '#1b202e' : '#3a4659';
    const drops = [
      [54, 68, '0s'], [82, 82, '0.3s'], [108, 64, '0.6s'], [138, 86, '0.15s'],
      [164, 72, '0.45s'], [194, 62, '0.75s'], [222, 80, '0.25s'], [250, 68, '0.55s'],
      [278, 84, '0.1s'], [306, 66, '0.4s'], [334, 76, '0.7s'], [354, 60, '0.2s'],
    ];
    const rainLines = drops
      .map(
        ([x, y, delay]) =>
          `<rect x="${x}" y="${y}" width="2" height="12" fill="#8cc8f5" opacity="0.72" class="raindrop" style="animation-delay:${delay}"/>`
      )
      .join('\n      ');

    const bolt = isStorm
      ? `<g class="lightning">
        <rect x="184" y="56" width="10" height="10" fill="#ffe28a"/>
        <rect x="178" y="66" width="10" height="10" fill="#ffe28a"/>
        <rect x="182" y="76" width="10" height="10" fill="#ffe28a"/>
        <rect x="174" y="86" width="10" height="12" fill="#fff5cc"/>
        <rect x="170" y="98" width="6" height="12" fill="#fff5cc"/>
      </g>`
      : '';

    return `${renderPixelCloud(44, 28, cloudFill, cloudShadow)}
      ${renderPixelCloud(128, 24, cloudFill, cloudShadow)}
      ${renderPixelCloud(216, 28, cloudFill, cloudShadow)}
      ${renderPixelCloud(290, 26, cloudFill, cloudShadow)}
      ${bolt}
      ${rainLines}`;
  }

  if (condition === 'snow') {
    const flakes = [
      [58, 46, '0s'], [98, 72, '0.5s'], [138, 38, '1.1s'], [178, 66, '0.3s'],
      [218, 52, '0.9s'], [258, 78, '0.6s'], [298, 42, '1.3s'], [338, 64, '0.2s'],
    ];
    return flakes
      .map(
        ([x, y, delay]) =>
          `<rect x="${x}" y="${y}" width="4" height="4" fill="#eef4fa" opacity="0.88" class="snow" style="animation-delay:${delay}"/>`
      )
      .join('\n      ');
  }

  return '';
}

function renderRoomAndDesk(period) {
  const lampOn = period === 'dusk' || period === 'night';
  const wallColor = lampOn ? '#151821' : '#1b202c';
  const wallStripe = lampOn ? '#11141c' : '#171b26';
  const deskTop = lampOn ? '#4a3525' : '#573f2c';
  const deskEdge = lampOn ? '#2f2116' : '#3a291b';
  const lampCone = lampOn
    ? `<polygon points="658,108 708,108 746,184 584,184" fill="#f5a623" opacity="0.14"/>
      <polygon points="668,108 698,108 718,176 616,176" fill="#ffd97d" opacity="0.10"/>`
    : '';

  return `<rect x="0" y="0" width="780" height="240" fill="${wallColor}"/>
      <rect x="0" y="160" width="780" height="80" fill="${wallStripe}"/>
      <!-- Window frame -->
      <rect x="28" y="16" width="346" height="140" fill="#2a211c"/>
      <rect x="34" y="20" width="334" height="132" fill="#181210"/>
      <!-- Wall shelf on the right -->
      <rect x="424" y="76" width="128" height="8" fill="#3a291b"/>
      <rect x="434" y="54" width="10" height="22" fill="#6d4c41"/>
      <rect x="446" y="58" width="8" height="18" fill="#4f6d7a"/>
      <rect x="456" y="52" width="12" height="24" fill="#a85751"/>
      <rect x="470" y="60" width="8" height="16" fill="#d9a05b"/>
      <rect x="520" y="64" width="16" height="12" fill="#8f543c"/>
      <rect x="524" y="56" width="8" height="8" fill="#4e8f5b"/>
      <rect x="522" y="52" width="4" height="6" fill="#6ab578"/>
      <!-- Desk surface -->
      <rect x="18" y="176" width="744" height="16" fill="${deskTop}"/>
      <rect x="18" y="192" width="744" height="48" fill="${deskEdge}"/>
      <rect x="18" y="176" width="744" height="3" fill="#6b4e37"/>
      ${lampCone}
      <!-- Potted plant near window -->
      <rect x="56" y="158" width="28" height="22" fill="#9c553b"/>
      <rect x="52" y="152" width="36" height="6" fill="#b8694b"/>
      <rect x="66" y="138" width="8" height="14" fill="#3f7d4c"/>
      <rect x="54" y="132" width="12" height="10" fill="#52a162"/>
      <rect x="74" y="128" width="14" height="12" fill="#52a162"/>
      <rect x="60" y="120" width="16" height="12" fill="#6bc47c"/>
      <!-- Coffee mug -->
      <rect x="160" y="158" width="20" height="20" fill="#e6e1d6"/>
      <rect x="180" y="162" width="6" height="10" fill="none" stroke="#e6e1d6" stroke-width="3"/>
      <rect x="162" y="160" width="16" height="3" fill="#5e3a24"/>
      <rect x="165" y="148" width="2" height="6" fill="#d9e0eb" opacity="0.55" class="steam" style="animation-delay:0s"/>
      <rect x="172" y="144" width="2" height="8" fill="#d9e0eb" opacity="0.45" class="steam" style="animation-delay:0.8s"/>
      <!-- Monitor glow on wall -->
      <rect x="380" y="88" width="230" height="92" fill="#58a6ff" opacity="0.06"/>
      <!-- Wide developer monitor -->
      <rect x="468" y="166" width="54" height="12" fill="#232833"/>
      <rect x="488" y="146" width="14" height="22" fill="#2c3240"/>
      <rect x="394" y="88" width="202" height="68" fill="#1f2430"/>
      <rect x="398" y="92" width="194" height="60" fill="#0d1117"/>
      <rect x="478" y="92" width="2" height="60" fill="#1f2430"/>
      <!-- Left pane code lines -->
      <rect x="406" y="100" width="24" height="4" fill="#f5a623"/>
      <rect x="434" y="100" width="30" height="4" fill="#6e7681"/>
      <rect x="412" y="110" width="36" height="4" fill="#58a6ff"/>
      <rect x="412" y="120" width="18" height="4" fill="#7ee787"/>
      <rect x="434" y="120" width="28" height="4" fill="#d2a8ff"/>
      <rect x="412" y="130" width="44" height="4" fill="#8b949e"/>
      <rect x="406" y="140" width="16" height="4" fill="#f5a623"/>
      <!-- Right pane code lines + blinking cursor -->
      <rect x="488" y="100" width="38" height="4" fill="#79c0ff"/>
      <rect x="530" y="100" width="42" height="4" fill="#6e7681"/>
      <rect x="494" y="110" width="56" height="4" fill="#7ee787"/>
      <rect x="494" y="120" width="32" height="4" fill="#f5a623"/>
      <rect x="530" y="120" width="38" height="4" fill="#a5d6ff"/>
      <rect x="494" y="130" width="64" height="4" fill="#8b949e"/>
      <rect x="494" y="140" width="28" height="4" fill="#d2a8ff"/>
      <rect x="526" y="140" width="4" height="6" fill="#f4f1ea" class="cursor"/>
      <!-- Monitor power LED -->
      <rect x="588" y="152" width="4" height="2" fill="#7ee787"/>
      <!-- Mechanical keyboard & mouse -->
      <rect x="414" y="182" width="136" height="10" fill="#232833"/>
      <rect x="418" y="184" width="10" height="4" fill="#f5a623"/>
      <rect x="430" y="184" width="10" height="4" fill="#8c92a0"/>
      <rect x="442" y="184" width="10" height="4" fill="#8c92a0"/>
      <rect x="454" y="184" width="10" height="4" fill="#8c92a0"/>
      <rect x="466" y="184" width="10" height="4" fill="#8c92a0"/>
      <rect x="478" y="184" width="10" height="4" fill="#8c92a0"/>
      <rect x="490" y="184" width="10" height="4" fill="#8c92a0"/>
      <rect x="502" y="184" width="10" height="4" fill="#8c92a0"/>
      <rect x="514" y="184" width="10" height="4" fill="#8c92a0"/>
      <rect x="526" y="184" width="20" height="4" fill="#58a6ff"/>
      <rect x="564" y="182" width="18" height="10" fill="#2c3240"/>
      <rect x="572" y="184" width="2" height="4" fill="#8c92a0"/>
      <!-- Desk lamp -->
      <rect x="698" y="170" width="38" height="8" fill="#2c3240"/>
      <rect x="716" y="114" width="6" height="56" fill="#464f63"/>
      <rect x="684" y="94" width="38" height="6" fill="#464f63"/>
      <rect x="716" y="94" width="6" height="22" fill="#464f63"/>
      <rect x="658" y="94" width="46" height="14" fill="${lampOn ? '#d98a2b' : '#3a4254'}"/>
      <rect x="664" y="106" width="34" height="4" fill="${lampOn ? '#ffe7a3' : '#252a36'}"/>`;
}

function renderWindowMullions() {
  return `<rect x="198" y="20" width="8" height="132" fill="#2a211c"/>
      <rect x="34" y="88" width="334" height="6" fill="#2a211c"/>
      <rect x="22" y="150" width="358" height="10" fill="#3a2d24"/>
      <rect x="22" y="150" width="358" height="2" fill="#574437"/>`;
}

function renderHudBadge(timeInfo, weather) {
  const weatherPart =
    weather.isFallback || weather.tempC === null ? weather.label : `${weather.tempC}°C ${weather.label}`;
  const text = `DELHI, IN · ${timeInfo.formattedTime} · ${weatherPart}`;
  const dotColor = weather.isFallback
    ? '#8c92a0'
    : weather.condition === 'storm'
      ? '#f85149'
      : weather.condition === 'rain'
        ? '#58a6ff'
        : timeInfo.period === 'night'
          ? '#a5d6ff'
          : '#f5a623';
  const badgeWidth = Math.max(248, Math.round(text.length * 7.8 + 38));
  const badgeX = 762 - badgeWidth;

  return `<g font-family="Consolas, monospace">
      <rect x="${badgeX}" y="18" width="${badgeWidth}" height="28" rx="8" fill="#0d0e11" opacity="0.88" stroke="#2a2f3b" stroke-width="1.5"/>
      <circle cx="${badgeX + 16}" cy="32" r="4" fill="${dotColor}"/>
      <text x="${badgeX + 28}" y="36" font-size="12" fill="#f4f1ea">${escapeXml(text)}</text>
    </g>`;
}

export function renderDeskWeatherSvg(weather, now = new Date()) {
  const normalized = normalizeWeather(weather);
  const timeInfo = getIstTimeInfo(now);
  const skyBands = getSkyBands(timeInfo.period, normalized.condition);
  const weatherText =
    normalized.isFallback || normalized.tempC === null
      ? normalized.label
      : `${normalized.tempC}°C ${normalized.label}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="780" height="240" viewBox="0 0 780 240" role="img" aria-labelledby="desk-title desk-desc">
  <title id="desk-title">Delhi desk weather scene: ${escapeXml(weatherText)} at ${escapeXml(timeInfo.formattedTime)}</title>
  <desc id="desk-desc">Pixel-art developer desk beside a window showing live Delhi weather (${escapeXml(normalized.label)}) during ${escapeXml(timeInfo.period)} at ${escapeXml(timeInfo.formattedTime)}.</desc>
  <defs>
    <clipPath id="card-clip">
      <rect x="2" y="2" width="776" height="236" rx="13"/>
    </clipPath>
    <clipPath id="window-clip">
      <rect x="36" y="22" width="330" height="128"/>
    </clipPath>
  </defs>
  <style>
    @keyframes cursor-blink { 0%, 49% { opacity: 1; } 50%, 100% { opacity: 0; } }
    @keyframes rain-fall { 0% { transform: translateY(-10px); opacity: 0; } 20% { opacity: 0.78; } 100% { transform: translateY(72px); opacity: 0; } }
    @keyframes snow-fall { 0% { transform: translateY(-8px); opacity: 0; } 25% { opacity: 0.9; } 100% { transform: translateY(76px); opacity: 0; } }
    @keyframes star-twinkle { 0%, 100% { opacity: 0.95; } 50% { opacity: 0.25; } }
    @keyframes lightning-flash { 0%, 88%, 94%, 100% { opacity: 0; } 89%, 93% { opacity: 1; } }
    @keyframes steam-rise { 0% { transform: translateY(4px); opacity: 0; } 35% { opacity: 0.55; } 100% { transform: translateY(-12px); opacity: 0; } }
    @keyframes cloud-drift { 0%, 100% { transform: translateX(0); } 50% { transform: translateX(8px); } }
    .cursor { animation: cursor-blink 1.1s steps(1, end) infinite; }
    .raindrop { animation: rain-fall 1.05s linear infinite; }
    .snow { animation: snow-fall 3.2s linear infinite; }
    .star { animation: star-twinkle 2.6s ease-in-out infinite; }
    .lightning { animation: lightning-flash 5.2s linear infinite; }
    .steam { animation: steam-rise 2.4s ease-out infinite; }
    .cloud-slow { animation: cloud-drift 10s ease-in-out infinite; }
    .cloud-slower { animation: cloud-drift 14s ease-in-out infinite reverse; }
    @media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
  </style>
  <rect width="778" height="238" x="1" y="1" rx="14" fill="#0d0e11" stroke="#2a2f3b" stroke-width="2"/>
  <g clip-path="url(#card-clip)">
    <g shape-rendering="crispEdges">
      ${renderRoomAndDesk(timeInfo.period)}
      <g clip-path="url(#window-clip)">
        ${renderSkyBands(skyBands)}
        ${renderCelestial(timeInfo.period, normalized.condition)}
        ${renderWeatherOverlay(normalized.condition, timeInfo.period)}
        ${renderDelhiSkyline(timeInfo.period)}
      </g>
      ${renderWindowMullions()}
    </g>
    ${renderHudBadge(timeInfo, normalized)}
  </g>
</svg>\n`;
}
