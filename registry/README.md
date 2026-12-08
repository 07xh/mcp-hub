# Registry conventions

The YAML files in this directory are the machine-readable inventory of integrations that are already connected or deployed.

## Status vocabulary

- `connected`: an account or service connection exists.
- `deployed`: an owner-managed service has been deployed and is available.
- `verified`: a representative, non-destructive capability check has succeeded.
- `limited`: the integration exists, but one or more optional capabilities are unavailable or awaiting authorization.

Do not mark a capability as verified merely because it appears in a tool list. Record the evidence level in the entry's `verification` field.

## Required entry fields

Each entry should include:

- `id`: stable kebab-case identifier;
- `name`: human-readable name;
- `type`: integration category;
- `status`: current connection/deployment status;
- `capabilities`: capability-level descriptions only;
- `verification`: what was actually checked and any known limitation;
- `secrets_stored_here: false`: credentials never belong in this repository.

Optional fields include `provider`, `transport`, `last_checked`, and `notes`. Do not add private endpoint URLs, account identifiers, tenant IDs, or secret references that reveal internal infrastructure.

## Update rules

1. Add an entry only after a real connection or deployment exists.
2. Use `limited` when authorization or optional modules remain incomplete.
3. Keep planned and researched candidates out of these registries.
4. Update the verification note when a real test changes the evidence level.
5. Never store request/response dumps, personal data, or credentials.
