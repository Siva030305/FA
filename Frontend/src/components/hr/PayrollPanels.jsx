import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { Wallet, Users, Download, Play, Lock, CheckCircle2, Pencil, RotateCcw, FileDown, IndianRupee, Building2 } from 'lucide-react';
import { Modal, StatusBadge, Tabs, ErrorAlert, StatCard, MONTHS, inr, statGrid, fmtDate } from './common';

const COMPONENTS = [
  ['basic', 'Basic'], ['hra', 'HRA'], ['conveyance', 'Conveyance'], ['medical', 'Medical'],
  ['special_allowance', 'Special allowance'], ['other_allowance', 'Other allowance'],
];

/** HR/Admin payroll: salary structures + monthly runs. */
export function PayrollAdmin({ onToast }) {
  const [tab, setTab] = useState('run');
  return (
    <div>
      <Tabs active={tab} onChange={setTab} tabs={[{ id: 'run', label: 'Monthly payroll' }, { id: 'structures', label: 'Salary structures' }]} />
      {tab === 'run' ? <PayrollRun onToast={onToast} /> : <SalaryStructures onToast={onToast} />}
    </div>
  );
}

function PayrollRun({ onToast }) {
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const [year, setYear] = useState(prev.getFullYear());
  const [month, setMonth] = useState(prev.getMonth() + 1);
  const [records, setRecords] = useState([]);
  const [summary, setSummary] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [edit, setEdit] = useState(null);

  const load = async () => {
    const [r, s] = await Promise.all([
      api.getPayrollRecords(year, month).catch(() => []),
      api.getPayrollSummary(year, month).catch(() => null),
    ]);
    setRecords((r || []).sort((a, b) => (a.profiles?.employee_code || '').localeCompare(b.profiles?.employee_code || '')));
    setSummary(s);
  };
  useEffect(() => { setNotice(null); load(); }, [year, month]);

  const act = async (fn, confirmMsg) => {
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    setBusy(true);
    try {
      const res = await fn();
      if (res?.missing_structure || res?.warnings) setNotice(res);
      onToast?.(res?.message || 'Done');
      load();
    } catch (e) { alert(e.message); } finally { setBusy(false); }
  };

  const label = `${MONTHS[month - 1]} ${year}`;
  const st = summary?.by_status || {};

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <select className="form-input" style={{ width: 150 }} value={month} onChange={(e) => setMonth(Number(e.target.value))}>
          {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
        <select className="form-input" style={{ width: 110 }} value={year} onChange={(e) => setYear(Number(e.target.value))}>
          {[1, 0, -1, -2].map((d) => <option key={d} value={now.getFullYear() + d}>{now.getFullYear() + d}</option>)}
        </select>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => act(() => api.generatePayroll(year, month),
            records.length ? `Recalculate draft payroll for ${label}? Finalized payslips are not changed; bonus, TDS and other deductions you entered are kept.` : null)}>
            <Play size={14} /><span>{records.length ? 'Recalculate drafts' : 'Generate payroll'}</span>
          </button>
          {st.draft > 0 && <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => act(() => api.finalizePayroll(year, month),
            `Finalize ${st.draft} payslip(s) for ${label}? Employees will be able to download them.`)}><Lock size={14} /><span>Finalize</span></button>}
          {st.finalized > 0 && <button className="btn btn-success btn-sm" disabled={busy} onClick={() => act(() => api.markPayrollPaid(year, month),
            `Mark ${st.finalized} finalized payslip(s) for ${label} as paid today?`)}><CheckCircle2 size={14} /><span>Mark paid</span></button>}
          {records.length > 0 && <button className="btn btn-secondary btn-sm" onClick={() => api.exportPayroll(year, month).catch((e) => alert(e.message))}><Download size={14} /><span>CSV</span></button>}
        </div>
      </div>

      {notice && (notice.missing_structure?.length > 0 || notice.warnings?.length > 0) && (
        <div className="alert alert-warning" style={{ marginBottom: 16, display: 'block' }}>
          {notice.missing_structure?.length > 0 && <div><strong>No salary structure:</strong> {notice.missing_structure.join(', ')} — set one in “Salary structures”.</div>}
          {notice.warnings?.map((w) => <div key={w} style={{ fontSize: '0.8125rem' }}>{w}</div>)}
        </div>
      )}

      <div style={statGrid}>
        <StatCard icon={Users} label="Employees" value={summary?.employees ?? 0} sub={summary ? `${st.draft || 0} draft · ${st.finalized || 0} final · ${st.paid || 0} paid` : null} />
        <StatCard icon={IndianRupee} label="Gross" value={inr(summary?.gross)} />
        <StatCard icon={Wallet} label="Net pay" value={inr(summary?.net_pay)} color="var(--green)" bg="var(--green-light)" />
        <StatCard icon={Building2} label="Employer cost" value={inr(summary?.employer_cost)} color="var(--amber)" bg="var(--amber-light)"
          sub={summary ? `PF ${inr(summary.pf_employer)} · ESI ${inr(summary.esi_employer)}` : null} />
      </div>

      <div className="section-card">
        <div className="section-card-header">
          <div><h3 className="section-card-title">Payroll — {label}</h3>
            <p className="section-card-desc">LOP = absent days + unpaid leave + days before joining. Edit drafts to adjust LOP, bonus, TDS or other deductions.</p></div>
        </div>
        <div className="data-table-container">
          <table className="data-table">
            <thead><tr><th>Employee</th><th>Days</th><th>Gross</th><th>PF</th><th>ESI</th><th>PT</th><th>TDS/Other</th><th>Net pay</th><th>Status</th><th style={{ width: 110 }}></th></tr></thead>
            <tbody>
              {records.length === 0 ? (
                <tr><td colSpan="10" className="empty-state">No payroll for {label} yet. Set salary structures, then click Generate payroll.</td></tr>
              ) : records.map((r) => (
                <tr key={r.id}>
                  <td><div style={{ fontWeight: 600 }}>{r.profiles?.full_name}</div><div style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>{r.profiles?.employee_code}</div></td>
                  <td style={{ fontSize: '0.8125rem' }}>{Number(r.paid_days)}/{Number(r.working_days)}{Number(r.lop_days) > 0 && <div style={{ color: 'var(--red)', fontSize: '0.75rem' }}>LOP {Number(r.lop_days)}</div>}</td>
                  <td>{inr(r.gross)}</td>
                  <td>{inr(r.pf_employee)}</td>
                  <td>{inr(r.esi_employee)}</td>
                  <td>{inr(r.professional_tax)}</td>
                  <td>{inr(Number(r.tds) + Number(r.other_deductions))}</td>
                  <td style={{ fontWeight: 700 }}>{inr(r.net_pay)}</td>
                  <td><StatusBadge status={r.status} /></td>
                  <td>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {r.status === 'draft' && <button className="btn btn-secondary btn-sm btn-icon" title="Edit" onClick={() => setEdit(r)}><Pencil size={13} /></button>}
                      {r.status === 'finalized' && <button className="btn btn-secondary btn-sm btn-icon" title="Reopen as draft" onClick={() => act(() => api.reopenPayrollRecord(r.id))}><RotateCcw size={13} /></button>}
                      <button className="btn btn-secondary btn-sm btn-icon" title="Payslip PDF" onClick={() => api.downloadPayslip(r.id).catch((e) => alert(e.message))}><FileDown size={13} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {edit && <EditRecordModal record={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); onToast?.('Payroll updated'); load(); }} />}
    </div>
  );
}

