# LiteLLM for Gladys Assistant

Supervise a self-hosted [LiteLLM Proxy](https://github.com/BerriAI/litellm), the
gateway that gives one OpenAI-compatible address to many LLM providers, from
[Gladys Assistant](https://gladysassistant.com): online state, spend, budgets of
keys and teams, and models that stop answering.

Supervision only: Gladys keeps its own AI providers, and nothing here sends
conversations through LiteLLM.

## Features

- A **gateway device**: online, version, spend today, this month and over the
  last 30 days, models configured, healthy and unhealthy models.
- **One device per key or team followed** (the ones you name, or every one with
  a budget): spend, max budget, budget left, budget used (%).
- **Scene triggers**: "LiteLLM model unhealthy" and "LiteLLM budget threshold
  reached" (50, 80, 90, 100 %).
- **Scene action** "Read LiteLLM spend", with outputs for messages and
  conditions.
- **Dashboard widget** "LiteLLM": gateway, spend, models down, budgets, a
  Refresh button; every block can be hidden.
- Read-only, local network only (`transports: local`), texts in English,
  French, German and Spanish.

## Requirements

- Gladys Assistant 5.1 or later.
- LiteLLM Proxy reachable from Gladys, with its database (`DATABASE_URL`) for
  spend, keys and teams.
- An admin key: the key of a `proxy_admin_viewer` user (read-only, best), or
  the master key.

## Installation

In Gladys: **Integrations → Install from GitHub**, then the address of this
repository, `https://github.com/guim31/gladys-litellm`. Enter the address of the
proxy and the admin key, then add the devices from the Discover tab. The full
guide is in [docs/en.md](docs/en.md) ([fr](docs/fr.md), [de](docs/de.md),
[es](docs/es.md)).

## Checked on a real server

Tested against LiteLLM Proxy 1.112.1 (pip `litellm[proxy]`, PostgreSQL 16) with a
mock model (`mock_response`) and a model on a closed port: version, models,
spend per day and over 30 days, keys and teams with budgets, budget thresholds
crossed by real requests, a model going from healthy to unhealthy (the scene
event fired), a wrong key, a plain key without admin rights, a proxy without
database, a paused proxy (timeout) and a closed port. The answers captured there
are the fixtures of the tests (`test/fixtures/real/`). The Docker image was run
with the constraints of the Gladys sandbox.

## Limitations

- A model health check sends a short request to every model (a small cost on
  paid providers), unless the proxy runs `background_health_checks`. It runs
  every hour by default, and can be turned off.
- LiteLLM's global spend covers the last 30 days: there is no all-time total of
  the gateway. Days are the UTC days of LiteLLM's spend logs.
- At most 20 keys and teams are followed.
- Not tested yet inside a real Gladys instance: feedback welcome in the
  [issues](https://github.com/guim31/gladys-litellm/issues).

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

The tests run against an in-memory LiteLLM (`test/helpers/fakeLiteLlm.js`)
serving the real answers of LiteLLM 1.112.1, and the SDK's fake Gladys: they
never touch the network. See `CLAUDE.md` for the rules of the project.

## Credits

- [LiteLLM](https://github.com/BerriAI/litellm) by BerriAI (MIT license for the
  open source proxy; admin API documented at https://docs.litellm.ai). The logo
  on the cover is LiteLLM's, from its official repository.
- Built on the official
  [integration template](https://github.com/GladysAssistant/integration-template-js)
  and [SDK](https://github.com/GladysAssistant/integration-sdk-js) of Gladys
  Assistant. Structure adapted from
  [guim31/gladys-nocodb](https://github.com/guim31/gladys-nocodb).

## Disclaimer

This integration is not affiliated with, endorsed by or sponsored by BerriAI or
the LiteLLM project. LiteLLM is a trademark of its owners.

## License

Apache-2.0, see [LICENSE](LICENSE).
