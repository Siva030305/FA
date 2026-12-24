-- Fix: migration 003 created company_settings.pf_wage_ceiling as BOOLEAN.
-- It is the PF wage cap in rupees (statutory default Rs 15,000; 0 = no cap).
ALTER TABLE company_settings ALTER COLUMN pf_wage_ceiling DROP DEFAULT;
ALTER TABLE company_settings
    ALTER COLUMN pf_wage_ceiling TYPE NUMERIC(12,2)
    USING (CASE WHEN pf_wage_ceiling::TEXT IN ('true', 't') THEN 15000 ELSE 0 END);
ALTER TABLE company_settings ALTER COLUMN pf_wage_ceiling SET DEFAULT 15000;
NOTIFY pgrst, 'reload schema';
