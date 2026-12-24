import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { Search, Mail, Phone, Bell, CalendarDays, KeyRound, LogOut } from 'lucide-react';
import { ErrorAlert, ROLE_LABEL, fmtDate, fmtDateTime } from './common';

export function DirectoryPanel() {
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('');
  useEffect(() => { api.getDirectory().then((r) => setRows(r || [])).catch(() => setRows([])); }, []);
  const depts = [...new Set(rows.map((r) => r.department).filter(Boolean))].sort();
  const needle = q.trim().toLowerCase();
  const shown = rows.filter((r) => (!dept || r.department === dept) && (!needle ||
    [r.full_name, r.employee_code, r.designation, r.department, r.email].some((v) => (v || '').toLowerCase().includes(needle))));
  return (
    <div className="section-card">
      <div className="section-card-header">
        <div><h3 className="section-card-title">Employee Directory</h3><p className="section-card-desc">{rows.length} people</p></div>
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: 12, color: 'var(--fg-4)' }} />
          <input className="form-input" style={{ paddingLeft: 30 }} placeholder="Search name, ID, role…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="form-input" style={{ width: 200 }} value={dept} onChange={(e) => setDept(e.target.value)}>
          <option value="">All departments</option>
          {depts.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 12 }}>
        {shown.map((p) => (
          <div key={p.id} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 14, display: 'flex', gap: 12 }}>
            <div className="profile-avatar" style={{ width: 42, height: 42, fontSize: '0.9375rem', flexShrink: 0 }}>{(p.full_name || '?')[0].toUpperCase()}</div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: '0.875rem' }}>{p.full_name}</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--fg-3)' }}>{p.designation || ROLE_LABEL[p.role]} · {p.department || '—'}</div>
              {p.manager_name && <div style={{ fontSize: '0.6875rem', color: 'var(--fg-4)' }}>Reports to {p.manager_name}</div>}
              <div style={{ fontSize: '0.75rem', marginTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
                {p.email && <a href={`mailto:${p.email}`} style={{ color: 'var(--blue)', overflow: 'hidden', textOverflow: 'ellipsis' }}><Mail size={11} style={{ verticalAlign: -1 }} /> {p.email}</a>}
                {p.phone && <span style={{ color: 'var(--fg-3)' }}><Phone size={11} style={{ verticalAlign: -1 }} /> {p.phone}</span>}
              </div>
            </div>
          </div>
        ))}
        {shown.length === 0 && <div className="empty-state">No matches.</div>}
      </div>
    </div>
  );
}

