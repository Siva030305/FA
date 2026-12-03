-- =============================================================
-- Run this ENTIRE script in your Supabase SQL Editor
-- It fixes the attendance table and creates notifications table
-- =============================================================

-- 1. Add missing columns to attendance table (safe — skips if they exist)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='attendance' AND column_name='check_in_lat') THEN
        ALTER TABLE attendance ADD COLUMN check_in_lat DOUBLE PRECISION;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='attendance' AND column_name='check_in_lng') THEN
        ALTER TABLE attendance ADD COLUMN check_in_lng DOUBLE PRECISION;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='attendance' AND column_name='is_inside_geofence') THEN
        ALTER TABLE attendance ADD COLUMN is_inside_geofence BOOLEAN DEFAULT TRUE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='attendance' AND column_name='distance_from_office_meters') THEN
        ALTER TABLE attendance ADD COLUMN distance_from_office_meters DOUBLE PRECISION;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='attendance' AND column_name='liveness_score') THEN
        ALTER TABLE attendance ADD COLUMN liveness_score DOUBLE PRECISION;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='attendance' AND column_name='match_similarity') THEN
        ALTER TABLE attendance ADD COLUMN match_similarity DOUBLE PRECISION;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='attendance' AND column_name='snapshot_path') THEN
        ALTER TABLE attendance ADD COLUMN snapshot_path TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='attendance' AND column_name='remarks') THEN
        ALTER TABLE attendance ADD COLUMN remarks TEXT;
    END IF;
END $$;


-- 2. Drop old function (return type changed, CREATE OR REPLACE can't handle that)
DROP FUNCTION IF EXISTS record_employee_check_in(UUID, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, BOOLEAN, DOUBLE PRECISION, DOUBLE PRECISION, TEXT);

CREATE OR REPLACE FUNCTION record_employee_check_in(
    p_user_id UUID,
    p_lat DOUBLE PRECISION,
    p_lng DOUBLE PRECISION,
    p_distance DOUBLE PRECISION,
    p_is_inside_geofence BOOLEAN,
    p_liveness_score DOUBLE PRECISION,
    p_match_similarity DOUBLE PRECISION,
    p_snapshot_path TEXT DEFAULT NULL
)
RETURNS TABLE(final_status TEXT, is_late BOOLEAN, check_in_time TIMESTAMPTZ) AS $$
DECLARE
    v_today DATE := CURRENT_DATE;
    v_now TIMESTAMPTZ := NOW();
    v_work_start TIME := '09:00:00';
    v_grace INT := 15;
    v_cutoff TIME;
    v_status TEXT := 'present';
    v_is_late BOOLEAN := FALSE;
    v_remarks TEXT := NULL;
    v_existing_status TEXT := NULL;
BEGIN
    -- Get shift settings
    SELECT work_start_time::TIME, grace_period_minutes
    INTO v_work_start, v_grace
    FROM company_settings LIMIT 1;

    v_cutoff := v_work_start + (v_grace || ' minutes')::INTERVAL;

    -- Determine if late
    IF v_now::TIME > v_cutoff THEN
        v_status := 'late';
        v_is_late := TRUE;
    END IF;

    -- Build remarks for violations
    IF NOT p_is_inside_geofence THEN
        v_remarks := 'Outside geofence (' || ROUND(p_distance::NUMERIC, 1) || 'm)';
    END IF;

    -- Check if already checked in today
    SELECT status INTO v_existing_status FROM attendance
    WHERE user_id = p_user_id AND attendance_date = v_today
    LIMIT 1;

    IF v_existing_status IS NOT NULL AND v_existing_status != 'absent' THEN
        -- Already checked in today — record as checkout
        UPDATE attendance SET
            check_out_time = v_now,
            remarks = COALESCE(v_remarks, remarks)
        WHERE user_id = p_user_id AND attendance_date = v_today;
        v_status := v_existing_status;
        v_is_late := (v_existing_status = 'late');
    ELSE
        -- Insert or update (upsert): handles both new records and absent→present conversion
        INSERT INTO attendance (
            user_id, attendance_date, status, check_in_time,
            check_in_lat, check_in_lng,
            distance_from_office_meters, is_inside_geofence,
            liveness_score, match_similarity, snapshot_path, remarks
        ) VALUES (
            p_user_id, v_today, v_status, v_now,
            p_lat, p_lng,
            p_distance, p_is_inside_geofence,
            p_liveness_score, p_match_similarity, p_snapshot_path, v_remarks
        )
        ON CONFLICT (user_id, attendance_date) DO UPDATE SET
            status = EXCLUDED.status,
            check_in_time = EXCLUDED.check_in_time,
            check_in_lat = EXCLUDED.check_in_lat,
            check_in_lng = EXCLUDED.check_in_lng,
            distance_from_office_meters = EXCLUDED.distance_from_office_meters,
            is_inside_geofence = EXCLUDED.is_inside_geofence,
            liveness_score = EXCLUDED.liveness_score,
            match_similarity = EXCLUDED.match_similarity,
            snapshot_path = EXCLUDED.snapshot_path,
            remarks = COALESCE(EXCLUDED.remarks, attendance.remarks);
    END IF;

    RETURN QUERY SELECT v_status, v_is_late, v_now;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- 3. Create admin_notifications table
CREATE TABLE IF NOT EXISTS admin_notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    type TEXT NOT NULL CHECK (type IN ('spoofing_alert', 'geofence_violation', 'system')),
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    employee_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
    metadata JSONB DEFAULT '{}',
    is_read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_unread ON admin_notifications (is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_type ON admin_notifications (type);

ALTER TABLE admin_notifications ENABLE ROW LEVEL SECURITY;

-- Allow service role full access (backend uses service role key)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'admin_notifications' AND policyname = 'Service role full access'
    ) THEN
        CREATE POLICY "Service role full access" ON admin_notifications FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;


-- 4. Add check_out_time column to attendance if missing
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='attendance' AND column_name='check_out_time') THEN
        ALTER TABLE attendance ADD COLUMN check_out_time TIMESTAMPTZ;
    END IF;
END $$;
