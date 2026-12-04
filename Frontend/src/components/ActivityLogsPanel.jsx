import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import {
  UserPlus, UserCog, ScanFace, Coffee, Check, X, FileUp, FileX,
  KeyRound, ClipboardList, UserCheck, Image, Activity, Search, RefreshCw,
} from 'lucide-react';

const ACTION_META = {
  employee_created:      { label: 'Employee Created',   icon: UserPlus,      tone: 'blue' },
  employee_updated:      { label: 'Employee Updated',   icon: UserCog,       tone: 'blue' },
  face_enrolled:         { label: 'Face Enrolled',      icon: ScanFace,      tone: 'green' },
  leave_requested:       { label: 'Leave Requested',    icon: Coffee,        tone: 'amber' },
  leave_approved:        { label: 'Leave Approved',     icon: Check,         tone: 'green' },
  leave_rejected:        { label: 'Leave Rejected',     icon: X,             tone: 'red' },
  document_upload:       { label: 'Document Uploaded',  icon: FileUp,        tone: 'blue' },
  document_delete:       { label: 'Document Deleted',   icon: FileX,         tone: 'red' },
  password_reset:        { label: 'Password Reset',     icon: KeyRound,      tone: 'amber' },
  daily_report_submit:   { label: 'Daily Report',       icon: ClipboardList, tone: 'blue' },
  profile_completed:     { label: 'Profile Completed',  icon: UserCheck,     tone: 'green' },
  profile_updated:       { label: 'Profile Updated',    icon: UserCog,       tone: 'blue' },
  logo_updated:          { label: 'Logo Updated',       icon: Image,         tone: 'blue' },
  logo_removed:          { label: 'Logo Removed',       icon: Image,         tone: 'red' },
};

const TONES = {
  blue:  { bg: 'var(--blue-light)',  fg: 'var(--blue)' },
  green: { bg: 'var(--green-light)', fg: 'var(--green)' },
  amber: { bg: 'var(--amber-light)', fg: 'var(--amber-dark)' },
  red:   { bg: 'var(--red-light)',   fg: 'var(--red)' },
};

const relativeTime = (iso) => {
  if (!iso) return '—';
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
};

const PAGE_SIZE = 50;

export default function ActivityLogsPanel() {
  const [logs, setLogs] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const load = async (p = page) => {
    setLoading(true);
    try {
      const res = await api.getActivityLogs(PAGE_SIZE, p * PAGE_SIZE);
      setLogs(res.logs || []);
      setTotal(res.total || 0);
    } catch {
      setLogs([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(page); }, [page]);

  const filtered = logs.filter((l) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      l.description?.toLowerCase().includes(q) ||
      l.actor_name?.toLowerCase().includes(q) ||
      ACTION_META[l.action]?.label.toLowerCase().includes(q) ||
      l.action?.toLowerCase().includes(q)
    );
  });

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="section-card">
      <div className="section-card-header">
        <div>
          <h3 className="section-card-title">Activity Log</h3>
          <p className="section-card-desc">
            {total > 0 ? `${total} recorded action(s)` : 'Audit trail of admin and employee actions'}
          </p>
        </div>
        <button onClick={() => load(page)} className="btn btn-secondary btn-sm">
          <RefreshCw size={14} /> <span>Refresh</span>
        </button>
      </div>

      <div className="input-group" style={{ marginBottom: 16, maxWidth: 360 }}>
        <Search size={16} className="input-icon" />
        <input
          type="text"
          className="form-input"
          placeholder="Search activity..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {loading ? (
        <div className="empty-state">Loading activity...</div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          {logs.length === 0 ? 'No activity recorded yet.' : 'No entries match your search.'}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {filtered.map((log) => {
            const meta = ACTION_META[log.action] || { label: log.action, icon: Activity, tone: 'blue' };
            const tone = TONES[meta.tone] || TONES.blue;
            const Icon = meta.icon;
            return (
              <div
                key={log.id}
                style={{
                  display: 'flex', gap: 12, alignItems: 'flex-start', padding: '12px 4px',
                  borderBottom: '1px solid var(--border)',
                }}
              >
                <div
                  style={{
                    width: 34, height: 34, borderRadius: '50%', display: 'flex', alignItems: 'center',
                    justifyContent: 'center', flexShrink: 0, background: tone.bg, color: tone.fg,
                  }}
                >
                  <Icon size={16} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="badge" style={{ background: tone.bg, color: tone.fg, fontSize: '0.6875rem' }}>
                      {meta.label}
                    </span>
                    <span style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>
                      {relativeTime(log.created_at)}
                    </span>
                  </div>
                  <p style={{ fontSize: '0.875rem', color: 'var(--fg)', margin: '4px 0 0', lineHeight: 1.4 }}>
                    {log.description}
                  </p>
                  <div style={{ fontSize: '0.75rem', color: 'var(--fg-4)', marginTop: 2 }}>
                    by {log.actor_name || 'System'}
                    {log.actor_role ? ` (${log.actor_role})` : ''}
                    {log.created_at ? ` · ${new Date(log.created_at).toLocaleString()}` : ''}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, marginTop: 20 }}>
          <button
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            className="btn btn-secondary btn-sm"
            disabled={page === 0}
          >
            Previous
          </button>
          <span style={{ fontSize: '0.8125rem', color: 'var(--fg-3)' }}>
            Page {page + 1} of {totalPages}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            className="btn btn-secondary btn-sm"
            disabled={page >= totalPages - 1}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
