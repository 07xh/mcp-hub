---
name: campus-briefing
description: Use when the user asks what classes, pending homework, deadlines, exams or learning progress they have through Campus Connect. Not for solving questions, reading attachments, finding course materials, or public notices.
---

# Campus briefing

Follow [the Campus Connect tool contract](references/tool-mapping.md). Prefer
live tool names and schemas. If the connector is unavailable, say so rather
than filling a briefing from old records. Read only; never submit anything.

1. Choose only the requested views. Use `get_schedule` for class times,
   `list_exams` for exams and `get_progress` for the task-point summary.
   Resolve a named course with `list_courses` if it isn't unambiguous.
2. Use `list_homework` for one course. Across courses, prefer
   `list_pending_homework`; follow `next_course_offset` for the requested
   scope. If an older client lacks it, use the course list and a bounded set
   of per-course calls; state which courses were checked.
3. Request deadlines only if relevant. Check `coverage` and
   `deadline_coverage` separately. Stop expanding on `rate_limited`.
   A partial page (including truncation or unread courses) cannot establish
   that nothing is due. `not_exposed` means no deadline was visible, not
   that the assignment has no deadline. Put unknown dates in their own group.
4. Report course, task and visible deadline, earliest first; dates are in
   Asia/Shanghai. Don't infer a missing year, academic week or timestamp.
   Distinguish scheduled classes, assignments, and exams, and name the scope
   if the user asked for a complete picture.

Use assignment-coach for question-level work, document-reading for a visible
attachment, and campus-notices for notice requests.
