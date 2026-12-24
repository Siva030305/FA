import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { Calendar, AlertTriangle, Coffee, Plus, Check, X, Ban } from 'lucide-react';
import { Modal, StatusBadge, StatCard, Tabs, ErrorAlert, fmtDate, statGrid, isHR } from './common';

const TYPE_META = {
  annual: { label: 'Annual Leave', icon: Calendar, color: 'var(--blue)', bg: 'var(--blue-light)' },
  sick: { label: 'Sick Leave', icon: AlertTriangle, color: 'var(--red)', bg: 'var(--red-light)' },
  casual: { label: 'Casual Leave', icon: Coffee, color: 'var(--amber)', bg: 'var(--amber-light)' },
};
const EMPTY = { leave_type: 'casual', start_date: '', end_date: '', reason: '', is_half_day: false, half_day_session: 'first_half' };

const fmtDays = (r) => `${Number(r.days_count)}d${r.is_half_day ? ` (${r.half_day_session === 'second_half' ? '2nd' : '1st'} half)` : ''}`;

/** The signed-in user's own leave: balances, requests, apply and cancel. */
export function MyLeaves({ onToast, onChanged }) {
  const [balance, setBalance] = useState(null);
  const [requests, setRequests] = useState([]);
  const [show, setShow] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const [b, r] = await Promise.all([api.getLeaveBalance().catch(() => null), api.getLeaveRequests('mine').catch(() => [])]);
    setBalance(b);
    setRequests(r || []);
  };
  useEffect(() => { load(); }, []);

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const payload = { ...form, end_date: form.is_half_day ? form.start_date : form.end_date };
      if (!payload.is_half_day) delete payload.half_day_session;
      const res = await api.applyLeave(payload);
      onToast?.(res.message || 'Leave request submitted');
      setShow(false);
      setForm(EMPTY);
      load();
      onChanged?.();
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };

  const cancel = async (req) => {
    if (!window.confirm(`Cancel your ${req.leave_type} leave from ${req.start_date} to ${req.end_date}?`)) return;
    try {
      await api.cancelLeave(req.id);
      onToast?.('Leave cancelled');
      load();
      onChanged?.();
    } catch (e) { alert(e.message); }
  };

  const today = new Date().toISOString().slice(0, 10);

  return (
    <div>
      <div style={statGrid}>
        {Object.entries(TYPE_META).map(([t, m]) => {
          const b = balance?.types?.[t];
          return (
            <StatCard key={t} icon={m.icon} label={m.label} color={m.color} bg={m.bg}
              value={<>{b ? b.available : '—'}<span style={{ fontSize: '0.75rem', color: 'var(--fg-4)', fontWeight: 400 }}> / {b ? b.total : '—'}</span></>}
              sub={b ? `${b.used} used${b.pending ? ` · ${b.pending} pending` : ''}` : null} />
          );
        })}
      </div>

      <div className="section-card">
        <div className="section-card-header">
          <div>
            <h3 className="section-card-title">My Leave Requests</h3>
            <p className="section-card-desc">Only working days are counted — weekends and holidays are skipped</p>
          </div>
          <button onClick={() => { setShow(true); setErr(''); }} className="btn btn-primary btn-sm"><Plus size={14} /><span>Apply for Leave</span></button>
        </div>
        <div className="data-table-container">
          <table className="data-table">
            <thead><tr><th>Type</th><th>Dates</th><th>Days</th><th>Reason</th><th>Status</th><th>Remarks</th><th></th></tr></thead>
            <tbody>
              {requests.length === 0 ? (
                <tr><td colSpan="7" className="empty-state">No leave applications yet.</td></tr>
              ) : requests.map((r) => (
                <tr key={r.id}>
                  <td style={{ fontWeight: 600, textTransform: 'capitalize' }}>{r.leave_type}</td>
                  <td>{fmtDate(r.start_date)}{r.end_date !== r.start_date && <> – {fmtDate(r.end_date)}</>}</td>
                  <td>{fmtDays(r)}</td>
                  <td style={{ color: 'var(--fg-3)', maxWidth: 240 }}>{r.reason}</td>
                  <td><StatusBadge status={r.status} /></td>
                  <td style={{ color: 'var(--fg-3)', fontSize: '0.8125rem' }}>{r.admin_remarks || '—'}</td>
                  <td>
                    {(r.status === 'pending' || (r.status === 'approved' && r.start_date > today)) && (
                      <button onClick={() => cancel(r)} className="btn btn-secondary btn-sm" title="Cancel request"><Ban size={13} /><span>Cancel</span></button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {show && (
        <Modal title="Apply for Leave" onClose={() => setShow(false)}>
          <ErrorAlert message={err} />
          <form onSubmit={submit}>
            <div className="form-group">
              <label className="form-label">Leave Type</label>
              <select className="form-input" value={form.leave_type} onChange={(e) => setForm({ ...form, leave_type: e.target.value })}>
                <option value="casual">Casual Leave {balance?.types?.casual ? `(${balance.types.casual.available} left)` : ''}</option>
                <option value="sick">Sick Leave {balance?.types?.sick ? `(${balance.types.sick.available} left)` : ''}</option>
                <option value="annual">Annual Leave {balance?.types?.annual ? `(${balance.types.annual.available} left)` : ''}</option>
                <option value="unpaid">Unpaid Leave (loss of pay)</option>
              </select>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem', marginBottom: 12 }}>
              <input type="checkbox" checked={form.is_half_day} onChange={(e) => setForm({ ...form, is_half_day: e.target.checked })} />
              Half day
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div className="form-group">
                <label className="form-label">{form.is_half_day ? 'Date' : 'Start Date'}</label>
                <input type="date" className="form-input" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} required />
              </div>
              {form.is_half_day ? (
                <div className="form-group">
                  <label className="form-label">Session</label>
                  <select className="form-input" value={form.half_day_session} onChange={(e) => setForm({ ...form, half_day_session: e.target.value })}>
                    <option value="first_half">First half</option>
                    <option value="second_half">Second half</option>
                  </select>
                </div>
              ) : (
                <div className="form-group">
                  <label className="form-label">End Date</label>
                  <input type="date" className="form-input" min={form.start_date} value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} required />
                </div>
              )}
            </div>
            <div className="form-group">
              <label className="form-label">Reason</label>
              <textarea className="form-input" rows={3} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} required minLength={3} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
              <button type="button" onClick={() => setShow(false)} className="btn btn-secondary">Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Submitting…' : 'Submit Request'}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

/** Approve/reject leave. scope 'team' for managers, 'all' for HR/Admin. */
export function LeaveApprovals({ user, scope, onToast, onChanged }) {
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState('pending');
  const [review, setReview] = useState(null);
  const [remarks, setRemarks] = useState('');

  const load = async () => setRows((await api.getLeaveRequests(scope).catch(() => [])) || []);
  useEffect(() => { load(); }, [scope]);

  const decide = async (status) => {
    try {
      await api.reviewLeave(review.id, { status, admin_remarks: remarks || null });
      onToast?.(`Leave ${status}`);
      setReview(null);
      setRemarks('');
      load();
      onChanged?.();
    } catch (e) { alert(e.message); }
  };

  const cancel = async (r) => {
    if (!window.confirm(`Cancel ${r.profiles?.full_name}'s approved leave? Used days go back to their balance.`)) return;
    try { await api.cancelLeave(r.id); onToast?.('Leave cancelled'); load(); onChanged?.(); } catch (e) { alert(e.message); }
  };

  const pending = rows.filter((r) => r.status === 'pending');
  const shown = filter === 'pending' ? pending : rows;

  return (
    <div className="section-card">
      <div className="section-card-header">
        <div>
          <h3 className="section-card-title">Leave Requests</h3>
          <p className="section-card-desc">{scope === 'team' ? 'Requests from your direct reports' : 'All employees'}</p>
        </div>
      </div>
      <Tabs active={filter} onChange={setFilter} tabs={[{ id: 'pending', label: 'Pending', count: pending.length }, { id: 'all', label: 'All' }]} />
      <div className="data-table-container">
        <table className="data-table">
          <thead><tr><th>Employee</th><th>Type</th><th>Dates</th><th>Days</th><th>Reason</th><th>Status</th><th style={{ width: 130 }}>Action</th></tr></thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan="7" className="empty-state">{filter === 'pending' ? 'Nothing waiting for review.' : 'No leave requests.'}</td></tr>
            ) : shown.map((r) => (
              <tr key={r.id}>
                <td><div style={{ fontWeight: 600 }}>{r.profiles?.full_name || 'Staff'}</div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>{r.profiles?.employee_code} · {r.profiles?.department}</div></td>
                <td style={{ textTransform: 'capitalize', fontWeight: 600 }}>{r.leave_type}</td>
                <td>{fmtDate(r.start_date)}{r.end_date !== r.start_date && <> – {fmtDate(r.end_date)}</>}</td>
                <td>{fmtDays(r)}</td>
                <td style={{ color: 'var(--fg-3)', maxWidth: 220 }}>{r.reason}</td>
                <td><StatusBadge status={r.status} /></td>
                <td>
                  {r.status === 'pending' && r.user_id !== user.id ? (
                    <button onClick={() => { setReview(r); setRemarks(''); }} className="btn btn-primary btn-sm">Review</button>
                  ) : r.status === 'approved' && isHR(user) ? (
                    <button onClick={() => cancel(r)} className="btn btn-secondary btn-sm"><Ban size={13} /><span>Cancel</span></button>
                  ) : <span style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {review && (
        <Modal title="Review leave request" subtitle={`${review.profiles?.full_name} · ${review.leave_type} · ${fmtDays(review)}`} onClose={() => setReview(null)}>
          <p style={{ fontSize: '0.875rem', marginBottom: 6 }}><strong>Dates:</strong> {fmtDate(review.start_date)} – {fmtDate(review.end_date)}</p>
          <p style={{ fontSize: '0.875rem', marginBottom: 14, color: 'var(--fg-2)' }}><strong>Reason:</strong> {review.reason}</p>
          <div className="form-group">
            <label className="form-label">Remarks (optional)</label>
            <textarea className="form-input" rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button onClick={() => decide('rejected')} className="btn btn-danger"><X size={14} /><span>Reject</span></button>
            <button onClick={() => decide('approved')} className="btn btn-success"><Check size={14} /><span>Approve</span></button>
          </div>
        </Modal>
      )}
    </div>
  );
}
