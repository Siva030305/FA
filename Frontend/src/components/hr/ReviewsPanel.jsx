import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { Plus, Star, Send, Trash2, Pencil, Eye } from 'lucide-react';
import { Modal, StatusBadge, Tabs, ErrorAlert, fmtDate, isHR, isManager } from './common';

function Stars({ value, onChange }) {
  return (
    <div style={{ display: 'flex', gap: 2 }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" disabled={!onChange} onClick={() => onChange?.(n)}
          style={{ background: 'none', border: 'none', padding: 1, cursor: onChange ? 'pointer' : 'default', color: n <= (value || 0) ? '#f59e0b' : 'var(--border)' }}>
          <Star size={18} fill={n <= (value || 0) ? '#f59e0b' : 'none'} />
        </button>
      ))}
    </div>
  );
}

export default function ReviewsPanel({ user, onToast }) {
  const canReview = isHR(user) || isManager(user);
  const [view, setView] = useState(canReview ? (isHR(user) ? 'all' : 'team') : 'mine');
  const [rows, setRows] = useState([]);
  const [editing, setEditing] = useState(null); // review object or {} for new
  const [viewing, setViewing] = useState(null);

  const load = async () => setRows((await api.getReviews(view).catch(() => [])) || []);
  useEffect(() => { load(); }, [view]);

  const submit = async (r) => {
    if (!window.confirm(`Share this review with ${r.employee?.full_name}? It can't be edited afterwards.`)) return;
    try { await api.submitReview(r.id); onToast?.('Review shared with the employee'); load(); } catch (e) { alert(e.message); }
  };
  const remove = async (r) => {
    if (!window.confirm('Delete this review?')) return;
    try { await api.deleteReview(r.id); onToast?.('Review deleted'); load(); } catch (e) { alert(e.message); }
  };

  const tabs = [
    ...(isHR(user) ? [{ id: 'all', label: 'All reviews' }] : []),
    ...(canReview ? [{ id: 'team', label: 'My team' }] : []),
    { id: 'mine', label: 'My reviews' },
  ];

  return (
    <div className="section-card">
      <div className="section-card-header">
        <div>
          <h3 className="section-card-title">Performance Reviews</h3>
          <p className="section-card-desc">Ratings from 1 to 5 across core competencies, with strengths, improvements and goals</p>
        </div>
        {canReview && view !== 'mine' && (
          <button className="btn btn-primary btn-sm" onClick={() => setEditing({})}><Plus size={14} /><span>New review</span></button>
        )}
      </div>
      {tabs.length > 1 && <Tabs tabs={tabs} active={view} onChange={setView} />}
      <div className="data-table-container">
        <table className="data-table">
          <thead><tr>{view !== 'mine' && <th>Employee</th>}<th>Period</th><th>Reviewer</th><th>Overall</th><th>Status</th><th>Updated</th><th style={{ width: 150 }}></th></tr></thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan="7" className="empty-state">No reviews yet.</td></tr>
            ) : rows.map((r) => (
              <tr key={r.id}>
                {view !== 'mine' && <td><div style={{ fontWeight: 600 }}>{r.employee?.full_name}</div><div style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>{r.employee?.employee_code}</div></td>}
                <td style={{ fontWeight: 600 }}>{r.period_label}</td>
                <td>{r.reviewer?.full_name || '—'}</td>
                <td>{r.overall_rating ? <><Star size={13} fill="#f59e0b" color="#f59e0b" style={{ verticalAlign: -2 }} /> {Number(r.overall_rating).toFixed(1)}</> : '—'}</td>
                <td><StatusBadge status={r.status === 'submitted' && view === 'mine' ? 'pending' : r.status} /></td>
                <td>{fmtDate(r.updated_at || r.created_at)}</td>
                <td>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button className="btn btn-secondary btn-sm btn-icon" title="View" onClick={() => setViewing(r)}><Eye size={13} /></button>
                    {view !== 'mine' && r.status === 'draft' && <>
                      <button className="btn btn-secondary btn-sm btn-icon" title="Edit" onClick={() => setEditing(r)}><Pencil size={13} /></button>
                      <button className="btn btn-primary btn-sm btn-icon" title="Share with employee" onClick={() => submit(r)}><Send size={13} /></button>
                    </>}
                    {view !== 'mine' && (r.status === 'draft' || isHR(user)) && (
                      <button className="btn btn-danger btn-sm btn-icon" title="Delete" onClick={() => remove(r)}><Trash2 size={13} /></button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && <ReviewEditor review={editing} scope={view} onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); onToast?.('Review saved'); load(); }} />}
      {viewing && <ReviewViewer review={viewing} mine={viewing.employee_id === user.id}
        onClose={() => setViewing(null)} onAcked={() => { setViewing(null); onToast?.('Review acknowledged'); load(); }} />}
    </div>
  );
}

