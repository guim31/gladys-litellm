// -----------------------------------------------------------------------------
// LiteLLM Proxy admin API client: a Bearer key (the master key, or the key of
// a proxy_admin / proxy_admin_viewer user), one deadline per request, and
// every failure turned into a LiteLlmError of a known kind, so the hub, the
// scene action and the widget explain it in the language of the user.
//
// Endpoints used (read-only, checked against LiteLLM Proxy 1.112.1):
//   GET /health/liveliness            "I'm alive!" (no key): the proxy answers
//   GET /health/readiness/details     version, database (admin)
//   GET /model/info                   models configured (deployments)
//   GET /global/spend                 spend of the last 30 days (admin, database)
//   GET /global/spend/logs            spend per day, last 30 days (admin, database)
//   GET /key/list                     virtual keys: spend, max_budget (admin)
//   GET /team/list                    teams: spend, max_budget (admin)
//   GET /health                       calls every model (a cost), unless the
//                                     proxy runs background_health_checks
// -----------------------------------------------------------------------------

export const ERROR_KINDS = Object.freeze({
  AUTH: 'auth',
  NOT_ADMIN: 'not_admin',
  NO_DATABASE: 'no_database',
  RATE_LIMITED: 'rate_limited',
  UNREACHABLE: 'unreachable',
  TIMEOUT: 'timeout',
  NOT_LITELLM: 'not_litellm',
  SERVER_ERROR: 'server_error',
  OTHER: 'other',
});

export const REQUEST_TIMEOUT_MS = 10_000;
// A health check waits for every model to answer (LiteLLM's own timeout per
// model is 60 s by default).
export const HEALTH_TIMEOUT_MS = 180_000;
// Pages of 100 keys read at most (10 000 keys).
const MAX_KEY_PAGES = 100;

export class LiteLlmError extends Error {
  /**
   * @param {string} kind one of ERROR_KINDS
   * @param {string} message never holds the key
   * @param {{ status?: number }} [extra]
   */
  constructor(kind, message, extra = {}) {
    super(message);
    this.name = 'LiteLlmError';
    this.kind = kind;
    this.status = extra.status ?? null;
  }
}

const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EAI_AGAIN',
  'ECONNRESET',
  'EPIPE',
]);

/** LiteLLM's error message, whatever the shape of its answer. */
function messageOf(data) {
  const candidates = [data?.error?.message, data?.detail?.error, data?.detail, data?.message];
  const found = candidates.find((value) => typeof value === 'string');
  return found ?? '';
}

function kindOf(status, message) {
  // A key that is valid but not an admin one: LiteLLM answers 401 (or 403)
  // with "Only proxy admin..." / "Only admin users...".
  if ((status === 401 || status === 403) && /only (proxy )?admin|not authorized/i.test(message)) {
    return ERROR_KINDS.NOT_ADMIN;
  }
  if (status === 401 || status === 403) return ERROR_KINDS.AUTH;
  if (status === 429) return ERROR_KINDS.RATE_LIMITED;
  if (
    /no db connected|db not connected|prisma client is not initialized|database not connected/i.test(
      message,
    )
  ) {
    return ERROR_KINDS.NO_DATABASE;
  }
  if (status >= 500) return ERROR_KINDS.SERVER_ERROR;
  // A redirection is not followed: the key would go to another host.
  if (status >= 300 && status < 400) return ERROR_KINDS.NOT_LITELLM;
  if (status === 404) return ERROR_KINDS.NOT_LITELLM;
  return ERROR_KINDS.OTHER;
}

/** A thrown fetch error as a LiteLlmError (the URL is never part of it). */
export function asLiteLlmError(err) {
  if (err instanceof LiteLlmError) {
    return err;
  }
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
    return new LiteLlmError(ERROR_KINDS.TIMEOUT, 'LiteLLM did not answer in time');
  }
  const code = err?.cause?.code ?? err?.code;
  if (NETWORK_CODES.has(code) || /certificate|SSL|TLS/i.test(err?.cause?.message ?? '')) {
    return new LiteLlmError(ERROR_KINDS.UNREACHABLE, `LiteLLM unreachable (${code ?? 'TLS'})`);
  }
  if (err instanceof TypeError) {
    return new LiteLlmError(ERROR_KINDS.UNREACHABLE, `LiteLLM unreachable (${code ?? 'network'})`);
  }
  return new LiteLlmError(ERROR_KINDS.OTHER, err?.message ?? String(err));
}

