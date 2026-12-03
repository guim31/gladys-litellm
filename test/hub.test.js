// -----------------------------------------------------------------------------
// The hub against the in-memory LiteLLM (real answers of LiteLLM 1.112.1):
// readings and states, the keys and teams followed, the scene events, the
// connection status of every failure, the own timer, and calm logs.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, parseFollow, parseUrl } from '../src/config.js';
import { DEVICE_TYPES, deviceIds, usedPercent } from '../src/devices.js';
import { TRIGGERS } from '../src/hub.js';
import { ERROR_KINDS, LiteLlmClient } from '../src/litellm.js';
import { ERROR_TEXT, CONNECTION_TEXT } from '../src/texts.js';
import { REAL, URL_BASE, USER_KEY, createFakeLiteLlm } from './helpers/fakeLiteLlm.js';
import { BASE_CONFIG, captureLogs, createDevices, createWorld } from './helpers/world.js';

const gatewayIds = (world) => deviceIds(world.gladys, DEVICE_TYPES.GATEWAY);
const keyToken = (world, alias) => world.lite.key(alias).token;

test('the address and the follow list are normalized', () => {
  assert.equal(parseUrl('192.0.2.10:4000'), 'http://192.0.2.10:4000');
  assert.equal(parseUrl('https://llm.example.org/ui/'), 'https://llm.example.org');
  assert.equal(parseUrl('http://192.0.2.10:4000/v1'), 'http://192.0.2.10:4000');
  assert.equal(parseUrl('http://user:pass@192.0.2.10'), null);
  assert.equal(parseUrl('ftp://192.0.2.10'), null);
  assert.deepEqual(parseFollow(' Family, gladys-home;family\n'), ['Family', 'gladys-home']);
  const config = normalizeConfig({ poll_interval: '7', health_interval: '0' });
  assert.equal(config.pollIntervalMs, 300_000);
  assert.equal(config.healthIntervalMs, 0);
  assert.equal(config.language, 'fr');
});

test('the client reads the real answers of LiteLLM 1.112.1', async () => {
  const lite = createFakeLiteLlm();
  const client = new LiteLlmClient({ url: URL_BASE, key: BASE_CONFIG.api_key, fetch: lite.fetch });
  assert.equal(await client.alive(), true);
  assert.equal(await client.version(), '1.112.1');
  assert.deepEqual(
    (await client.models()).map((model) => model.name),
    ['mock-gpt', 'broken-model'],
  );
  assert.equal(await client.spend30Days(), REAL.global_spend.spend);
  assert.deepEqual(await client.dailySpend(), [{ date: '2026-12-03', spend: 4.23e-5 }]);
  const keys = await client.keys();
  assert.equal(keys.length, 4);
  assert.deepEqual(
    keys.find((key) => key.alias === 'gladys-home'),
    {
      token: lite.key('gladys-home').token,
      alias: 'gladys-home',
      keyName: 'sk-..._3CQ',
      spend: 2.88e-5,
      maxBudget: 0.001,
      teamId: lite.team('Family').team_id,
      resetAt: null,
    },
  );
  assert.deepEqual(
    (await client.teams()).map((team) => [team.alias, team.maxBudget]),
    [['Family', 0.002]],
  );
  const health = await client.health();
  assert.deepEqual(
    health.map((endpoint) => [endpoint.model, endpoint.healthy]),
    [
      ['openai/gpt-4o-mini', true],
      ['openai/gpt-4o', false],
    ],
  );
  assert.match(health[1].error, /Connection error/);
});

test('the keys are read page after page', async () => {
  const lite = createFakeLiteLlm();
  const template = lite.state.keys[0];
  lite.state.keys = Array.from({ length: 230 }, (_, index) => ({
    ...template,
    token: index.toString(16).padStart(64, '0'),
  }));
  const client = new LiteLlmClient({ url: URL_BASE, key: BASE_CONFIG.api_key, fetch: lite.fetch });
  assert.equal((await client.keys()).length, 230);
  assert.equal(lite.state.requests.filter((path) => path === '/key/list').length, 3);
});

