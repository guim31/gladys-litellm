# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes.

The integration stores nothing under `/data`. The LiteLLM address and admin key
live in the Gladys configuration, are sent to the LiteLLM Proxy only (header
`Authorization: Bearer`, redirections followed only on the same host and never
from https down to http) and are never logged. A read-only key
(`proxy_admin_viewer`) is recommended over the master key. The integration only
reads (`GET`); it never creates, changes or deletes anything in LiteLLM. Keys
are identified by the start of the hash LiteLLM stores, never by the key itself.
The container only talks to the LiteLLM address configured, and to Gladys.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)),
and LiteLLM itself (see its
[security policy](https://github.com/BerriAI/litellm/security/policy)).
