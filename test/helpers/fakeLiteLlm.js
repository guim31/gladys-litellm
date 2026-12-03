// -----------------------------------------------------------------------------
// An in-memory LiteLLM Proxy, served through a `fetch` stand-in: the answers
// are the real ones captured from LiteLLM Proxy 1.112.1
// (fixtures/real/litellm-1.112.1.json), and the tests change its state (spend,
// budgets, health, a wrong key, no database, a proxy down).
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';

export const REAL = JSON.parse(
  readFileSync(new URL('../fixtures/real/litellm-1.112.1.json', import.meta.url), 'utf8'),
);

export const URL_BASE = 'http://192.0.2.10:4000';
export const ADMIN_KEY = 'sk-test-admin-viewer';
export const USER_KEY = 'sk-test-plain-user';

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export function createFakeLiteLlm() {
  const state = {
    down: false,
    noDatabase: false,
    healthFails: false,
    readiness: structuredClone(REAL.readiness_details),
    models: structuredClone(REAL.model_info),
    spend30: structuredClone(REAL.global_spend),
    days: structuredClone(REAL.global_spend_logs),
    keys: structuredClone(REAL.key_list.keys),
    teams: structuredClone(REAL.team_list),
    health: structuredClone(REAL.health),
    requests: [],
  };

  const route = (url, headers) => {
    const path = url.pathname;
    if (path === '/health/liveliness') return json(200, "I'm alive!");
    const auth = headers.authorization;
    if (auth !== `Bearer ${ADMIN_KEY}` && auth !== `Bearer ${USER_KEY}`) {
      return json(401, REAL.errors.bad_key.body);
    }
    const admin = auth === `Bearer ${ADMIN_KEY}`;
    if (path === '/model/info') return json(200, state.models);
    if (!admin) return json(401, REAL.errors.not_admin.body);
    // The real answers of a proxy without database, one per route.
    const noDb = () => json(500, REAL.errors.no_database[path].body);
    switch (path) {
      case '/health/readiness/details':
        return json(200, state.readiness);
      case '/global/spend':
        return state.noDatabase ? noDb() : json(200, state.spend30);
      case '/global/spend/logs':
        return state.noDatabase ? noDb() : json(200, state.days);
      case '/key/list': {
        if (state.noDatabase) return noDb();
        const page = Number(url.searchParams.get('page') ?? 1);
        const size = Number(url.searchParams.get('size') ?? 10);
        const keys = state.keys.slice((page - 1) * size, page * size);
        return json(200, {
          keys,
          total_count: state.keys.length,
          current_page: page,
          total_pages: Math.max(1, Math.ceil(state.keys.length / size)),
        });
      }
      case '/team/list':
        return state.noDatabase ? noDb() : json(200, state.teams);
      case '/health':
        return state.healthFails
          ? json(500, { error: { message: 'boom' } })
          : json(200, state.health);
      default:
        return json(404, { detail: 'Not Found' });
    }
  };

  async function fetch(input, init = {}) {
    const url = new URL(input);
    state.requests.push(url.pathname);
    if (state.down) {
      const err = new TypeError('fetch failed');
      err.cause = { code: 'ECONNREFUSED' };
      throw err;
    }
    return route(url, init.headers ?? {});
  }

  /** A key or team of the fixtures, by alias. */
  const key = (alias) => state.keys.find((entry) => entry.key_alias === alias);
  const team = (alias) => state.teams.find((entry) => entry.team_alias === alias);

  /** Makes a deployment (by model_name) healthy or unhealthy. */
  function setHealth(name, healthy) {
    const id = state.models.data.find((entry) => entry.model_name === name).model_info.id;
    const all = [...state.health.healthy_endpoints, ...state.health.unhealthy_endpoints];
    const endpoint = all.find((entry) => entry.model_id === id);
    state.health.healthy_endpoints = state.health.healthy_endpoints.filter((e) => e !== endpoint);
    state.health.unhealthy_endpoints = state.health.unhealthy_endpoints.filter(
      (e) => e !== endpoint,
    );
    if (healthy) {
      state.health.healthy_endpoints.push({ model: endpoint.model, model_id: id });
    } else {
      state.health.unhealthy_endpoints.push({
        ...endpoint,
        error: 'litellm.InternalServerError: Connection error.',
      });
    }
    state.health.healthy_count = state.health.healthy_endpoints.length;
    state.health.unhealthy_count = state.health.unhealthy_endpoints.length;
  }

  return { state, fetch, key, team, setHealth };
}
