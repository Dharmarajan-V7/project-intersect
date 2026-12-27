-- Stage 9: Store minimum valid visit duration in seconds for sub-minute testing
-- Temporarily sets minimum visit duration to 30 seconds while keeping all other
-- validity rules (checklist, GPS <= 200 m, online, met, same genuine tag) unchanged.

ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS min_visit_seconds INTEGER NOT NULL DEFAULT 30
  CHECK (min_visit_seconds BETWEEN 10 AND 7200);

UPDATE public.app_settings
SET min_visit_seconds = 30
WHERE id = 1;

ALTER TABLE public.app_settings
  DROP COLUMN IF EXISTS min_visit_minutes;