export function HolidayCalendar() {
  const [rows, setRows] = useState([]);
  useEffect(() => { api.getHolidays().then((r) => setRows(r || [])).catch(() => setRows([])); }, []);
  const today = new Date().toISOString().slice(0, 10);
  const year = new Date().getFullYear();
  const thisYear = rows.filter((h) => h.holiday_date.startsWith(String(year)) || h.holiday_date >= today);
  const next = thisYear.find((h) => h.holiday_date >= today);
  return (
    <div className="section-card">
      <div className="section-card-header">
        <div><h3 className="section-card-title">Holiday Calendar</h3>
          <p className="section-card-desc">{next ? `Next holiday: ${next.title} on ${fmtDate(next.holiday_date)}` : 'No upcoming holidays scheduled'}</p></div>
      </div>
      <div className="data-table-container">
        <table className="data-table">
          <thead><tr><th>Date</th><th>Day</th><th>Holiday</th><th>Details</th></tr></thead>
          <tbody>
            {thisYear.length === 0 ? <tr><td colSpan="4" className="empty-state">No holidays published yet.</td></tr> : thisYear.map((h) => (
              <tr key={h.id} style={{ opacity: h.holiday_date < today ? 0.5 : 1 }}>
                <td style={{ fontWeight: 600 }}><CalendarDays size={13} style={{ verticalAlign: -2, marginRight: 6, color: 'var(--blue)' }} />{fmtDate(h.holiday_date)}</td>
                <td>{new Date(`${h.holiday_date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' })}</td>
                <td style={{ fontWeight: 600 }}>{h.title}</td>
                <td style={{ color: 'var(--fg-3)' }}>{h.description || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Bell with the signed-in user's own notifications (leave decisions, payslips, policies…). */
export function UserNotificationBell({ onNavigate }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [count, setCount] = useState(0);

  const refreshCount = () => api.getMyUnreadCount().then((r) => setCount(r.count || 0)).catch(() => {});
  useEffect(() => {
    refreshCount();
    const t = setInterval(refreshCount, 60000);
    return () => clearInterval(t);
  }, []);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next) setItems((await api.getMyNotifications(30).catch(() => [])) || []);
  };
  const clickItem = async (n) => {
    if (!n.is_read) {
      await api.markMyNotificationRead(n.id).catch(() => {});
      setItems((xs) => xs.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)));
      setCount((c) => Math.max(0, c - 1));
    }
    if (n.link_tab && onNavigate) { onNavigate(n.link_tab); setOpen(false); }
  };
  const readAll = async () => {
    await api.markAllMyNotificationsRead().catch(() => {});
    setItems((xs) => xs.map((x) => ({ ...x, is_read: true })));
    setCount(0);
  };

  return (
    <div style={{ position: 'relative' }}>
      <button onClick={toggle} className="btn btn-ghost btn-icon" title="My notifications" style={{ position: 'relative' }}>
        <Bell size={18} />
        {count > 0 && (
          <span style={{ position: 'absolute', top: 2, right: 2, minWidth: 18, height: 18, borderRadius: 9, background: 'var(--red)', color: '#fff', fontSize: '0.625rem', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 4px' }}>
            {count > 9 ? '9+' : count}
          </span>
        )}
      </button>
      {open && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 90 }} onClick={() => setOpen(false)} />
          <div style={{ position: 'absolute', right: 0, top: '100%', marginTop: 8, width: 360, maxHeight: 460, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, boxShadow: '0 12px 40px rgba(0,0,0,0.12)', zIndex: 100, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: '0.9375rem' }}>Notifications</strong>
              {count > 0 && <button onClick={readAll} className="btn btn-ghost btn-sm" style={{ fontSize: '0.75rem' }}>Mark all read</button>}
            </div>
            <div style={{ overflowY: 'auto', flex: 1 }}>
              {items.length === 0 ? (
                <div style={{ padding: 28, textAlign: 'center', color: 'var(--fg-4)', fontSize: '0.8125rem' }}>You're all caught up</div>
              ) : items.map((n) => (
                <div key={n.id} onClick={() => clickItem(n)} style={{ padding: '11px 16px', borderBottom: '1px solid var(--border)', cursor: 'pointer', background: n.is_read ? 'transparent' : 'var(--blue-light)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ fontWeight: n.is_read ? 500 : 700, fontSize: '0.8125rem' }}>{n.title}</span>
                    {!n.is_read && <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--blue)', flexShrink: 0, marginTop: 4 }} />}
                  </div>
                  <p style={{ fontSize: '0.75rem', color: 'var(--fg-3)', margin: '2px 0 0', lineHeight: 1.4 }}>{n.message}</p>
                  <div style={{ fontSize: '0.6875rem', color: 'var(--fg-4)', marginTop: 3 }}>{fmtDateTime(n.created_at)}</div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/** Shown after sign-in when HR created the account with a temporary password. */
export function ChangePasswordScreen({ user, forced, onDone, onLogout, onCancel }) {
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    if (form.next.length < 8) { setErr('New password must be at least 8 characters'); return; }
    if (form.next !== form.confirm) { setErr('The new passwords do not match'); return; }
    if (form.next === form.current) { setErr('Choose a password different from the current one'); return; }
    setBusy(true);
    try { await api.changePassword(form.current, form.next); onDone(); } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };
  const card = (
    <div className="login-card" style={{ width: '100%', maxWidth: 420 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <KeyRound size={20} style={{ color: 'var(--blue)' }} />
        <h2 className="signin-title" style={{ margin: 0 }}>{forced ? 'Set your password' : 'Change password'}</h2>
      </div>
      <p style={{ fontSize: '0.8125rem', color: 'var(--fg-3)', marginBottom: 16 }}>
        {forced ? `Welcome${user?.full_name ? `, ${user.full_name.split(' ')[0]}` : ''}! Replace the temporary password HR gave you.` : 'Use at least 8 characters.'}
      </p>
      <ErrorAlert message={err} />
      <form onSubmit={submit}>
        <div className="form-group"><label className="form-label">{forced ? 'Temporary password' : 'Current password'}</label>
          <input type="password" className="form-input" autoComplete="current-password" required value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} /></div>
        <div className="form-group"><label className="form-label">New password</label>
          <input type="password" className="form-input" autoComplete="new-password" required minLength={8} value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} /></div>
        <div className="form-group"><label className="form-label">Confirm new password</label>
          <input type="password" className="form-input" autoComplete="new-password" required value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} /></div>
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
        {forced ? (
          <button type="button" className="btn btn-ghost btn-block" style={{ marginTop: 8 }} onClick={onLogout}><LogOut size={14} /><span>Sign out</span></button>
        ) : (
          <button type="button" className="btn btn-ghost btn-block" style={{ marginTop: 8 }} onClick={onCancel}>Cancel</button>
        )}
      </form>
    </div>
  );
  if (!forced) return <div className="modal-overlay">{card}</div>;
  return <div className="login-bg"><div className="login-center">{card}</div></div>;
}
