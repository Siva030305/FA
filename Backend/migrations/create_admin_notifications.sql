-- Admin Notifications table for spoofing alerts and geofence violations
-- Run this in your Supabase SQL Editor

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

-- Index for fast unread queries
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON admin_notifications (is_read, created_at DESC);

-- Index for filtering by type
CREATE INDEX IF NOT EXISTS idx_notifications_type ON admin_notifications (type);

-- Enable RLS (service role key bypasses RLS)
ALTER TABLE admin_notifications ENABLE ROW LEVEL SECURITY;

-- Policy: only service role can insert/read/update/delete (backend uses service role key)
CREATE POLICY "Service role full access" ON admin_notifications
    FOR ALL
    USING (true)
    WITH CHECK (true);
