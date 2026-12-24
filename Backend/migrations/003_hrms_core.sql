-- =============================================================
-- HRMS core expansion. Run this ENTIRE script in the Supabase SQL Editor.
-- Safe to re-run (idempotent). Requires 002_hrms_features.sql first.
--
--   1. Roles (admin/founder, hr, manager, employee) + reporting managers
--   2. Company timezone, working week, payroll statutory settings
--   3. Timezone-correct check-in / check-out with worked hours
--   4. Absence marking that respects working days, holidays and leave
--   5. Leave: half days, cancellation, manager approval, numeric balances
--   6. Employee notifications
--   7. Attendance correction requests
--   8. Company policies + acknowledgements
--   9. Performance reviews
--  10. Payroll: salary structures and monthly payroll records
--  11. Security: remove over-broad RLS policies
-- =============================================================


-- -------------------------------------------------------------
-- 1. ROLES + REPORTING MANAGER
-- -------------------------------------------------------------
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS manager_id UUID REFERENCES profiles(id) ON DELETE SET NULL;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS exit_date DATE;
CREATE INDEX IF NOT EXISTS idx_profiles_manager ON profiles (manager_id);

-- Allow the new roles if a CHECK constraint restricts profiles.role.
DO $$
DECLARE c RECORD;
BEGIN
    FOR c IN SELECT conname FROM pg_constraint
             WHERE conrelid = 'profiles'::regclass AND contype = 'c'
               AND pg_get_constraintdef(oid) ILIKE '%role%'
    LOOP
        EXECUTE format('ALTER TABLE profiles DROP CONSTRAINT %I', c.conname);
    END LOOP;
END $$;
ALTER TABLE profiles ADD CONSTRAINT profiles_role_check
    CHECK (role IN ('founder', 'hr', 'manager', 'employee'));


-- -------------------------------------------------------------
-- 2. COMPANY SETTINGS
-- -------------------------------------------------------------
ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS timezone TEXT DEFAULT 'Asia/Kolkata';
-- ISO weekdays: 1 = Monday ... 7 = Sunday
ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS working_days INT[] DEFAULT '{1,2,3,4,5}';
ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS min_checkout_minutes INT DEFAULT 30;
ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS pf_enabled BOOLEAN DEFAULT TRUE;
ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS pf_wage_ceiling NUMERIC(12,2) DEFAULT 15000;
ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS esi_enabled BOOLEAN DEFAULT TRUE;
-- Professional tax slabs on monthly gross: [{"min_gross": 25000, "amount": 200}, ...]
ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS pt_slabs JSONB DEFAULT '[{"min_gross": 25000, "amount": 200}]';

UPDATE company_settings SET timezone = 'Asia/Kolkata' WHERE timezone IS NULL;
UPDATE company_settings SET working_days = '{1,2,3,4,5}' WHERE working_days IS NULL;


-- -------------------------------------------------------------
-- 3. ATTENDANCE STATUS VALUES + CHECK-IN / CHECK-OUT
-- -------------------------------------------------------------
DO $$
DECLARE c RECORD;
BEGIN
    FOR c IN SELECT conname FROM pg_constraint
             WHERE conrelid = 'attendance'::regclass AND contype = 'c'
               AND pg_get_constraintdef(oid) ILIKE '%status%'
    LOOP
        EXECUTE format('ALTER TABLE attendance DROP CONSTRAINT %I', c.conname);
    END LOOP;
END $$;
ALTER TABLE attendance ADD CONSTRAINT attendance_status_check
    CHECK (status IN ('present', 'late', 'absent', 'on_leave', 'half_day', 'holiday'));

DROP FUNCTION IF EXISTS record_employee_check_in(UUID, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, BOOLEAN, DOUBLE PRECISION, DOUBLE PRECISION, TEXT);

