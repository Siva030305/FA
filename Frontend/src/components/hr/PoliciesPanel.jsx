import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { FileText, Upload, Download, CheckCircle2, Bell, Archive, Users } from 'lucide-react';
import { Modal, ErrorAlert, fmtDate, fmtDateTime, isHR } from './common';

export default function PoliciesPanel({ user, onToast, onChanged }) {
  const hr = isHR(user);
  const [policies, setPolicies] = useState([]);
  const [showUpload, setShowUpload] = useState(false);
  const [report, setReport] = useState(null);

  const load = async () => setPolicies((await api.getPolicies().catch(() => [])) || []);
  useEffect(() => { load(); }, []);

  const open = async (p) => {
    try {
      const { url } = await api.getPolicyDownloadUrl(p.id);
      window.open(url, '_blank', 'noopener');
    } catch (e) { alert(e.message); }
  };
  const ack = async (p) => {
    try { await api.acknowledgePolicy(p.id); onToast?.('Acknowledged'); load(); onChanged?.(); } catch (e) { alert(e.message); }
  };
  const remind = async (p) => {
    try { const r = await api.remindPolicy(p.id); onToast?.(r.message); } catch (e) { alert(e.message); }
  };
  const archive = async (p) => {
    if (!window.confirm(`Archive "${p.title}"? Staff will no longer see it; acknowledgement history is kept.`)) return;
    try { await api.archivePolicy(p.id); onToast?.('Policy archived'); load(); } catch (e) { alert(e.message); }
  };
  const showReport = async (p) => {
    try { setReport({ policy: p, ...(await api.getPolicyAcks(p.id)) }); } catch (e) { alert(e.message); }
  };

  const pending = policies.filter((p) => p.requires_ack && !p.acknowledged_at);

  return (
    <div>
      {!hr && pending.length > 0 && (
        <div className="alert alert-warning" style={{ marginBottom: 16 }}>
          <Bell size={16} /><span>{pending.length} polic{pending.length === 1 ? 'y needs' : 'ies need'} your acknowledgement. Open each document, read it, then click Acknowledge.</span>
        </div>
      )}
      <div className="section-card">
        <div className="section-card-header">
          <div>
            <h3 className="section-card-title">Company Policies</h3>
            <p className="section-card-desc">Handbook, code of conduct, leave policy and other documents</p>
          </div>
          {hr && <button className="btn btn-primary btn-sm" onClick={() => setShowUpload(true)}><Upload size={14} /><span>Publish policy</span></button>}
        </div>
        {policies.length === 0 ? (
          <div className="empty-state">No policies published yet.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {policies.map((p) => (
              <div key={p.id} className="activity-row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <div style={{ display: 'flex', gap: 12, alignItems: 'center', minWidth: 0, flex: 1 }}>
                  <div className="stat-card-icon" style={{ background: 'var(--blue-light)', color: 'var(--blue)', width: 38, height: 38 }}><FileText size={18} /></div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{p.title} <span style={{ color: 'var(--fg-4)', fontWeight: 400, fontSize: '0.75rem' }}>v{p.version} · {p.category}</span></div>
                    {p.description && <div style={{ fontSize: '0.8125rem', color: 'var(--fg-3)' }}>{p.description}</div>}
                    <div style={{ fontSize: '0.6875rem', color: 'var(--fg-4)', marginTop: 2 }}>
                      Published {fmtDate(p.created_at)}
                      {hr && p.requires_ack && <> · {p.ack_count}/{p.staff_total} acknowledged</>}
                      {!hr && p.acknowledged_at && <> · You acknowledged on {fmtDateTime(p.acknowledged_at)}</>}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button className="btn btn-secondary btn-sm" onClick={() => open(p)}><Download size={13} /><span>Open</span></button>
                  {!hr && p.requires_ack && (p.acknowledged_at
                    ? <span className="badge badge-present"><CheckCircle2 size={12} /> Acknowledged</span>
                    : <button className="btn btn-primary btn-sm" onClick={() => ack(p)}>Acknowledge</button>)}
                  {hr && <>
                    <button className="btn btn-secondary btn-sm btn-icon" title="Who has acknowledged" onClick={() => showReport(p)}><Users size={13} /></button>
                    {p.requires_ack && <button className="btn btn-secondary btn-sm btn-icon" title="Remind pending staff" onClick={() => remind(p)}><Bell size={13} /></button>}
                    <button className="btn btn-danger btn-sm btn-icon" title="Archive" onClick={() => archive(p)}><Archive size={13} /></button>
                  </>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {showUpload && <UploadPolicyModal onClose={() => setShowUpload(false)} onDone={() => { setShowUpload(false); onToast?.('Policy published and staff notified'); load(); }} />}

      {report && (
        <Modal title={report.policy.title} subtitle={`${report.acknowledged.length} acknowledged · ${report.pending.length} pending`} onClose={() => setReport(null)} width={620}>
          <h4 style={{ fontSize: '0.8125rem', fontWeight: 700, marginBottom: 6 }}>Pending</h4>
          {report.pending.length === 0 ? <p style={{ color: 'var(--fg-3)', fontSize: '0.8125rem', marginBottom: 14 }}>Everyone has acknowledged.</p> : (
            <ul style={{ margin: '0 0 14px 18px', fontSize: '0.8125rem' }}>{report.pending.map((s) => <li key={s.id}>{s.full_name} ({s.employee_code})</li>)}</ul>
          )}
          <h4 style={{ fontSize: '0.8125rem', fontWeight: 700, marginBottom: 6 }}>Acknowledged</h4>
          <ul style={{ margin: '0 0 0 18px', fontSize: '0.8125rem' }}>
            {report.acknowledged.map((s) => <li key={s.id}>{s.full_name} — {fmtDateTime(s.acknowledged_at)}</li>)}
          </ul>
        </Modal>
      )}
    </div>
  );
}

function UploadPolicyModal({ onClose, onDone }) {
  const [form, setForm] = useState({ title: '', category: 'general', version: '1.0', description: '', requires_ack: true });
  const [file, setFile] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (!file) { setErr('Choose a file'); return; }
    setBusy(true);
    setErr('');
    const fd = new FormData();
    Object.entries(form).forEach(([k, v]) => fd.append(k, v));
    fd.append('file', file);
    try { await api.publishPolicy(fd); onDone(); } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };
  return (
    <Modal title="Publish a policy" subtitle="All active staff are notified" onClose={onClose}>
      <ErrorAlert message={err} />
      <form onSubmit={submit}>
        <div className="form-group"><label className="form-label">Title</label>
          <input className="form-input" required minLength={3} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Employee Handbook" /></div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className="form-group"><label className="form-label">Category</label>
            <select className="form-input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {['general', 'handbook', 'conduct', 'leave', 'attendance', 'it-security', 'posh', 'benefits'].map((c) => <option key={c} value={c}>{c}</option>)}
            </select></div>
          <div className="form-group"><label className="form-label">Version</label>
            <input className="form-input" value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} /></div>
        </div>
        <div className="form-group"><label className="form-label">Summary (optional)</label>
          <textarea className="form-input" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
        <div className="form-group"><label className="form-label">Document (PDF, Word or image · max 10 MB)</label>
          <input type="file" className="form-input" accept=".pdf,.doc,.docx,.png,.jpg,.jpeg" onChange={(e) => setFile(e.target.files?.[0] || null)} required /></div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.875rem', marginBottom: 12 }}>
          <input type="checkbox" checked={form.requires_ack} onChange={(e) => setForm({ ...form, requires_ack: e.target.checked })} />
          Staff must acknowledge this policy
        </label>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Publishing…' : 'Publish'}</button>
        </div>
      </form>
    </Modal>
  );
}
