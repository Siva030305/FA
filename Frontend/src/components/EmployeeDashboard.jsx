import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import Sidebar from './Sidebar';
import DocumentsPanel from './DocumentsPanel';
import { DailyReportForm, DailyReportsAdmin } from './DailyReportPanel';
import { MyLeaves, LeaveApprovals } from './hr/LeavesPanel';
import { MyAttendance, CorrectionApprovals, TeamToday } from './hr/AttendancePanels';
import PoliciesPanel from './hr/PoliciesPanel';
import ReviewsPanel from './hr/ReviewsPanel';
import { MyPayslips } from './hr/PayrollPanels';
import { DirectoryPanel, HolidayCalendar, UserNotificationBell, ChangePasswordScreen } from './hr/MiscPanels';
import { fmtTime, fmtMinutes, workedMinutes, fmtDate, ROLE_LABEL } from './hr/common';
import {
  CheckCircle, ScanFace, Menu, Mail, Phone, Building, Briefcase, Hash, Pencil, CalendarDays, UserCheck,
} from 'lucide-react';

const TAB_TITLES = {
  profile: 'My Profile',
  attendance: 'Attendance',
  leaves: 'Leave',
  payslips: 'Payslips',
  team: 'Team Today',
  approvals: 'Approvals',
  'team-reports': 'Team Daily Reports',
  'daily-report': 'Daily Work Report',
  reviews: 'Performance Reviews',
  documents: 'My Documents',
  policies: 'Company Policies',
  holidays: 'Holiday Calendar',
  directory: 'Employee Directory',
};

// Notification link_tab values from the backend → tabs in this dashboard
const LINK_MAP = { corrections: 'attendance', leaves: 'leaves', payslips: 'payslips', policies: 'policies', reviews: 'reviews', attendance: 'attendance' };

export default function EmployeeDashboard({ user, companyName, logoUrl, onEditProfile, onLogout }) {
  const isManager = user?.role === 'manager';
  const [activeTab, setActiveTab] = useState('profile');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [todayRecord, setTodayRecord] = useState(null);
  const [badges, setBadges] = useState({});
  const [showPwd, setShowPwd] = useState(false);
  const [toast, setToast] = useState('');
  const showToast = (msg) => { setToast(msg); setTimeout(() => setToast(''), 3500); };

  const loadToday = async () => {
    const t = await api.getTodayAttendance('mine').catch(() => []);
    setTodayRecord(t && t.length ? t[0] : null);
  };

  const loadBadges = async () => {
    const [pol, lv, corr] = await Promise.all([
      api.getPendingPolicyCount().catch(() => ({ count: 0 })),
      isManager ? api.getLeaveRequests('team', 'pending').catch(() => []) : Promise.resolve([]),
      isManager ? api.getCorrections('team', 'pending').catch(() => []) : Promise.resolve([]),
    ]);
    setBadges({ policies: pol.count || 0, approvals: (lv?.length || 0) + (corr?.length || 0) });
  };

  useEffect(() => { loadToday(); loadBadges(); }, []);

  const statusMeta = {
    present: ['Present (on time)', 'var(--green)'], late: ['Checked in late', 'var(--amber)'],
    on_leave: ['On leave', 'var(--blue)'], absent: ['Marked absent', 'var(--red)'], holiday: ['Holiday', 'var(--fg-3)'],
    half_day: ['Half day', 'var(--amber)'],
  };
  const [statusText, statusColor] = todayRecord ? (statusMeta[todayRecord.status] || [todayRecord.status, 'var(--fg-3)']) : ['Not checked in', 'var(--fg-3)'];
  const checkedIn = !!todayRecord?.check_in_time;
  const checkedOut = !!todayRecord?.check_out_time;

  return (
    <div className="dashboard-layout">
      {toast && <div className="toast"><CheckCircle size={16} /><span>{toast}</span></div>}

      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        isFounder={false}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        companyName={companyName}
        logoUrl={logoUrl}
        user={user}
        onLogout={onLogout}
        onChangePassword={() => setShowPwd(true)}
        badges={badges}
      />

      <div className="dashboard-main">
        <div className="topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button onClick={() => setMobileSidebarOpen(true)} className="btn btn-ghost btn-icon mobile-only"><Menu size={20} /></button>
            <div>
              <h1 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--fg)' }}>{TAB_TITLES[activeTab] || 'My Portal'}</h1>
              <p style={{ fontSize: '0.75rem', color: 'var(--fg-3)' }}>
                {user?.employee_code || 'EMP'} &middot; {user?.department || 'Staff'} &middot; {ROLE_LABEL[user?.role] || 'Employee'}
              </p>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <UserNotificationBell onNavigate={(t) => setActiveTab(LINK_MAP[t] || t)} />
            <button onClick={() => { window.location.hash = '#/kiosk'; }} className="btn btn-primary btn-sm">
              <ScanFace size={14} /><span>{checkedIn && !checkedOut ? 'Check Out' : 'Face Check-In'}</span>
            </button>
          </div>
        </div>

        {/* Today's status */}
        <div className="section-card" style={{ marginBottom: 24, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ fontSize: '0.6875rem', textTransform: 'uppercase', fontWeight: 700, color: 'var(--fg-4)', letterSpacing: '0.05em', marginBottom: 2 }}>Today's Status</div>
            <div style={{ fontSize: '1.125rem', fontWeight: 700, color: statusColor }}>{statusText}</div>
            {checkedIn && (
              <div style={{ fontSize: '0.75rem', color: 'var(--fg-3)', marginTop: 2 }}>
                In {fmtTime(todayRecord.check_in_time)}
                {checkedOut ? <> · Out {fmtTime(todayRecord.check_out_time)} · Worked {fmtMinutes(workedMinutes(todayRecord))}</> : ' · scan again before you leave to check out'}
              </div>
            )}
          </div>
          <button onClick={() => { window.location.hash = '#/kiosk'; }} className="btn btn-secondary btn-sm">
            <ScanFace size={14} /><span>{!checkedIn ? 'Check In Now' : checkedOut ? 'Update Check-Out' : 'Check Out'}</span>
          </button>
        </div>

        {activeTab === 'profile' && <ProfileCard user={user} onEditProfile={onEditProfile} />}
        {activeTab === 'attendance' && <MyAttendance onToast={showToast} />}
        {activeTab === 'leaves' && <MyLeaves onToast={showToast} onChanged={loadToday} />}
        {activeTab === 'payslips' && <MyPayslips />}
        {activeTab === 'team' && isManager && <TeamToday />}
        {activeTab === 'approvals' && isManager && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <LeaveApprovals user={user} scope="team" onToast={showToast} onChanged={loadBadges} />
            <CorrectionApprovals user={user} scope="team" onToast={(m) => { showToast(m); loadBadges(); }} />
          </div>
        )}
        {activeTab === 'team-reports' && isManager && <DailyReportsAdmin />}
        {activeTab === 'daily-report' && <DailyReportForm onToast={showToast} />}
        {activeTab === 'reviews' && <ReviewsPanel user={user} onToast={showToast} />}
        {activeTab === 'documents' && <DocumentsPanel isFounder={false} onToast={showToast} />}
        {activeTab === 'policies' && <PoliciesPanel user={user} onToast={showToast} onChanged={loadBadges} />}
        {activeTab === 'holidays' && <HolidayCalendar />}
        {activeTab === 'directory' && <DirectoryPanel />}
      </div>

      {showPwd && (
        <ChangePasswordScreen user={user} onCancel={() => setShowPwd(false)}
          onDone={() => { setShowPwd(false); showToast('Password changed'); }} />
      )}
    </div>
  );
}

