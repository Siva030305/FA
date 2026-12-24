import React, { useState, useEffect } from 'react';
import { api } from './services/api';
import FounderSignup from './components/FounderSignup';
import Login from './components/Login';
import OwnerDashboard from './components/OwnerDashboard';
import EmployeeDashboard from './components/EmployeeDashboard';
import AttendanceScanner from './components/AttendanceScanner';
import ProfileCompletion from './components/ProfileCompletion';
import { ChangePasswordScreen } from './components/hr/MiscPanels';

function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const handler = () => setHash(window.location.hash);
    window.addEventListener('hashchange', handler);
    return () => window.removeEventListener('hashchange', handler);
  }, []);
  return hash;
}

export default function App() {
  const route = useHashRoute();
  const [founderExists, setFounderExists] = useState(null);
  const [companyName, setCompanyName] = useState('HRMS');
  const [logoUrl, setLogoUrl] = useState(null);
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editingProfile, setEditingProfile] = useState(false);

  const checkStatusAndSession = async () => {
    setLoading(true);
    try {
      const statusRes = await api.getFounderStatus();
      setFounderExists(statusRes.founder_exists);
      if (statusRes.company_name) setCompanyName(statusRes.company_name);
      setLogoUrl(statusRes.logo_url || null);

      const token = localStorage.getItem('access_token');
      if (token && statusRes.founder_exists) {
        try {
          const profile = await api.getMe();
          setCurrentUser(profile);
        } catch {
          // api.getMe() already attempted a silent token refresh — session is dead.
          localStorage.removeItem('access_token');
          localStorage.removeItem('refresh_token');
          localStorage.removeItem('user_profile');
          setCurrentUser(null);
        }
      }
    } catch {
      setFounderExists(false);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (route !== '#/kiosk') checkStatusAndSession();
  }, []);

  // Proactively refresh the access token so sessions stay alive indefinitely.
  useEffect(() => {
    if (!currentUser) return;
    const interval = setInterval(async () => {
      const refreshToken = localStorage.getItem('refresh_token');
      if (!refreshToken) return;
      try {
        const res = await api.refreshToken(refreshToken);
        localStorage.setItem('access_token', res.access_token);
        localStorage.setItem('refresh_token', res.refresh_token);
        localStorage.setItem('user_profile', JSON.stringify(res.user));
      } catch {
        // Leave the session alone; the 401 interceptor handles hard expiry.
      }
    }, 30 * 60 * 1000);
    return () => clearInterval(interval);
  }, [currentUser]);

  const handleLogout = () => {
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
    localStorage.removeItem('user_profile');
    setCurrentUser(null);
    setEditingProfile(false);
  };

  const handleProfileSaved = async () => {
    setEditingProfile(false);
    try {
      setCurrentUser(await api.getMe());
    } catch {
      setCurrentUser((u) => (u ? { ...u, profile_completed: true } : u));
    }
  };

  if (route === '#/kiosk') {
    return <AttendanceScanner standalone onBack={() => { window.location.hash = ''; }} />;
  }

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, background: '#f1f5f9' }}>
        <div style={{ width: 40, height: 40, border: '3px solid #e2e8f0', borderTopColor: '#2563eb', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
        <p style={{ color: '#64748b', fontSize: '0.875rem' }}>Connecting to server...</p>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  if (!founderExists) {
    return <FounderSignup onSignupSuccess={(user) => { setFounderExists(true); setCurrentUser(user); }} />;
  }

  if (currentUser) {
    // Accounts created by HR start with a temporary password that must be replaced.
    if (currentUser.must_change_password && currentUser.role !== 'founder') {
      return (
        <ChangePasswordScreen
          user={currentUser}
          forced
          onLogout={handleLogout}
          onDone={async () => {
            try { setCurrentUser(await api.getMe()); } catch { setCurrentUser((u) => ({ ...u, must_change_password: false })); }
          }}
        />
      );
    }

    // Everyone except the Admin fills in their personal/bank details on first sign-in.
    if (currentUser.role !== 'founder' && (!currentUser.profile_completed || editingProfile)) {
      return (
        <ProfileCompletion
          user={currentUser}
          companyName={companyName}
          logoUrl={logoUrl}
          onComplete={handleProfileSaved}
          onLogout={handleLogout}
        />
      );
    }

    if (currentUser.role === 'founder' || currentUser.role === 'hr') {
      return (
        <OwnerDashboard
          user={currentUser}
          companyName={companyName}
          logoUrl={logoUrl}
          onBrandingChange={({ logo_url }) => setLogoUrl(logo_url)}
          onLogout={handleLogout}
        />
      );
    }

    if (currentUser.role === 'manager' || currentUser.role === 'employee') {
      return (
        <EmployeeDashboard
          user={currentUser}
          companyName={companyName}
          logoUrl={logoUrl}
          onEditProfile={() => setEditingProfile(true)}
          onLogout={handleLogout}
        />
      );
    }
  }

  return (
    <Login
      companyName={companyName}
      logoUrl={logoUrl}
      onLoginSuccess={(user) => setCurrentUser(user)}
    />
  );
}