test('the gateway and every key or team with a budget are proposed, with their states', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const names = world.fake.discoveredDevices.map((device) => device.name);
  assert.deepEqual(names, ['LiteLLM', 'Équipe LiteLLM Family', 'Clé LiteLLM gladys-home']);
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
  // Nothing published before a device is added.
  assert.equal(world.fake.states.length, 0);
  await createDevices(world);
  const ids = gatewayIds(world);
  assert.equal(world.fake.lastState(ids.feature('online')), 1);
  assert.equal(world.fake.lastState(ids.feature('version')), '1.112.1');
  // Rounded to a millionth of a dollar.
  assert.equal(world.fake.lastState(ids.feature('spend_today')), 0.000042);
  assert.equal(world.fake.lastState(ids.feature('spend_month')), 0.000042);
  assert.equal(world.fake.lastState(ids.feature('spend_30_days')), 0.000042);
  assert.equal(world.fake.lastState(ids.feature('models')), 2);
  assert.equal(world.fake.lastState(ids.feature('healthy')), 1);
  assert.equal(world.fake.lastState(ids.feature('unhealthy')), 1);
  const key = deviceIds(world.gladys, DEVICE_TYPES.KEY, keyToken(world, 'gladys-home'));
  assert.equal(world.fake.lastState(key.feature('spend')), 0.000029);
  assert.equal(world.fake.lastState(key.feature('max_budget')), 0.001);
  assert.equal(world.fake.lastState(key.feature('remaining')), 0.000971);
  assert.equal(world.fake.lastState(key.feature('used')), 2.9);
  // The key's hash, shortened: never the key itself.
  assert.ok(key.device.endsWith(keyToken(world, 'gladys-home').slice(0, 16)));
});

test('the month and the day are the UTC days of the spend logs', async (t) => {
  const world = await createWorld({
    setup: (lite) => {
      lite.state.days = [
        { date: '2026-11-29', spend: 1.5 },
        { date: '2026-12-01', spend: 2 },
        { date: '2026-12-03', spend: 0.25 },
      ];
    },
  });
  t.after(() => world.app.stop());
  assert.equal(world.hub.gateway.spendToday, 0.25);
  assert.equal(world.hub.gateway.spendMonth, 2.25);
  world.clock.now = Date.parse('2026-12-04T00:30:00Z');
  await world.hub.pollAll();
  assert.equal(world.hub.gateway.spendToday, 0);
});

test('the keys and teams typed are followed, the unknown ones reported', async (t) => {
  const world = await createWorld({
    config: { ...BASE_CONFIG, follow: 'no-budget, FAMILY, nobody, sk-...fwfQ' },
  });
  t.after(() => world.app.stop());
  assert.deepEqual(
    world.fake.discoveredDevices.map((device) => device.name),
    ['LiteLLM', 'Clé LiteLLM no-budget', 'Équipe LiteLLM Family', 'Clé LiteLLM sk-...fwfQ'],
  );
  // A key without budget only has its spend.
  assert.deepEqual(
    world.fake.discoveredDevices[1].features.map((feature) => feature.external_id.split(':').pop()),
    ['spend'],
  );
  assert.deepEqual(world.hub.notFound, ['nobody']);
  const ack = await world.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.fr, /Introuvables parmi les clés et équipes : nobody/);
  assert.match(ack.data.message.en, /Connected to LiteLLM 1\.112\.1: 2 model\(s\)/);
});

test('"budget threshold reached" fires once per crossing, never at the first read', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const team = world.lite.team('Family');
  // 1.44 % at the first read: nothing.
  assert.equal(world.fake.sceneEvents.length, 0);
  team.spend = 0.0017; // 85 %: crosses 50 and 80
  await world.hub.pollAll();
  assert.deepEqual(
    world.fake.sceneEvents.map((event) => [event.key, event.data.threshold]),
    [
      [TRIGGERS.BUDGET_THRESHOLD, '50'],
      [TRIGGERS.BUDGET_THRESHOLD, '80'],
    ],
  );
  assert.deepEqual(world.fake.sceneEvents[1].data, {
    device: deviceIds(world.gladys, DEVICE_TYPES.TEAM, team.team_id).device,
    threshold: '80',
    name: 'Family',
    spend: 0.0017,
    max_budget: 0.002,
    percent: 85,
  });
  await world.hub.pollAll(); // no change: nothing more
  team.spend = 0.0021; // 105 %
  await world.hub.pollAll();
  assert.deepEqual(
    world.fake.sceneEvents.slice(2).map((event) => event.data.threshold),
    ['90', '100'],
  );
  // The budget resets: crossing again fires again.
  team.spend = 0;
  await world.hub.pollAll();
  team.spend = 0.0011;
  await world.hub.pollAll();
  assert.deepEqual(
    world.fake.sceneEvents.slice(4).map((event) => event.data.threshold),
    ['50'],
  );
});

