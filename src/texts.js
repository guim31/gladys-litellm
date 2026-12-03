// -----------------------------------------------------------------------------
// Every text the container sends to Gladys, in the four languages of its
// interface. German says "du", Spanish "usted" (test/i18n.test.js).
//
// A failure of an action is thrown as an ActionFailure: Gladys shows in red
// what a handler throws and in green what it returns, so only a real success
// is returned. Its message is the multi-language object itself.
// -----------------------------------------------------------------------------

import { ERROR_KINDS } from './litellm.js';

export class ActionFailure extends Error {
  /** @param {{ en: string, fr: string, de: string, es: string }} text */
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const LANGS = ['en', 'fr', 'de', 'es'];

/** The text of one language (English when missing). */
export const pick = (text, language) => text?.[language] ?? text?.en ?? '';

/** Applies `fn(language)` to every language: a multi-language object. */
export const inEveryLanguage = (fn) => Object.fromEntries(LANGS.map((lang) => [lang, fn(lang)]));

/** Joins multi-language texts (or plain strings) with a space. */
export const join = (...parts) =>
  inEveryLanguage((lang) =>
    parts
      .filter(Boolean)
      .map((part) => (typeof part === 'string' ? part : pick(part, lang)))
      .join(' '),
  );

/** An amount in US dollars (LiteLLM counts in dollars), small ones kept readable. */
export function formatDollars(value, language) {
  const small = Math.abs(value) < 1 && value !== 0;
  return new Intl.NumberFormat(language, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: small ? 6 : 2,
  }).format(value);
}

export const INIT_FAILED = {
  en: 'The integration could not start: see its logs.',
  fr: "L'intégration n'a pas pu démarrer : voyez ses journaux.",
  de: 'Die Integration konnte nicht starten: Sieh dir ihre Protokolle an.',
  es: 'La integración no ha podido iniciarse: consulte sus registros.',
};

// Why there is no connection, before any request.
export const CONNECTION_TEXT = {
  noUrl: {
    en: 'Enter the address of your LiteLLM Proxy in the configuration.',
    fr: "Saisissez l'adresse de votre LiteLLM Proxy dans la configuration.",
    de: 'Gib die Adresse deines LiteLLM Proxy in der Konfiguration ein.',
    es: 'Introduzca la dirección de su LiteLLM Proxy en la configuración.',
  },
  badUrl: {
    en: 'The LiteLLM address is not valid: e.g. http://192.168.1.20:4000, without user or password.',
    fr: "L'adresse de LiteLLM n'est pas valide : ex. http://192.168.1.20:4000, sans utilisateur ni mot de passe.",
    de: 'Die LiteLLM-Adresse ist ungültig: z. B. http://192.168.1.20:4000, ohne Benutzer oder Passwort.',
    es: 'La dirección de LiteLLM no es válida: p. ej. http://192.168.1.20:4000, sin usuario ni contraseña.',
  },
  noKey: {
    en: 'Enter an admin key of LiteLLM in the configuration (master key or admin viewer key).',
    fr: "Saisissez une clé d'administration LiteLLM dans la configuration (clé maître ou clé admin en lecture).",
    de: 'Gib in der Konfiguration einen Admin-Schlüssel von LiteLLM ein (Master-Key oder Admin-Viewer-Key).',
    es: 'Introduzca una clave de administración de LiteLLM en la configuración (clave maestra o de admin lector).',
  },
};

