# Security policy

This repository is public. Treat every committed byte as publicly readable and permanently replicable.

## Never commit

- API keys, bearer tokens, OAuth access/refresh tokens, passwords, cookies, session IDs, private keys, certificates, or authorization headers;
- private MCP Site endpoints, internal hostnames, tenant IDs, account IDs, or secret-manager paths that expose infrastructure;
- HAR files, HTTP dumps, browser storage state, screenshots containing personal information, or raw request/response bodies;
- student records, course details tied to an individual, task contents, email addresses, phone numbers, or other personal data;
- private source code or configuration copied from existing projects.

## Safe alternatives

- Describe capabilities at a high level.
- Use placeholders such as `https://example.invalid/mcp` in examples.
- Use `.env.example` with dummy values only.
- Keep real secrets in provider-managed secret storage or local environment variables.
- Link to an existing public source repository instead of copying its code.

## Before every commit

1. Review the complete staged diff.
2. Search for common secret patterns and personal data.
3. Confirm that examples contain only dummy values.
4. Confirm that no private endpoint or deployment detail has slipped into documentation.
5. If a secret is exposed, revoke/rotate it immediately; deleting the file alone is insufficient.

## Reporting

If a sensitive value is accidentally committed, stop further publication, revoke or rotate the exposed credential, and follow the provider's incident-remediation process. Do not rely on a later commit to make the secret safe.