function ProfileCard({ user, onEditProfile }) {
  const fields = [
    [Hash, 'Employee ID', user?.employee_code],
    [Mail, 'Email', user?.email],
    [Building, 'Department', user?.department],
    [Briefcase, 'Designation', user?.designation],
    [Phone, 'Phone', user?.phone || 'Not provided'],
    [CalendarDays, 'Date of joining', user?.date_of_joining ? fmtDate(user.date_of_joining) : null],
    [UserCheck, 'Role', ROLE_LABEL[user?.role]],
    [ScanFace, 'Face enrollment', user?.face_enrolled ? 'Enrolled' : 'Not enrolled — ask HR'],
  ];
  return (
    <div className="section-card">
      <div className="section-card-header">
        <div>
          <h3 className="section-card-title">Personal Information</h3>
          <p className="section-card-desc">Your profile, bank, and emergency contact details</p>
        </div>
        <button onClick={onEditProfile} className="btn btn-secondary btn-sm"><Pencil size={14} /> <span>Edit Full Profile</span></button>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 20, marginBottom: 28, paddingBottom: 24, borderBottom: '1px solid var(--border)' }}>
        <div className="profile-avatar" style={{ width: 72, height: 72, fontSize: '1.5rem' }}>{user?.full_name ? user.full_name[0].toUpperCase() : 'E'}</div>
        <div>
          <h2 style={{ fontSize: '1.375rem', fontWeight: 700, color: 'var(--fg)', marginBottom: 2 }}>{user?.full_name || 'Employee'}</h2>
          <p style={{ fontSize: '0.875rem', color: 'var(--fg-3)' }}>{user?.designation || 'Staff'} &middot; {user?.department || 'Department'}</p>
          <span className={`badge ${user?.is_active !== false ? 'badge-present' : 'badge-absent'}`} style={{ marginTop: 6 }}>{user?.is_active !== false ? 'Active' : 'Inactive'}</span>
        </div>
      </div>
      <div className="profile-info-grid">
        {fields.map(([Icon, label, value]) => (
          <div className="profile-field" key={label}>
            <div className="profile-field-icon"><Icon size={16} /></div>
            <div><div className="profile-field-label">{label}</div><div className="profile-field-value">{value || '—'}</div></div>
          </div>
        ))}
      </div>
    </div>
  );
}