function EditRecordModal({ record, onClose, onSaved }) {
  const [form, setForm] = useState({
    lop_days: Number(record.lop_days), bonus: Number(record.bonus), tds: Number(record.tds),
    other_deductions: Number(record.other_deductions), notes: record.notes || '',
  });
  const [err, setErr] = useState('');
  const save = async (e) => {
    e.preventDefault();
    try { await api.editPayrollRecord(record.id, form); onSaved(); } catch (e2) { setErr(e2.message); }
  };
  const num = (k, step = '0.01', max) => (
    <input type="number" min="0" step={step} max={max} className="form-input" value={form[k]}
      onChange={(e) => setForm({ ...form, [k]: e.target.value === '' ? 0 : Number(e.target.value) })} />
  );
  return (
    <Modal title="Adjust payroll" subtitle={`${record.profiles?.full_name} · ${MONTHS[record.month - 1]} ${record.year}`} onClose={onClose}>
      <ErrorAlert message={err} />
      <form onSubmit={save}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className="form-group"><label className="form-label">LOP days (of {Number(record.working_days)})</label>{num('lop_days', '0.5', record.working_days)}</div>
          <div className="form-group"><label className="form-label">Bonus / incentive (₹)</label>{num('bonus')}</div>
          <div className="form-group"><label className="form-label">TDS (₹)</label>{num('tds')}</div>
          <div className="form-group"><label className="form-label">Other deductions (₹)</label>{num('other_deductions')}</div>
        </div>
        <div className="form-group"><label className="form-label">Notes</label>
          <input className="form-input" maxLength={500} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
        <p className="form-hint">PF, ESI and professional tax are recalculated automatically.</p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 12 }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary">Save</button>
        </div>
      </form>
    </Modal>
  );
}

