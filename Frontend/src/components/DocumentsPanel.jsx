import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import {
  Upload, FileText, Trash2, Download, X, AlertCircle, Loader2, Search,
} from 'lucide-react';

const TYPE_LABELS = {
  aadhaar: 'Aadhaar Card',
  pan: 'PAN Card',
  resume: 'Resume / CV',
  offer_letter: 'Offer Letter',
  appointment_letter: 'Appointment Letter',
  education_certificate: 'Education Certificate',
  experience_letter: 'Experience Letter',
  bank_passbook: 'Bank Passbook',
  payslip: 'Payslip',
  id_proof: 'ID Proof',
  address_proof: 'Address Proof',
  other: 'Other',
};

const formatSize = (bytes) => {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export default function DocumentsPanel({ isFounder, employees = [], onToast }) {
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showUpload, setShowUpload] = useState(false);
  const [search, setSearch] = useState('');

  const [file, setFile] = useState(null);
  const [form, setForm] = useState({ document_type: 'aadhaar', title: '', employee_id: '', notes: '' });
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.getDocuments();
      setDocuments(data || []);
    } catch {
      setDocuments([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!file) { setUploadError('Please choose a file to upload.'); return; }
    if (isFounder && !form.employee_id) { setUploadError('Please select an employee.'); return; }

    setUploading(true);
    setUploadError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('document_type', form.document_type);
      fd.append('title', form.title || TYPE_LABELS[form.document_type]);
      if (form.employee_id) fd.append('employee_id', form.employee_id);
      if (form.notes) fd.append('notes', form.notes);

      await api.uploadDocument(fd);
      setShowUpload(false);
      setFile(null);
      setForm({ document_type: 'aadhaar', title: '', employee_id: '', notes: '' });
      onToast?.('Document uploaded successfully');
      load();
    } catch (err) {
      setUploadError(err.message || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (doc) => {
    try {
      const res = await api.getDocumentDownloadUrl(doc.id);
      window.open(res.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      onToast?.(err.message || 'Could not open the document');
    }
  };

  const handleDelete = async (doc) => {
    if (!confirm(`Delete "${doc.title}"? This cannot be undone.`)) return;
    try {
      await api.deleteDocument(doc.id);
      onToast?.('Document deleted');
      load();
    } catch (err) {
      onToast?.(err.message || 'Delete failed');
    }
  };

  const filtered = documents.filter((d) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      d.title?.toLowerCase().includes(q) ||
      d.file_name?.toLowerCase().includes(q) ||
      d.profiles?.full_name?.toLowerCase().includes(q) ||
      d.profiles?.employee_code?.toLowerCase().includes(q) ||
      TYPE_LABELS[d.document_type]?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="section-card">
      <div className="section-card-header">
        <div>
          <h3 className="section-card-title">{isFounder ? 'Employee Documents' : 'My Documents'}</h3>
          <p className="section-card-desc">
            {isFounder
              ? 'Securely stored identity, payroll, and HR documents'
              : 'Upload your identity and certificate documents'}
          </p>
        </div>
        <button onClick={() => { setShowUpload(true); setUploadError(''); }} className="btn btn-primary btn-sm">
          <Upload size={14} /> <span>Upload Document</span>
        </button>
      </div>

      <div className="input-group" style={{ marginBottom: 16, maxWidth: 360 }}>
        <Search size={16} className="input-icon" />
        <input
          type="text"
          className="form-input"
          placeholder="Search documents..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="data-table-container">
        <table className="data-table">
          <thead>
            <tr>
              <th>Document</th>
              <th>Type</th>
              {isFounder && <th>Employee</th>}
              <th>Size</th>
              <th>Uploaded</th>
              <th style={{ width: 110 }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={isFounder ? 6 : 5} className="empty-state">Loading documents...</td></tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={isFounder ? 6 : 5} className="empty-state">
                  {documents.length === 0 ? 'No documents uploaded yet.' : 'No documents match your search.'}
                </td>
              </tr>
            ) : (
              filtered.map((doc) => (
                <tr key={doc.id}>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <FileText size={16} style={{ color: 'var(--blue)', flexShrink: 0 }} />
                      <div>
                        <div style={{ fontWeight: 600 }}>{doc.title}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>{doc.file_name}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span className="badge" style={{ background: 'var(--blue-light)', color: 'var(--blue)' }}>
                      {TYPE_LABELS[doc.document_type] || doc.document_type}
                    </span>
                  </td>
                  {isFounder && (
                    <td>
                      <div style={{ fontWeight: 600 }}>{doc.profiles?.full_name || '—'}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>{doc.profiles?.employee_code || ''}</div>
                    </td>
                  )}
                  <td>{formatSize(doc.file_size)}</td>
                  <td style={{ color: 'var(--fg-3)', fontSize: '0.8125rem' }}>
                    {doc.created_at ? new Date(doc.created_at).toLocaleDateString() : '—'}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button onClick={() => handleDownload(doc)} className="btn btn-secondary btn-sm btn-icon" title="Download">
                        <Download size={14} />
                      </button>
                      {isFounder && (
                        <button onClick={() => handleDelete(doc)} className="btn btn-danger btn-sm btn-icon" title="Delete">
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Upload Modal */}
      {showUpload && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <div>
                <h3 className="modal-title">Upload Document</h3>
                <p style={{ fontSize: '0.75rem', color: 'var(--fg-3)' }}>
                  PDF, JPG, PNG, DOC, or XLS &middot; max 10 MB
                </p>
              </div>
              <button onClick={() => setShowUpload(false)} className="btn btn-ghost btn-icon">
                <X size={18} />
              </button>
            </div>

            {uploadError && (
              <div className="alert alert-error" style={{ marginBottom: 16 }}>
                <AlertCircle size={16} /> <span>{uploadError}</span>
              </div>
            )}

            <form onSubmit={handleUpload}>
              {isFounder && (
                <div className="form-group">
                  <label className="form-label">Employee <span style={{ color: 'var(--red)' }}>*</span></label>
                  <select
                    className="form-input"
                    value={form.employee_id}
                    onChange={(e) => setForm({ ...form, employee_id: e.target.value })}
                    required
                  >
                    <option value="">Select employee</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.full_name} ({emp.employee_code})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="form-group">
                <label className="form-label">Document Type</label>
                <select
                  className="form-input"
                  value={form.document_type}
                  onChange={(e) => setForm({ ...form, document_type: e.target.value })}
                >
                  {Object.entries(TYPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">Title</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder={TYPE_LABELS[form.document_type]}
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                />
                <p className="form-hint">Leave blank to use the document type as the title.</p>
              </div>

              <div className="form-group">
                <label className="form-label">File <span style={{ color: 'var(--red)' }}>*</span></label>
                <input
                  type="file"
                  className="form-input"
                  accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx"
                  onChange={(e) => { setFile(e.target.files?.[0] || null); setUploadError(''); }}
                  style={{ padding: 8 }}
                />
                {file && (
                  <p className="form-hint">
                    {file.name} &middot; {formatSize(file.size)}
                  </p>
                )}
              </div>

              <div className="form-group">
                <label className="form-label">Notes</label>
                <textarea
                  className="form-input"
                  rows={2}
                  placeholder="Optional notes"
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
                <button type="button" onClick={() => setShowUpload(false)} className="btn btn-secondary">Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={uploading}>
                  {uploading ? <Loader2 size={16} className="spin" /> : <Upload size={16} />}
                  <span>{uploading ? 'Uploading...' : 'Upload'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
