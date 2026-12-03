// -----------------------------------------------------------------------------
// Scene action (manifest `scene_actions`, Gladys 5.1+): `get_spend`.
//
// The use case: a weekly message "LiteLLM: {{spend_month}} $ this month", or
// a condition on the budget left of a key before a costly automation. The
// action reads LiteLLM now, then returns the spend of the gateway and, when a
// key or team device is chosen, its budget. Read-only: it changes nothing in
// LiteLLM, and fires no scene event (no loop through a scene).
// -----------------------------------------------------------------------------

import { roundAmount, usedPercent } from './devices.js';
import { ACTION_TEXT, ActionFailure, errorText } from './texts.js';
import { ERROR_KINDS } from './litellm.js';

async function getSpend(hub, { fields }) {
  const device = typeof fields.device === 'string' ? fields.device.trim() : '';
  await hub.readNow();
  if (hub.noDatabase) {
    throw new ActionFailure(errorText(ERROR_KINDS.NO_DATABASE));
  }
  const gateway = hub.gateway;
  const outputs = {
    spend_today: gateway.spendToday ?? 0,
    spend_month: gateway.spendMonth ?? 0,
    spend_30_days: gateway.spend30Days ?? 0,
  };
  if (!device) return outputs;
  const item = hub.itemOfDevice(device);
  if (!item) throw new ActionFailure(ACTION_TEXT.unknownDevice);
  outputs.spend = roundAmount(item.spend);
  if (item.maxBudget !== null) {
    outputs.max_budget = roundAmount(item.maxBudget);
    outputs.remaining = roundAmount(item.maxBudget - item.spend);
    outputs.percent = usedPercent(item.spend, item.maxBudget);
  }
  return outputs;
}

export const SCENE_ACTIONS = {
  get_spend: getSpend,
};