function SalaryStructures({ onToast }) {
  const [rows, setRows] = useState([]);
  const [edit, setEdit] = useState(null);
  const load = async () => setRows((await api.getSalaryStructures().catch(() => [])) || []);
  useEffect(() => { load(); }, []);
  const missing = rows.filter((r) => !r.structure).length;
  return (
    <div className="section-card">
      <div className="section-card-header">
        <div><h3 className="section-card-title">Salary Structures</h3>
          <p className="section-card-desc">{missing ? `${missing} employee(s) have no salary structure and will be skipped in payroll` : 'Monthly fixed pay for each employee'}</p></div>
      </div>
      <div className="data-table-container">
        <table className="data-table">
          <thead><tr><th>Employee</th><th>Designation</th><th>Basic</th><th>Monthly gross</th><th>PF / ESI / PT</th><th>TDS</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 ? <tr><td colSpan="7" className="empty-state">No staff yet.</td></tr> : rows.map((r) => (
              <tr key={r.id}>
                <td><div style={{ fontWeight: 600 }}>{r.full_name}</div><div style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>{r.employee_code}</div></td>
                <td>{r.designation || '—'}</td>
                <td>{r.structure ? inr(r.structure.basic) : '—'}</td>
                <td style={{ fontWeight: 600 }}>{r.structure ? inr(r.monthly_gross) : <span className="badge badge-leave">Not set</span>}</td>
                <td style={{ fontSize: '0.8125rem' }}>{r.structure ? ['pf', 'esi', 'pt'].map((k) => (r.structure[`${k}_applicable`] ? k.toUpperCase() : null)).filter(Boolean).join(' · ') || 'None' : '—'}</td>
                <td>{r.structure ? inr(r.structure.monthly_tds) : '—'}</td>
                <td><button className="btn btn-secondary btn-sm" onClick={() => setEdit(r)}><Pencil size={13} /><span>{r.structure ? 'Edit' : 'Set salary'}</span></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && <StructureModal emp={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); onToast?.('Salary structure saved'); load(); }} />}
    </div>
  );
}