-- Times are evaluated in the company's timezone, not the database's (UTC).
CREATE FUNCTION record_employee_check_in(
    p_user_id UUID,
    p_lat DOUBLE PRECISION,
    p_lng DOUBLE PRECISION,
    p_distance DOUBLE PRECISION,
    p_is_inside_geofence BOOLEAN,
    p_liveness_score DOUBLE PRECISION,
    p_match_similarity DOUBLE PRECISION,
    p_snapshot_path TEXT DEFAULT NULL
)
RETURNS TABLE(action TEXT, final_status TEXT, is_late BOOLEAN, check_in_time TIMESTAMPTZ,
              check_out_time TIMESTAMPTZ, worked_minutes INT, wait_minutes INT) AS $$
DECLARE
    v_tz TEXT;
    v_now TIMESTAMPTZ := NOW();
    v_local TIMESTAMP;
    v_today DATE;
    v_work_start TIME;
    v_grace INT;
    v_min_out INT;
    v_status TEXT := 'present';
    v_late BOOLEAN := FALSE;
    v_remarks TEXT := NULL;
    v_row attendance%ROWTYPE;
BEGIN
    SELECT COALESCE(timezone, 'Asia/Kolkata'), work_start_time::TIME,
           COALESCE(grace_period_minutes, 15), COALESCE(min_checkout_minutes, 30)
      INTO v_tz, v_work_start, v_grace, v_min_out
      FROM company_settings LIMIT 1;
    v_tz := COALESCE(v_tz, 'Asia/Kolkata');
    v_local := v_now AT TIME ZONE v_tz;
    v_today := v_local::DATE;

    IF NOT p_is_inside_geofence THEN
        v_remarks := 'Outside geofence (' || ROUND(p_distance::NUMERIC, 1) || 'm)';
    END IF;

    SELECT * INTO v_row FROM attendance
     WHERE user_id = p_user_id AND attendance_date = v_today LIMIT 1;

    -- Already checked in today: this scan is a check-out (after the minimum gap).
    IF FOUND AND v_row.check_in_time IS NOT NULL AND v_row.status NOT IN ('absent', 'on_leave', 'holiday') THEN
        IF v_now < v_row.check_in_time + make_interval(mins => v_min_out) THEN
            RETURN QUERY SELECT 'too_soon'::TEXT, v_row.status, v_row.status = 'late',
                v_row.check_in_time, v_row.check_out_time,
                (EXTRACT(EPOCH FROM (v_now - v_row.check_in_time)) / 60)::INT,
                CEIL(EXTRACT(EPOCH FROM (v_row.check_in_time + make_interval(mins => v_min_out) - v_now)) / 60)::INT;
            RETURN;
        END IF;
        UPDATE attendance SET check_out_time = v_now,
               remarks = COALESCE(v_remarks, remarks), updated_at = v_now
         WHERE id = v_row.id;
        RETURN QUERY SELECT 'check_out'::TEXT, v_row.status, v_row.status = 'late',
            v_row.check_in_time, v_now,
            (EXTRACT(EPOCH FROM (v_now - v_row.check_in_time)) / 60)::INT, 0;
        RETURN;
    END IF;

    IF v_local::TIME > v_work_start + make_interval(mins => v_grace) THEN
        v_status := 'late';
        v_late := TRUE;
    END IF;

    INSERT INTO attendance (
        user_id, attendance_date, status, check_in_time, check_in_lat, check_in_lng,
        distance_from_office_meters, is_inside_geofence, liveness_score,
        match_similarity, snapshot_path, remarks
    ) VALUES (
        p_user_id, v_today, v_status, v_now, p_lat, p_lng,
        p_distance, p_is_inside_geofence, p_liveness_score,
        p_match_similarity, p_snapshot_path, v_remarks
    )
    ON CONFLICT (user_id, attendance_date) DO UPDATE SET
        status = EXCLUDED.status,
        check_in_time = EXCLUDED.check_in_time,
        check_out_time = NULL,
        check_in_lat = EXCLUDED.check_in_lat,
        check_in_lng = EXCLUDED.check_in_lng,
        distance_from_office_meters = EXCLUDED.distance_from_office_meters,
        is_inside_geofence = EXCLUDED.is_inside_geofence,
        liveness_score = EXCLUDED.liveness_score,
        match_similarity = EXCLUDED.match_similarity,
        snapshot_path = EXCLUDED.snapshot_path,
        remarks = COALESCE(EXCLUDED.remarks, attendance.remarks),
        updated_at = v_now;

    RETURN QUERY SELECT 'check_in'::TEXT, v_status, v_late, v_now, NULL::TIMESTAMPTZ, 0, 0;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- -------------------------------------------------------------
