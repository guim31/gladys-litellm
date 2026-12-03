// -----------------------------------------------------------------------------
// A test world: the SDK's fake Gladys, the in-memory LiteLLM, the handlers of
// src/app.js, no timer (the tests read when they want), a fixed clock.
// -----------------------------------------------------------------------------

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { ADMIN_KEY, URL_BASE, createFakeLiteLlm } from './fakeLiteLlm.js';

process.env.LOG_LEVEL ??= 'silent';

// The day of the spend logs of the fixtures (2026-12-03), at noon UTC.
export const NOW = Date.parse('2026-12-03T12:00:00Z');

export const BASE_CONFIG = {
  url: URL_BASE,
  api_key: ADMIN_KEY,
  language: 'fr',
  health_interval: '3600',
};

export async function createWorld({ config = BASE_CONFIG, timers = false, now, setup } = {}) {
  const lite = createFakeLiteLlm();
  setup?.(lite);
  const clock = { now: NOW };
  const gladys = createFakeGladys({ config });
  const app = registerHandlers(gladys, {
    fetch: lite.fetch,
    timers,
    now: now ?? (() => clock.now),
  });
  await gladys.connect();
  return { gladys, fake: gladys.fake, lite, app, hub: app.hub, clock };
}

/** Adds every discovered device to Gladys, like a click on "Add". */
export async function createDevices(world) {
  for (const device of world.fake.discoveredDevices) {
    if (!world.fake.devices.some((entry) => entry.external_id === device.external_id)) {
      await world.fake.deviceCreated(device);
    }
  }
}

/** The last state published on a feature, by device type and feature key. */
export function stateOf(world, externalId) {
  return world.fake.lastState(externalId);
}

export function captureLogs(t) {
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = 'info';
  const lines = [];
  for (const stream of ['log', 'error', 'warn', 'info']) {
    t.mock.method(console, stream, (...args) => lines.push(args.join(' ')));
  }
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  return lines;
}
