import React, { useState, useEffect } from 'react';
import { api } from './services/api';
import FounderSignup from './components/FounderSignup';
import Login from './components/Login';
import OwnerDashboard from './components/OwnerDashboard';
import EmployeeDashboard from './components/EmployeeDashboard';
import AttendanceScanner from './components/AttendanceScanner';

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
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const checkStatusAndSession = async () => {
    setLoading(true);
    try {
      const statusRes = await api.getFounderStatus();
      setFounderExists(statusRes.founder_exists);
      if (statusRes.company_name) setCompanyName(statusRes.company_name);

      const token = localStorage.getItem('access_token');
      if (token && statusRes.founder_exists) {
        try {
          const profile = await api.getMe();
          setCurrentUser(profile);
        } catch {
          localStorage.removeItem('access_token');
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

  const handleLogout = () => {
    localStorage.removeItem('access_token');
    localStorage.removeItem('user_profile');
    setCurrentUser(null);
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

  if (currentUser?.role === 'founder') {
    return <OwnerDashboard user={currentUser} companyName={companyName} onLogout={handleLogout} />;
  }

  if (currentUser?.role === 'employee') {
    return <EmployeeDashboard user={currentUser} companyName={companyName} onLogout={handleLogout} />;
  }

  return <Login companyName={companyName} onLoginSuccess={(user) => setCurrentUser(user)} />;
}