function ReviewEditor({ review, scope, onClose, onSaved }) {
  const isNew = !review.id;
  const [competencies, setCompetencies] = useState([]);
  const [people, setPeople] = useState([]);
  const [form, setForm] = useState({
    employee_id: review.employee_id || '', period_label: review.period_label || '',
    period_start: review.period_start || '', period_end: review.period_end || '',
    ratings: review.ratings || {}, strengths: review.strengths || '', improvements: review.improvements || '', goals: review.goals || '',
  });
  const [err, setErr] = useState('');

  useEffect(() => {
    api.getCompetencies().then((r) => setCompetencies(r.competencies)).catch(() => {});
    if (isNew) {
      (scope === 'all' ? api.getEmployees() : api.getMyTeam().then((t) => t.members))
        .then((list) => setPeople((list || []).filter((p) => p.is_active !== false)))
        .catch(() => setPeople([]));
    }
  }, []);

  const save = async (e) => {
    e.preventDefault();
    setErr('');
    const payload = { ...form, period_start: form.period_start || null, period_end: form.period_end || null };
    try {
      if (isNew) await api.createReview(payload);
      else { delete payload.employee_id; await api.updateReview(review.id, payload); }
      onSaved();
    } catch (e2) { setErr(e2.message); }
  };

  const rated = Object.values(form.ratings);
  const overall = rated.length ? (rated.reduce((a, b) => a + b, 0) / rated.length).toFixed(1) : '—';

  return (
    <Modal title={isNew ? 'New performance review' : 'Edit review'} subtitle="Saved as a draft until you share it" onClose={onClose} width={640}>
      <ErrorAlert message={err} />
      <form onSubmit={save}>
        {isNew && (
          <div className="form-group"><label className="form-label">Employee</label>
            <select className="form-input" required value={form.employee_id} onChange={(e) => setForm({ ...form, employee_id: e.target.value })}>
              <option value="">Select…</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.full_name} ({p.employee_code})</option>)}
            </select></div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 12 }}>
          <div className="form-group"><label className="form-label">Review period</label>
            <input className="form-input" required minLength={2} placeholder="e.g. H2 2026" value={form.period_label} onChange={(e) => setForm({ ...form, period_label: e.target.value })} /></div>
          <div className="form-group"><label className="form-label">From</label>
            <input type="date" className="form-input" value={form.period_start} onChange={(e) => setForm({ ...form, period_start: e.target.value })} /></div>
          <div className="form-group"><label className="form-label">To</label>
            <input type="date" className="form-input" value={form.period_end} onChange={(e) => setForm({ ...form, period_end: e.target.value })} /></div>
        </div>
        <div className="form-group">
          <label className="form-label">Ratings <span style={{ color: 'var(--fg-4)', fontWeight: 400 }}>· overall {overall}</span></label>
          <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '6px 12px' }}>
            {competencies.map((c) => (
              <div key={c} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 0' }}>
                <span style={{ fontSize: '0.875rem' }}>{c}</span>
                <Stars value={form.ratings[c]} onChange={(n) => setForm({ ...form, ratings: { ...form.ratings, [c]: n } })} />
              </div>
            ))}
          </div>
        </div>
        {[['strengths', 'Strengths'], ['improvements', 'Areas to improve'], ['goals', 'Goals for next period']].map(([k, l]) => (
          <div className="form-group" key={k}><label className="form-label">{l}</label>
            <textarea className="form-input" rows={2} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></div>
        ))}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary">Save draft</button>
        </div>
      </form>
    </Modal>
  );
}

function ReviewViewer({ review, mine, onClose, onAcked }) {
  const [comments, setComments] = useState('');
  const ack = async () => {
    try { await api.acknowledgeReview(review.id, comments || null); onAcked(); } catch (e) { alert(e.message); }
  };
  const block = (label, text) => text ? (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--fg-3)', textTransform: 'uppercase', marginBottom: 2 }}>{label}</div>
      <div style={{ fontSize: '0.875rem', whiteSpace: 'pre-wrap' }}>{text}</div>
    </div>
  ) : null;
  return (
    <Modal title={`${review.period_label} review`} subtitle={`${review.employee?.full_name || ''} · reviewed by ${review.reviewer?.full_name || '—'}`} onClose={onClose} width={620}>
      <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '6px 12px', marginBottom: 14 }}>
        {Object.entries(review.ratings || {}).map(([c, v]) => (
          <div key={c} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '3px 0' }}>
            <span style={{ fontSize: '0.875rem' }}>{c}</span><Stars value={v} />
          </div>
        ))}
        <div style={{ borderTop: '1px solid var(--border)', marginTop: 6, paddingTop: 6, fontWeight: 700, fontSize: '0.875rem' }}>
          Overall: {review.overall_rating ? Number(review.overall_rating).toFixed(1) : '—'} / 5
        </div>
      </div>
      {block('Strengths', review.strengths)}
      {block('Areas to improve', review.improvements)}
      {block('Goals', review.goals)}
      {block('Employee comments', review.employee_comments)}
      {mine && review.status === 'submitted' && (
        <>
          <div className="form-group"><label className="form-label">Your comments (optional)</label>
            <textarea className="form-input" rows={3} value={comments} onChange={(e) => setComments(e.target.value)} /></div>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button className="btn btn-primary" onClick={ack}>Acknowledge review</button>
          </div>
        </>
      )}
    </Modal>
  );
}
