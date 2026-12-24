import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { Download, Upload, CheckCircle2, XCircle, UserX, Save, Plus, Trash2 } from 'lucide-react';
import { Modal, ErrorAlert, ROLE_LABEL } from './common';

const ROLE_OPTIONS = (actor) => [
  ['employee', 'Employee'], ['manager', 'Manager'],
  ...(actor?.role === 'founder' ? [['hr', 'HR']] : []),
];

/** Fields shared by the create and edit forms: role, reporting manager, dates. */
export function RoleManagerFields({ actor, value, onChange, selfId }) {
  const [managers, setManagers] = useState([]);
  useEffect(() => { api.getManagers().then((m) => setManagers(m || [])).catch(() => {}); }, []);
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  const lockedHr = value.role === 'hr' && actor?.role !== 'founder';
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div className="form-group">
          <label className="form-label">Role</label>
          <select className="form-input" value={value.role || 'employee'} onChange={set('role')} disabled={lockedHr}>
            {lockedHr && <option value="hr">HR</option>}
            {ROLE_OPTIONS(actor).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label className="form-label">Reporting manager</label>
          <select className="form-input" value={value.manager_id || ''} onChange={set('manager_id')}>
            <option value="">— None (HR approves) —</option>
            {managers.filter((m) => m.id !== selfId).map((m) => (
              <option key={m.id} value={m.id}>{m.full_name} · {ROLE_LABEL[m.role]}</option>
            ))}
          </select>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div className="form-group">
          <label className="form-label">Date of joining</label>
          <input type="date" className="form-input" value={value.date_of_joining || ''} onChange={set('date_of_joining')} />
        </div>
        <div className="form-group">
          <label className="form-label">Date of birth</label>
          <input type="date" className="form-input" value={value.date_of_birth || ''} onChange={set('date_of_birth')} />
        </div>
      </div>
    </>
  );
}

export function EditEmployeeModal({ actor, employee, onClose, onSaved }) {
  const [form, setForm] = useState({
    full_name: employee.full_name || '', department: employee.department || '', designation: employee.designation || '',
    phone: employee.phone || '', role: employee.role || 'employee', manager_id: employee.manager_id || '',
    date_of_joining: employee.date_of_joining || '', date_of_birth: employee.date_of_birth || '',
  });
  const [exit, setExit] = useState({ open: false, exit_date: new Date().toISOString().slice(0, 10), reason: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const save = async (e) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    const payload = { ...form };
    ['date_of_joining', 'date_of_birth', 'phone'].forEach((k) => { if (!payload[k]) delete payload[k]; });
    if (employee.role === 'hr' && actor.role !== 'founder') delete payload.role;
    try { await api.updateEmployee(employee.id, payload); onSaved('Employee updated'); } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };

  const deactivate = async () => {
    if (!window.confirm(`Deactivate ${employee.full_name}? They can no longer sign in or check in, their pending leave is cancelled and their direct reports move to their manager.`)) return;
    setBusy(true);
    try {
      await api.deactivateEmployee(employee.id, { exit_date: exit.exit_date || null, reason: exit.reason || null });
      onSaved('Employee deactivated');
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };

  const reactivate = async () => {
    try { await api.updateEmployee(employee.id, { is_active: true }); onSaved('Employee reactivated'); } catch (e2) { setErr(e2.message); }
  };

  return (
    <Modal title="Edit employee" subtitle={`${employee.employee_code} · ${employee.email}`} onClose={onClose} width={600}>
      <ErrorAlert message={err} />
      <form onSubmit={save}>
        <div className="form-group"><label className="form-label">Full name</label>
          <input className="form-input" required minLength={2} value={form.full_name} onChange={set('full_name')} /></div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
          <div className="form-group"><label className="form-label">Department</label><input className="form-input" value={form.department} onChange={set('department')} /></div>
          <div className="form-group"><label className="form-label">Designation</label><input className="form-input" value={form.designation} onChange={set('designation')} /></div>
          <div className="form-group"><label className="form-label">Phone</label><input className="form-input" value={form.phone} onChange={set('phone')} /></div>
        </div>
        <RoleManagerFields actor={actor} value={form} onChange={setForm} selfId={employee.id} />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}><Save size={14} /><span>Save changes</span></button>
        </div>
      </form>

      <div style={{ borderTop: '1px solid var(--border)', marginTop: 20, paddingTop: 16 }}>
        {employee.is_active ? (
          !exit.open ? (
            <button className="btn btn-danger btn-sm" onClick={() => setExit({ ...exit, open: true })}><UserX size={14} /><span>Deactivate / record exit</span></button>
          ) : (
            <div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 12 }}>
                <div className="form-group"><label className="form-label">Last working day</label>
                  <input type="date" className="form-input" value={exit.exit_date} onChange={(e) => setExit({ ...exit, exit_date: e.target.value })} /></div>
                <div className="form-group"><label className="form-label">Reason (optional)</label>
                  <input className="form-input" value={exit.reason} onChange={(e) => setExit({ ...exit, reason: e.target.value })} placeholder="Resigned, contract ended…" /></div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-secondary btn-sm" onClick={() => setExit({ ...exit, open: false })}>Cancel</button>
                <button className="btn btn-danger btn-sm" disabled={busy} onClick={deactivate}><UserX size={14} /><span>Confirm deactivation</span></button>
              </div>
            </div>
          )
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: '0.8125rem', color: 'var(--fg-3)' }}>
            <span>Inactive{employee.exit_date ? ` since ${employee.exit_date}` : ''}.</span>
            <button className="btn btn-secondary btn-sm" onClick={reactivate}>Reactivate</button>
          </div>
        )}
      </div>
    </Modal>
  );
}

