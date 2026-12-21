-- Repairs plan/add-on catalog text stored as UTF-8 bytes read back as Latin-1
-- ("historia clÃ­nica" → "historia clínica"). Idempotent: text without mojibake
-- markers is left untouched, and text that cannot be decoded keeps its value.

CREATE OR REPLACE FUNCTION pg_temp.repair_mojibake(value TEXT)
RETURNS TEXT
LANGUAGE plpgsql
AS $$
BEGIN
  IF value IS NULL OR value !~ '[ÃÂ][\u0080-\u00BF]' THEN
    RETURN value;
  END IF;
  BEGIN
    RETURN convert_from(convert_to(value, 'LATIN1'), 'UTF8');
  EXCEPTION WHEN OTHERS THEN
    RETURN value;
  END;
END;
$$;

UPDATE public.plans
SET
  name = pg_temp.repair_mojibake(name),
  description = pg_temp.repair_mojibake(description),
  metadata = pg_temp.repair_mojibake(metadata::text)::jsonb
WHERE name ~ '[ÃÂ][\u0080-\u00BF]'
   OR description ~ '[ÃÂ][\u0080-\u00BF]'
   OR metadata::text ~ '[ÃÂ][\u0080-\u00BF]';

-- Some databases do not have the add-on catalog yet.
DO $$
BEGIN
  IF to_regclass('public.addons') IS NOT NULL THEN
    UPDATE public.addons
    SET
      name = pg_temp.repair_mojibake(name),
      description = pg_temp.repair_mojibake(description),
      metadata = pg_temp.repair_mojibake(metadata::text)::jsonb
    WHERE name ~ '[ÃÂ][\u0080-\u00BF]'
       OR description ~ '[ÃÂ][\u0080-\u00BF]'
       OR metadata::text ~ '[ÃÂ][\u0080-\u00BF]';
  END IF;
END;
$$;
