// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `gateway`.
//
// The use case: a glance at the LLM gateway of the house without opening its
// admin interface: is it up, what did it cost today and this month, are the
// models answering, how far are the keys and teams from their budget.
//
// Budget (8 components, 2 texts): one text while something is wrong, up to
// three value tiles (today, this month, models down), one status list of ten
// rows at most, and a Refresh button. Every optional block has a setting to
// hide it.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { budgetLabel, deviceIds, usedPercent } from './devices.js';
import { WIDGET_KEY } from './hub.js';
import { formatDollars, pick } from './texts.js';

// Action key of the button: permanent once published.
export const ACTIONS = Object.freeze({ REFRESH: 'refresh' });

export const MAX_ROWS = 10;

export const TEXT = {
  notConfigured: {
    en: 'Enter the address and an admin key of your LiteLLM Proxy in the configuration of the integration.',
    fr: "Saisissez l'adresse et une clé d'administration de votre LiteLLM Proxy dans la configuration de l'intégration.",
    de: 'Gib die Adresse und einen Admin-Schlüssel deines LiteLLM Proxy in der Konfiguration der Integration ein.',
    es: 'Introduzca la dirección y una clave de administración de su LiteLLM Proxy en la configuración de la integración.',
  },
  refreshed: {
    en: 'LiteLLM read again.',
    fr: 'LiteLLM relu.',
    de: 'LiteLLM neu gelesen.',
    es: 'LiteLLM leído de nuevo.',
  },
  today: { en: 'Today', fr: "Aujourd'hui", de: 'Heute', es: 'Hoy' },
  month: { en: 'This month', fr: 'Ce mois-ci', de: 'Diesen Monat', es: 'Este mes' },
  down: {
    en: 'Models down',
    fr: 'Modèles en panne',
    de: 'Gestörte Modelle',
    es: 'Modelos con fallos',
  },
  gateway: { en: 'Gateway', fr: 'Passerelle', de: 'Gateway', es: 'Pasarela' },
  online: { en: 'Online', fr: 'En ligne', de: 'Online', es: 'En línea' },
  offline: { en: 'Offline', fr: 'Hors ligne', de: 'Offline', es: 'Sin conexión' },
  models: { en: 'Models', fr: 'Modèles', de: 'Modelle', es: 'Modelos' },
  allHealthy: { en: 'All healthy', fr: 'Tous sains', de: 'Alle gesund', es: 'Todos operativos' },
  unhealthy: { en: 'unhealthy', fr: 'en panne', de: 'gestört', es: 'con fallos' },
  noBudget: { en: 'no budget', fr: 'sans budget', de: 'ohne Budget', es: 'sin presupuesto' },
  more: { en: 'Others', fr: 'Autres', de: 'Weitere', es: 'Otros' },
  refresh: { en: 'Refresh', fr: 'Actualiser', de: 'Aktualisieren', es: 'Actualizar' },
};

const fit = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const shown = (value) => value !== false && value !== 'false';

/** The name of a device in Gladys (renamed by the user), else its own label. */
function deviceName(hub, item) {
  const externalId = deviceIds(hub.gladys, item.type, item.id).device;
  const device = (hub.gladys.devices ?? []).find((entry) => entry.external_id === externalId);
  return device?.name || budgetLabel(item);
}

/** The keys and teams the widget shows: the chosen devices, or every one followed. */
export function chosenItems(hub, settings) {
  const chosen = [settings?.budgets ?? []].flat().filter((id) => typeof id === 'string' && id);
  const all = [...hub.followed.values()].sort((a, b) =>
    budgetLabel(a).localeCompare(budgetLabel(b)),
  );
  if (chosen.length === 0) return all;
  const ids = new Set(chosen);
  return all.filter((item) => ids.has(deviceIds(hub.gladys, item.type, item.id).device));
}

/** A tile value: the formatted amount (12 characters at most), else a rounded number. */
function dollarTile(value, language) {
  const text = formatDollars(value, language);
  return text.length <= 12 ? { value: text } : { value: Math.round(value), unit: '$' };
}

