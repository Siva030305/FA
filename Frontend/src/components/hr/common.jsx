import React from 'react';
import { X } from 'lucide-react';

export const HR_ROLES = ['founder', 'hr'];
export const isHR = (user) => HR_ROLES.includes(user?.role);
export const isManager = (user) => user?.role === 'manager';
export const ROLE_LABEL = { founder: 'Admin', hr: 'HR', manager: 'Manager', employee: 'Employee' };

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

export const inr = (v) =>
  `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const fmtDate = (d) =>
  d ? new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export const fmtTime = (ts) =>
  ts ? new Date(ts).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—';

export const fmtDateTime = (ts) => (ts ? new Date(ts).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

export const fmtMinutes = (m) => {
  if (m === null || m === undefined) return '—';
  const n = Math.max(0, Math.round(m));
  return `${Math.floor(n / 60)}h ${String(n % 60).padStart(2, '0')}m`;
};

export const workedMinutes = (rec) =>
  rec?.check_in_time && rec?.check_out_time
    ? (new Date(rec.check_out_time) - new Date(rec.check_in_time)) / 60000
    : null;

const STATUS_BADGE = {
  approved: 'present', present: 'present', acknowledged: 'present', paid: 'present', finalized: 'on',
  rejected: 'absent', absent: 'absent', cancelled: 'holiday',
  pending: 'leave', draft: 'leave', submitted: 'on', on_leave: 'leave',
  late: 'late', holiday: 'holiday', half_day: 'late',
};

export function StatusBadge({ status }) {
  return (
    <span className={`badge badge-${STATUS_BADGE[status] || 'leave'}`} style={{ textTransform: 'capitalize' }}>
      {String(status || '').replace('_', ' ')}
    </span>
  );
}

export function Modal({ title, subtitle, onClose, children, width = 520 }) {
  return (
    <div className="modal-overlay">
      <div className="modal-content" style={{ maxWidth: width, maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="modal-header">
          <div>
            <h3 className="modal-title">{title}</h3>
            {subtitle && <p style={{ fontSize: '0.75rem', color: 'var(--fg-3)' }}>{subtitle}</p>}
          </div>
          <button onClick={onClose} className="btn btn-ghost btn-icon" type="button"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Tabs({ tabs, active, onChange }) {
  return (
    <div style={{ display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
      {tabs.map((t) => (
        <button key={t.id} type="button" onClick={() => onChange(t.id)}
          className={`btn btn-sm ${active === t.id ? 'btn-primary' : 'btn-secondary'}`}>
          {t.label}{t.count ? ` (${t.count})` : ''}
        </button>
      ))}
    </div>
  );
}

export function StatCard({ icon: Icon, label, value, color = 'var(--blue)', bg = 'var(--blue-light)', sub }) {
  return (
    <div className="stat-card">
      <div className="stat-card-icon" style={{ background: bg, color }}>{Icon && <Icon size={20} />}</div>
      <div>
        <div className="stat-card-label">{label}</div>
        <div className="stat-card-value" style={{ color }}>{value}</div>
        {sub && <div style={{ fontSize: '0.6875rem', color: 'var(--fg-4)' }}>{sub}</div>}
      </div>
    </div>
  );
}

export function ErrorAlert({ message }) {
  if (!message) return null;
  return <div className="alert alert-error" style={{ marginBottom: 14 }}><span>{message}</span></div>;
}

export const statGrid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 16, marginBottom: 24 };
