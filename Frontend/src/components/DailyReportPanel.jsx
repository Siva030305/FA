import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import {
  ClipboardList, Send, Loader2, AlertCircle, CheckCircle2, Clock,
  AlertTriangle, CalendarDays, ChevronDown, ChevronUp,
} from 'lucide-react';

const today = () => new Date().toISOString().slice(0, 10);

/** Employee-facing form for submitting the day's work report. */
export function DailyReportForm({ onToast }) {
  const [form, setForm] = useState({
    report_date: today(),
    tasks_completed: '',
    hours_worked: '',
    blockers: '',
    plan_for_tomorrow: '',
    additional_notes: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [existing, setExisting] = useState(null);
  const [history, setHistory] = useState([]);
  const [expanded, setExpanded] = useState(null);

  const loadForDate = async (date) => {
    try {
      const rows = await api.getDailyReports({ date });
      const found = rows?.[0] || null;
      setExisting(found);
      if (found) {
        setForm({
          report_date: date,
          tasks_completed: found.tasks_completed || '',
          hours_worked: found.hours_worked ?? '',
          blockers: found.blockers || '',
          plan_for_tomorrow: found.plan_for_tomorrow || '',
          additional_notes: found.additional_notes || '',
        });
      } else {
        setForm((p) => ({
          ...p, report_date: date, tasks_completed: '', hours_worked: '',
          blockers: '', plan_for_tomorrow: '', additional_notes: '',
        }));
      }
    } catch {
      setExisting(null);
    }
  };

  const loadHistory = async () => {
    try {
      setHistory((await api.getDailyReports({})) || []);
    } catch {
      setHistory([]);
    }
  };

  useEffect(() => { loadForDate(today()); loadHistory(); }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.tasks_completed.trim()) {
      setError('Please describe the tasks you completed today.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await api.submitDailyReport({
        ...form,
        hours_worked: form.hours_worked === '' ? null : parseFloat(form.hours_worked),
      });
      onToast?.(existing ? 'Daily report updated' : 'Daily report submitted');
      loadForDate(form.report_date);
      loadHistory();
    } catch (err) {
      setError(err.message || 'Could not submit your report.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="section-card">
        <div className="section-card-header">
          <div>
            <h3 className="section-card-title">Daily Work Report</h3>
            <p className="section-card-desc">
              {existing
                ? 'You already filed a report for this date — submitting again will update it.'
                : 'Summarise what you worked on today.'}
            </p>
          </div>
          {existing && (
            <span className="badge badge-present"><CheckCircle2 size={12} /> Submitted</span>
          )}
        </div>

        {error && (
          <div className="alert alert-error" style={{ marginBottom: 16 }}>
            <AlertCircle size={16} /> <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="form-group">
              <label className="form-label">Report Date</label>
              <input
                type="date"
                className="form-input"
                max={today()}
                value={form.report_date}
                onChange={(e) => { setForm({ ...form, report_date: e.target.value }); loadForDate(e.target.value); }}
              />
            </div>
            <div className="form-group">
              <label className="form-label">Hours Worked</label>
              <input
                type="number"
                step="0.5"
                min="0"
                max="24"
                className="form-input"
                placeholder="e.g. 8"
                value={form.hours_worked}
                onChange={(e) => setForm({ ...form, hours_worked: e.target.value })}
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">
              Tasks Completed <span style={{ color: 'var(--red)' }}>*</span>
            </label>
            <textarea
              className="form-input"
              rows={5}
              placeholder={'- Finished the login screen\n- Reviewed two pull requests\n- Fixed the report export bug'}
              value={form.tasks_completed}
              onChange={(e) => setForm({ ...form, tasks_completed: e.target.value })}
            />
            <p className="form-hint">One task per line keeps this easy for your manager to scan.</p>
          </div>

          <div className="form-group">
            <label className="form-label">Blockers / Issues</label>
            <textarea
              className="form-input"
              rows={3}
              placeholder="Anything holding up your work? Leave blank if none."
              value={form.blockers}
              onChange={(e) => setForm({ ...form, blockers: e.target.value })}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Plan for Tomorrow</label>
            <textarea
              className="form-input"
              rows={3}
              placeholder="What you intend to pick up next"
              value={form.plan_for_tomorrow}
              onChange={(e) => setForm({ ...form, plan_for_tomorrow: e.target.value })}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Additional Notes</label>
            <textarea
              className="form-input"
              rows={2}
              placeholder="Optional"
              value={form.additional_notes}
              onChange={(e) => setForm({ ...form, additional_notes: e.target.value })}
            />
          </div>

          <button type="submit" className="btn btn-primary btn-block" disabled={saving} style={{ marginTop: 8 }}>
            {saving ? <Loader2 size={16} className="spin" /> : <Send size={16} />}
            <span>{saving ? 'Submitting...' : existing ? 'Update Report' : 'Submit Report'}</span>
          </button>
        </form>
      </div>

      {/* History */}
      <div className="section-card">
        <div className="section-card-header">
          <div>
            <h3 className="section-card-title">My Previous Reports</h3>
            <p className="section-card-desc">{history.length} report(s) filed</p>
          </div>
        </div>

        {history.length === 0 ? (
          <div className="empty-state">No reports filed yet.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {history.map((r) => (
              <div key={r.id} style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
                <button
                  onClick={() => setExpanded(expanded === r.id ? null : r.id)}
                  style={{
                    width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px',
                    background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left',
                  }}
                >
                  <CalendarDays size={16} style={{ color: 'var(--blue)' }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: '0.875rem', color: 'var(--fg)' }}>
                      {new Date(r.report_date).toLocaleDateString(undefined, {
                        weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
                      })}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>
                      {r.hours_worked ? `${r.hours_worked}h logged` : 'Hours not recorded'}
                      {r.blockers ? ' · has blockers' : ''}
                    </div>
                  </div>
                  {expanded === r.id ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
                {expanded === r.id && <ReportBody report={r} />}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ReportBody({ report }) {
  const Block = ({ label, value, icon: Icon, tone }) => {
    if (!value) return null;
    return (
      <div style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
          {Icon && <Icon size={13} style={{ color: tone || 'var(--fg-3)' }} />}
          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: tone || 'var(--fg-3)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
            {label}
          </span>
        </div>
        <div style={{ fontSize: '0.8125rem', color: 'var(--fg-2)', whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>
          {value}
        </div>
      </div>
    );
  };

  return (
    <div style={{ padding: '4px 14px 14px', borderTop: '1px solid var(--border)' }}>
      <Block label="Tasks Completed" value={report.tasks_completed} icon={CheckCircle2} tone="var(--green)" />
      <Block label="Blockers" value={report.blockers} icon={AlertTriangle} tone="var(--amber)" />
      <Block label="Plan for Tomorrow" value={report.plan_for_tomorrow} icon={Clock} />
      <Block label="Notes" value={report.additional_notes} icon={ClipboardList} />
    </div>
  );
}

/** Founder-facing view of everyone's daily reports. */
export function DailyReportsAdmin() {
  const [date, setDate] = useState(today());
  const [reports, setReports] = useState([]);
  const [missing, setMissing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(null);

  const load = async (d) => {
    setLoading(true);
    try {
      const [rows, miss] = await Promise.all([
        api.getDailyReports({ date: d }).catch(() => []),
        api.getMissingDailyReports(d).catch(() => null),
      ]);
      setReports(rows || []);
      setMissing(miss);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(date); }, [date]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="section-card">
        <div className="section-card-header">
          <div>
            <h3 className="section-card-title">Daily Work Reports</h3>
            <p className="section-card-desc">
              {missing
                ? `${missing.submitted_count} of ${missing.total_employees} employees have filed a report`
                : 'Reports submitted by employees'}
            </p>
          </div>
          <input
            type="date"
            className="form-input"
            style={{ maxWidth: 170 }}
            max={today()}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>

        {loading ? (
          <div className="empty-state">Loading reports...</div>
        ) : reports.length === 0 ? (
          <div className="empty-state">No reports submitted for this date.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {reports.map((r) => (
              <div key={r.id} style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
                <button
                  onClick={() => setExpanded(expanded === r.id ? null : r.id)}
                  style={{
                    width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px',
                    background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left',
                  }}
                >
                  <div className="profile-avatar" style={{ width: 34, height: 34, fontSize: '0.8125rem' }}>
                    {r.profiles?.full_name ? r.profiles.full_name[0].toUpperCase() : 'U'}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: '0.875rem', color: 'var(--fg)' }}>
                      {r.profiles?.full_name || 'Employee'}
                      <span style={{ color: 'var(--fg-4)', fontWeight: 400, marginLeft: 6, fontSize: '0.75rem' }}>
                        {r.profiles?.employee_code}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>
                      {r.profiles?.department || '—'}
                      {r.hours_worked ? ` · ${r.hours_worked}h` : ''}
                      {r.blockers ? ' · has blockers' : ''}
                    </div>
                  </div>
                  {r.blockers && (
                    <span className="badge" style={{ background: 'var(--amber-light)', color: 'var(--amber-dark)' }}>
                      <AlertTriangle size={11} /> Blocked
                    </span>
                  )}
                  {expanded === r.id ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
                {expanded === r.id && <ReportBody report={r} />}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Not submitted */}
      {missing?.missing?.length > 0 && (
        <div className="section-card">
          <div className="section-card-header">
            <div>
              <h3 className="section-card-title">Not Yet Submitted</h3>
              <p className="section-card-desc">{missing.missing.length} employee(s) haven't filed a report for this date</p>
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {missing.missing.map((emp) => (
              <div
                key={emp.id}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px',
                  border: '1px solid var(--border)', borderRadius: 999, fontSize: '0.8125rem',
                }}
              >
                <div className="profile-avatar" style={{ width: 24, height: 24, fontSize: '0.625rem' }}>
                  {emp.full_name ? emp.full_name[0].toUpperCase() : 'U'}
                </div>
                <span style={{ fontWeight: 600, color: 'var(--fg)' }}>{emp.full_name}</span>
                <span style={{ color: 'var(--fg-4)' }}>{emp.employee_code}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
