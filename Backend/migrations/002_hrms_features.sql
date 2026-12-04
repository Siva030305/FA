-- =============================================================
-- HRMS Feature Expansion Migration
-- Run this ENTIRE script in your Supabase SQL Editor.
-- Safe to re-run (idempotent).
--
-- Adds support for:
--   1. First-time login profile completion + admin password reset
--   2. Activity logs
--   3. Document management (Supabase Storage)
--   4. Daily work reports
--   5. Birthdays & work anniversaries
--   6. White-label company logo
-- =============================================================


-- -------------------------------------------------------------
-- 1. PROFILES: new columns
-- -------------------------------------------------------------
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS profile_completed  BOOLEAN DEFAULT FALSE;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN DEFAULT FALSE;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS date_of_birth      DATE;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS date_of_joining    DATE;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS avatar_url         TEXT;

-- Existing employees created before this migration shouldn't be forced
-- through profile completion retroactively unless they have no details row.
UPDATE profiles SET profile_completed = FALSE WHERE profile_completed IS NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_dob ON profiles (date_of_birth);
CREATE INDEX IF NOT EXISTS idx_profiles_doj ON profiles (date_of_joining);


-- -------------------------------------------------------------
-- 2. COMPANY SETTINGS: white-label logo
-- -------------------------------------------------------------
ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS logo_url TEXT;
ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS logo_path TEXT;


-- -------------------------------------------------------------
-- 3. EMPLOYEE DETAILS (profile completion data)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS employee_details (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id                 UUID NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,

    -- Personal
    gender                  TEXT,
    marital_status          TEXT,
    blood_group             TEXT,
    nationality             TEXT DEFAULT 'Indian',

    -- Contact
    personal_email          TEXT,
    alternate_phone         TEXT,

    -- Current address
    address_line1           TEXT,
    address_line2           TEXT,
    city                    TEXT,
    state                   TEXT,
    pincode                 TEXT,
    country                 TEXT DEFAULT 'India',

    -- Permanent address
    permanent_address_line1 TEXT,
    permanent_address_line2 TEXT,
    permanent_city          TEXT,
    permanent_state         TEXT,
    permanent_pincode       TEXT,
    same_as_current         BOOLEAN DEFAULT FALSE,

    -- Indian banking
    bank_account_number     TEXT,
    bank_ifsc_code          TEXT,
    bank_name               TEXT,
    bank_branch             TEXT,
    account_holder_name     TEXT,
    pan_number              TEXT,
    upi_id                  TEXT,

    -- Family
    father_name             TEXT,
    mother_name             TEXT,
    spouse_name             TEXT,

    -- Emergency contacts
    emergency_contact_name      TEXT,
    emergency_contact_relation  TEXT,
    emergency_contact_phone     TEXT,
    emergency_contact_name_2    TEXT,
    emergency_contact_relation_2 TEXT,
    emergency_contact_phone_2   TEXT,

    created_at              TIMESTAMPTZ DEFAULT now(),
    updated_at              TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_employee_details_user ON employee_details (user_id);

ALTER TABLE employee_details ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='employee_details' AND policyname='Service role full access') THEN
        CREATE POLICY "Service role full access" ON employee_details FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;


-- -------------------------------------------------------------
-- 4. ACTIVITY LOGS
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS activity_logs (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id      UUID REFERENCES profiles(id) ON DELETE SET NULL,
    actor_name    TEXT,
    actor_role    TEXT,
    action        TEXT NOT NULL,
    entity_type   TEXT,
    entity_id     TEXT,
    description   TEXT NOT NULL,
    metadata      JSONB DEFAULT '{}',
    created_at    TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_created ON activity_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_actor   ON activity_logs (actor_id);
CREATE INDEX IF NOT EXISTS idx_activity_logs_action  ON activity_logs (action);

ALTER TABLE activity_logs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='activity_logs' AND policyname='Service role full access') THEN
        CREATE POLICY "Service role full access" ON activity_logs FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;


