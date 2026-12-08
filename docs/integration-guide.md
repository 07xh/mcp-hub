# Integration guide

## Adding an integration

Only register a service after it has actually been connected or deployed.

1. Identify the integration category:
   - owner-managed MCP Site;
   - third-party MCP service;
   - app/tool connector.
2. Confirm the connection exists in the relevant client or deployment environment.
3. Perform a representative, non-destructive test when possible.
4. Add a concise YAML entry to the matching registry.
5. Record the evidence level and any incomplete authorization or optional modules.
6. Review the diff for secrets, private endpoints, and personal data.

## Verification levels

- `available`: the tool or connector is exposed in the environment; a live call may not have been tested.
- `used`: the integration has been invoked in a real workflow.
- `verified`: a representative test succeeded and its result was checked.
- `partially-verified`: only a subset of the advertised integration has been checked.

Do not promote an integration to `verified` based only on configuration or tool discovery.

## Updating status

Use `connected` for an established external connection, `deployed` for an owner-managed deployed Site, and `limited` when authorization or capability gaps materially constrain the integration.

Record optional modules separately. A pending API key or untested capability must not be described as operational.

## Existing projects

Do not move, rename, overwrite, or duplicate existing source repositories. Add a safe reference and capability summary only.
