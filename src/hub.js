// -----------------------------------------------------------------------------
// The LiteLLM hub: reads the proxy on a timer of the container, at the
// interval chosen in the configuration; checks the health of the models on a
// second, slower timer (a health check sends a short request to every model);
// publishes the states of the added devices when they change; fires the scene
// events "LiteLLM model unhealthy" and "LiteLLM budget threshold reached"; and
// runs the configuration action.
//
// Gladys never polls these devices (should_poll: false): the interval goes up
// to an hour, beyond the fixed list of the core scheduler.
//
// One read = liveliness (no key), version, models, spend per day and over 30
// days, keys and teams. Reads run one at a time (`exclusive`).
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { MAX_FOLLOWED, normalizeConfig } from './config.js';
import {
  DEVICE_TYPES,
  budgetLabel,
  buildBudgetDevice,
  buildGatewayDevice,
  deviceIds,
  parseExternalId,
  platformIdOf,
  roundAmount,
  usedPercent,
} from './devices.js';
import { FailureLog } from './logs.js';
import { ERROR_KINDS, LiteLlmClient, asLiteLlmError } from './litellm.js';
import {
  ActionFailure,
  CONNECTION_TEXT,
  errorText,
  formatDollars,
  inEveryLanguage,
  join,
  pick,
  report,
} from './texts.js';

const logger = createLogger({ name: 'litellm-hub' });

export const WIDGET_KEY = 'gateway';

// Scene trigger keys (manifest `scene_triggers`): permanent once published.
export const TRIGGERS = Object.freeze({
  MODEL_UNHEALTHY: 'model_unhealthy',
  BUDGET_THRESHOLD: 'budget_threshold',
});

// Shares of a budget that fire "LiteLLM budget threshold reached", in percent
// (the options of the trigger's `threshold` filter).
export const THRESHOLDS = [50, 80, 90, 100];

export const HUB_TIMINGS = {
  heartbeatMs: 6 * 3600_000,
};

const same = (a, b) =>
  typeof a === 'string' &&
  typeof b === 'string' &&
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** A key of a budget item, unique across keys and teams. */
export const itemKey = (type, platformId) => `${type}:${platformId}`;

/** "YYYY-MM-DD" of an instant, in UTC: the days of LiteLLM's spend logs. */
const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);

