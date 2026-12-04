import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { Clock, TrendingUp, Users, AlertTriangle, Download } from 'lucide-react';

const today = () => new Date();
const iso = (d) => d.toISOString().slice(0, 10);
const monthStart = () => { const d = today(); return iso(new Date(d.getFullYear(), d.getMonth(), 1)); };

const PRESETS = [
  { label: 'This month', range: () => [monthStart(), iso(today())] },
  {
    label: 'Last month',
    range: () => {
      const d = today();
      return [
        iso(new Date(d.getFullYear(), d.getMonth() - 1, 1)),
        iso(new Date(d.getFullYear(), d.getMonth(), 0)),
      ];
    },
  },
  {
    label: 'Last 90 days',
    range: () => {
      const d = today();
      return [iso(new Date(d.getTime() - 90 * 86400000)), iso(d)];
    },
  },
  { label: 'This year', range: () => [iso(new Date(today().getFullYear(), 0, 1)), iso(today())] },
];

export default function LateReportsPanel({ onToast }) {
  const [start, setStart] = useState(monthStart());
  const [end, setEnd] = useState(iso(today()));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      setData(await api.getLateAttendanceReport(start, end));
    } catch (err) {
      onToast?.(err.message || 'Could not load the late attendance report');
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [start, end]);

  const exportCsv = () => {
    if (!data?.records?.length) { onToast?.('Nothing to export'); return; }
    const header = ['Date', 'Employee', 'Employee Code', 'Department', 'Check-In Time', 'Distance (m)', 'Remarks'];
    const rows = data.records.map((r) => [
      r.attendance_date,
      r.profiles?.full_name || '',
      r.profiles?.employee_code || '',
      r.profiles?.department || '',
      r.check_in_time ? new Date(r.check_in_time).toLocaleTimeString() : '',
      r.distance_from_office_meters ?? '',
      (r.remarks || '').replace(/"/g, '""'),
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((c) => `"${String(c)}"`).join(','))
      .join('\n');

    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `late-attendance_${start}_to_${end}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast?.('Report exported');
  };

  const summary = (data?.summary || []).filter((s) => (s.late_count || 0) > 0);
  const maxMonthly = Math.max(1, ...(data?.monthly_trend || []).map((m) => m.late_count));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Filters */}
      <div className="section-card">
        <div className="section-card-header">
          <div>
            <h3 className="section-card-title">Late Attendance Report</h3>
            <p className="section-card-desc">Arrivals past the shift start plus the grace period</p>
          </div>
          <button onClick={exportCsv} className="btn btn-secondary btn-sm">
            <Download size={14} /> <span>Export CSV</span>
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
          {PRESETS.map((p) => {
            const [s, e] = p.range();
            const active = s === start && e === end;
            return (
              <button
                key={p.label}
                onClick={() => { setStart(s); setEnd(e); }}
                className={`btn btn-sm ${active ? 'btn-primary' : 'btn-secondary'}`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, maxWidth: 420 }}>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">From</label>
            <input type="date" className="form-input" value={start} max={end} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">To</label>
            <input type="date" className="form-input" value={end} min={start} max={iso(today())} onChange={(e) => setEnd(e.target.value)} />
          </div>
        </div>
      </div>

      {loading ? (
        <div className="section-card"><div className="empty-state">Loading report...</div></div>
      ) : !data ? (
        <div className="section-card"><div className="empty-state">No data available.</div></div>
      ) : (
        <>
          {/* Stat cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16 }}>
            <div className="stat-card">
              <div className="stat-card-icon" style={{ background: 'var(--amber-light)', color: 'var(--amber)' }}>
                <Clock size={20} />
              </div>
              <div>
                <div className="stat-card-label">Total Late Arrivals</div>
                <div className="stat-card-value" style={{ color: 'var(--amber)' }}>{data.total_late}</div>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-card-icon" style={{ background: 'var(--red-light)', color: 'var(--red)' }}>
                <Users size={20} />
              </div>
              <div>
                <div className="stat-card-label">Employees Affected</div>
                <div className="stat-card-value">{data.employees_affected}</div>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-card-icon" style={{ background: 'var(--blue-light)', color: 'var(--blue)' }}>
                <TrendingUp size={20} />
              </div>
              <div>
                <div className="stat-card-label">Worst Offender</div>
                <div style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--fg)' }}>
                  {summary[0]?.full_name || '—'}
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>
                  {summary[0] ? `${summary[0].late_count} late day(s)` : 'No late arrivals'}
                </div>
              </div>
            </div>
          </div>

          {/* Monthly trend */}
          {data.monthly_trend?.length > 0 && (
            <div className="section-card">
              <div className="section-card-header">
                <div>
                  <h3 className="section-card-title">Monthly Trend</h3>
                  <p className="section-card-desc">Late arrivals per month across the selected window</p>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, height: 160, padding: '0 4px' }}>
                {data.monthly_trend.map((m) => (
                  <div key={m.month} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, height: '100%' }}>
                    <div style={{ flex: 1, width: '100%', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
                      <div
                        title={`${m.late_count} late arrival(s)`}
                        style={{
                          width: '100%', maxWidth: 48,
                          height: `${(m.late_count / maxMonthly) * 100}%`,
                          minHeight: 4,
                          background: 'var(--amber)',
                          borderRadius: '6px 6px 0 0',
                          display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
                        }}
                      >
                        <span style={{ fontSize: '0.6875rem', fontWeight: 700, color: '#fff', marginTop: 3 }}>
                          {m.late_count}
                        </span>
                      </div>
                    </div>
                    <span style={{ fontSize: '0.6875rem', color: 'var(--fg-3)', whiteSpace: 'nowrap' }}>
                      {new Date(`${m.month}-01`).toLocaleDateString(undefined, { month: 'short', year: '2-digit' })}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Per-employee summary */}
          <div className="section-card">
            <div className="section-card-header">
              <div>
                <h3 className="section-card-title">Employee-Wise Summary</h3>
                <p className="section-card-desc">Ranked by number of late arrivals</p>
              </div>
            </div>
            <div className="data-table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Department</th>
                    <th>Late Days</th>
                    <th>Present Days</th>
                    <th>Late Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.length === 0 ? (
                    <tr><td colSpan="5" className="empty-state">No late arrivals in this period. Well done!</td></tr>
                  ) : (
                    summary.map((s) => (
                      <tr key={s.user_id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{s.full_name}</div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>{s.employee_code}</div>
                        </td>
                        <td>{s.department || '—'}</td>
                        <td>
                          <span className="badge" style={{ background: 'var(--amber-light)', color: 'var(--amber-dark)', fontWeight: 700 }}>
                            {s.late_count}
                          </span>
                        </td>
                        <td>{s.present_count ?? '—'}</td>
                        <td>
                          {s.late_percentage != null ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <div style={{ flex: 1, maxWidth: 80, height: 6, background: 'var(--border)', borderRadius: 3, overflow: 'hidden' }}>
                                <div style={{ width: `${Math.min(100, s.late_percentage)}%`, height: '100%', background: s.late_percentage > 30 ? 'var(--red)' : 'var(--amber)' }} />
                              </div>
                              <span style={{ fontSize: '0.8125rem', fontWeight: 600 }}>{s.late_percentage}%</span>
                            </div>
                          ) : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Detailed records */}
          <div className="section-card">
            <div className="section-card-header">
              <div>
                <h3 className="section-card-title">Detailed Late Records</h3>
                <p className="section-card-desc">{data.records.length} record(s) between {start} and {end}</p>
              </div>
            </div>
            <div className="data-table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Employee</th>
                    <th>Check-In</th>
                    <th>Distance</th>
                    <th>Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {data.records.length === 0 ? (
                    <tr><td colSpan="5" className="empty-state">No late records found.</td></tr>
                  ) : (
                    data.records.map((r) => (
                      <tr key={r.id}>
                        <td style={{ fontWeight: 600 }}>
                          {new Date(r.attendance_date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{r.profiles?.full_name || 'Staff'}</div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>
                            {r.profiles?.employee_code} &middot; {r.profiles?.department}
                          </div>
                        </td>
                        <td>{r.check_in_time ? new Date(r.check_in_time).toLocaleTimeString() : '—'}</td>
                        <td>
                          {r.distance_from_office_meters != null ? `${r.distance_from_office_meters} m` : '—'}
                          {r.is_inside_geofence === false && (
                            <AlertTriangle size={12} style={{ color: 'var(--amber)', marginLeft: 4, verticalAlign: -2 }} />
                          )}
                        </td>
                        <td style={{ color: 'var(--fg-3)', fontSize: '0.8125rem' }}>{r.remarks || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