-- 4. ABSENCE MARKING (working days, holidays, approved leave)
-- -------------------------------------------------------------
DROP FUNCTION IF EXISTS mark_morning_absentees(DATE);

CREATE FUNCTION mark_morning_absentees(target_date DATE)
RETURNS INT AS $$
DECLARE
    v_days INT[];
    v_count INT := 0;
    v_n INT;
BEGIN
    SELECT COALESCE(working_days, '{1,2,3,4,5}') INTO v_days FROM company_settings LIMIT 1;
    v_days := COALESCE(v_days, '{1,2,3,4,5}');

    IF NOT (EXTRACT(ISODOW FROM target_date)::INT = ANY (v_days)) THEN
        RETURN 0;
    END IF;
    IF EXISTS (SELECT 1 FROM holidays WHERE holiday_date = target_date) THEN
        RETURN 0;
    END IF;

    -- Approved leave covering the day
    INSERT INTO attendance (user_id, attendance_date, status, remarks)
    SELECT p.id, target_date, 'on_leave', 'Approved ' || lr.leave_type || ' leave'
      FROM profiles p
      JOIN leave_requests lr ON lr.user_id = p.id AND lr.status = 'approved'
                            AND target_date BETWEEN lr.start_date AND lr.end_date
     WHERE p.role <> 'founder' AND p.is_active = TRUE
       AND (p.date_of_joining IS NULL OR p.date_of_joining <= target_date)
    ON CONFLICT (user_id, attendance_date) DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_count := v_count + v_n;

    -- Everyone else with no record
    INSERT INTO attendance (user_id, attendance_date, status, remarks)
    SELECT p.id, target_date, 'absent', 'No check-in recorded'
      FROM profiles p
     WHERE p.role <> 'founder' AND p.is_active = TRUE
       AND (p.date_of_joining IS NULL OR p.date_of_joining <= target_date)
    ON CONFLICT (user_id, attendance_date) DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_count := v_count + v_n;

    RETURN v_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- -------------------------------------------------------------
-- 5. LEAVE
-- -------------------------------------------------------------
ALTER TABLE leave_requests ALTER COLUMN days_count TYPE NUMERIC(5,1);
ALTER TABLE leave_balances ALTER COLUMN annual_leave_used TYPE NUMERIC(5,1);
ALTER TABLE leave_balances ALTER COLUMN sick_leave_used TYPE NUMERIC(5,1);
ALTER TABLE leave_balances ALTER COLUMN casual_leave_used TYPE NUMERIC(5,1);
ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS is_half_day BOOLEAN DEFAULT FALSE;
ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS half_day_session TEXT;
ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;

DO $$
DECLARE c RECORD;
BEGIN
    FOR c IN SELECT conname FROM pg_constraint
             WHERE conrelid = 'leave_requests'::regclass AND contype = 'c'
               AND (pg_get_constraintdef(oid) ILIKE '%status%' OR pg_get_constraintdef(oid) ILIKE '%leave_type%'
                    OR pg_get_constraintdef(oid) ILIKE '%days_count%')
    LOOP
        EXECUTE format('ALTER TABLE leave_requests DROP CONSTRAINT %I', c.conname);
    END LOOP;
END $$;
ALTER TABLE leave_requests ADD CONSTRAINT leave_requests_status_check
    CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled'));
ALTER TABLE leave_requests ADD CONSTRAINT leave_requests_type_check
    CHECK (leave_type IN ('annual', 'sick', 'casual', 'unpaid'));