export function BulkImportModal({ onClose, onDone }) {
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState(null);
  const run = async () => {
    if (!file) return;
    setBusy(true);
    setErr('');
    try { setResult(await api.importEmployees(file)); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal title="Import employees from Excel" subtitle="Up to 500 rows · each row succeeds or fails on its own" onClose={() => (result?.created ? onDone() : onClose())} width={620}>
      <ErrorAlert message={err} />
      {!result ? (
        <>
          <ol style={{ fontSize: '0.8125rem', color: 'var(--fg-2)', margin: '0 0 14px 18px', lineHeight: 1.7 }}>
            <li>Download the template and fill one row per employee.</li>
            <li>Required: full name, email, temporary password. Role is employee, manager or hr.</li>
            <li>For a reporting manager, put their email — managers must exist already or be in an earlier row.</li>
            <li>Everyone imported must change their password at first sign-in.</li>
          </ol>
          <button className="btn btn-secondary btn-sm" style={{ marginBottom: 14 }} onClick={() => api.downloadImportTemplate().catch((e) => setErr(e.message))}>
            <Download size={14} /><span>Download template</span>
          </button>
          <div className="form-group">
            <input type="file" className="form-input" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={!file || busy} onClick={run}><Upload size={14} /><span>{busy ? 'Importing…' : 'Import'}</span></button>
          </div>
        </>
      ) : (
        <>
          <div className={`alert ${result.failed ? 'alert-warning' : 'alert-success'}`} style={{ marginBottom: 12 }}>
            <span>{result.created} created · {result.failed} failed</span>
          </div>
          <div className="data-table-container" style={{ maxHeight: 320, overflowY: 'auto' }}>
            <table className="data-table">
              <thead><tr><th>Row</th><th>Name</th><th>Result</th></tr></thead>
              <tbody>
                {result.results.map((r) => (
                  <tr key={r.row}>
                    <td>{r.row}</td>
                    <td>{r.name || '—'}</td>
                    <td style={{ fontSize: '0.8125rem' }}>{r.ok
                      ? <span style={{ color: 'var(--green)' }}><CheckCircle2 size={13} style={{ verticalAlign: -2 }} /> {r.employee_code}</span>
                      : <span style={{ color: 'var(--red)' }}><XCircle size={13} style={{ verticalAlign: -2 }} /> {r.error}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
            <button className="btn btn-primary" onClick={onDone}>Done</button>
          </div>
        </>
      )}
    </Modal>
  );
}

const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [7, 'Sun']];
const TIMEZONES = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'America/New_York', 'UTC'];

/** Work week, attendance rules and statutory payroll settings (Admin only). */
export function WorkPolicySettings({ settings, onSaved }) {
  const [form, setForm] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setForm({
      timezone: settings.timezone || 'Asia/Kolkata',
      working_days: settings.working_days || [1, 2, 3, 4, 5],
      min_checkout_minutes: settings.min_checkout_minutes ?? 30,
      face_match_threshold: settings.face_match_threshold ?? 0.4,
      pf_enabled: settings.pf_enabled ?? true,
      pf_wage_ceiling: typeof settings.pf_wage_ceiling === 'boolean' || settings.pf_wage_ceiling == null ? 15000 : Number(settings.pf_wage_ceiling),
      esi_enabled: settings.esi_enabled ?? true,
      pt_slabs: settings.pt_slabs || [{ min_gross: 25000, amount: 200 }],
    });
  }, [settings]);

  if (!form) return null;
  const toggleDay = (d) => setForm({
    ...form,
    working_days: form.working_days.includes(d) ? form.working_days.filter((x) => x !== d) : [...form.working_days, d].sort(),
  });
  const setSlab = (i, k, v) => setForm({ ...form, pt_slabs: form.pt_slabs.map((s, j) => (j === i ? { ...s, [k]: Number(v) || 0 } : s)) });

  const save = async (e) => {
    e.preventDefault();
    setErr('');
    if (!form.working_days.length) { setErr('Pick at least one working day'); return; }
    setBusy(true);
    try { await api.updateSettings(form); onSaved?.('Work & payroll settings saved'); } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };

  return (
    <div className="section-card">
      <div className="section-card-header">
        <div><h3 className="section-card-title">Work Week, Attendance & Payroll Rules</h3>
          <p className="section-card-desc">Used for absence marking, leave day counts and statutory deductions</p></div>
      </div>
      <ErrorAlert message={err} />
      <form onSubmit={save}>
        <div className="form-group">
          <label className="form-label">Working days</label>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {DAYS.map(([d, l]) => (
              <button key={d} type="button" onClick={() => toggleDay(d)} className={`btn btn-sm ${form.working_days.includes(d) ? 'btn-primary' : 'btn-secondary'}`}>{l}</button>
            ))}
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
          <div className="form-group"><label className="form-label">Timezone</label>
            <select className="form-input" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })}>
              {[...new Set([form.timezone, ...TIMEZONES])].map((t) => <option key={t} value={t}>{t}</option>)}
            </select></div>
          <div className="form-group"><label className="form-label">Min. minutes before check-out</label>
            <input type="number" min="0" max="720" className="form-input" value={form.min_checkout_minutes} onChange={(e) => setForm({ ...form, min_checkout_minutes: Number(e.target.value) || 0 })} /></div>
          <div className="form-group"><label className="form-label">Face match threshold</label>
            <input type="number" min="0.2" max="0.6" step="0.01" className="form-input" value={form.face_match_threshold} onChange={(e) => setForm({ ...form, face_match_threshold: Number(e.target.value) })} />
            <p className="form-hint">Lower is stricter (0.20–0.60)</p></div>
        </div>

        <div style={{ borderTop: '1px solid var(--border)', margin: '8px 0 14px' }} />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, alignItems: 'end' }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.875rem', marginBottom: 14 }}>
            <input type="checkbox" checked={form.pf_enabled} onChange={(e) => setForm({ ...form, pf_enabled: e.target.checked })} />
            Provident Fund (12% employee + 12% employer)
          </label>
          <div className="form-group"><label className="form-label">PF wage ceiling (₹, 0 = no cap)</label>
            <input type="number" min="0" className="form-input" value={form.pf_wage_ceiling} onChange={(e) => setForm({ ...form, pf_wage_ceiling: Number(e.target.value) || 0 })} /></div>
        </div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.875rem', marginBottom: 14 }}>
          <input type="checkbox" checked={form.esi_enabled} onChange={(e) => setForm({ ...form, esi_enabled: e.target.checked })} />
          ESI (0.75% employee + 3.25% employer, when monthly gross ≤ ₹21,000)
        </label>
        <div className="form-group">
          <label className="form-label">Professional tax slabs (monthly) — set these for your state</label>
          {form.pt_slabs.map((s, i) => (
            <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6, fontSize: '0.8125rem' }}>
              <span>Gross ≥ ₹</span>
              <input type="number" min="0" className="form-input" style={{ width: 130 }} value={s.min_gross} onChange={(e) => setSlab(i, 'min_gross', e.target.value)} />
              <span>→ PT ₹</span>
              <input type="number" min="0" max="2500" className="form-input" style={{ width: 100 }} value={s.amount} onChange={(e) => setSlab(i, 'amount', e.target.value)} />
              <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => setForm({ ...form, pt_slabs: form.pt_slabs.filter((_, j) => j !== i) })}><Trash2 size={13} /></button>
            </div>
          ))}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setForm({ ...form, pt_slabs: [...form.pt_slabs, { min_gross: 0, amount: 0 }] })}><Plus size={13} /><span>Add slab</span></button>
          <p className="form-hint">The highest matching slab applies. Remove all slabs if your state has no professional tax.</p>
        </div>
        <button type="submit" className="btn btn-primary btn-block" disabled={busy} style={{ marginTop: 8 }}>{busy ? 'Saving…' : 'Save rules'}</button>
      </form>
    </div>
  );
}
