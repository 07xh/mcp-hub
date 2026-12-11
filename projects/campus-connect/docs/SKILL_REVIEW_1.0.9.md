# Campus Connect Skill 1.0.9

## Confirmed findings and changes

- The shared tool map said only two skills were packaged, although the preceding release contained five. It now distinguishes the five-workflow package from the unchanged 25-tool MCP surface.
- Routing exclusions and tool failure behavior were uneven between workflows. All five now apply a shared policy for compound requests, stale/missing schemas, access errors, partial results, repeated cursors, untrusted content and no write actions.
- Attachment instructions urged full pagination even for a short excerpt. The revised workflow stops at the requested scope; it does not report complete-file coverage based on a partial read. Text and native-image evidence remain independent.
- Assignment lookup now prefers the returned assignment index rather than inferring it from a title or position.
- The standalone package now includes root plugin metadata for the GPT-oriented packaging flow as well as the earlier metadata file. No MCP config, account data or deterministic runtime is included.

## Validation method

The private claude-skill-creator-gpt validator and packager run against staged
Skill-only contents. Existing Node MCP/Skill regressions, exact Worker
artifact comparison, and 15 routing/evidence scenarios accompany the review.
The scenario matrix is a specification checked for coverage, not a claim
that a separate model or Android fresh-chat automatic activation was run.