function StructureModal({ emp, onClose, onSaved }) {
  const s = emp.structure || {};
  const [form, setForm] = useState({
    basic: Number(s.basic || 0), hra: Number(s.hra || 0), conveyance: Number(s.conveyance || 0), medical: Number(s.medical || 0),
    special_allowance: Number(s.special_allowance || 0), other_allowance: Number(s.other_allowance || 0),
    pf_applicable: s.pf_applicable ?? true, esi_applicable: s.esi_applicable ?? true, pt_applicable: s.pt_applicable ?? true,
    monthly_tds: Number(s.monthly_tds || 0), effective_from: s.effective_from || '',
  });
  const [preview, setPreview] = useState(null);
  const [err, setErr] = useState('');

  const payload = () => ({ ...form, effective_from: form.effective_from || null });
  useEffect(() => {
    if (!form.basic) { setPreview(null); return undefined; }
    const t = setTimeout(() => api.previewSalary(payload()).then(setPreview).catch(() => setPreview(null)), 350);
    return () => clearTimeout(t);
  }, [form]);

  const save = async (e) => {
    e.preventDefault();
    try { await api.saveSalaryStructure(emp.id, payload()); onSaved(); } catch (e2) { setErr(e2.message); }
  };
  const quickSplit = () => {
    const gross = Number(window.prompt('Monthly gross (₹) to split as Basic 50% · HRA 20% · rest Special allowance:', '30000'));
    if (!gross) return;
    const basic = Math.round(gross * 0.5); const hra = Math.round(gross * 0.2);
    setForm({ ...form, basic, hra, conveyance: 0, medical: 0, other_allowance: 0, special_allowance: gross - basic - hra });
  };

  return (
    <Modal title="Salary structure" subtitle={`${emp.full_name} · ${emp.employee_code}`} onClose={onClose} width={620}>
      <ErrorAlert message={err} />
      <form onSubmit={save}>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={quickSplit}>Split from monthly gross…</button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
          {COMPONENTS.map(([k, l]) => (
            <div className="form-group" key={k}><label className="form-label">{l} (₹/month)</label>
              <input type="number" min="0" step="0.01" className="form-input" required={k === 'basic'} value={form[k]}
                onChange={(e) => setForm({ ...form, [k]: e.target.value === '' ? 0 : Number(e.target.value) })} /></div>
          ))}
          <div className="form-group"><label className="form-label">Monthly TDS (₹)</label>
            <input type="number" min="0" step="0.01" className="form-input" value={form.monthly_tds} onChange={(e) => setForm({ ...form, monthly_tds: Number(e.target.value) || 0 })} /></div>
          <div className="form-group"><label className="form-label">Effective from</label>
            <input type="date" className="form-input" value={form.effective_from} onChange={(e) => setForm({ ...form, effective_from: e.target.value })} /></div>
        </div>
        <div style={{ display: 'flex', gap: 18, margin: '4px 0 14px', fontSize: '0.875rem', flexWrap: 'wrap' }}>
          {[['pf_applicable', 'PF applicable'], ['esi_applicable', 'ESI applicable'], ['pt_applicable', 'Professional tax']].map(([k, l]) => (
            <label key={k} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.checked })} />{l}
            </label>
          ))}
        </div>
        {preview && (
          <div style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, padding: 12, fontSize: '0.8125rem', marginBottom: 14 }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>Full-month preview (no LOP)</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 16px' }}>
              <span>Gross</span><strong style={{ textAlign: 'right' }}>{inr(preview.gross)}</strong>
              <span>PF (employee)</span><span style={{ textAlign: 'right' }}>− {inr(preview.pf_employee)}</span>
              <span>ESI (employee)</span><span style={{ textAlign: 'right' }}>− {inr(preview.esi_employee)}</span>
              <span>Professional tax</span><span style={{ textAlign: 'right' }}>− {inr(preview.professional_tax)}</span>
              <span>TDS</span><span style={{ textAlign: 'right' }}>− {inr(preview.tds)}</span>
              <span style={{ fontWeight: 700 }}>Net pay</span><strong style={{ textAlign: 'right', color: 'var(--green)' }}>{inr(preview.net_pay)}</strong>
              <span style={{ color: 'var(--fg-3)' }}>Employer cost (CTC/month)</span><span style={{ textAlign: 'right', color: 'var(--fg-3)' }}>{inr(preview.employer_cost)}</span>
            </div>
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary">Save structure</button>
        </div>
      </form>
    </Modal>
  );
}

/** Employee self-service payslips. */
export function MyPayslips() {
  const [rows, setRows] = useState([]);
  useEffect(() => { api.getMyPayslips().then((r) => setRows(r || [])).catch(() => setRows([])); }, []);
  const latest = rows[0];
  return (
    <div>
      {latest && (
        <div style={statGrid}>
          <StatCard icon={Wallet} label={`Net pay · ${MONTHS[latest.month - 1]} ${latest.year}`} value={inr(latest.net_pay)} color="var(--green)" bg="var(--green-light)" />
          <StatCard icon={IndianRupee} label="Gross" value={inr(latest.gross)} />
          <StatCard icon={Building2} label="Deductions" value={inr(latest.total_deductions)} color="var(--red)" bg="var(--red-light)" />
        </div>
      )}
      <div className="section-card">
        <div className="section-card-header">
          <div><h3 className="section-card-title">My Payslips</h3><p className="section-card-desc">Payslips appear here once HR finalizes the month</p></div>
        </div>
        <div className="data-table-container">
          <table className="data-table">
            <thead><tr><th>Month</th><th>Paid days</th><th>Gross</th><th>Deductions</th><th>Net pay</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {rows.length === 0 ? <tr><td colSpan="7" className="empty-state">No payslips yet.</td></tr> : rows.map((r) => (
                <tr key={r.id}>
                  <td style={{ fontWeight: 600 }}>{MONTHS[r.month - 1]} {r.year}</td>
                  <td>{Number(r.paid_days)}/{Number(r.working_days)}</td>
                  <td>{inr(r.gross)}</td>
                  <td>{inr(r.total_deductions)}</td>
                  <td style={{ fontWeight: 700 }}>{inr(r.net_pay)}</td>
                  <td><StatusBadge status={r.status} />{r.paid_on && <div style={{ fontSize: '0.6875rem', color: 'var(--fg-4)' }}>{fmtDate(r.paid_on)}</div>}</td>
                  <td><button className="btn btn-secondary btn-sm" onClick={() => api.downloadPayslip(r.id).catch((e) => alert(e.message))}><FileDown size={13} /><span>PDF</span></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
