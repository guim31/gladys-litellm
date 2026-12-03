// -----------------------------------------------------------------------------
// The scene action "Read LiteLLM spend" and the dashboard widget, against the
// in-memory LiteLLM: a success, then a failure shown in red (thrown, with its
// message in every language).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { DEVICE_TYPES, deviceIds } from '../src/devices.js';
import { ERROR_KINDS } from '../src/litellm.js';
import { ACTION_TEXT, ERROR_TEXT } from '../src/texts.js';
import { TEXT } from '../src/widgets.js';
import { BASE_CONFIG, createDevices, createWorld } from './helpers/world.js';

const teamDevice = (world) =>
  deviceIds(world.gladys, DEVICE_TYPES.TEAM, world.lite.team('Family').team_id).device;

test('"Read LiteLLM spend" returns the spend, and the budget of a key or team', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  world.lite.state.days = [{ date: '2026-12-03', spend: 1.25 }];
  world.lite.state.spend30 = { spend: 7.5, max_budget: 0 };
  const gateway = await world.fake.sceneAction('get_spend', {});
  assert.equal(gateway.success, true);
  assert.deepEqual(gateway.data.outputs, {
    spend_today: 1.25,
    spend_month: 1.25,
    spend_30_days: 7.5,
  });
  const team = await world.fake.sceneAction('get_spend', { device: teamDevice(world) });
  assert.equal(team.success, true);
  assert.deepEqual(team.data.outputs, {
    spend_today: 1.25,
    spend_month: 1.25,
    spend_30_days: 7.5,
    spend: 0.000029,
    max_budget: 0.002,
    remaining: 0.001971,
    percent: 1.4,
  });
});

test('"Read LiteLLM spend" fails in red: unknown device, proxy down', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const unknown = await world.fake.sceneAction('get_spend', { device: 'ext:other:device' });
  assert.equal(unknown.success, false);
  assert.equal(unknown.error.fr, ACTION_TEXT.unknownDevice.fr);
  world.lite.state.down = true;
  const down = await world.fake.sceneAction('get_spend', {});
  assert.equal(down.success, false);
  assert.equal(down.error.fr, ERROR_TEXT[ERROR_KINDS.UNREACHABLE].fr);
});

test('"Test the connection" succeeds in green, fails in red', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const ok = await world.fake.action('test_connection', {});
  assert.equal(ok.success, true);
  assert.match(ok.data.message.fr, /Connecté à LiteLLM 1\.112\.1/);
  world.lite.state.down = true;
  const failed = await world.fake.action('test_connection', {});
  assert.equal(failed.success, false);
  assert.equal(failed.error.fr, ERROR_TEXT[ERROR_KINDS.UNREACHABLE].fr);
});

test('the widget fits the budget of the core, in every language', async (t) => {
  const world = await createWorld({
    config: { ...BASE_CONFIG, follow: 'Family, gladys-home, no-budget' },
  });
  t.after(() => world.app.stop());
  await createDevices(world);
  for (const language of ['en', 'fr', 'de', 'es']) {
    const ack = await world.fake.widgetGet('gateway', { settings: {}, language });
    assert.equal(ack.success, true);
    const content = ack.data.content;
    assert.deepEqual(validateWidgetContent(content), [], language);
    const status = content.components.find((component) => component.type === 'status');
    assert.equal(status.items.length, 5, 'gateway, models, three budgets');
  }
  const fr = (await world.fake.widgetGet('gateway', { settings: {}, language: 'fr' })).data.content;
  assert.deepEqual(
    fr.components.map((component) => component.type),
    ['value', 'value', 'value', 'status', 'button'],
  );
  const status = fr.components.find((component) => component.type === 'status');
  assert.deepEqual(status.items[1], {
    label: 'Modèles',
    value: 'broken-model en panne',
    icon: 'alert-triangle',
    color: 'danger',
  });
});

test('the widget shows the name given in Gladys, the chosen devices, and hides its blocks', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await createDevices(world);
  const team = world.fake.devices.find((device) => device.external_id === teamDevice(world));
  await world.fake.deviceUpdated({ ...team, name: 'Budget famille' });
  const settings = {
    budgets: [teamDevice(world)],
    show_spend: false,
    show_models: false,
    show_refresh: false,
  };
  const content = (await world.fake.widgetGet('gateway', { settings, language: 'fr' })).data
    .content;
  assert.deepEqual(
    content.components.map((component) => component.type),
    ['status'],
  );
  assert.deepEqual(
    content.components[0].items.map((item) => item.label),
    ['Passerelle', 'Modèles', 'Budget famille'],
  );
  const hidden = (
    await world.fake.widgetGet('gateway', {
      settings: { ...settings, show_budgets: false },
      language: 'en',
    })
  ).data.content;
  assert.equal(hidden.components[0].items.length, 2);
});

test('the widget says what is wrong, and its Refresh button fails in red when the proxy is down', async (t) => {
  const empty = await createWorld({ config: { ...BASE_CONFIG, url: '' } });
  t.after(() => empty.app.stop());
  const notConfigured = (await empty.fake.widgetGet('gateway', { settings: {}, language: 'de' }))
    .data.content;
  assert.equal(notConfigured.components[0].text, TEXT.notConfigured.de);

  const world = await createWorld();
  t.after(() => world.app.stop());
  const ok = await world.fake.widgetAction('gateway', 'refresh', {}, { settings: {} });
  assert.equal(ok.success, true);
  world.lite.state.down = true;
  const failed = await world.fake.widgetAction('gateway', 'refresh', {}, { settings: {} });
  assert.equal(failed.success, false);
  assert.equal(failed.error.fr, ERROR_TEXT[ERROR_KINDS.UNREACHABLE].fr);
  const content = (await world.fake.widgetGet('gateway', { settings: {}, language: 'en' })).data
    .content;
  assert.equal(content.components[0].text, ERROR_TEXT[ERROR_KINDS.UNREACHABLE].en);
  assert.deepEqual(content.components[1].items[0], {
    label: 'Gateway',
    value: 'Offline',
    icon: 'x-circle',
    color: 'danger',
  });
  assert.deepEqual(validateWidgetContent(content), []);
});
