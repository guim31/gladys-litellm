// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
//
// One LiteLLM Proxy, one admin key (the master key, or a key of a
// proxy_admin / proxy_admin_viewer user), the keys and teams to follow, and
// two intervals: spend and budgets, and the model health check (a cost: it
// sends a short request to every model, see src/hub.js).
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Spend and budget refresh intervals offered in the configuration, in seconds.
export const POLL_INTERVALS = ['60', '300', '900', '3600'];
// Model health check intervals, in seconds ("0": never).
export const HEALTH_INTERVALS = ['0', '900', '3600', '21600'];

export const DEFAULT_CONFIG = {
  url: '',
  api_key: '',
  follow: '',
  poll_interval: '300',
  health_interval: '3600',
  language: 'fr',
};

// Keys and teams followed at most (one device each).
export const MAX_FOLLOWED = 20;

/**
 * The address typed by the user, as an origin plus an optional path prefix
 * (a proxy behind a reverse proxy under /litellm). No scheme: http. The
 * credentials of a URL are refused: they would end in the logs.
 * @returns {string|null} e.g. "http://192.0.2.10:4000", null when unusable
 */
export function parseUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    return null;
  }
  let text = raw.trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    text = `http://${text}`;
  }
  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    return null;
  }
  // The address of the admin interface is often pasted with its /ui path,
  // and the OpenAI-compatible base with its /v1.
  const path = url.pathname.replace(/\/(ui|v1)\/?$/, '').replace(/\/+$/, '');
  return `${url.origin}${path}`;
}

/**
 * The keys and teams to follow, as typed: aliases or ids, separated by
 * commas, semicolons or new lines. Duplicates removed, MAX_FOLLOWED at most.
 */
export function parseFollow(raw) {
  if (typeof raw !== 'string') return [];
  const seen = new Set();
  const items = [];
  for (const part of raw.split(/[,;\n]/)) {
    const item = part.trim().slice(0, 100);
    if (item && !seen.has(item.toLowerCase())) {
      seen.add(item.toLowerCase());
      items.push(item);
    }
  }
  return items.slice(0, MAX_FOLLOWED);
}

/** The configuration as the code uses it. */
export function normalizeConfig(raw = {}) {
  const config = { ...DEFAULT_CONFIG, ...(raw ?? {}) };
  const interval = POLL_INTERVALS.includes(String(config.poll_interval))
    ? Number(config.poll_interval)
    : Number(DEFAULT_CONFIG.poll_interval);
  const health = HEALTH_INTERVALS.includes(String(config.health_interval))
    ? Number(config.health_interval)
    : Number(DEFAULT_CONFIG.health_interval);
  return {
    url: parseUrl(config.url),
    // Typed in the configuration: kept as typed, minus surrounding blanks.
    urlTyped: typeof config.url === 'string' ? config.url.trim() : '',
    key: typeof config.api_key === 'string' ? config.api_key.trim() : '',
    follow: parseFollow(config.follow),
    pollIntervalMs: interval * 1000,
    healthIntervalMs: health * 1000,
    language: LANGUAGES.includes(config.language) ? config.language : DEFAULT_CONFIG.language,
  };
}