-- -------------------------------------------------------------
-- 6. EMPLOYEE NOTIFICATIONS
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_notifications (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    type        TEXT NOT NULL,
    title       TEXT NOT NULL,
    message     TEXT NOT NULL,
    link_tab    TEXT,
    is_read     BOOLEAN DEFAULT FALSE,
    created_at  TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_notifications_user ON user_notifications (user_id, created_at DESC);


-- -------------------------------------------------------------
-- 7. ATTENDANCE CORRECTION REQUESTS
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS attendance_corrections (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id              UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    attendance_date      DATE NOT NULL,
    requested_check_in   TIMESTAMPTZ,
    requested_check_out  TIMESTAMPTZ,
    reason               TEXT NOT NULL,
    status               TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
    reviewed_by          UUID REFERENCES profiles(id) ON DELETE SET NULL,
    reviewed_at          TIMESTAMPTZ,
    reviewer_remarks     TEXT,
    created_at           TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_corrections_user ON attendance_corrections (user_id, attendance_date DESC);
CREATE INDEX IF NOT EXISTS idx_corrections_status ON attendance_corrections (status);


-- -------------------------------------------------------------
-- 8. COMPANY POLICIES + ACKNOWLEDGEMENTS
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS policies (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title         TEXT NOT NULL,
    category      TEXT DEFAULT 'general',
    description   TEXT,
    version       TEXT DEFAULT '1.0',
    file_path     TEXT NOT NULL,
    file_name     TEXT NOT NULL,
    mime_type     TEXT,
    requires_ack  BOOLEAN DEFAULT TRUE,
    is_active     BOOLEAN DEFAULT TRUE,
    published_by  UUID REFERENCES profiles(id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS policy_acknowledgements (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    policy_id        UUID NOT NULL REFERENCES policies(id) ON DELETE CASCADE,
    user_id          UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    acknowledged_at  TIMESTAMPTZ DEFAULT now(),
    UNIQUE (policy_id, user_id)
);

INSERT INTO storage.buckets (id, name, public)
VALUES ('company-policies', 'company-policies', false)
ON CONFLICT (id) DO NOTHING;


-- -------------------------------------------------------------
-- 9. PERFORMANCE REVIEWS
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS performance_reviews (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_id        UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    reviewer_id        UUID REFERENCES profiles(id) ON DELETE SET NULL,
    period_label       TEXT NOT NULL,
    period_start       DATE,
    period_end         DATE,
    ratings            JSONB DEFAULT '{}',
    overall_rating     NUMERIC(3,1),
    strengths          TEXT,
    improvements       TEXT,
    goals              TEXT,
    status             TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'acknowledged')),
    employee_comments  TEXT,
    submitted_at       TIMESTAMPTZ,
    acknowledged_at    TIMESTAMPTZ,
    created_at         TIMESTAMPTZ DEFAULT now(),
    updated_at         TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_reviews_employee ON performance_reviews (employee_id, created_at DESC);


-- -------------------------------------------------------------
-- 10. PAYROLL
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS salary_structures (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id            UUID NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
    basic              NUMERIC(12,2) NOT NULL DEFAULT 0,
    hra                NUMERIC(12,2) NOT NULL DEFAULT 0,
    conveyance         NUMERIC(12,2) NOT NULL DEFAULT 0,
    medical            NUMERIC(12,2) NOT NULL DEFAULT 0,
    special_allowance  NUMERIC(12,2) NOT NULL DEFAULT 0,
    other_allowance    NUMERIC(12,2) NOT NULL DEFAULT 0,
    pf_applicable      BOOLEAN DEFAULT TRUE,
    esi_applicable     BOOLEAN DEFAULT TRUE,
    pt_applicable      BOOLEAN DEFAULT TRUE,
    monthly_tds        NUMERIC(12,2) NOT NULL DEFAULT 0,
    effective_from     DATE,
    updated_at         TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS payroll_records (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id            UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    year               INT NOT NULL,
    month              INT NOT NULL CHECK (month BETWEEN 1 AND 12),
    working_days       NUMERIC(5,1) NOT NULL,
    lop_days           NUMERIC(5,1) NOT NULL DEFAULT 0,
    paid_days          NUMERIC(5,1) NOT NULL,
    basic              NUMERIC(12,2) DEFAULT 0,
    hra                NUMERIC(12,2) DEFAULT 0,
    conveyance         NUMERIC(12,2) DEFAULT 0,
    medical            NUMERIC(12,2) DEFAULT 0,
    special_allowance  NUMERIC(12,2) DEFAULT 0,
    other_allowance    NUMERIC(12,2) DEFAULT 0,
    bonus              NUMERIC(12,2) DEFAULT 0,
    gross              NUMERIC(12,2) DEFAULT 0,
    pf_employee        NUMERIC(12,2) DEFAULT 0,
    pf_employer        NUMERIC(12,2) DEFAULT 0,
    esi_employee       NUMERIC(12,2) DEFAULT 0,
    esi_employer       NUMERIC(12,2) DEFAULT 0,
    professional_tax   NUMERIC(12,2) DEFAULT 0,
    tds                NUMERIC(12,2) DEFAULT 0,
    other_deductions   NUMERIC(12,2) DEFAULT 0,
    total_deductions   NUMERIC(12,2) DEFAULT 0,
    net_pay            NUMERIC(12,2) DEFAULT 0,
    employer_cost      NUMERIC(12,2) DEFAULT 0,
    status             TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'finalized', 'paid')),
    paid_on            DATE,
    notes              TEXT,
    created_by         UUID REFERENCES profiles(id) ON DELETE SET NULL,
    created_at         TIMESTAMPTZ DEFAULT now(),
    updated_at         TIMESTAMPTZ DEFAULT now(),
    UNIQUE (user_id, year, month)
);
CREATE INDEX IF NOT EXISTS idx_payroll_period ON payroll_records (year, month);


-- -------------------------------------------------------------
-- Analytics helpers: include HR and managers (they are staff too)
-- -------------------------------------------------------------
DROP FUNCTION IF EXISTS get_late_attendance_summary(DATE, DATE);
CREATE FUNCTION get_late_attendance_summary(p_start DATE, p_end DATE)
RETURNS TABLE (
    user_id UUID, full_name TEXT, employee_code TEXT, department TEXT,
    late_count BIGINT, present_count BIGINT, absent_count BIGINT,
    total_days BIGINT, late_percentage NUMERIC
) AS $$
BEGIN
    RETURN QUERY
    SELECT p.id, p.full_name, p.employee_code, p.department,
        COUNT(*) FILTER (WHERE a.status = 'late'),
        COUNT(*) FILTER (WHERE a.status = 'present'),
        COUNT(*) FILTER (WHERE a.status = 'absent'),
        COUNT(a.id) FILTER (WHERE a.status IN ('present', 'late', 'absent')),
        CASE WHEN COUNT(a.id) FILTER (WHERE a.status IN ('present', 'late')) = 0 THEN 0
             ELSE ROUND(COUNT(*) FILTER (WHERE a.status = 'late')::NUMERIC
                  / COUNT(a.id) FILTER (WHERE a.status IN ('present', 'late'))::NUMERIC * 100, 1) END
    FROM profiles p
    LEFT JOIN attendance a ON a.user_id = p.id AND a.attendance_date BETWEEN p_start AND p_end
    WHERE p.role <> 'founder' AND p.is_active = TRUE
    GROUP BY p.id, p.full_name, p.employee_code, p.department
    ORDER BY 5 DESC, p.full_name ASC;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- -------------------------------------------------------------
-- 11. SECURITY
-- The backend uses the service role, which bypasses RLS. The earlier
-- "Service role full access" policies had no role restriction, so they
-- opened these tables (including bank/PAN details) to every role.
-- RLS stays enabled with no policies = no direct access.
-- -------------------------------------------------------------
DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['employee_details', 'activity_logs', 'employee_documents', 'daily_reports',
                             'admin_notifications', 'user_notifications', 'attendance_corrections',
                             'policies', 'policy_acknowledgements', 'performance_reviews',
                             'salary_structures', 'payroll_records']
    LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('DROP POLICY IF EXISTS "Service role full access" ON %I', t);
    END LOOP;
END $$;
