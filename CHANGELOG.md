# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-03

### Added

- LiteLLM Proxy supervision in Gladys (address and admin key): a gateway device
  with the online state, the version, the spend today, this month and over 30
  days, and the number of models, healthy and unhealthy.
- One device per key or team followed (named in the configuration, or every
  one with a budget): spend, max budget, budget left and budget used.
- Model health check at a chosen interval (or never).
- Scene triggers "LiteLLM model unhealthy" and "LiteLLM budget threshold
  reached" (50, 80, 90, 100 %).
- Scene action "Read LiteLLM spend".
- Dashboard widget "LiteLLM", every block of which can be hidden.
- "Test the connection" in the configuration.
- Texts and documentation in English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-litellm/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-litellm/releases/tag/v1.0.0
