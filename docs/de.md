# LiteLLM

Überwache deinen selbst gehosteten LiteLLM Proxy, das Gateway, das vielen
LLM-Anbietern eine einzige OpenAI-kompatible Adresse gibt, aus Gladys: Läuft
er, was hat er heute und diesen Monat gekostet, wie weit sind deine Schlüssel
und Teams von ihrem Budget entfernt, und welche Modelle antworten nicht mehr.

Diese Integration **überwacht** das Gateway nur. Gladys behält seine eigenen
KI-Anbieter (OpenAI, Mistral, Ollama…): Nichts hier leitet deine Unterhaltungen
über LiteLLM.

Getestet mit einem echten LiteLLM Proxy 1.112.1 (PostgreSQL-Datenbank, ein
Test-Modell und ein Modell auf einem geschlossenen Port): Ausgaben,
überschrittene Budgets, ein Modell, das ausfällt, ein falscher Schlüssel, ein
Schlüssel ohne Admin-Rechte, ein Proxy ohne Datenbank, ein angehaltener Proxy
und ein geschlossener Port. Rückmeldungen und Fehlerberichte sind willkommen
auf [GitHub](https://github.com/guim31/gladys-litellm/issues).

## Was du bekommst

- **Ein Gateway-Gerät**: online, LiteLLM-Version, Ausgaben heute, diesen Monat
  und in den letzten 30 Tagen, Anzahl der Modelle, gesunde und gestörte Modelle.
- **Ein Gerät pro verfolgtem Schlüssel oder Team**: seine Ausgaben und, falls
  vorhanden, sein maximales Budget, das Restbudget und den verbrauchten Anteil
  (in Prozent).
- Zwei **Szenen-Auslöser**: „LiteLLM-Modell gestört“ und
  „LiteLLM-Budgetschwelle erreicht“.
- Eine **Szenen-Aktion**, „LiteLLM-Ausgaben lesen“, für eine wöchentliche
  Meldung oder eine Bedingung.
- Ein **Dashboard-Widget**, „LiteLLM“, mit dem Gateway, den Ausgaben, den
  gestörten Modellen und den Budgets.

Beträge sind in US-Dollar: LiteLLM zählt alle Ausgaben in Dollar.

## Voraussetzungen

- LiteLLM Proxy, von Gladys über das Netzwerk erreichbar: nicht `localhost`,
  die Integration läuft in ihrem eigenen Container.
- Eine **Datenbank** für den Proxy (`DATABASE_URL`, PostgreSQL): LiteLLM
  speichert dort Ausgaben, Schlüssel und Teams. Ohne sie werden nur der
  Online-Status, die Version und die Modelle angezeigt.
- Ein **Admin-Schlüssel**. Am besten: Lege in der Admin-Oberfläche einen
  Benutzer mit der Rolle `proxy_admin_viewer` (nur lesen) an (Internal users →
  Add user), dann einen Schlüssel für diesen Benutzer. Der Master-Key geht auch,
  kann aber alles ändern.

## Konfiguration

- **Adresse**: die Adresse des Proxys mit Port, z. B.
  `http://192.168.1.20:4000`. Die Adresse der Admin-Oberfläche (`/ui`) oder der
  OpenAI-kompatiblen Basis (`/v1`) wird auch akzeptiert.
- **Admin-Schlüssel**: siehe oben. Er wird nur an den Proxy geschickt und nie
  protokolliert.
- **Zu verfolgende Schlüssel und Teams**: ihre Aliase oder IDs, durch Kommas
  getrennt (höchstens 20). Ein Schlüssel kann über seinen Alias, seinen
  Kurznamen (`sk-...abcd`) oder den Anfang seines Hashs angegeben werden. Leer:
  jeder Schlüssel und jedes Team mit maximalem Budget.
- **Intervall für Ausgaben**: von 1 Minute bis 1 Stunde (Standard 5 Minuten).
  Jedes Mal sechs leichte Anfragen; kein Modell wird aufgerufen.
- **Modellprüfung**: nie, alle 15 Minuten, stündlich (Standard) oder alle 6
  Stunden. Siehe „Kosten und Grenzen“.
- **Sprache der Namen**: die Sprache der Namen neuer Geräte und Funktionen und
  der Szenenmeldungen.

**Verbindung testen** liest den Proxy sofort und nennt seine Version, die
Modelle, die Ausgaben, die gefundenen Schlüssel und Teams, die Einträge der
Liste, die zu nichts passen, und die letzte Modellprüfung.

## Geräte

Öffne den Tab **Entdecken** der Integration und füge die gewünschten Geräte
hinzu.

| Gerät                     | Funktionen                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------- |
| LiteLLM                   | Online, Version, Ausgaben heute, diesen Monat, in 30 Tagen, Modelle, gesunde und gestörte Modelle |
| LiteLLM-Schlüssel / -Team | Ausgaben, und mit Budget: Maximales Budget, Restbudget, Budget verbraucht (%)                     |

Tage und Monate sind die Tage der LiteLLM-Ausgabenprotokolle (UTC). Die
Ausgaben eines Schlüssels oder Teams sind die, die LiteLLM anzeigt: seit der
Erstellung oder seit dem letzten Budget-Reset, wenn eine Budgetdauer gesetzt
ist. Ein Schlüssel oder Team, das später ein Budget bekommt, wird mit den neuen
Funktionen im Tab „Entdecken“ angeboten („Aktualisieren“).

## Szenen

### Auslöser

- **LiteLLM-Modell gestört**: Ein Modell, das antwortete, besteht die
  Modellprüfung nicht mehr. Einmal pro Störung, nie bei der ersten Prüfung nach
  dem Start der Integration. Filter: der Modellname (leer: alle). Variablen:
  Modell, Anbietermodell, Fehler.
- **LiteLLM-Budgetschwelle erreicht**: Die Ausgaben eines verfolgten
  Schlüssels oder Teams erreichen 50, 80, 90 oder 100 % des maximalen Budgets.
  Einmal pro Überschreitung, nie beim ersten Lesen; erneut nach einem
  Budget-Reset. Filter: Schlüssel oder Team, Schwelle. Variablen: Schlüssel oder
  Team, Schwelle, Budget verbraucht, Ausgaben, maximales Budget.

Um auf ein Offline-Gateway zu reagieren, nutze die Funktion „Online“ des
LiteLLM-Geräts in einem Geräte-Auslöser.

### Aktionen

- **LiteLLM-Ausgaben lesen**: liest den Proxy jetzt und gibt die Ausgaben von
  heute, diesem Monat und 30 Tagen zurück, und, wenn ein Schlüssel oder Team
  gewählt ist, seine Ausgaben, sein maximales Budget, das Restbudget und den
  verbrauchten Anteil. Beispiel: jeden Montag „LiteLLM: `spend_month` $ diesen
  Monat“ senden. Ist der Proxy nicht lesbar, schlägt die Aktion mit dem Grund fehl.

## Dashboard

Das Widget **LiteLLM** zeigt die Ausgaben von heute und diesem Monat, die Zahl
der gestörten Modelle, das Gateway (online, Version), die gestörten Modelle mit
Namen und das Budget jedes verfolgten Schlüssels und Teams (oder der gewählten),
grün, ab 80 % orange und ab 100 % rot. Jeder Block lässt sich in den
Widget-Einstellungen ausblenden, ebenso die Schaltfläche **Aktualisieren**.

## Kosten und Grenzen

- **Eine Modellprüfung ruft jedes Modell auf**: LiteLLM schickt jedem eine
  kurze Anfrage, was bei kostenpflichtigen Anbietern etwas kostet. Wähle ein
  langsames Intervall oder „Nie“. Wenn der Proxy
  `background_health_checks: true` nutzt, liest die Integration stattdessen
  dessen letztes Ergebnis, kostenlos.
- Die Ausgaben über 30 Tage und pro Tag stammen aus der 30-Tage-Ansicht von
  LiteLLM: Das Gateway hat keine Gesamtsumme seit Beginn.
- Höchstens 20 Schlüssel und Teams werden verfolgt. Höchstens 10 000 Schlüssel
  werden gelesen.
- Nur lesend: Die Integration ändert nie etwas in LiteLLM.
- Nicht mit BerriAI oder dem LiteLLM-Projekt verbunden.

## Fehlerbehebung

- **„Dieser Schlüssel ist kein Admin-Schlüssel“**: Es ist ein einfacher
  virtueller Schlüssel. Nutze einen Schlüssel eines
  `proxy_admin_viewer`-Benutzers oder den Master-Key.
- **„LiteLLM hat keine Datenbank“**: Setze `DATABASE_URL` am Proxy, um
  Ausgaben, Schlüssel und Teams zu sehen.
- **„Diese Adresse antwortet nicht wie LiteLLM Proxy“**: Prüfe den Port
  (Standard 4000) und den Pfad, wenn der Proxy hinter einem Reverse Proxy
  steht.
- **Ein Schlüssel oder Team fehlt**: „Verbindung testen“ listet die Einträge der
  Liste, die zu nichts passen; prüfe den Alias.
- Mehr Details in den Protokollen der Integration (`LOG_LEVEL=debug`).