export class LiteLlmHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {typeof fetch} [options.fetch] test seam
   * @param {boolean} [options.timers] periodic timers (off in tests)
   * @param {() => number} [options.now] clock
   */
  constructor({ gladys, fetch, timers = true, timings, now = () => Date.now() }) {
    this.gladys = gladys;
    this.fetch = fetch;
    this.timersEnabled = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.now = now;
    this.config = normalizeConfig({});
    this.client = null;
    this.resetReadings();
    this.failures = new FailureLog(logger);
    this.lastStatus = null;
    this.discoverySignature = null;
    this.queue = Promise.resolve();
    this.reading = 0;
    this.timer = null;
    this.healthTimer = null;
    this.stopped = false;
    // Bumped at every (re)configuration: a read or a health check started
    // before it is dropped, never mixed into the new proxy's readings.
    this.generation = 0;
  }

  resetReadings() {
    /** @type {{ online: boolean|null, version: string|null, models: object[]|null, spendToday: number|null, spendMonth: number|null, spend30Days: number|null, at: number|null }} */
    this.gateway = {
      online: null,
      version: null,
      models: null,
      spendToday: null,
      spendMonth: null,
      spend30Days: null,
      at: null,
    };
    /** @type {Map<string, object>} keys and teams followed, by itemKey */
    this.followed = new Map();
    this.keyCount = null;
    this.teamCount = null;
    /** @type {string[]} entries of the "follow" setting matching nothing */
    this.notFound = [];
    this.serverError = null;
    this.noDatabase = false;
    /** @type {object[]} scene events found by a read, fired once its states are out */
    this.pendingEvents = [];
    // Health: the last result (null before the first one), and the health of
    // every deployment, kept across readings for the transitions.
    this.health = null;
    this.healthById = this.healthById ?? new Map();
    // Budget shares last read, kept across a reconfiguration: a threshold
    // crossed meanwhile is not lost.
    this.lastPercents = this.lastPercents ?? new Map();
  }

  // --- Lifecycle ---------------------------------------------------------------

  async start(config) {
    await this.apply(config);
  }

  /** A reconnection to Gladys: send again what Gladys may have lost. */
  async resync(config) {
    this.lastStatus = null;
    this.discoverySignature = null;
    this.gladys.forgetPublishedStates?.();
    await this.apply(config);
  }

  async reconfigure(config) {
    await this.apply(config);
  }

  async apply(config) {
    const previous = this.config;
    this.config = config;
    this.client =
      config.url && config.key
        ? new LiteLlmClient({ url: config.url, key: config.key, fetch: this.fetch })
        : null;
    // Another proxy: its deployments are not the ones of the previous one.
    const sameProxy = previous.url === config.url && previous.key === config.key;
    if (previous.url !== config.url) {
      this.healthById.clear();
      this.lastPercents.clear();
    }
    // The same proxy keeps its last health check: a new one calls every
    // model (a cost), not worth paying for a language change or a restart
    // of Gladys.
    const health = sameProxy && config.healthIntervalMs > 0 ? this.health : null;
    this.generation += 1;
    this.resetReadings();
    this.health = health;
    this.discoverySignature = null;
    if (this.client) {
      logger.info(`LiteLLM at ${config.url}`);
    }
    try {
      await this.pollAll();
      if (this.client && config.healthIntervalMs > 0 && this.health === null) {
        await this.checkHealth();
      }
    } finally {
      // Whatever the first read gave, the timers read again later.
      this.schedule();
    }
  }

  schedule() {
    clearInterval(this.timer);
    clearInterval(this.healthTimer);
    this.timer = null;
    this.healthTimer = null;
    if (!this.timersEnabled || this.stopped || !this.client) {
      return;
    }
    this.timer = setInterval(() => {
      // A read still running (a slow proxy): skip this tick.
      if (this.reading > 0) return;
      this.pollAll().catch((err) => this.failures.fail('loop', `Reading loop: ${err.message}`));
    }, this.config.pollIntervalMs);
    this.timer.unref?.();
    if (this.config.healthIntervalMs > 0) {
      this.healthTimer = setInterval(() => {
        this.checkHealth().catch((err) =>
          this.failures.fail('loop', `Health loop: ${err.message}`),
        );
      }, this.config.healthIntervalMs);
      this.healthTimer.unref?.();
    }
  }

  async stop() {
    this.stopped = true;
    clearInterval(this.timer);
    clearInterval(this.healthTimer);
    this.timer = null;
    this.healthTimer = null;
    await this.queue.catch(() => {});
  }

  /** Runs `fn` after the reads in progress: one at a time. */
  exclusive(fn) {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => {});
    return run;
  }

  // --- Connection status ------------------------------------------------------

  /** Why there is no usable proxy, before any request (null when configured). */
  configProblem() {
    if (!this.config.urlTyped) return CONNECTION_TEXT.noUrl;
    if (!this.config.url) return CONNECTION_TEXT.badUrl;
    if (!this.config.key) return CONNECTION_TEXT.noKey;
    return null;
  }

  /** The connection status shown in the configuration screen. */
  connectionStatus() {
    const problem = this.configProblem();
    if (problem) return { connected: false, message: problem };
    if (this.serverError) return { connected: false, message: errorText(this.serverError) };
    return { connected: true };
  }

  /** The text of the current problem, null when there is none. */
  errorText(language) {
    const status = this.connectionStatus();
    if (!status.connected) return pick(status.message, language);
    if (this.noDatabase) return pick(errorText(ERROR_KINDS.NO_DATABASE), language);
    return null;
  }

  async publishStatus() {
    const status = this.connectionStatus();
    const key = JSON.stringify(status);
    if (key === this.lastStatus) return;
    try {
      await this.gladys.setConnectionStatus(status.connected, status.message);
      this.lastStatus = key;
      this.failures.recover('status');
    } catch (err) {
      this.failures.fail('status', `Connection status refused by Gladys: ${err.message}`);
    }
  }

  // --- Reading ------------------------------------------------------------------

  /** Reads the proxy, publishes what changed. */
  pollAll() {
    this.reading += 1;
    const run = this.exclusive(() => this.readAll());
    run
      .finally(() => {
        this.reading -= 1;
      })
      .catch(() => {});
    return run;
  }

  async readAll() {
    if (!this.client || this.stopped) {
      await this.publishStatus();
      await this.rediscover();
      return;
    }
    const before = JSON.stringify(this.widgetSignature());
    const generation = this.generation;
    let error = null;
    try {
      await this.read(generation);
    } catch (err) {
      error = asLiteLlmError(err);
    }
    // Reconfigured meanwhile: this read belongs to the previous proxy.
    if (generation !== this.generation) return;
    this.setServerError(error);
    await this.publishStatus();
    await this.rediscover();
    await this.publishStates();
    // The scene events after the states: a scene reading the device sees
    // the new value.
    const events = this.pendingEvents;
    this.pendingEvents = [];
    for (const event of events) {
      await this.event(TRIGGERS.BUDGET_THRESHOLD, event);
    }
    if (JSON.stringify(this.widgetSignature()) !== before) {
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    }
  }

  /** What the widget shows, to ask for a refresh only when it changes. */
  widgetSignature() {
    const { at, ...gateway } = this.gateway; // eslint-disable-line no-unused-vars
    return [
      gateway,
      this.serverError,
      this.noDatabase,
      this.health && [this.health.healthy, this.health.unhealthy],
      [...this.followed.values()].map((item) => [item.spend, item.maxBudget]),
    ];
  }

  async read(generation) {
    const gateway = this.gateway;
    const client = this.client;
    try {
      await client.alive();
    } catch (err) {
      gateway.online = false;
      throw err;
    }
    gateway.online = true;
    gateway.version = await client.version();
    gateway.models = await client.models();
    gateway.at = this.now();
    let noDatabase = false;
    // Spend, keys and teams need the database of the proxy: without one,
    // the gateway still says online, version and models.
    const optional = async (fn) => {
      try {
        return await fn();
      } catch (err) {
        if (asLiteLlmError(err).kind !== ERROR_KINDS.NO_DATABASE) throw err;
        noDatabase = true;
        return null;
      }
    };
    const days = await optional(() => client.dailySpend());
    const spend30Days = await optional(() => client.spend30Days());
    if (days !== null) {
      const today = utcDay(this.now());
      const month = today.slice(0, 7);
      const sum = (list) => list.reduce((total, entry) => total + entry.spend, 0);
      gateway.spendToday = roundAmount(sum(days.filter((entry) => entry.date === today)));
      gateway.spendMonth = roundAmount(sum(days.filter((entry) => entry.date.startsWith(month))));
    }
    if (spend30Days !== null) gateway.spend30Days = roundAmount(spend30Days);
    const keys = await optional(() => client.keys());
    const teams = await optional(() => client.teams());
    if (generation !== this.generation) return;
    if (noDatabase !== this.noDatabase) {
      if (noDatabase) logger.warn('LiteLLM has no database: no spend, keys or teams');
      this.noDatabase = noDatabase;
    }
    if (keys !== null && teams !== null) {
      this.keyCount = keys.length;
      this.teamCount = teams.length;
      this.updateFollowed(keys, teams);
    }
  }

  /** The keys and teams followed: the ones named in the configuration, or every one with a budget. */
  resolveFollowed(keys, teams) {
    const items = [];
    const add = (item) => {
      if (!items.some((other) => other.type === item.type && other.id === item.id)) {
        items.push(item);
      }
    };
    const asTeam = (team) => ({ type: DEVICE_TYPES.TEAM, ...team });
    const asKey = (key) => ({
      type: DEVICE_TYPES.KEY,
      id: key.token,
      alias: key.alias,
      keyName: key.keyName,
      spend: key.spend,
      maxBudget: key.maxBudget,
      resetAt: key.resetAt,
    });
    const notFound = [];
    if (this.config.follow.length === 0) {
      teams.filter((team) => team.maxBudget !== null).forEach((team) => add(asTeam(team)));
      keys.filter((key) => key.maxBudget !== null).forEach((key) => add(asKey(key)));
    } else {
      for (const entry of this.config.follow) {
        const lower = entry.toLowerCase();
        const matchingTeams = teams.filter((team) => team.id === entry || same(team.alias, entry));
        const matchingKeys = keys.filter(
          (key) =>
            same(key.alias, entry) ||
            key.keyName === entry ||
            (/^[0-9a-f]{8,64}$/.test(lower) && key.token.startsWith(lower)),
        );
        matchingTeams.forEach((team) => add(asTeam(team)));
        matchingKeys.forEach((key) => add(asKey(key)));
        if (matchingTeams.length + matchingKeys.length === 0) notFound.push(entry);
      }
    }
    if (items.length > MAX_FOLLOWED) {
      this.failures.fail(
        'too-many',
        `${items.length} keys and teams to follow: only the first ${MAX_FOLLOWED} are`,
      );
    } else {
      this.failures.recover('too-many');
    }
    return { items: items.slice(0, MAX_FOLLOWED), notFound };
  }

  updateFollowed(keys, teams) {
    const { items, notFound } = this.resolveFollowed(keys, teams);
    const missing = notFound.join(', ');
    if (missing) {
      this.failures.fail('follow', `Not found among the keys and teams of LiteLLM: ${missing}`);
    } else {
      this.failures.recover('follow');
    }
    this.notFound = notFound;
    const followed = new Map();
    for (const item of items) {
      const key = itemKey(item.type, platformIdOf(item.type, item.id));
      followed.set(key, item);
      this.checkThresholds(key, item);
    }
    this.followed = followed;
    // A key or team no longer followed starts again from its next reading.
    for (const key of this.lastPercents.keys()) {
      if (!followed.has(key)) this.lastPercents.delete(key);
    }
  }

  /** "Budget threshold reached": once per crossing, upwards, never at the first read. */
  checkThresholds(key, item) {
    const percent = usedPercent(item.spend, item.maxBudget);
    const previous = this.lastPercents.get(key);
    if (percent === null) {
      this.lastPercents.delete(key);
      return;
    }
    this.lastPercents.set(key, percent);
    if (previous === undefined) return;
    for (const threshold of THRESHOLDS) {
      if (previous < threshold && percent >= threshold) {
        logger.info(`${budgetLabel(item)}: ${threshold} % of the budget reached`);
        this.pendingEvents.push({
          device: deviceIds(this.gladys, item.type, item.id).device,
          // A string, like the options of the trigger's `select` filter.
          threshold: String(threshold),
          name: budgetLabel(item),
          spend: roundAmount(item.spend),
          max_budget: roundAmount(item.maxBudget),
          percent,
        });
      }
    }
  }

  setServerError(error) {
    if (error) {
      this.failures.fail('server', `LiteLLM: ${error.message}`);
      this.serverError = error.kind;
      return;
    }
    this.failures.recover('server', 'LiteLLM answers again');
    this.serverError = null;
  }

  // --- Health of the models -----------------------------------------------------

  /** The name of a deployment, from /model/info. */
  modelName(endpoint) {
    const model = (this.gateway.models ?? []).find((entry) => entry.id === endpoint.id);
    return model?.name ?? endpoint.model;
  }

  /** Runs a health check of every model (a cost: see the documentation). */
  checkHealth() {
    return this.exclusive(async () => {
      if (!this.client || this.stopped || this.serverError) return;
      const generation = this.generation;
      let endpoints;
      try {
        endpoints = await this.client.health();
        if (generation !== this.generation) return;
        this.failures.recover('health', 'The health check of the models works again');
      } catch (err) {
        if (generation !== this.generation) return;
        this.failures.fail('health', `Health check of the models: ${asLiteLlmError(err).message}`);
        return;
      }
      const first = this.health === null && this.healthById.size === 0;
      for (const endpoint of endpoints) {
        const id = endpoint.id ?? `${endpoint.model}`;
        const previous = this.healthById.get(id);
        this.healthById.set(id, endpoint.healthy);
        if (endpoint.healthy && previous === false) {
          logger.info(`Model ${this.modelName(endpoint)} is healthy again`);
        }
        if (!endpoint.healthy && previous !== false) {
          logger.warn(`Model ${this.modelName(endpoint)} is unhealthy`);
          // Not at the first check: a model already down when the
          // integration starts is not news.
          if (!first && generation === this.generation) {
            await this.event(TRIGGERS.MODEL_UNHEALTHY, {
              model: this.modelName(endpoint),
              deployment: endpoint.model,
              error: endpoint.error ?? '',
            });
          }
        }
      }
      if (generation !== this.generation) return;
      this.health = {
        healthy: endpoints.filter((endpoint) => endpoint.healthy).length,
        unhealthy: endpoints.filter((endpoint) => !endpoint.healthy).length,
        unhealthyNames: [
          ...new Set(endpoints.filter((e) => !e.healthy).map((e) => this.modelName(e))),
        ],
        at: this.now(),
      };
      await this.publishStates();
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    });
  }

  async event(key, data) {
    try {
      await this.gladys.publishSceneEvent(key, data);
      logger.debug(`Scene event ${key}`);
      this.failures.recover(`event:${key}`);
      return true;
    } catch (err) {
      this.failures.fail(`event:${key}`, `Scene event ${key} refused by Gladys: ${err.message}`);
      return false;
    }
  }

  // --- States and devices --------------------------------------------------------

  /** The devices proposed in the Discovery tab: the gateway, the keys and teams followed. */
  devices() {
    const language = this.config.language;
    if (!this.client) return [];
    return [
      buildGatewayDevice(this.gladys, language),
      ...[...this.followed.values()].map((item) => buildBudgetDevice(this.gladys, item, language)),
    ];
  }

  async rediscover({ force = false } = {}) {
    const devices = this.devices();
    const signature = JSON.stringify(devices);
    if (!force && signature === this.discoverySignature) return;
    try {
      await this.gladys.publishDiscoveredDevices(devices);
      this.discoverySignature = signature;
      this.failures.recover('discovery');
    } catch (err) {
      this.failures.fail('discovery', `Discovered devices refused by Gladys: ${err.message}`);
    }
  }

  gatewayStates() {
    const ids = deviceIds(this.gladys, DEVICE_TYPES.GATEWAY);
    const gateway = this.gateway;
    const states = [];
    const add = (feature, state) => {
      if (state !== null && state !== undefined) {
        states.push({ device_feature_external_id: ids.feature(feature), state });
      }
    };
    if (gateway.online === null) return states;
    add('online', gateway.online ? 1 : 0);
    if (!gateway.online) return states;
    if (gateway.version) {
      states.push({ device_feature_external_id: ids.feature('version'), text: gateway.version });
    }
    add('spend_today', gateway.spendToday);
    add('spend_month', gateway.spendMonth);
    add('spend_30_days', gateway.spend30Days);
    add('models', gateway.models?.length);
    if (this.health) {
      add('healthy', this.health.healthy);
      add('unhealthy', this.health.unhealthy);
    }
    return states;
  }

  budgetStates(item) {
    const ids = deviceIds(this.gladys, item.type, item.id);
    const states = [
      { device_feature_external_id: ids.feature('spend'), state: roundAmount(item.spend) },
    ];
    if (item.maxBudget !== null) {
      states.push(
        {
          device_feature_external_id: ids.feature('max_budget'),
          state: roundAmount(item.maxBudget),
        },
        {
          device_feature_external_id: ids.feature('remaining'),
          state: roundAmount(item.maxBudget - item.spend),
        },
        {
          device_feature_external_id: ids.feature('used'),
          state: usedPercent(item.spend, item.maxBudget),
        },
      );
    }
    return states;
  }

  /** The states of the devices added in Gladys (all of them, or the one given). */
  statesOf(externalId) {
    const added = new Set((this.gladys.devices ?? []).map((device) => device.external_id));
    const wanted = (id) => (externalId ? id === externalId : added.has(id));
    const states = [];
    if (wanted(deviceIds(this.gladys, DEVICE_TYPES.GATEWAY).device)) {
      states.push(...this.gatewayStates());
    }
    // Spend and budgets are not published while the proxy does not answer:
    // the last values stay.
    if (this.serverError) return states;
    for (const item of this.followed.values()) {
      if (wanted(deviceIds(this.gladys, item.type, item.id).device)) {
        states.push(...this.budgetStates(item));
      }
    }
    return states;
  }

  async publishStates(externalId) {
    const states = this.statesOf(externalId);
    if (states.length === 0) return;
    try {
      await this.gladys.publishChangedStates(states, { heartbeat: this.timings.heartbeatMs });
      this.failures.recover('states', 'Gladys accepts the states again');
    } catch (err) {
      this.failures.fail('states', `States refused by Gladys: ${err.message}`);
    }
  }

  /** A device added (or updated) in Gladys: send its states now. */
  async onDeviceCreated(device) {
    if (parseExternalId(this.gladys, device?.external_id)) {
      if (this.gateway.at === null && this.client) {
        await this.pollAll().catch(() => {});
      }
      await this.publishStates(device.external_id);
    }
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  /** onPoll, should Gladys poll anyway: a fresh reading is only published again. */
  async pollDevice(device) {
    if (!parseExternalId(this.gladys, device?.external_id) || !this.client) return;
    const at = this.gateway.at;
    if (at === null || this.now() - at >= this.config.pollIntervalMs / 2) {
      await this.pollAll().catch(() => {});
    }
    await this.publishStates(device.external_id);
  }

  /** The key or team behind a device chosen in a scene, null when not followed. */
  itemOfDevice(externalId) {
    const parsed = parseExternalId(this.gladys, externalId);
    if (!parsed || parsed.type === DEVICE_TYPES.GATEWAY) return null;
    return this.followed.get(itemKey(parsed.type, parsed.platformId)) ?? null;
  }

  // --- Configuration action -------------------------------------------------------

  requireClient() {
    const problem = this.configProblem();
    if (problem) throw new ActionFailure(problem);
  }

  /** Reads the proxy now; throws an ActionFailure when it cannot be read. */
  async readNow() {
    this.requireClient();
    await this.pollAll();
    if (this.serverError) {
      throw new ActionFailure(errorText(this.serverError));
    }
  }

  async testConnection() {
    await this.readNow();
    const gateway = this.gateway;
    const lines = [report('connected', gateway.version, gateway.models?.length ?? 0)];
    if (this.noDatabase) {
      lines.push(errorText(ERROR_KINDS.NO_DATABASE));
    } else {
      lines.push(
        inEveryLanguage(
          (lang) =>
            report(
              'spend',
              formatDollars(gateway.spendMonth ?? 0, lang),
              formatDollars(gateway.spend30Days ?? 0, lang),
            )[lang],
        ),
      );
      lines.push(report('keys', this.keyCount ?? 0, this.teamCount ?? 0));
      lines.push(report('followed', this.followed.size));
      if (this.notFound.length > 0) {
        lines.push(join(report('notFound'), this.notFound.join(', ')));
      }
    }
    if (this.config.healthIntervalMs === 0) {
      lines.push(report('noHealth'));
    } else if (this.health) {
      lines.push(report('health', this.health.healthy, this.health.unhealthy));
    }
    logger.info('Connection tested');
    return inEveryLanguage((lang) => lines.map((line) => line[lang]).join('\n'));
  }
}