// One per error kind of the client (src/litellm.js).
export const ERROR_TEXT = {
  [ERROR_KINDS.AUTH]: {
    en: 'LiteLLM refuses the key (wrong, expired or blocked).',
    fr: 'LiteLLM refuse la clé (fausse, expirée ou bloquée).',
    de: 'LiteLLM lehnt den Schlüssel ab (falsch, abgelaufen oder gesperrt).',
    es: 'LiteLLM rechaza la clave (errónea, caducada o bloqueada).',
  },
  [ERROR_KINDS.NOT_ADMIN]: {
    en: 'This key is not an admin one: use the master key or a proxy_admin_viewer key.',
    fr: "Cette clé n'est pas d'administration : utilisez la clé maître ou une clé proxy_admin_viewer.",
    de: 'Dieser Schlüssel ist kein Admin-Schlüssel: Nutze den Master-Key oder einen proxy_admin_viewer-Key.',
    es: 'Esta clave no es de administración: use la clave maestra o una clave proxy_admin_viewer.',
  },
  [ERROR_KINDS.NO_DATABASE]: {
    en: 'LiteLLM has no database: no spend, keys or teams to read.',
    fr: "LiteLLM n'a pas de base de données : ni dépenses, ni clés, ni équipes à lire.",
    de: 'LiteLLM hat keine Datenbank: keine Ausgaben, Schlüssel oder Teams zu lesen.',
    es: 'LiteLLM no tiene base de datos: no hay gastos, claves ni equipos que leer.',
  },
  [ERROR_KINDS.RATE_LIMITED]: {
    en: 'LiteLLM asks to slow down (too many requests).',
    fr: 'LiteLLM demande de ralentir (trop de requêtes).',
    de: 'LiteLLM bittet, langsamer zu werden (zu viele Anfragen).',
    es: 'LiteLLM pide reducir el ritmo (demasiadas solicitudes).',
  },
  [ERROR_KINDS.UNREACHABLE]: {
    en: 'LiteLLM cannot be reached: check the address and that it is running.',
    fr: "LiteLLM est injoignable : vérifiez l'adresse et qu'il tourne.",
    de: 'LiteLLM ist nicht erreichbar: Prüfe die Adresse und ob es läuft.',
    es: 'No se puede contactar con LiteLLM: compruebe la dirección y que esté en marcha.',
  },
  [ERROR_KINDS.TIMEOUT]: {
    en: 'LiteLLM did not answer in time.',
    fr: "LiteLLM n'a pas répondu à temps.",
    de: 'LiteLLM hat nicht rechtzeitig geantwortet.',
    es: 'LiteLLM no ha respondido a tiempo.',
  },
  [ERROR_KINDS.NOT_LITELLM]: {
    en: 'This address does not answer like LiteLLM Proxy: check it (port, path).',
    fr: 'Cette adresse ne répond pas comme LiteLLM Proxy : vérifiez-la (port, chemin).',
    de: 'Diese Adresse antwortet nicht wie LiteLLM Proxy: Prüfe sie (Port, Pfad).',
    es: 'Esta dirección no responde como LiteLLM Proxy: compruébela (puerto, ruta).',
  },
  [ERROR_KINDS.SERVER_ERROR]: {
    en: 'LiteLLM answered with a server error (5xx): see its logs.',
    fr: 'LiteLLM a répondu par une erreur serveur (5xx) : voyez ses journaux.',
    de: 'LiteLLM hat mit einem Serverfehler (5xx) geantwortet: Sieh dir seine Protokolle an.',
    es: 'LiteLLM ha respondido con un error de servidor (5xx): consulte sus registros.',
  },
  [ERROR_KINDS.OTHER]: {
    en: 'LiteLLM answered with an error: see the logs of the integration.',
    fr: "LiteLLM a répondu par une erreur : voyez les journaux de l'intégration.",
    de: 'LiteLLM hat mit einem Fehler geantwortet: Sieh dir die Protokolle der Integration an.',
    es: 'LiteLLM ha respondido con un error: consulte los registros de la integración.',
  },
};

// Configuration actions and scene actions.
export const ACTION_TEXT = {
  unknownDevice: {
    en: 'Choose a LiteLLM key or team device: this one is not followed any more.',
    fr: "Choisissez un appareil clé ou équipe LiteLLM : celui-ci n'est plus suivi.",
    de: 'Wähle ein LiteLLM-Schlüssel- oder Team-Gerät: Dieses wird nicht mehr verfolgt.',
    es: 'Elija un dispositivo de clave o equipo de LiteLLM: este ya no se sigue.',
  },
};