function budgetRow(hub, item, language) {
  const percent = usedPercent(item.spend, item.maxBudget);
  const spend = formatDollars(item.spend, language);
  if (percent === null) {
    return {
      label: fit(deviceName(hub, item), 40),
      value: fit(`${spend} (${pick(TEXT.noBudget, language)})`, 40),
      icon: 'credit-card',
      color: WIDGET_COLORS.INFO,
    };
  }
  let color = WIDGET_COLORS.SUCCESS;
  if (percent >= 100) color = WIDGET_COLORS.DANGER;
  else if (percent >= 80) color = WIDGET_COLORS.WARNING;
  const share = new Intl.NumberFormat(language, { maximumFractionDigits: 0 }).format(percent);
  return {
    label: fit(deviceName(hub, item), 40),
    value: fit(`${spend} / ${formatDollars(item.maxBudget, language)} · ${share} %`, 40),
    icon: percent >= 100 ? 'alert-octagon' : 'credit-card',
    color,
  };
}

function gatewayRows(hub, language) {
  const gateway = hub.gateway;
  const rows = [];
  if (gateway.online !== null) {
    rows.push({
      label: pick(TEXT.gateway, language),
      value: gateway.online
        ? fit(`${pick(TEXT.online, language)}${gateway.version ? ` · ${gateway.version}` : ''}`, 40)
        : pick(TEXT.offline, language),
      icon: gateway.online ? 'check-circle' : 'x-circle',
      color: gateway.online ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.DANGER,
    });
  }
  if (gateway.online && hub.health) {
    const down = hub.health.unhealthyNames;
    rows.push({
      label: pick(TEXT.models, language),
      value:
        down.length === 0
          ? pick(TEXT.allHealthy, language)
          : fit(`${down.join(', ')} ${pick(TEXT.unhealthy, language)}`, 40),
      icon: down.length === 0 ? 'cpu' : 'alert-triangle',
      color: down.length === 0 ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.DANGER,
    });
  }
  return rows;
}

async function get(hub, { settings, language = 'en' }) {
  const components = [];
  const problem = hub.errorText(language);
  if (!hub.client) {
    components.push({ type: 'text', variant: 'body', text: pick(TEXT.notConfigured, language) });
    return { ttl_seconds: 300, components };
  }
  if (problem) {
    components.push({ type: 'text', variant: 'body', text: fit(problem, 300) });
  }
  const gateway = hub.gateway;
  if (shown(settings?.show_spend) && gateway.online && gateway.spendToday !== null) {
    components.push(
      {
        type: 'value',
        label: pick(TEXT.today, language),
        ...dollarTile(gateway.spendToday, language),
        icon: 'dollar-sign',
      },
      {
        type: 'value',
        label: pick(TEXT.month, language),
        ...dollarTile(gateway.spendMonth, language),
        icon: 'calendar',
      },
    );
  }
  if (shown(settings?.show_models) && gateway.online && hub.health) {
    components.push({
      type: 'value',
      label: pick(TEXT.down, language),
      value: hub.health.unhealthy,
      icon: 'cpu',
      color: hub.health.unhealthy > 0 ? WIDGET_COLORS.DANGER : WIDGET_COLORS.SUCCESS,
    });
  }
  const rows = gatewayRows(hub, language);
  if (shown(settings?.show_budgets) && !hub.serverError) {
    rows.push(...chosenItems(hub, settings).map((item) => budgetRow(hub, item, language)));
  }
  if (rows.length > MAX_ROWS) {
    rows.splice(MAX_ROWS - 1, rows.length, {
      label: pick(TEXT.more, language),
      value: `+${rows.length - MAX_ROWS + 1}`,
      icon: 'more-horizontal',
      color: WIDGET_COLORS.NEUTRAL,
    });
  }
  if (rows.length > 0) components.push({ type: 'status', items: rows });
  if (shown(settings?.show_refresh)) {
    components.push({
      type: 'button',
      label: pick(TEXT.refresh, language),
      icon: 'refresh-cw',
      style: 'secondary',
      action: { key: ACTIONS.REFRESH },
    });
  }
  const intervalSeconds = Math.round((hub.config?.pollIntervalMs ?? 300_000) / 1000);
  return { ttl_seconds: Math.min(900, Math.max(60, intervalSeconds)), components };
}

async function action(hub, { actionKey }) {
  if (actionKey !== ACTIONS.REFRESH) {
    throw new Error(`Unknown action ${actionKey}`);
  }
  await hub.readNow();
  return { message: TEXT.refreshed };
}

export const WIDGETS = {
  [WIDGET_KEY]: { get, action },
};
