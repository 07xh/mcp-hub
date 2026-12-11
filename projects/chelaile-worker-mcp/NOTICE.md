# Third-party notices

## Justintunsday/chelaile-api-server

The shared Chelaile API logic in this directory is adapted from the MIT-licensed project:

- Repository: https://github.com/Justintunsday/chelaile-api-server
- Reviewed source revision: https://github.com/Justintunsday/chelaile-api-server/commit/422402a5c6434e858f3525ad7001cae8a034a04b
- Copyright: Copyright (c) 2026 Jan Liu
- Source files copied from the reviewed `main` revision:
  - `src/constants.ts`
  - `src/upstream-http.ts`
  - `src/http-client.ts`
  - `src/format.ts`
  - `src/types.ts`
  - `src/tools/city.ts`
  - `src/tools/search.ts`
  - `src/tools/stops.ts`
  - `src/tools/lines.ts`

The corresponding MIT license text is included in `LICENSE`. Local modifications are documented in Git history.

## KamijoToma/chelaile-mcp

The first-stop timetable fallback and `at_time` behavior are adapted from:

- Repository: https://github.com/KamijoToma/chelaile-mcp
- Commit: https://github.com/KamijoToma/chelaile-mcp/commit/16d33086abaac73b24e14b7f76bcd07a02fa64fc
- License: MIT

The local implementation additionally distinguishes day-before-yesterday fallback from yesterday fallback, validates departure times, and has dedicated regression tests.

## Scope

This repository contains no upstream user credentials, Cookie, private API key, or third-party hosted API configuration. Chelaile's upstream request-signing constants are protocol constants present in the public source, not user secrets.
