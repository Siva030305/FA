import React, { useState } from 'react';
import { api } from '../services/api';
import { Eye, EyeOff, Mail, Lock, AlertCircle, ScanFace, CheckCircle, Shield, X } from 'lucide-react';

export default function Login({ onLoginSuccess, companyName, logoUrl }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [logoFailed, setLogoFailed] = useState(false);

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
    <div className="login-bg">
      <div className="login-center">
        {/* Brand */}
        <div className="login-brand">
          {logoUrl && !logoFailed ? (
            <img src={logoUrl} alt="" className="login-logo" onError={() => setLogoFailed(true)} />
          ) : (
            <div className="login-logo login-logo-fallback">
              <Shield size={24} />
            </div>
          )}
          <h1 className="login-company">{companyName || 'HRMS'}</h1>
        </div>

        {/* Card */}
        <div className="login-card">
          <h2 className="signin-title">Sign in</h2>

          {error && (
            <div className="alert alert-error" style={{ marginBottom: 18 }}>
              <AlertCircle size={16} style={{ flexShrink: 0 }} />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleLogin}>
            <div className="form-group">
              <label className="form-label">Email</label>
              <div className="input-group">
                <Mail size={16} className="input-icon" />
                <input
                  type="email"
                  className="form-input"
                  placeholder="name@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="username"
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
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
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
                className="signin-link"
                onClick={() => { setForgotEmail(email); setForgotMsg(''); setForgotErr(''); setShowForgotModal(true); }}
              >
                Forgot password?
              </button>
            </div>

            <button type="submit" className="btn btn-primary btn-block btn-xl" disabled={loading}>
              {loading ? 'Signing in…' : 'Sign In'}
            </button>
          </form>

          <div className="signin-divider"><span>or</span></div>

          <button
            type="button"
            className="btn btn-secondary btn-block"
            onClick={() => { window.location.hash = '#/kiosk'; }}
          >
            <ScanFace size={16} />
            <span>Attendance Kiosk</span>
          </button>
        </div>

        <p className="login-footer">
          © {new Date().getFullYear()} {companyName || 'HRMS'}
        </p>
      </div>

      {/* Forgot Password Modal */}
      {showForgotModal && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ padding: 28, maxWidth: 420 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
              <h3 style={{ fontSize: '1.125rem', fontWeight: 700 }}>Reset Password</h3>
              <button onClick={() => setShowForgotModal(false)} className="btn btn-ghost btn-icon" style={{ padding: 4 }}>
                <X size={18} />
              </button>
            </div>

            <p style={{ color: 'var(--fg-3)', fontSize: '0.8125rem', marginBottom: 16 }}>
              Available for the Admin account only. Employees should contact their administrator.
            </p>

            {forgotErr && <div className="alert alert-error"><AlertCircle size={14} /> <span>{forgotErr}</span></div>}
            {forgotMsg && <div className="alert alert-success"><CheckCircle size={14} /> <span>{forgotMsg}</span></div>}

            <form onSubmit={handleForgotPassword}>
              <div className="form-group">
                <label className="form-label">Admin Email</label>
                <input type="email" className="form-input" placeholder="admin@company.com" value={forgotEmail} onChange={(e) => setForgotEmail(e.target.value)} required />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowForgotModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={forgotLoading}>{forgotLoading ? 'Sending…' : 'Send Reset Link'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
