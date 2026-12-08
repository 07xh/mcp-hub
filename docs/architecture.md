# Architecture

## Purpose

MCP Hub is a public inventory and documentation layer. It records connection status, capability summaries, verification evidence, and safe operational notes for existing integrations.

It is not:

- an MCP gateway or proxy;
- a credential manager;
- a deployment control plane;
- a mirror of existing source repositories;
- a place to store personal data or request/response captures.

## Layers

1. **Owner-managed MCP Sites** — private Sites and their high-level capabilities are recorded in `registry/mcp-sites.yaml`.
2. **Third-party MCP services** — external MCP services are recorded in `registry/third-party-mcp.yaml`.
3. **App/tool connectors** — connected application integrations and tools are recorded separately in `registry/connectors.yaml`.

## Source of truth

- Existing source repositories remain authoritative for code.
- Provider dashboards and secret stores remain authoritative for credentials and deployment settings.
- This repository is authoritative only for its safe, public-facing inventory and documentation.

## Data flow

The registry contains manually curated metadata. It does not ingest private service traffic, account records, task content, or HAR files. Future automation must preserve this boundary and must not publish secrets or personal data.