test('"model unhealthy" fires when a model that answered fails, not at the first check', async (t) => {
  const logs = captureLogs(t);
  const world = await createWorld();
  t.after(() => world.app.stop());
  // broken-model was already down at the first check: no event.
  assert.equal(world.fake.sceneEvents.length, 0);
  world.lite.setHealth('broken-model', true);
  await world.hub.checkHealth();
  assert.equal(world.hub.health.unhealthy, 0);
  world.lite.setHealth('mock-gpt', false);
  world.lite.setHealth('broken-model', false);
  await world.hub.checkHealth();
  assert.deepEqual(
    world.fake.sceneEvents.map((event) => [event.key, event.data.model, event.data.deployment]),
    [
      [TRIGGERS.MODEL_UNHEALTHY, 'mock-gpt', 'openai/gpt-4o-mini'],
      [TRIGGERS.MODEL_UNHEALTHY, 'broken-model', 'openai/gpt-4o'],
    ],
  );
  assert.match(world.fake.sceneEvents[0].data.error, /Connection error/);
  await world.hub.checkHealth(); // still down: no new event
  assert.equal(world.fake.sceneEvents.length, 2);
  assert.ok(logs.some((line) => /Model mock-gpt is unhealthy/.test(line)));
  assert.ok(logs.some((line) => /Model broken-model is healthy again/.test(line)));
});

test('a failing health check keeps the last result and logs once', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const logs = captureLogs(t);
  world.lite.state.healthFails = true;
  await world.hub.checkHealth();
  await world.hub.checkHealth();
  assert.equal(world.hub.health.unhealthy, 1);
  assert.equal(logs.filter((line) => /Health check of the models/.test(line)).length, 1);
});

test('no health check at all when it is off (it costs a request per model)', async (t) => {
  const world = await createWorld({ config: { ...BASE_CONFIG, health_interval: '0' } });
  t.after(() => world.app.stop());
  assert.ok(!world.lite.state.requests.includes('/health'));
  assert.equal(world.hub.health, null);
  const ack = await world.fake.action('test_connection', {});
  assert.match(ack.data.message.en, /Model health check: off/);
});

test('a proxy down: offline published, the status says why, and it comes back', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await createDevices(world);
  const logs = captureLogs(t);
  const ids = gatewayIds(world);
  world.lite.state.down = true;
  await world.hub.pollAll();
  await world.hub.pollAll();
  assert.equal(world.fake.lastState(ids.feature('online')), 0);
  assert.deepEqual(world.fake.connectionStatus, {
    connected: false,
    message: ERROR_TEXT[ERROR_KINDS.UNREACHABLE],
  });
  assert.equal(logs.filter((line) => /unreachable/.test(line)).length, 1);
  world.lite.state.down = false;
  await world.hub.pollAll();
  assert.equal(world.fake.lastState(ids.feature('online')), 1);
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
  assert.ok(logs.some((line) => /LiteLLM answers again/.test(line)));
});

test('a wrong key, a key that is not an admin one: the status says which', async (t) => {
  const wrong = await createWorld({ config: { ...BASE_CONFIG, api_key: 'sk-wrong' } });
  t.after(() => wrong.app.stop());
  assert.deepEqual(wrong.fake.connectionStatus.message, ERROR_TEXT[ERROR_KINDS.AUTH]);
  const user = await createWorld({ config: { ...BASE_CONFIG, api_key: USER_KEY } });
  t.after(() => user.app.stop());
  assert.deepEqual(user.fake.connectionStatus.message, ERROR_TEXT[ERROR_KINDS.NOT_ADMIN]);
  const ack = await user.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.equal(ack.error.fr, ERROR_TEXT[ERROR_KINDS.NOT_ADMIN].fr);
  // Still proposed: the gateway, online.
  assert.deepEqual(
    user.fake.discoveredDevices.map((device) => device.name),
    ['LiteLLM'],
  );
});

test('a configuration without address or key says what is missing', async (t) => {
  const world = await createWorld({ config: { ...BASE_CONFIG, url: '', api_key: '' } });
  t.after(() => world.app.stop());
  assert.deepEqual(world.fake.connectionStatus, {
    connected: false,
    message: CONNECTION_TEXT.noUrl,
  });
  assert.deepEqual(world.fake.discoveredDevices, []);
  await world.fake.configUpdated({ ...BASE_CONFIG, api_key: '' });
  assert.deepEqual(world.fake.connectionStatus.message, CONNECTION_TEXT.noKey);
  await world.fake.configUpdated(BASE_CONFIG);
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
  assert.equal(world.fake.discoveredDevices.length, 3);
});

test('a proxy without database: online, version and models, no spend', async (t) => {
  const world = await createWorld({
    setup: (lite) => {
      lite.state.noDatabase = true;
    },
  });
  t.after(() => world.app.stop());
  await createDevices(world);
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
  assert.equal(world.hub.noDatabase, true);
  assert.deepEqual(
    world.fake.discoveredDevices.map((device) => device.name),
    ['LiteLLM'],
  );
  const ids = gatewayIds(world);
  assert.equal(world.fake.lastState(ids.feature('models')), 2);
  assert.equal(world.fake.lastState(ids.feature('spend_month')), undefined);
  const ack = await world.fake.action('test_connection', {});
  assert.match(ack.data.message.en, /no database/);
});

