# Campus Connect Skill evaluation cases

The JSON files define review scenarios for the five Skills: positive requests, negative requests, boundary conditions, partial/failure handling, and security cases.

These files are **evaluation specifications**, not evidence that a language model has passed an end-to-end activation test. The Node tests validate their structure and the consistency of the written Skill/tool contract. Actual client-side Skill selection and tool execution must be tested in the target ChatGPT/Claude client separately.

When a case changes, preserve the prompt, expected behavior, and whether it is a negative case. Do not mark a case as passed without an actual run and recorded result.
