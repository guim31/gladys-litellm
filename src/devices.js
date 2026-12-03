// -----------------------------------------------------------------------------
// Gladys devices, proposed in the Discovery tab (the user adds the ones to
// keep, nothing is created on their behalf):
//   - the gateway (one): online, version, spend today / this month / over the
//     last 30 days, models configured, healthy and unhealthy models;
//   - one device per key or team followed: spend, and, when it has one, its
//     max budget, the budget left and the share used.
//
// Identity: the gateway is "gateway"; a key is the start of its hash (the
// "token" LiteLLM stores, never the key itself), a team its team_id. Never a
// label: an alias can be renamed.
//
// Amounts are in US dollars: LiteLLM counts every spend in dollars.
// Published with should_poll: false: the integration reads LiteLLM on its own
// timer (src/hub.js), at the interval chosen in the configuration.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as CATEGORY,
  DEVICE_FEATURE_TYPES as TYPE,
  DEVICE_FEATURE_UNITS as UNIT,
} from '@gladysassistant/integration-sdk';
import { FEATURE_TEXT } from './texts.js';

export const DEVICE_TYPES = Object.freeze({ GATEWAY: 'gateway', KEY: 'key', TEAM: 'team' });
export const GATEWAY_ID = 'gateway';
export const MODELS = {
  gateway: 'LiteLLM Proxy',
  key: 'LiteLLM virtual key',
  team: 'LiteLLM team',
};

export const GATEWAY_FEATURES = [
  'online',
  'version',
  'spend_today',
  'spend_month',
  'spend_30_days',
  'models',
  'healthy',
  'unhealthy',
];
export const BUDGET_FEATURES = ['spend', 'max_budget', 'remaining', 'used'];

const MAX_AMOUNT = 1e9;
const MAX_COUNT = 100_000;
// "Budget used" goes past 100 % when LiteLLM lets the spend overshoot.
const MAX_PERCENT = 1000;

/** The platform id of a key (start of its hash) or a team, kept to safe characters. */
export function platformIdOf(type, id) {
  const text = String(id);
  return (type === DEVICE_TYPES.KEY ? text.slice(0, 16) : text)
    .replace(/[^A-Za-z0-9-]/g, '_')
    .slice(0, 64);
}

export const deviceIds = (gladys, type, id) =>
  gladys.externalIds(type, type === DEVICE_TYPES.GATEWAY ? GATEWAY_ID : platformIdOf(type, id));

/** { type, platformId } of a device external id of ours, null otherwise. */
export function parseExternalId(gladys, externalId) {
  if (typeof externalId !== 'string') return null;
  for (const type of Object.values(DEVICE_TYPES)) {
    const prefix = gladys.externalIds(type, '').device;
    if (externalId.startsWith(prefix)) {
      const platformId = externalId.slice(prefix.length);
      if (/^[A-Za-z0-9_-]{1,64}$/.test(platformId)) return { type, platformId };
    }
  }
  return null;
}

const readOnly = { read_only: true, has_feedback: false };

const money = (name, externalId, min = 0) => ({
  name,
  external_id: externalId,
  category: CATEGORY.CURRENCY,
  type: TYPE.CURRENCY.DECIMAL,
  unit: UNIT.DOLLAR,
  ...readOnly,
  keep_history: true,
  min,
  max: MAX_AMOUNT,
});

const counter = (name, externalId) => ({
  name,
  external_id: externalId,
  category: CATEGORY.COUNTER_SENSOR,
  type: TYPE.SENSOR.INTEGER,
  ...readOnly,
  keep_history: true,
  min: 0,
  max: MAX_COUNT,
});

/** The discovery payload of the gateway. */
export function buildGatewayDevice(gladys, language) {
  const ids = deviceIds(gladys, DEVICE_TYPES.GATEWAY);
  const text = FEATURE_TEXT[language] ?? FEATURE_TEXT.en;
  return {
    name: text.gateway,
    external_id: ids.device,
    model: MODELS.gateway,
    should_poll: false,
    features: [
      {
        name: text.online,
        external_id: ids.feature('online'),
        category: CATEGORY.INPUT,
        type: TYPE.SENSOR.BINARY,
        ...readOnly,
        keep_history: true,
        min: 0,
        max: 1,
      },
      {
        name: text.version,
        external_id: ids.feature('version'),
        category: CATEGORY.TEXT,
        type: TYPE.TEXT.TEXT,
        ...readOnly,
        keep_history: false,
        min: 0,
        max: 0,
      },
      money(text.spend_today, ids.feature('spend_today')),
      money(text.spend_month, ids.feature('spend_month')),
      money(text.spend_30_days, ids.feature('spend_30_days')),
      counter(text.models, ids.feature('models')),
      counter(text.healthy, ids.feature('healthy')),
      counter(text.unhealthy, ids.feature('unhealthy')),
    ],
  };
}

/** The name proposed for a key or a team: its alias, else what LiteLLM shows. */
export function budgetLabel(item) {
  if (item.type === DEVICE_TYPES.TEAM) return item.alias ?? item.id;
  return item.alias ?? item.keyName ?? item.id.slice(0, 8);
}

/**
 * The discovery payload of a key or a team followed. Without a max budget,
 * only its spend.
 * @param {{ type: string, id: string, alias: string|null, keyName?: string|null, maxBudget: number|null }} item
 */
export function buildBudgetDevice(gladys, item, language) {
  const ids = deviceIds(gladys, item.type, item.id);
  const text = FEATURE_TEXT[language] ?? FEATURE_TEXT.en;
  const features = [money(text.spend, ids.feature('spend'))];
  if (item.maxBudget !== null && item.maxBudget !== undefined) {
    features.push(
      money(text.max_budget, ids.feature('max_budget')),
      money(text.remaining, ids.feature('remaining'), -MAX_AMOUNT),
      {
        name: text.used,
        external_id: ids.feature('used'),
        category: CATEGORY.CURRENCY,
        type: TYPE.CURRENCY.DECIMAL,
        unit: UNIT.PERCENT,
        ...readOnly,
        keep_history: true,
        min: 0,
        max: MAX_PERCENT,
      },
    );
  }
  const label = budgetLabel(item);
  return {
    name: (item.type === DEVICE_TYPES.TEAM ? text.team(label) : text.key(label)).slice(0, 100),
    external_id: ids.device,
    model: MODELS[item.type],
    should_poll: false,
    features,
  };
}

/** Share of the budget used, in percent (one decimal), null without a budget. */
export function usedPercent(spend, maxBudget) {
  if (maxBudget === null || maxBudget === undefined) return null;
  if (maxBudget <= 0) return spend > 0 ? MAX_PERCENT : 0;
  return Math.min(MAX_PERCENT, Math.round((spend / maxBudget) * 1000) / 10);
}

/** Rounds an amount for publication: a millionth of a dollar (local models cost little). */
export const roundAmount = (value) => Math.round(value * 1_000_000) / 1_000_000;