test('the container reads on its own timer, without onPoll, at the interval chosen', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const world = await createWorld({
    timers: true,
    config: { ...BASE_CONFIG, poll_interval: '60' },
  });
  t.after(() => world.app.stop());
  await createDevices(world);
  const reads = () => world.lite.state.requests.filter((path) => path === '/global/spend').length;
  const before = reads();
  world.lite.team('Family').spend = 0.001;
  t.mock.timers.tick(60_000);
  await world.hub.queue;
  await new Promise((resolve) => setImmediate(resolve));
  await world.hub.queue;
  assert.equal(reads(), before + 1);
  const team = deviceIds(world.gladys, DEVICE_TYPES.TEAM, world.lite.team('Family').team_id);
  assert.equal(world.fake.lastState(team.feature('used')), 50);
  // The health check has its own, slower timer.
  const checks = () => world.lite.state.requests.filter((path) => path === '/health').length;
  const health = checks();
  t.mock.timers.tick(3_540_000);
  await new Promise((resolve) => setImmediate(resolve));
  await world.hub.queue;
  assert.equal(checks(), health + 1);
});

test('a normal reading cycle writes nothing at the info level', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await createDevices(world);
  const logs = captureLogs(t);
  world.lite.team('Family').spend = 0.0001;
  await world.hub.pollAll();
  await world.hub.checkHealth();
  assert.deepEqual(logs, []);
});

test('only changed states are published, and a device added gets its states at once', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const [gateway] = world.fake.discoveredDevices;
  await world.fake.deviceCreated(gateway);
  const count = world.fake.states.length;
  assert.equal(count, 8);
  await world.hub.pollAll();
  assert.equal(world.fake.states.length, count);
  // onPoll, should Gladys poll: a recent reading is published, not re-read.
  const reads = world.lite.state.requests.length;
  assert.equal((await world.fake.poll(gateway)).success, true);
  assert.equal(world.lite.state.requests.length, reads);
});

test('the share used of a budget', () => {
  assert.equal(usedPercent(5, 10), 50);
  assert.equal(usedPercent(1, 3), 33.3);
  assert.equal(usedPercent(1, null), null);
  assert.equal(usedPercent(0, 0), 0);
  assert.equal(usedPercent(500, 1), 1000);
});

test('the budget event comes after the new states, so a scene reads the new value', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await createDevices(world);
  const team = deviceIds(world.gladys, DEVICE_TYPES.TEAM, world.lite.team('Family').team_id);
  let seen = null;
  const publish = world.gladys.publishSceneEvent.bind(world.gladys);
  t.mock.method(world.gladys, 'publishSceneEvent', async (key, data) => {
    seen = world.fake.lastState(team.feature('used'));
    return publish(key, data);
  });
  world.lite.team('Family').spend = 0.0011;
  await world.hub.pollAll();
  assert.equal(seen, 55);
});

test('a reconfiguration of the same proxy does not pay for a new health check', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const checks = () => world.lite.state.requests.filter((path) => path === '/health').length;
  assert.equal(checks(), 1);
  await world.fake.configUpdated({ ...BASE_CONFIG, language: 'en' });
  assert.equal(checks(), 1);
  assert.equal(world.hub.health.unhealthy, 1);
  await world.fake.configUpdated({ ...BASE_CONFIG, url: 'http://192.0.2.10:4000/ui' });
  assert.equal(checks(), 1, 'same address once normalized');
  // Turned off: the last result is forgotten, not shown for ever.
  await world.fake.configUpdated({ ...BASE_CONFIG, health_interval: '0' });
  assert.equal(world.hub.health, null);
});

test('a read or a health check started before a reconfiguration is dropped', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const fetch = world.lite.fetch;
  world.hub.fetch = undefined;
  world.hub.client.fetch = async (input, init) => {
    if (new URL(input).pathname === '/health') await gate;
    return fetch(input, init);
  };
  world.lite.setHealth('mock-gpt', false);
  const check = world.hub.checkHealth();
  // Reconfigured to a proxy that is down, while the check is still waiting.
  world.lite.state.down = true;
  const reconfigured = world.fake.configUpdated({ ...BASE_CONFIG, url: 'http://192.0.2.11:4000' });
  release();
  await check;
  await reconfigured;
  assert.equal(world.fake.sceneEvents.length, 0, 'no event of the old proxy');
  assert.equal(world.hub.gateway.online, false);
  assert.equal(world.hub.health, null);
});

test('the widget is asked to refresh only when what it shows changes', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const refreshes = () => world.fake.widgetRefreshes.length;
  const before = refreshes();
  world.clock.now += 60_000;
  await world.hub.pollAll();
  await world.hub.pollAll();
  assert.equal(refreshes(), before);
  world.lite.team('Family').spend = 0.001;
  await world.hub.pollAll();
  assert.equal(refreshes(), before + 1);
});
