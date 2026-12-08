# MCP Hub

> A public, evidence-based registry of MCP services and integrations that are already connected and in use.

MCP Hub is the inventory and documentation center for the owner's active MCP Sites, third-party MCP services, and connected tool integrations. It is **not** a mirror of their source repositories and does not store credentials or private user data.

## Scope

This repository intentionally records **only integrations that have already been connected or deployed**. Planned, researched, and unverified candidates are excluded until they are actually connected and checked.

| Registry | What it records |
|---|---|
| [MCP Sites](registry/mcp-sites.yaml) | Owner-managed MCP Sites and their public-safe capability summaries |
| [Third-party MCP](registry/third-party-mcp.yaml) | Connected external MCP services |
| [Connectors](registry/connectors.yaml) | Connected app/tool integrations that are useful alongside MCP |

See [Registry conventions](registry/README.md) for status definitions and update rules.

## Active inventory

### Owner-managed MCP Sites

- **12306助手** — railway-related tools with a verified Amap integration for map/location functions.
- **校园通** — school information and learning-platform integration, including read-oriented learning and campus-notice capabilities.

### Third-party MCP services

- **万有引擎（EveryInfra）** — connected external MCP service used for search and information retrieval.

### Connected app/tool integrations

- **GitHub** — repository inspection and maintenance.
- **TickTick（滴答清单）** — task and list integration.
- **Firecrawl** — web search and page extraction tools.

The machine-readable registries are the source of truth for current status. A listed integration does not imply that every optional module, provider credential, or capability is enabled. See each registry entry for its scope and limitations.

## Repository layout

```text
mcp-hub/
├── README.md
├── CHANGELOG.md
├── .gitignore
├── registry/
│   ├── README.md
│   ├── mcp-sites.yaml
│   ├── third-party-mcp.yaml
│   └── connectors.yaml
├── docs/
│   ├── architecture.md
│   ├── security.md
│   └── integration-guide.md
└── templates/
    └── mcp-template.yaml
```

## Security boundary

This is a **public** repository. Never commit:

- API keys, access tokens, OAuth refresh tokens, passwords, cookies, or session headers;
- private Site endpoints, tenant identifiers, account identifiers, or authorization configuration;
- HAR files, browser exports, personal messages, task contents, or other user data;
- private source code or deployment configuration copied from existing projects.

Use placeholders and capability-level descriptions only. Keep secrets in the relevant provider's secret manager or local environment. See [Security policy](docs/security.md).

## Updating the inventory

1. Confirm that the integration is actually connected or deployed.
2. Verify the capability with a real, non-destructive call where possible.
3. Update the matching YAML registry and record the verification date.
4. Record unavailable optional modules and authorization gaps explicitly.
5. Never copy credentials or private payloads into this repository.

See [Integration guide](docs/integration-guide.md).

## Maintenance

- Registry changes should be small and reviewable.
- Existing source repositories remain authoritative for their own code.
- Do not create duplicate implementations here.
- Keep this repository focused on inventory, architecture notes, security boundaries, and integration status.

## License

No license is declared at this stage. All rights remain with their respective owners.
