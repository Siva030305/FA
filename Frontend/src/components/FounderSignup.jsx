import React, { useState } from 'react';
import { api } from '../services/api';
import { ShieldCheck, KeyRound, AlertCircle, CheckCircle, Shield, ScanFace, MapPin, Clock, Users } from 'lucide-react';

export default function FounderSignup({ onSignupSuccess }) {
  const [formData, setFormData] = useState({
    full_name: '',
    email: '',
    password: '',
    confirm_password: '',
    founder_setup_code: '',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleChange = (e) => {
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (formData.password !== formData.confirm_password) { setError('Passwords do not match'); return; }
    if (formData.password.length < 6) { setError('Password must be at least 6 characters'); return; }

    setLoading(true);
    setError('');
    setSuccess('');

    try {
      const res = await api.founderSignup(formData);
      setSuccess('Admin account created successfully! Initializing workspace...');
      if (res.access_token) {
        localStorage.setItem('access_token', res.access_token);
        if (res.refresh_token) localStorage.setItem('refresh_token', res.refresh_token);
        localStorage.setItem('user_profile', JSON.stringify(res.user));
      }
      setTimeout(() => onSignupSuccess(res.user), 1200);
    } catch (err) {
      setError(err.message || 'Setup failed. Check your authorization code.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      {/* Left Panel */}
      <div className="auth-left">
        <div style={{ position: 'relative', zIndex: 1 }}>
          <div className="auth-brand-pill">
            <ShieldCheck size={12} />
            <span>First-Time Setup</span>
          </div>

          <h1 style={{ fontSize: '2rem', fontWeight: 800, color: '#fff', marginTop: 20, lineHeight: 1.2 }}>
            Initialize Your Organization
          </h1>
          <p style={{ color: 'rgba(255,255,255,0.5)', fontSize: '0.9375rem', marginTop: 8, maxWidth: 380 }}>
            Set up the administrator account to manage employees, facial recognition, geofencing, and attendance.
          </p>

          <ul className="auth-feature-list" style={{ marginTop: 28 }}>
            <li><ScanFace size={18} /> AI Face Recognition Attendance</li>
            <li><MapPin size={18} /> GPS Geofence Verification</li>
            <li><Shield size={18} /> Anti-Spoofing &amp; Liveness Detection</li>
            <li><Clock size={18} /> Automated Attendance Tracking</li>
            <li><Users size={18} /> Employee &amp; Leave Management</li>
          </ul>

          <div style={{ marginTop: 32, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 10, padding: '12px 16px' }}>
            <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: '0.8125rem', display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={16} style={{ color: '#60a5fa', flexShrink: 0 }} />
              Only one Admin account is permitted per organization
            </p>
          </div>
        </div>
      </div>

      {/* Right Panel - Setup Form */}
      <div className="auth-right">
        <div style={{ width: '100%', maxWidth: 380 }}>
          <h2 style={{ fontSize: '1.5rem', fontWeight: 800, marginBottom: 4 }}>Admin Setup</h2>
          <p style={{ color: 'var(--fg-3)', fontSize: '0.875rem', marginBottom: 24 }}>
            Create your administrator credentials
          </p>

          {error && <div className="alert alert-error"><AlertCircle size={16} style={{ flexShrink: 0 }} /><span>{error}</span></div>}
          {success && <div className="alert alert-success"><CheckCircle size={16} style={{ flexShrink: 0 }} /><span>{success}</span></div>}

          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label className="form-label">Full Name</label>
              <input type="text" name="full_name" className="form-input" placeholder="Enter your full name" value={formData.full_name} onChange={handleChange} required />
            </div>

            <div className="form-group">
              <label className="form-label">Email Address</label>
              <input type="email" name="email" className="form-input" placeholder="admin@company.com" value={formData.email} onChange={handleChange} required />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div className="form-group">
                <label className="form-label">Password</label>
                <input type="password" name="password" className="form-input" placeholder="Min 6 characters" value={formData.password} onChange={handleChange} required />
              </div>
              <div className="form-group">
                <label className="form-label">Confirm Password</label>
                <input type="password" name="confirm_password" className="form-input" placeholder="Re-enter password" value={formData.confirm_password} onChange={handleChange} required />
              </div>
            </div>

            <div className="form-group" style={{ marginBottom: 24 }}>
              <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <KeyRound size={14} style={{ color: 'var(--blue)' }} />
                Authorization Code
              </label>
              <input type="password" name="founder_setup_code" className="form-input" placeholder="Enter setup code" value={formData.founder_setup_code} onChange={handleChange} required />
              <p className="form-hint">Provided by the system administrator</p>
            </div>

            <button type="submit" className="btn btn-primary btn-block btn-xl" disabled={loading}>
              {loading ? 'Creating Account...' : 'Complete Setup'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