-- -------------------------------------------------------------
-- 5. EMPLOYEE DOCUMENTS
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS employee_documents (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    document_type  TEXT NOT NULL,
    title          TEXT NOT NULL,
    file_name      TEXT NOT NULL,
    file_path      TEXT NOT NULL,
    file_size      BIGINT,
    mime_type      TEXT,
    uploaded_by    UUID REFERENCES profiles(id) ON DELETE SET NULL,
    notes          TEXT,
    created_at     TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_documents_user ON employee_documents (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_documents_type ON employee_documents (document_type);

ALTER TABLE employee_documents ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='employee_documents' AND policyname='Service role full access') THEN
        CREATE POLICY "Service role full access" ON employee_documents FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;


-- -------------------------------------------------------------
-- 6. DAILY WORK REPORTS
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS daily_reports (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id            UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    report_date        DATE NOT NULL DEFAULT CURRENT_DATE,
    tasks_completed    TEXT NOT NULL,
    hours_worked       NUMERIC(4,2),
    blockers           TEXT,
    plan_for_tomorrow  TEXT,
    additional_notes   TEXT,
    created_at         TIMESTAMPTZ DEFAULT now(),
    updated_at         TIMESTAMPTZ DEFAULT now(),
    UNIQUE (user_id, report_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_reports_date ON daily_reports (report_date DESC);
CREATE INDEX IF NOT EXISTS idx_daily_reports_user ON daily_reports (user_id, report_date DESC);

ALTER TABLE daily_reports ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='daily_reports' AND policyname='Service role full access') THEN
        CREATE POLICY "Service role full access" ON daily_reports FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;


-- -------------------------------------------------------------
-- 7. STORAGE BUCKETS (documents + company branding)
-- -------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('employee-documents', 'employee-documents', false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public)
VALUES ('company-assets', 'company-assets', true)
ON CONFLICT (id) DO NOTHING;


-- -------------------------------------------------------------
-- 8. BIRTHDAYS & ANNIVERSARIES HELPER
--    Returns upcoming events within the next N days (wraps year-end).
-- -------------------------------------------------------------
DROP FUNCTION IF EXISTS get_upcoming_celebrations(INT);

CREATE FUNCTION get_upcoming_celebrations(p_days INT DEFAULT 30)
RETURNS TABLE (
    user_id        UUID,
    full_name      TEXT,
    employee_code  TEXT,
    department     TEXT,
    designation    TEXT,
    avatar_url     TEXT,
    event_type     TEXT,
    event_date     DATE,
    days_until     INT,
    years_count    INT
) AS $$
BEGIN
    RETURN QUERY
    WITH events AS (
        SELECT
            p.id,
            p.full_name,
            p.employee_code,
            p.department,
            p.designation,
            p.avatar_url,
            'birthday'::TEXT       AS etype,
            p.date_of_birth        AS original_date
        FROM profiles p
        WHERE p.date_of_birth IS NOT NULL AND p.is_active = TRUE

        UNION ALL

        SELECT
            p.id,
            p.full_name,
            p.employee_code,
            p.department,
            p.designation,
            p.avatar_url,
            'anniversary'::TEXT    AS etype,
            p.date_of_joining      AS original_date
        FROM profiles p
        WHERE p.date_of_joining IS NOT NULL
          AND p.is_active = TRUE
          AND p.date_of_joining < CURRENT_DATE
    ),
    normalized AS (
        SELECT
            e.*,
            EXTRACT(MONTH FROM e.original_date)::INT AS e_month,
            -- Feb 29 has no occurrence in a non-leap year; observe it on Feb 28.
            CASE
                WHEN EXTRACT(MONTH FROM e.original_date)::INT = 2
                 AND EXTRACT(DAY FROM e.original_date)::INT = 29
                THEN 28
                ELSE EXTRACT(DAY FROM e.original_date)::INT
            END AS e_day
        FROM events e
    ),
    projected AS (
        SELECT
            n.*,
            -- This year's occurrence; roll to next year if already passed
            CASE
                WHEN MAKE_DATE(EXTRACT(YEAR FROM CURRENT_DATE)::INT, n.e_month, n.e_day) >= CURRENT_DATE
                THEN MAKE_DATE(EXTRACT(YEAR FROM CURRENT_DATE)::INT, n.e_month, n.e_day)
                ELSE MAKE_DATE(EXTRACT(YEAR FROM CURRENT_DATE)::INT + 1, n.e_month, n.e_day)
            END AS next_occurrence
        FROM normalized n
    )
    SELECT
        pr.id,
        pr.full_name,
        pr.employee_code,
        pr.department,
        pr.designation,
        pr.avatar_url,
        pr.etype,
        pr.next_occurrence,
        (pr.next_occurrence - CURRENT_DATE)::INT,
        (EXTRACT(YEAR FROM pr.next_occurrence)::INT - EXTRACT(YEAR FROM pr.original_date)::INT)
    FROM projected pr
    WHERE (pr.next_occurrence - CURRENT_DATE) <= p_days
    ORDER BY pr.next_occurrence ASC;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- -------------------------------------------------------------
-- 9. LATE ATTENDANCE ANALYTICS HELPER
-- -------------------------------------------------------------
DROP FUNCTION IF EXISTS get_late_attendance_summary(DATE, DATE);

CREATE FUNCTION get_late_attendance_summary(p_start DATE, p_end DATE)
RETURNS TABLE (
    user_id         UUID,
    full_name       TEXT,
    employee_code   TEXT,
    department      TEXT,
    late_count      BIGINT,
    present_count   BIGINT,
    absent_count    BIGINT,
    total_days      BIGINT,
    late_percentage NUMERIC
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        p.id,
        p.full_name,
        p.employee_code,
        p.department,
        COUNT(*) FILTER (WHERE a.status = 'late')    AS late_count,
        COUNT(*) FILTER (WHERE a.status = 'present') AS present_count,
        COUNT(*) FILTER (WHERE a.status = 'absent')  AS absent_count,
        COUNT(a.id)                                  AS total_days,
        CASE
            WHEN COUNT(a.id) = 0 THEN 0
            ELSE ROUND(
                (COUNT(*) FILTER (WHERE a.status = 'late')::NUMERIC / COUNT(a.id)::NUMERIC) * 100,
                1
            )
        END AS late_percentage
    FROM profiles p
    LEFT JOIN attendance a
        ON a.user_id = p.id
       AND a.attendance_date BETWEEN p_start AND p_end
    WHERE p.role = 'employee' AND p.is_active = TRUE
    GROUP BY p.id, p.full_name, p.employee_code, p.department
    ORDER BY late_count DESC, p.full_name ASC;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
