import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { CheckCircle, Clock, XCircle, Coffee, Timer, Plus, Check, X, Ban, Edit3 } from 'lucide-react';
import {
  Modal, StatusBadge, StatCard, Tabs, ErrorAlert, MONTHS, fmtDate, fmtTime, fmtMinutes,
  workedMinutes, statGrid,
} from './common';

const monthRange = (y, m) => {
  const start = `${y}-${String(m).padStart(2, '0')}-01`;
  const end = new Date(y, m, 0).getDate();
  return [start, `${y}-${String(m).padStart(2, '0')}-${end}`];
};

/** Employee's own attendance: monthly summary, day log with check-in/out and hours, corrections. */
export function MyAttendance({ onToast }) {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [summary, setSummary] = useState(null);
  const [rows, setRows] = useState([]);
  const [corrections, setCorrections] = useState([]);
  const [fixDate, setFixDate] = useState(null);

  const load = async () => {
    const [s, e] = monthRange(year, month);
    const [sum, hist, corr] = await Promise.all([
      api.getAttendanceSummary({ year, month }).catch(() => null),
      api.getAttendanceHistory(s, e).catch(() => []),
      api.getCorrections('mine').catch(() => []),
    ]);
    setSummary(sum);
    setRows(hist || []);
    setCorrections(corr || []);
  };
  useEffect(() => { load(); }, [year, month]);

  const cancelCorrection = async (id) => {
    try { await api.cancelCorrection(id); onToast?.('Correction request cancelled'); load(); } catch (e) { alert(e.message); }
  };

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, alignItems: 'center', flexWrap: 'wrap' }}>
        <select className="form-input" style={{ width: 150 }} value={month} onChange={(e) => setMonth(Number(e.target.value))}>
          {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
        <select className="form-input" style={{ width: 110 }} value={year} onChange={(e) => setYear(Number(e.target.value))}>
          {[0, 1, 2].map((d) => <option key={d} value={now.getFullYear() - d}>{now.getFullYear() - d}</option>)}
        </select>
        <button className="btn btn-secondary btn-sm" style={{ marginLeft: 'auto' }} onClick={() => setFixDate(new Date().toISOString().slice(0, 10))}>
          <Edit3 size={14} /><span>Request correction</span>
        </button>
      </div>

      <div style={statGrid}>
        <StatCard icon={CheckCircle} label="Present" value={summary?.present ?? '—'} color="var(--green)" bg="var(--green-light)"
          sub={summary ? `of ${summary.elapsed_working_days} working days so far` : null} />
        <StatCard icon={Clock} label="Late" value={summary?.late ?? '—'} color="var(--amber)" bg="var(--amber-light)" />
        <StatCard icon={XCircle} label="Absent" value={summary?.absent ?? '—'} color="var(--red)" bg="var(--red-light)" />
        <StatCard icon={Coffee} label="On leave" value={summary?.on_leave ?? '—'} />
        <StatCard icon={Timer} label="Avg. hours / day" value={summary ? fmtMinutes(summary.avg_worked_minutes) : '—'}
          sub={summary ? `${fmtMinutes(summary.total_worked_minutes)} this month` : null} />
      </div>

      <div className="section-card" style={{ marginBottom: 20 }}>
        <div className="section-card-header">
          <div>
            <h3 className="section-card-title">Attendance — {MONTHS[month - 1]} {year}</h3>
            <p className="section-card-desc">Scan your face once to check in and again before leaving to check out</p>
          </div>
        </div>
        <div className="data-table-container">
          <table className="data-table">
            <thead><tr><th>Date</th><th>Status</th><th>Check-in</th><th>Check-out</th><th>Hours</th><th>Remarks</th><th></th></tr></thead>
            <tbody>
              {rows.length === 0 ? (
                <tr><td colSpan="7" className="empty-state">No records this month.</td></tr>
              ) : rows.map((r) => (
                <tr key={r.id}>
                  <td style={{ fontWeight: 600 }}>{fmtDate(r.attendance_date)}</td>
                  <td><StatusBadge status={r.status} /></td>
                  <td>{fmtTime(r.check_in_time)}</td>
                  <td>{fmtTime(r.check_out_time)}</td>
                  <td>{fmtMinutes(workedMinutes(r))}</td>
                  <td style={{ color: 'var(--fg-3)', fontSize: '0.8125rem' }}>{r.remarks || '—'}</td>
                  <td>
                    {(r.status === 'absent' || !r.check_out_time) && (
                      <button className="btn btn-ghost btn-sm" onClick={() => setFixDate(r.attendance_date)} title="Request a correction">
                        <Edit3 size={13} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="section-card">
        <div className="section-card-header">
          <div>
            <h3 className="section-card-title">My Correction Requests</h3>
            <p className="section-card-desc">Forgot to check in or out? Ask your manager to fix the record.</p>
          </div>
        </div>
        <div className="data-table-container">
          <table className="data-table">
            <thead><tr><th>Date</th><th>Check-in</th><th>Check-out</th><th>Reason</th><th>Status</th><th>Remarks</th><th></th></tr></thead>
            <tbody>
              {corrections.length === 0 ? (
                <tr><td colSpan="7" className="empty-state">No correction requests.</td></tr>
              ) : corrections.map((c) => (
                <tr key={c.id}>
                  <td style={{ fontWeight: 600 }}>{fmtDate(c.attendance_date)}</td>
                  <td>{fmtTime(c.requested_check_in)}</td>
                  <td>{fmtTime(c.requested_check_out)}</td>
                  <td style={{ color: 'var(--fg-3)', maxWidth: 240 }}>{c.reason}</td>
                  <td><StatusBadge status={c.status} /></td>
                  <td style={{ color: 'var(--fg-3)', fontSize: '0.8125rem' }}>{c.reviewer_remarks || '—'}</td>
                  <td>{c.status === 'pending' && (
                    <button className="btn btn-secondary btn-sm" onClick={() => cancelCorrection(c.id)}><Ban size={13} /><span>Cancel</span></button>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {fixDate && (
        <CorrectionModal date={fixDate} existing={rows.find((r) => r.attendance_date === fixDate)}
          onClose={() => setFixDate(null)} onDone={() => { setFixDate(null); onToast?.('Correction request sent'); load(); }} />
      )}
    </div>
  );
}

const toHHMM = (ts) => (ts ? new Date(ts).toTimeString().slice(0, 5) : '');

function CorrectionModal({ date, existing, onClose, onDone }) {
  const [form, setForm] = useState({
    attendance_date: date,
    check_in: toHHMM(existing?.check_in_time),
    check_out: toHHMM(existing?.check_out_time),
    reason: '',
  });
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    try {
      await api.submitCorrection({ ...form, check_in: form.check_in || null, check_out: form.check_out || null });
      onDone();
    } catch (e2) { setErr(e2.message); }
  };
  return (
    <Modal title="Request attendance correction" subtitle="Times are in company local time" onClose={onClose}>
      <ErrorAlert message={err} />
      <form onSubmit={submit}>
        <div className="form-group">
          <label className="form-label">Date</label>
          <input type="date" className="form-input" max={new Date().toISOString().slice(0, 10)} value={form.attendance_date}
            onChange={(e) => setForm({ ...form, attendance_date: e.target.value })} required />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className="form-group">
            <label className="form-label">Correct check-in</label>
            <input type="time" className="form-input" value={form.check_in} onChange={(e) => setForm({ ...form, check_in: e.target.value })} />
          </div>
          <div className="form-group">
            <label className="form-label">Correct check-out</label>
            <input type="time" className="form-input" value={form.check_out} onChange={(e) => setForm({ ...form, check_out: e.target.value })} />
          </div>
        </div>
        <div className="form-group">
          <label className="form-label">Reason</label>
          <textarea className="form-input" rows={3} minLength={5} required value={form.reason}
            onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="e.g. Face scan failed at the kiosk; I arrived at 9:05" />
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary"><Plus size={14} /><span>Send request</span></button>
        </div>
      </form>
    </Modal>
  );
}

/** Managers/HR review correction requests. */
export function CorrectionApprovals({ user, scope, onToast }) {
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState('pending');
  const load = async () => setRows((await api.getCorrections(scope).catch(() => [])) || []);
  useEffect(() => { load(); }, [scope]);

  const decide = async (c, status) => {
    const remarks = status === 'rejected' ? window.prompt('Reason for rejecting (optional):') : null;
    if (status === 'rejected' && remarks === null) return; // prompt dismissed
    try {
      await api.reviewCorrection(c.id, { status, remarks: remarks || null });
      onToast?.(`Correction ${status}`);
      load();
    } catch (e) { alert(e.message); }
  };

  const pending = rows.filter((r) => r.status === 'pending');
  const shown = filter === 'pending' ? pending : rows;
  return (
    <div className="section-card">
      <div className="section-card-header">
        <div>
          <h3 className="section-card-title">Attendance Corrections</h3>
          <p className="section-card-desc">Approving updates the employee's attendance for that day</p>
        </div>
      </div>
      <Tabs active={filter} onChange={setFilter} tabs={[{ id: 'pending', label: 'Pending', count: pending.length }, { id: 'all', label: 'All' }]} />
      <div className="data-table-container">
        <table className="data-table">
          <thead><tr><th>Employee</th><th>Date</th><th>Check-in</th><th>Check-out</th><th>Reason</th><th>Status</th><th style={{ width: 100 }}>Action</th></tr></thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan="7" className="empty-state">{filter === 'pending' ? 'Nothing waiting for review.' : 'No requests.'}</td></tr>
            ) : shown.map((c) => (
              <tr key={c.id}>
                <td><div style={{ fontWeight: 600 }}>{c.profiles?.full_name}</div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>{c.profiles?.employee_code}</div></td>
                <td>{fmtDate(c.attendance_date)}</td>
                <td>{fmtTime(c.requested_check_in)}</td>
                <td>{fmtTime(c.requested_check_out)}</td>
                <td style={{ color: 'var(--fg-3)', maxWidth: 260 }}>{c.reason}</td>
                <td><StatusBadge status={c.status} /></td>
                <td>{c.status === 'pending' && c.user_id !== user.id ? (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button className="btn btn-success btn-sm btn-icon" title="Approve" onClick={() => decide(c, 'approved')}><Check size={14} /></button>
                    <button className="btn btn-danger btn-sm btn-icon" title="Reject" onClick={() => decide(c, 'rejected')}><X size={14} /></button>
                  </div>
                ) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Manager's team today. */
export function TeamToday() {
  const [data, setData] = useState(null);
  useEffect(() => { api.getMyTeam().then(setData).catch(() => setData({ members: [] })); }, []);
  const members = data?.members || [];
  const count = (s) => members.filter((m) => m.today?.status === s).length;
  return (
    <div>
      <div style={statGrid}>
        <StatCard icon={CheckCircle} label="Team size" value={members.length} />
        <StatCard icon={CheckCircle} label="Present" value={count('present')} color="var(--green)" bg="var(--green-light)" />
        <StatCard icon={Clock} label="Late" value={count('late')} color="var(--amber)" bg="var(--amber-light)" />
        <StatCard icon={Coffee} label="On leave" value={count('on_leave')} />
        <StatCard icon={XCircle} label="Absent / not in" value={members.filter((m) => !m.today || m.today.status === 'absent').length} color="var(--red)" bg="var(--red-light)" />
      </div>
      <div className="section-card">
        <div className="section-card-header">
          <div><h3 className="section-card-title">My Team Today</h3><p className="section-card-desc">{data?.date ? fmtDate(data.date) : ''}</p></div>
        </div>
        <div className="data-table-container">
          <table className="data-table">
            <thead><tr><th>Employee</th><th>Designation</th><th>Status</th><th>Check-in</th><th>Check-out</th><th>Hours</th></tr></thead>
            <tbody>
              {members.length === 0 ? (
                <tr><td colSpan="6" className="empty-state">No one reports to you yet. HR assigns reporting managers.</td></tr>
              ) : members.map((m) => (
                <tr key={m.id}>
                  <td><div style={{ fontWeight: 600 }}>{m.full_name}</div><div style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>{m.employee_code}</div></td>
                  <td>{m.designation || '—'}</td>
                  <td>{m.today ? <StatusBadge status={m.today.status} /> : <span style={{ color: 'var(--fg-4)', fontSize: '0.8125rem' }}>Not checked in</span>}</td>
                  <td>{fmtTime(m.today?.check_in_time)}</td>
                  <td>{fmtTime(m.today?.check_out_time)}</td>
                  <td>{fmtMinutes(workedMinutes(m.today))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
