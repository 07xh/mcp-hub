---
name: course-materials-tutor
description: Use when the user wants to find a course resource by name, browse course folders, or locate a chapter or lesson task through Campus Connect. Not for homework attachments or modifying course progress.
---

# Find course materials

Use [the live tool contract](references/tool-mapping.md). Do not turn a
lookup into playback, enrollment, or a progress change.

1. Resolve the course with `list_courses` if needed. Do not guess when course
   names are ambiguous.
2. Use `list_chapters` for a chapter or task point. Use `list_materials` to
   browse a known folder; use `find_materials` with a focused keyword to
   search names. Keep the search within the requested course. If no match
   appears in the searched depth, say so rather than claiming absence.
3. Return the exact name, type, and folder or chapter when the tools return
   them. These are metadata only; do not claim to have read the content,
   summarize it, or invent a file link. A course resource name is not a
   homework attachment ID.
4. If the item is actually attached to a homework assignment, switch to
   document-reading and discover the authorized attachment there. If it is
   a general course resource, explain that the current tool does not expose
   the file contents and offer to explain a file or excerpt the user shares.
