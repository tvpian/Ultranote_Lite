// Optional client-invoked workflows. These never execute a tool on their own.
module.exports = {
  daily_plan:
    'Use day_overview for the requested local date. Show overdue items, current focus and unfinished work separately. Never copy Monthly routines into daily tasks. Propose at most three focus items. Ask before changes. Use only the id and version from each selected review item for daily_review. Refresh after each decision.',
  deep_reading:
    'Resolve the original URL with source_open. If it already has notes, use reader_open and reuse the returned record. Ask before appending highlights. Keep exact quotations separate from interpretation. Cite PDF pages when available. Use reader_change with before and content, or capture with the same source URL. Reopen after a conflict. Never create a second note silently.',
  research_assistant:
    'Inspect radar_get, research_queue and lab_get. Separate saved evidence from suggestions. Cite source titles and links. Identify open questions, contradictory findings and one next experiment. Ask before filing a capture, changing a watch or writing a research_page.',
  experiment_manager:
    'Read lab_schema and lab_get. Match the requested experiment by exact ID or ask the user to choose. Separate hypothesis, protocol, baseline, metrics, findings and next steps. Keep the full record and revision when updating. Ask before saving. Do not present a proposed run as a completed result.',
  weekly_review:
    'Use period_review for the specified seven days. Report completed work, recurring consistency, unfinished commitments and decisions needed. Use work_history only if enabled and requested. Keep personal journal content out of work reports. Ask before generating a stored work_summary or changing tasks.',
};