/** A spend or a budget as a number, null when LiteLLM has none. */
export function amount(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export class LiteLlmClient {
  /**
   * @param {{ url: string, key: string, fetch?: typeof fetch, timeoutMs?: number }} options
   */
  constructor({ url, key, fetch: fetchImpl = globalThis.fetch, timeoutMs = REQUEST_TIMEOUT_MS }) {
    this.url = url;
    this.key = key;
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  async request(path, { query, auth = true, timeoutMs = this.timeoutMs } = {}) {
    const url = new URL(`${this.url}${path}`);
    for (const [name, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(name, String(value));
      }
    }
    const headers = { accept: 'application/json' };
    if (auth) headers.authorization = `Bearer ${this.key}`;
    let response;
    let target = url;
    // A redirection is followed by hand, and only on the same host name (an
    // http address redirected to https, a missing slash): undici would send
    // the Authorization header to any other host too.
    for (let hops = 0; ; hops += 1) {
      try {
        response = await this.fetch(target, {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(timeoutMs),
          redirect: 'manual',
        });
      } catch (err) {
        throw asLiteLlmError(err);
      }
      const location = response.headers?.get?.('location');
      if (response.status < 300 || response.status >= 400 || !location || hops >= 2) break;
      const next = new URL(location, target);
      // Never from https down to http: the key would travel in clear.
      const downgrade = target.protocol === 'https:' && next.protocol !== 'https:';
      if (
        next.hostname !== target.hostname ||
        downgrade ||
        !['http:', 'https:'].includes(next.protocol)
      ) {
        break;
      }
      target = next;
    }
    let text;
    try {
      text = await response.text();
    } catch (err) {
      throw asLiteLlmError(err);
    }
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // A web page where JSON was expected: another server at this address.
      if (response.ok || response.status === 404) {
        throw new LiteLlmError(ERROR_KINDS.NOT_LITELLM, 'The answer is not LiteLLM JSON', {
          status: response.status,
        });
      }
    }
    if (!response.ok) {
      const message = messageOf(data);
      throw new LiteLlmError(
        kindOf(response.status, message),
        `LiteLLM answered ${response.status}`,
        {
          status: response.status,
        },
      );
    }
    if (data === null || typeof data !== 'object') {
      throw new LiteLlmError(ERROR_KINDS.NOT_LITELLM, 'The answer is not LiteLLM JSON', {
        status: response.status,
      });
    }
    return data;
  }

  /** Whether the proxy answers (no key needed); throws when it does not. */
  async alive() {
    const url = new URL(`${this.url}/health/liveliness`);
    let response;
    try {
      response = await this.fetch(url, {
        method: 'GET',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
        redirect: 'manual',
      });
      const text = await response.text();
      // "I'm alive!", as JSON: anything else is another server.
      if (response.ok && /alive/i.test(text)) return true;
    } catch (err) {
      throw asLiteLlmError(err);
    }
    throw new LiteLlmError(ERROR_KINDS.NOT_LITELLM, 'Not a LiteLLM liveliness answer', {
      status: response.status,
    });
  }

  /** The version of LiteLLM, e.g. "1.112.1" (null when the proxy does not say). */
  async version() {
    const data = await this.request('/health/readiness/details');
    return typeof data.litellm_version === 'string' ? data.litellm_version : null;
  }

  /** The deployments configured: [{ id, name, model }]. */
  async models() {
    const data = await this.request('/model/info');
    if (!Array.isArray(data.data)) {
      throw new LiteLlmError(ERROR_KINDS.NOT_LITELLM, 'No model list in the answer');
    }
    return data.data.map((entry) => ({
      id: String(entry?.model_info?.id ?? entry?.model_name ?? ''),
      name: String(entry?.model_name ?? entry?.litellm_params?.model ?? '?'),
      model: String(entry?.litellm_params?.model ?? ''),
    }));
  }

  /** Spend of the last 30 days, in US dollars. */
  async spend30Days() {
    const data = await this.request('/global/spend');
    return amount(data.spend) ?? 0;
  }

  /** Spend per day of the last 30 days: [{ date: "2026-12-03", spend }]. */
  async dailySpend() {
    const data = await this.request('/global/spend/logs');
    if (!Array.isArray(data)) return [];
    return data
      .filter((entry) => typeof entry?.date === 'string')
      .map((entry) => ({ date: entry.date.slice(0, 10), spend: amount(entry.spend) ?? 0 }));
  }

  /** Every virtual key (page after page): spend, budget, alias, team. */
  async keys() {
    const keys = [];
    for (let page = 1; page <= MAX_KEY_PAGES; page += 1) {
      const data = await this.request('/key/list', {
        query: { return_full_object: 'true', page, size: 100 },
      });
      const list = Array.isArray(data.keys) ? data.keys : [];
      for (const key of list) {
        if (key && typeof key === 'object' && typeof key.token === 'string') {
          keys.push({
            token: key.token,
            alias: typeof key.key_alias === 'string' && key.key_alias ? key.key_alias : null,
            keyName: typeof key.key_name === 'string' ? key.key_name : null,
            spend: amount(key.spend) ?? 0,
            maxBudget: amount(key.max_budget),
            teamId: typeof key.team_id === 'string' ? key.team_id : null,
            resetAt: typeof key.budget_reset_at === 'string' ? key.budget_reset_at : null,
          });
        }
      }
      const pages = Number(data.total_pages) || 1;
      if (page >= pages || list.length === 0) break;
    }
    return keys;
  }

  /** Every team: spend, budget, alias. */
  async teams() {
    const data = await this.request('/team/list');
    const list = Array.isArray(data) ? data : Array.isArray(data.teams) ? data.teams : [];
    return list
      .filter((team) => team && typeof team.team_id === 'string')
      .map((team) => ({
        id: team.team_id,
        alias: typeof team.team_alias === 'string' && team.team_alias ? team.team_alias : null,
        spend: amount(team.spend) ?? 0,
        maxBudget: amount(team.max_budget),
        resetAt: typeof team.budget_reset_at === 'string' ? team.budget_reset_at : null,
      }));
  }

  /**
   * The health of every deployment: [{ id, model, healthy, error }]. Calls
   * every model, unless the proxy keeps background health checks.
   */
  async health() {
    const data = await this.request('/health', { timeoutMs: HEALTH_TIMEOUT_MS });
    const read = (list, healthy) =>
      (Array.isArray(list) ? list : []).map((entry) => ({
        id: typeof entry?.model_id === 'string' ? entry.model_id : null,
        model: typeof entry?.model === 'string' ? entry.model : '?',
        healthy,
        error: healthy ? null : String(entry?.error ?? '').slice(0, 300) || null,
      }));
    if (!Array.isArray(data.healthy_endpoints) && !Array.isArray(data.unhealthy_endpoints)) {
      throw new LiteLlmError(ERROR_KINDS.NOT_LITELLM, 'No health list in the answer');
    }
    return [...read(data.healthy_endpoints, true), ...read(data.unhealthy_endpoints, false)];
  }
}