// Names of the devices and features (frozen at creation in Gladys).
export const FEATURE_TEXT = {
  en: {
    gateway: 'LiteLLM',
    key: (name) => `LiteLLM key ${name}`,
    team: (name) => `LiteLLM team ${name}`,
    online: 'Online',
    version: 'Version',
    spend_today: 'Spend today',
    spend_month: 'Spend this month',
    spend_30_days: 'Spend, last 30 days',
    models: 'Models',
    healthy: 'Healthy models',
    unhealthy: 'Unhealthy models',
    spend: 'Spend',
    max_budget: 'Max budget',
    remaining: 'Budget left',
    used: 'Budget used',
  },
  fr: {
    gateway: 'LiteLLM',
    key: (name) => `Clé LiteLLM ${name}`,
    team: (name) => `Équipe LiteLLM ${name}`,
    online: 'En ligne',
    version: 'Version',
    spend_today: "Dépense aujourd'hui",
    spend_month: 'Dépense du mois',
    spend_30_days: 'Dépense sur 30 jours',
    models: 'Modèles',
    healthy: 'Modèles sains',
    unhealthy: 'Modèles en panne',
    spend: 'Dépense',
    max_budget: 'Budget max',
    remaining: 'Budget restant',
    used: 'Budget consommé',
  },
  de: {
    gateway: 'LiteLLM',
    key: (name) => `LiteLLM-Schlüssel ${name}`,
    team: (name) => `LiteLLM-Team ${name}`,
    online: 'Online',
    version: 'Version',
    spend_today: 'Ausgaben heute',
    spend_month: 'Ausgaben diesen Monat',
    spend_30_days: 'Ausgaben, letzte 30 Tage',
    models: 'Modelle',
    healthy: 'Gesunde Modelle',
    unhealthy: 'Gestörte Modelle',
    spend: 'Ausgaben',
    max_budget: 'Maximales Budget',
    remaining: 'Restbudget',
    used: 'Budget verbraucht',
  },
  es: {
    gateway: 'LiteLLM',
    key: (name) => `Clave de LiteLLM ${name}`,
    team: (name) => `Equipo de LiteLLM ${name}`,
    online: 'En línea',
    version: 'Versión',
    spend_today: 'Gasto de hoy',
    spend_month: 'Gasto del mes',
    spend_30_days: 'Gasto, últimos 30 días',
    models: 'Modelos',
    healthy: 'Modelos operativos',
    unhealthy: 'Modelos con fallos',
    spend: 'Gasto',
    max_budget: 'Presupuesto máximo',
    remaining: 'Presupuesto restante',
    used: 'Presupuesto consumido',
  },
};

// Lines of the "Test the connection" report.
export const REPORT_TEXT = {
  en: {
    connected: (version, models) =>
      `Connected to LiteLLM${version ? ` ${version}` : ''}: ${models} model(s).`,
    spend: (month, days30) => `Spend: ${month} this month, ${days30} over 30 days.`,
    keys: (keys, teams) => `${keys} key(s), ${teams} team(s).`,
    followed: (count) => `${count} key(s) or team(s) followed.`,
    notFound: 'Not found among the keys and teams:',
    health: (healthy, unhealthy) =>
      `Last health check: ${healthy} healthy, ${unhealthy} unhealthy.`,
    noHealth: 'Model health check: off.',
  },
  fr: {
    connected: (version, models) =>
      `Connecté à LiteLLM${version ? ` ${version}` : ''} : ${models} modèle(s).`,
    spend: (month, days30) => `Dépense : ${month} ce mois-ci, ${days30} sur 30 jours.`,
    keys: (keys, teams) => `${keys} clé(s), ${teams} équipe(s).`,
    followed: (count) => `${count} clé(s) ou équipe(s) suivie(s).`,
    notFound: 'Introuvables parmi les clés et équipes :',
    health: (healthy, unhealthy) =>
      `Dernier contrôle des modèles : ${healthy} sain(s), ${unhealthy} en panne.`,
    noHealth: 'Contrôle des modèles : désactivé.',
  },
  de: {
    connected: (version, models) =>
      `Mit LiteLLM${version ? ` ${version}` : ''} verbunden: ${models} Modell(e).`,
    spend: (month, days30) => `Ausgaben: ${month} diesen Monat, ${days30} in 30 Tagen.`,
    keys: (keys, teams) => `${keys} Schlüssel, ${teams} Team(s).`,
    followed: (count) => `${count} Schlüssel oder Team(s) verfolgt.`,
    notFound: 'Nicht unter den Schlüsseln und Teams gefunden:',
    health: (healthy, unhealthy) =>
      `Letzte Modellprüfung: ${healthy} gesund, ${unhealthy} gestört.`,
    noHealth: 'Modellprüfung: aus.',
  },
  es: {
    connected: (version, models) =>
      `Conectado a LiteLLM${version ? ` ${version}` : ''}: ${models} modelo(s).`,
    spend: (month, days30) => `Gasto: ${month} este mes, ${days30} en 30 días.`,
    keys: (keys, teams) => `${keys} clave(s), ${teams} equipo(s).`,
    followed: (count) => `${count} clave(s) o equipo(s) seguido(s).`,
    notFound: 'No encontrados entre las claves y equipos:',
    health: (healthy, unhealthy) =>
      `Último control de modelos: ${healthy} operativo(s), ${unhealthy} con fallos.`,
    noHealth: 'Control de modelos: desactivado.',
  },
};

/** A report line in every language: `REPORT_TEXT[lang][key](...args)`. */
export const report = (key, ...args) =>
  inEveryLanguage((lang) => {
    const entry = REPORT_TEXT[lang][key];
    return typeof entry === 'function' ? entry(...args) : entry;
  });

/** The text of a LiteLlmError kind. */
export const errorText = (kind) => ERROR_TEXT[kind] ?? ERROR_TEXT[ERROR_KINDS.OTHER];
