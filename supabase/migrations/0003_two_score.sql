-- Brushline two-score system (score version 2), v0.8.0.
-- Adds Class Score (gross inches) + Confidence Score (0-100%) alongside the
-- legacy brushline_score 0-100 grade. Additive and re-runnable: old entries
-- are backfilled by converting their legacy grade with the same piecewise
-- mapping as legacyScoreToClass in src/engine/score.ts, and their confidence
-- tier maps to a percentage (high 88, medium 72, low 55).

alter table public.entries
  add column if not exists class_score numeric
    check (class_score is null or class_score between 0 and 300);

alter table public.entries
  add column if not exists confidence_score int
    check (confidence_score is null or confidence_score between 0 and 100);

-- Backfill legacy entries (score_version 1) that have a grade but no class.
update public.entries
set class_score = case
      when brushline_score <= 40 then 25 + (brushline_score - 0)  * (40.0 / 40)
      when brushline_score <= 50 then 65 + (brushline_score - 40) * (17.0 / 10)
      when brushline_score <= 65 then 82 + (brushline_score - 50) * (23.0 / 15)
      when brushline_score <= 71 then 105 + (brushline_score - 65) * (9.0 / 6)
      when brushline_score <= 75 then 114 + (brushline_score - 71) * (8.0 / 4)
      when brushline_score <= 85 then 122 + (brushline_score - 75) * (21.0 / 10)
      when brushline_score <= 90 then 143 + (brushline_score - 85) * (13.0 / 5)
      else 156 + (brushline_score - 90) * (29.0 / 10)
    end,
    confidence_score = case score_confidence
      when 'high' then 88
      when 'medium' then 72
      when 'low' then 55
      else null
    end
where class_score is null
  and brushline_score is not null;

create index if not exists entries_group_status_class_idx
  on public.entries (group_id, status, class_score desc);
