import React, { useState } from 'react';
import { api } from '../services/api';
import { Eye, EyeOff, Mail, Lock, AlertCircle, ScanFace, CheckCircle, Shield, MapPin, Clock, Users, X } from 'lucide-react';

export default function Login({ onLoginSuccess, companyName, logoUrl }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotMsg, setForgotMsg] = useState('');
  const [forgotErr, setForgotErr] = useState('');

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await api.login({ email, password });
      if (res.access_token) {
        localStorage.setItem('access_token', res.access_token);
        if (res.refresh_token) localStorage.setItem('refresh_token', res.refresh_token);
        localStorage.setItem('user_profile', JSON.stringify(res.user));
      }
      onLoginSuccess(res.user);
    } catch (err) {
      setError(err.message || 'Login failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e) => {
    e.preventDefault();
    setForgotLoading(true);
    setForgotMsg('');
    setForgotErr('');
    try {
      const res = await api.founderForgotPassword(forgotEmail);
      setForgotMsg(res.message || 'Password reset link sent to Admin email.');
    } catch (err) {
      setForgotErr(err.message || 'Reset failed. Only the Admin can reset passwords.');
    } finally {
      setForgotLoading(false);
    }
  };

  return (
    <div className="auth-page">
      {/* Left Panel - Dark brand */}
      <div className="auth-left">
        <div style={{ position: 'relative', zIndex: 1 }}>
          <div className="auth-brand-pill">
            <Shield size={12} />
            <span>Secure Enterprise Portal</span>
          </div>

          {logoUrl && (
            <img
              src={logoUrl}
              alt=""
              style={{
                maxWidth: 108, maxHeight: 72, objectFit: 'contain', display: 'block',
                marginTop: 24, background: '#fff', borderRadius: 10, padding: 8,
              }}
            />
          )}

          <h1 style={{ fontSize: '2.25rem', fontWeight: 800, color: '#fff', marginTop: 20, lineHeight: 1.2 }}>
            {companyName || 'HRMS'}
          </h1>
          <p style={{ color: 'rgba(255,255,255,0.5)', fontSize: '1rem', marginTop: 4 }}>
            Human Resource Management System
          </p>

          <ul className="auth-feature-list">
            <li><ScanFace size={18} /> AI Face Recognition Attendance</li>
            <li><MapPin size={18} /> GPS Geofence Verification</li>
            <li><Shield size={18} /> Anti-Spoofing &amp; Liveness Detection</li>
            <li><Clock size={18} /> Automated Attendance Tracking</li>
            <li><Users size={18} /> Employee &amp; Leave Management</li>
          </ul>

          <div style={{ marginTop: 40 }}>
            <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: '0.8125rem', marginBottom: 10 }}>
              Quick attendance without login?
            </p>
            <button
              onClick={() => { window.location.hash = '#/kiosk'; }}
              className="btn btn-secondary"
              style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: '#e2e8f0' }}
            >
              <ScanFace size={16} />
              <span>Open Attendance Kiosk</span>
            </button>
          </div>
        </div>
      </div>

      {/* Right Panel - Login Form */}
      <div className="auth-right">
        <div style={{ width: '100%', maxWidth: 360 }}>
          <h2 style={{ fontSize: '1.5rem', fontWeight: 800, marginBottom: 4 }}>Welcome back</h2>
          <p style={{ color: 'var(--fg-3)', fontSize: '0.875rem', marginBottom: 28 }}>
            Sign in to access your dashboard
          </p>

          {error && (
            <div className="alert alert-error">
              <AlertCircle size={16} style={{ flexShrink: 0 }} />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleLogin}>
            <div className="form-group">
              <label className="form-label">Email address</label>
              <div className="input-group">
                <Mail size={16} className="input-icon" />
                <input
                  type="email"
                  className="form-input"
                  placeholder="name@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Password</label>
              <div className="input-group">
                <Lock size={16} className="input-icon" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  className="form-input"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  style={{ paddingRight: 40 }}
                  required
                />
                <button type="button" onClick={() => setShowPassword(!showPassword)} className="input-end">
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 20 }}>
              <button
                type="button"
                onClick={() => { setForgotEmail(email); setForgotMsg(''); setForgotErr(''); setShowForgotModal(true); }}
                style={{ background: 'none', border: 'none', color: 'var(--blue)', fontSize: '0.8125rem', fontWeight: 600, cursor: 'pointer', padding: 0 }}
              >
                Forgot password?
              </button>
            </div>

            <button type="submit" className="btn btn-primary btn-block btn-xl" disabled={loading}>
              {loading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
        </div>
      </div>

      {/* Forgot Password Modal */}
      {showForgotModal && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ padding: 28 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
              <h3 style={{ fontSize: '1.125rem', fontWeight: 700 }}>Reset Password</h3>
              <button onClick={() => setShowForgotModal(false)} className="btn btn-ghost btn-icon" style={{ padding: 4 }}>
                <X size={18} />
              </button>
            </div>

            <p style={{ color: 'var(--fg-3)', fontSize: '0.8125rem', marginBottom: 16 }}>
              Password recovery is available for the Admin account only. Employees should contact the administrator.
            </p>

            {forgotErr && <div className="alert alert-error"><AlertCircle size={14} /> <span>{forgotErr}</span></div>}
            {forgotMsg && <div className="alert alert-success"><CheckCircle size={14} /> <span>{forgotMsg}</span></div>}

            <form onSubmit={handleForgotPassword}>
              <div className="form-group">
                <label className="form-label">Admin Email Address</label>
                <input type="email" className="form-input" placeholder="admin@company.com" value={forgotEmail} onChange={(e) => setForgotEmail(e.target.value)} required />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowForgotModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={forgotLoading}>{forgotLoading ? 'Sending...' : 'Send Reset Link'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
