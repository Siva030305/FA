import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import Sidebar from './Sidebar';
import FaceEnrollmentModal from './FaceEnrollmentModal';
import LogoCropModal from './LogoCropModal';
import CompanyLogo from './CompanyLogo';
import CelebrationsCard from './CelebrationsCard';
import DocumentsPanel from './DocumentsPanel';
import ActivityLogsPanel from './ActivityLogsPanel';
import LateReportsPanel from './LateReportsPanel';
import { DailyReportsAdmin } from './DailyReportPanel';
import { MyLeaves, LeaveApprovals } from './hr/LeavesPanel';
import { MyAttendance, CorrectionApprovals } from './hr/AttendancePanels';
import PoliciesPanel from './hr/PoliciesPanel';
import ReviewsPanel from './hr/ReviewsPanel';
import { PayrollAdmin, MyPayslips } from './hr/PayrollPanels';
import { UserNotificationBell, ChangePasswordScreen } from './hr/MiscPanels';
import { EditEmployeeModal, BulkImportModal, RoleManagerFields, WorkPolicySettings } from './hr/AdminModals';
import { ROLE_LABEL, fmtTime, fmtMinutes, workedMinutes } from './hr/common';
import {
  Users, Calendar, Clock, Settings as SettingsIcon,
  CheckCircle, AlertTriangle, XCircle, UserPlus, ScanFace,
  Plus, Trash2, MapPin, RefreshCw, Sparkles, Shield, Coffee,
  Check, X, Menu, Radio, CheckCircle2, Bell, ShieldAlert, MapPinOff,
  Image as ImageIcon, Upload, KeyRound, Loader2, Eye, Pencil, FileSpreadsheet
} from 'lucide-react';

const TAB_TITLES = {
  overview: 'Dashboard',
  employees: 'Staff Directory',
  attendance: 'Attendance Log',
  'late-reports': 'Late Attendance Reports',
  leaves: 'Leave Requests',
  'daily-reports': 'Daily Work Reports',
  documents: 'Document Management',
  activity: 'Activity Log',
  holidays: 'Company Holidays',
  settings: 'Settings',
  corrections: 'Attendance Corrections',
  payroll: 'Payroll',
  reviews: 'Performance Reviews',
  policies: 'Company Policies',
  'my-attendance': 'My Attendance',
  'my-leaves': 'My Leave',
  'my-payslips': 'My Payslips',
};
const LINK_MAP = { leaves: 'leaves', corrections: 'corrections', payslips: 'my-payslips', policies: 'policies', reviews: 'reviews', attendance: 'my-attendance' };

export default function OwnerDashboard({ user, companyName, logoUrl, onBrandingChange, onLogout }) {
  const isAdmin = user?.role === 'founder';
  const [editTarget, setEditTarget] = useState(null);
  const [showImport, setShowImport] = useState(false);
  const [showPwd, setShowPwd] = useState(false);
  const [pendingCorrections, setPendingCorrections] = useState(0);
  const [activeTab, setActiveTab] = useState('overview');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [employees, setEmployees] = useState([]);
  const [attendanceToday, setAttendanceToday] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [companySettings, setCompanySettings] = useState(null);
  const [leaveRequests, setLeaveRequests] = useState([]);
  const [loading, setLoading] = useState(true);

  const [showAddEmployeeModal, setShowAddEmployeeModal] = useState(false);
  const [createdEmployeeSuccess, setCreatedEmployeeSuccess] = useState(null);
  const [enrollTargetEmployee, setEnrollTargetEmployee] = useState(null);
  const [showAddHolidayModal, setShowAddHolidayModal] = useState(false);

  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifPanel, setShowNotifPanel] = useState(false);

  const [newEmployee, setNewEmployee] = useState({
    full_name: '', email: '', password: '', employee_code: '',
    department: 'Engineering', designation: 'Developer', phone: '',
    role: 'employee', manager_id: '', date_of_joining: '', date_of_birth: '',
  });
  const [addEmployeeLoading, setAddEmployeeLoading] = useState(false);
  const [addEmployeeError, setAddEmployeeError] = useState('');

  const [newHoliday, setNewHoliday] = useState({ holiday_date: '', title: '', description: '' });

  const [settingsForm, setSettingsForm] = useState({
    company_name: '', office_name: '',
    office_latitude: 12.9716, office_longitude: 77.5946,
    geofence_radius_meters: 100,
    work_start_time: '09:00:00', work_end_time: '18:00:00',
    grace_period_minutes: 15,
  });

  const [gpsDetecting, setGpsDetecting] = useState(false);
  const [toast, setToast] = useState('');

  const [logoUploading, setLogoUploading] = useState(false);
  const [cropLogoUrl, setCropLogoUrl] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState('');
  const [detailsTarget, setDetailsTarget] = useState(null);
  const [detailsData, setDetailsData] = useState(null);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  };

  const loadAllData = async () => {
    setLoading(true);
    try {
      const [empData, attData, holData, setts, lvs, corr] = await Promise.all([
        api.getEmployees().catch(() => []),
        api.getTodayAttendance('all').catch(() => []),
        api.getHolidays().catch(() => []),
        api.getSettings().catch(() => null),
        api.getLeaveRequests('all').catch(() => []),
        api.getCorrections('all', 'pending').catch(() => []),
      ]);
      setPendingCorrections((corr || []).length);
      setEmployees(empData || []);
      setAttendanceToday(attData || []);
      setHolidays(holData || []);
      setLeaveRequests(lvs || []);
      if (setts) {
        setCompanySettings(setts);
        setSettingsForm({
          company_name: setts.company_name || 'My Company',
          office_name: setts.office_name || 'Headquarters',
          office_latitude: setts.office_latitude,
          office_longitude: setts.office_longitude,
          geofence_radius_meters: setts.geofence_radius_meters || 100,
          work_start_time: setts.work_start_time || '09:00:00',
          work_end_time: setts.work_end_time || '18:00:00',
          grace_period_minutes: setts.grace_period_minutes || 15,
        });
      }
    } catch (err) {
      console.error('Error loading dashboard data:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadNotifications = async () => {
    try {
      const [notifs, countRes] = await Promise.all([
        api.getNotifications(30).catch(() => []),
        api.getUnreadCount().catch(() => ({ count: 0 })),
      ]);
      setNotifications(notifs || []);
      setUnreadCount(countRes.count || 0);
    } catch {}
  };

  const handleMarkRead = async (id) => {
    try {
      await api.markNotificationRead(id);
      setNotifications((prev) => prev.map((n) => n.id === id ? { ...n, is_read: true } : n));
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {}
  };

  const handleMarkAllRead = async () => {
    try {
      await api.markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch {}
  };

  useEffect(() => { loadAllData(); loadNotifications(); }, []);

  useEffect(() => {
    const interval = setInterval(loadNotifications, 30000);
    return () => clearInterval(interval);
  }, []);

  const openAddEmployeeModal = async () => {
    setAddEmployeeError('');
    setCreatedEmployeeSuccess(null);
    setShowAddEmployeeModal(true);
    try {
      const res = await api.getNextEmployeeCode();
      setNewEmployee((prev) => ({ ...prev, employee_code: res.next_employee_code || 'EMP-001' }));
    } catch {
      setNewEmployee((prev) => ({ ...prev, employee_code: 'EMP-001' }));
    }
  };

  const handleCreateEmployee = async (e) => {
    e.preventDefault();
    setAddEmployeeLoading(true);
    setAddEmployeeError('');
    try {
      const payload = { ...newEmployee };
      ['manager_id', 'date_of_joining', 'date_of_birth', 'phone'].forEach((k) => { if (!payload[k]) payload[k] = null; });
      const res = await api.createEmployee(payload);
      setCreatedEmployeeSuccess(res.employee);
      showToast(`Employee ${res.employee.full_name} created with ID ${res.employee.employee_code}!`);
      loadAllData();
    } catch (err) {
      setAddEmployeeError(err.message || 'Failed to create employee.');
    } finally {
      setAddEmployeeLoading(false);
    }
  };

  const handleAddHoliday = async (e) => {
    e.preventDefault();
    try {
      await api.addHoliday(newHoliday);
      showToast(`Holiday added for ${newHoliday.holiday_date}`);
      setShowAddHolidayModal(false);
      setNewHoliday({ holiday_date: '', title: '', description: '' });
      loadAllData();
    } catch (err) { alert(err.message || 'Failed to add holiday'); }
  };

  const handleDeleteHoliday = async (id) => {
    if (!confirm('Remove this holiday?')) return;
    try {
      await api.deleteHoliday(id);
      showToast('Holiday removed');
      loadAllData();
    } catch (err) { alert(err.message || 'Failed to delete holiday'); }
  };

  const handleUpdateSettings = async (e) => {
    e.preventDefault();
    try {
      await api.updateSettings(settingsForm);
      showToast('Settings updated successfully!');
      loadAllData();
    } catch (err) { showToast(err.message || 'Failed to update settings'); }
  };

  const handleTriggerMorningRoutine = async () => {
    try {
      const res = await api.triggerMorningAbsenceRoutine();
      showToast(`Morning check finished: ${res.records_processed} records updated`);
      loadAllData();
    } catch (err) { alert(err.message || 'Error executing routine'); }
  };

  const handleLogoUpload = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      showToast('Please select a valid image file (PNG, JPG, WEBP, SVG, etc.)');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      showToast('Please choose an image smaller than 10 MB');
      return;
    }

    if (cropLogoUrl) URL.revokeObjectURL(cropLogoUrl);
    setCropLogoUrl(URL.createObjectURL(file));
  };

  const handleCropCancel = () => {
    if (cropLogoUrl) URL.revokeObjectURL(cropLogoUrl);
    setCropLogoUrl(null);
  };

  const handleCropConfirm = async (croppedBlob) => {
    if (croppedBlob.size > 2 * 1024 * 1024) {
      showToast('Cropped logo exceeds 2 MB. Try zooming in or choosing a smaller image.');
      return;
    }

    setLogoUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', new File([croppedBlob], 'company-logo.png', { type: 'image/png' }));
      const res = await api.uploadLogo(fd);
      showToast('Company logo updated');
      onBrandingChange?.({ logo_url: res.logo_url });
      if (cropLogoUrl) URL.revokeObjectURL(cropLogoUrl);
      setCropLogoUrl(null);
      loadAllData();
    } catch (err) {
      showToast(err.message || 'Logo upload failed');
    } finally {
      setLogoUploading(false);
    }
  };

  const handleLogoRemove = async () => {
    if (!confirm('Remove the company logo and revert to the default mark?')) return;
    try {
      await api.removeLogo();
      showToast('Company logo removed');
      onBrandingChange?.({ logo_url: null });
      loadAllData();
    } catch (err) {
      showToast(err.message || 'Could not remove the logo');
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (resetPassword.length < 6) {
      setResetError('Password must be at least 6 characters');
      return;
    }
    setResetLoading(true);
    setResetError('');
    try {
      await api.resetEmployeePassword(resetTarget.id, resetPassword);
      showToast(`Password reset for ${resetTarget.full_name}`);
      setResetTarget(null);
      setResetPassword('');
    } catch (err) {
      setResetError(err.message || 'Password reset failed');
    } finally {
      setResetLoading(false);
    }
  };

  const openEmployeeDetails = async (emp) => {
    setDetailsTarget(emp);
    setDetailsData(null);
    try {
      setDetailsData(await api.getEmployeeDetails(emp.id));
    } catch {
      setDetailsData({ profile: emp, details: null });
    }
  };

  const useCurrentLocationForOffice = () => {
    if (!navigator.geolocation) { alert('Geolocation not supported.'); return; }
    setGpsDetecting(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setSettingsForm((prev) => ({
          ...prev,
          office_latitude: parseFloat(pos.coords.latitude.toFixed(6)),
          office_longitude: parseFloat(pos.coords.longitude.toFixed(6)),
        }));
        setGpsDetecting(false);
        showToast(`Office coordinates set to ${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`);
      },
      () => { setGpsDetecting(false); alert('Could not access GPS location.'); },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const totalEmployees = employees.length;
  const presentToday = attendanceToday.filter((a) => a.status === 'present').length;
  const lateToday = attendanceToday.filter((a) => a.status === 'late').length;
  const absentToday = attendanceToday.filter((a) => a.status === 'absent').length;
  const pendingLeaves = leaveRequests.filter((r) => r.status === 'pending').length;

  return (
    <div className="dashboard-layout">
      {/* Toast */}
      {toast && (
        <div className="toast">
          <CheckCircle size={16} />
          <span>{toast}</span>
        </div>
      )}

      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onAddEmployee={openAddEmployeeModal}
        isFounder={true}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        companyName={companySettings?.company_name || companyName}
        logoUrl={companySettings?.logo_url || logoUrl}
        user={user}
        onLogout={onLogout}
        onChangePassword={() => setShowPwd(true)}
        badges={{ leaves: pendingLeaves, corrections: pendingCorrections }}
      />

      <div className="dashboard-main">
        {/* Topbar */}
        <div className="topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button onClick={() => setMobileSidebarOpen(true)} className="btn btn-ghost btn-icon mobile-only">
              <Menu size={20} />
            </button>
            <div>
              <h1 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--fg)' }}>
                {TAB_TITLES[activeTab] || 'Dashboard'}
              </h1>
              <p style={{ fontSize: '0.75rem', color: 'var(--fg-3)' }}>
                {companySettings?.company_name || companyName || 'HRMS'} &middot; {isAdmin ? 'Admin' : 'HR'} Portal
              </p>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button onClick={loadAllData} className="btn btn-ghost btn-icon" title="Refresh data">
              <RefreshCw size={16} />
            </button>
            <UserNotificationBell onNavigate={(t) => setActiveTab(LINK_MAP[t] || t)} />
            <div style={{ position: 'relative' }}>
              <button onClick={() => { setShowNotifPanel(!showNotifPanel); if (!showNotifPanel) loadNotifications(); }} className="btn btn-ghost btn-icon" title="Security & attendance alerts" style={{ position: 'relative' }}>
                <ShieldAlert size={18} />
                {unreadCount > 0 && (
                  <span style={{ position: 'absolute', top: 2, right: 2, width: 18, height: 18, borderRadius: '50%', background: 'var(--red)', color: '#fff', fontSize: '0.625rem', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1 }}>
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {showNotifPanel && (
                <>
                  <div style={{ position: 'fixed', inset: 0, zIndex: 90 }} onClick={() => setShowNotifPanel(false)} />
                  <div style={{ position: 'absolute', right: 0, top: '100%', marginTop: 8, width: 380, maxHeight: 480, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, boxShadow: '0 12px 40px rgba(0,0,0,0.12)', zIndex: 100, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                    <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.9375rem', color: 'var(--fg)' }}>
                        Notifications {unreadCount > 0 && <span style={{ color: 'var(--red)', fontSize: '0.8125rem' }}>({unreadCount})</span>}
                      </div>
                      {unreadCount > 0 && (
                        <button onClick={handleMarkAllRead} className="btn btn-ghost btn-sm" style={{ fontSize: '0.75rem' }}>Mark all read</button>
                      )}
                    </div>
                    <div style={{ overflowY: 'auto', flex: 1 }}>
                      {notifications.length === 0 ? (
                        <div style={{ padding: 32, textAlign: 'center', color: 'var(--fg-4)', fontSize: '0.8125rem' }}>
                          <Bell size={24} style={{ opacity: 0.3, marginBottom: 8 }} />
                          <p>No notifications yet</p>
                        </div>
                      ) : (
                        notifications.map((n) => (
                          <div key={n.id} onClick={() => !n.is_read && handleMarkRead(n.id)}
                            style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', cursor: n.is_read ? 'default' : 'pointer', background: n.is_read ? 'transparent' : 'var(--blue-light)', display: 'flex', gap: 12, alignItems: 'flex-start', transition: 'background 0.2s' }}>
                            <div style={{ width: 34, height: 34, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                              background: n.type === 'spoofing_alert' ? 'var(--red-light)' : n.type === 'geofence_violation' ? 'var(--amber-light)' : 'var(--blue-light)',
                              color: n.type === 'spoofing_alert' ? 'var(--red)' : n.type === 'geofence_violation' ? 'var(--amber-dark)' : 'var(--blue)' }}>
                              {n.type === 'spoofing_alert' ? <ShieldAlert size={16} /> : n.type === 'geofence_violation' ? <MapPinOff size={16} /> : <Bell size={16} />}
                            </div>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                                <span style={{ fontWeight: n.is_read ? 500 : 700, fontSize: '0.8125rem', color: 'var(--fg)' }}>{n.title}</span>
                                {!n.is_read && <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--blue)', flexShrink: 0 }} />}
                              </div>
                              <p style={{ fontSize: '0.75rem', color: 'var(--fg-3)', margin: '2px 0 0', lineHeight: 1.4, overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{n.message}</p>
                              <div style={{ fontSize: '0.6875rem', color: 'var(--fg-4)', marginTop: 4 }}>
                                {n.profiles?.full_name && <span style={{ marginRight: 8 }}>{n.profiles.full_name} ({n.profiles.employee_code})</span>}
                                {n.created_at && new Date(n.created_at).toLocaleString()}
                              </div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* OVERVIEW TAB */}
        {activeTab === 'overview' && (
          <div>
            {/* Stat Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 24 }}>
              <div className="stat-card">
                <div className="stat-card-icon" style={{ background: 'var(--blue-light)', color: 'var(--blue)' }}>
                  <Users size={20} />
                </div>
                <div>
                  <div className="stat-card-label">Total Employees</div>
                  <div className="stat-card-value">{totalEmployees}</div>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-card-icon" style={{ background: 'var(--green-light)', color: 'var(--green)' }}>
                  <CheckCircle size={20} />
                </div>
                <div>
                  <div className="stat-card-label">Present Today</div>
                  <div className="stat-card-value" style={{ color: 'var(--green)' }}>{presentToday}</div>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-card-icon" style={{ background: 'var(--amber-light)', color: 'var(--amber)' }}>
                  <Clock size={20} />
                </div>
                <div>
                  <div className="stat-card-label">Late Today</div>
                  <div className="stat-card-value" style={{ color: 'var(--amber)' }}>{lateToday}</div>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-card-icon" style={{ background: 'var(--red-light)', color: 'var(--red)' }}>
                  <XCircle size={20} />
                </div>
                <div>
                  <div className="stat-card-label">Absent Today</div>
                  <div className="stat-card-value" style={{ color: 'var(--red)' }}>{absentToday}</div>
                </div>
              </div>
            </div>

            {/* Celebrations */}
            <div style={{ marginBottom: 24 }}>
              <CelebrationsCard days={30} />
            </div>

            {/* Recent Activity */}
            <div className="section-card">
              <div className="section-card-header">
                <div>
                  <h3 className="section-card-title">Recent Attendance Activity</h3>
                  <p className="section-card-desc">Today's facial verification events</p>
                </div>
                <button onClick={handleTriggerMorningRoutine} className="btn btn-secondary btn-sm">
                  <RefreshCw size={14} />
                  <span>Run Morning Check</span>
                </button>
              </div>

              {attendanceToday.length === 0 ? (
                <div className="empty-state">No check-ins recorded yet for today.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {attendanceToday.map((att) => (
                    <div key={att.id} className="activity-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <div className="profile-avatar" style={{ width: 38, height: 38, fontSize: '0.8125rem' }}>
                          {att.profiles?.full_name ? att.profiles.full_name[0] : 'U'}
                        </div>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: '0.875rem', color: 'var(--fg)' }}>
                            {att.profiles?.full_name || 'Staff Member'}
                            <span style={{ color: 'var(--fg-3)', fontWeight: 400, marginLeft: 6 }}>
                              {att.profiles?.employee_code || ''}
                            </span>
                          </div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--fg-3)' }}>
                            {att.profiles?.department || 'Department'} &middot; {att.check_in_time ? new Date(att.check_in_time).toLocaleTimeString() : 'Pending'}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        {att.distance_from_office_meters !== null && (
                          <span style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>
                            <MapPin size={12} style={{ verticalAlign: -2, marginRight: 3 }} />
                            {att.distance_from_office_meters}m
                          </span>
                        )}
                        <span className={`badge badge-${att.status}`}>{att.status}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* EMPLOYEES TAB */}
        {activeTab === 'employees' && (
          <div className="section-card">
            <div className="section-card-header">
              <div>
                <h3 className="section-card-title">Employee Management</h3>
                <p className="section-card-desc">Create accounts and register faces for attendance</p>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => setShowImport(true)} className="btn btn-secondary btn-sm">
                  <FileSpreadsheet size={14} />
                  <span>Import Excel</span>
                </button>
                <button onClick={openAddEmployeeModal} className="btn btn-primary btn-sm">
                  <UserPlus size={14} />
                  <span>Add Employee</span>
                </button>
              </div>
            </div>

            <div className="data-table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Name</th>
                    <th>Department</th>
                    <th>Role / Manager</th>
                    <th>Face Status</th>
                    <th>Profile</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {employees.length === 0 ? (
                    <tr>
                      <td colSpan="8" className="empty-state">No employees registered yet.</td>
                    </tr>
                  ) : (
                    employees.map((emp) => (
                      <tr key={emp.id}>
                        <td><span className="badge" style={{ background: 'var(--blue-light)', color: 'var(--blue)', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{emp.employee_code || 'EMP'}</span></td>
                        <td><div style={{ fontWeight: 600 }}>{emp.full_name}</div><div style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>{emp.email}</div></td>
                        <td>{emp.department} &middot; {emp.designation}</td>
                        <td><div style={{ fontWeight: 600, fontSize: '0.8125rem' }}>{ROLE_LABEL[emp.role] || emp.role}</div><div style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>{emp.manager_name ? `→ ${emp.manager_name}` : 'No manager'}</div></td>
                        <td>
                          {emp.face_enrolled ? (
                            <span className="badge badge-present"><CheckCircle size={12} /> Enrolled</span>
                          ) : (
                            <span className="badge badge-absent"><XCircle size={12} /> Not Enrolled</span>
                          )}
                        </td>
                        <td>
                          {emp.profile_completed ? (
                            <span className="badge badge-present"><CheckCircle size={12} /> Complete</span>
                          ) : (
                            <span className="badge badge-leave"><AlertTriangle size={12} /> Pending</span>
                          )}
                        </td>
                        <td>
                          <span className={`badge ${emp.is_active ? 'badge-present' : 'badge-absent'}`}>
                            {emp.is_active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button onClick={() => setEnrollTargetEmployee(emp)} className="btn btn-secondary btn-sm">
                              <ScanFace size={14} />
                              <span>{emp.face_enrolled ? 'Update Face' : 'Register Face'}</span>
                            </button>
                            {(isAdmin || emp.role !== 'hr') && (
                              <button onClick={() => setEditTarget(emp)} className="btn btn-secondary btn-sm btn-icon" title="Edit, change role/manager, deactivate">
                                <Pencil size={14} />
                              </button>
                            )}
                            <button onClick={() => openEmployeeDetails(emp)} className="btn btn-secondary btn-sm btn-icon" title="View full profile">
                              <Eye size={14} />
                            </button>
                            <button
                              onClick={() => { setResetTarget(emp); setResetPassword(''); setResetError(''); }}
                              className="btn btn-secondary btn-sm btn-icon"
                              title="Reset password"
                            >
                              <KeyRound size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ATTENDANCE TAB */}
        {activeTab === 'attendance' && (
          <div className="section-card">
            <div className="section-card-header">
              <div>
                <h3 className="section-card-title">Today's Attendance Ledger</h3>
                <p className="section-card-desc">GPS distances, ArcFace similarity, and liveness scores</p>
              </div>
            </div>

            <div className="data-table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Status</th>
                    <th>Check-In</th>
                    <th>Check-Out</th>
                    <th>Hours</th>
                    <th>Distance</th>
                    <th>Liveness</th>
                    <th>Face Match</th>
                    <th>Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {attendanceToday.length === 0 ? (
                    <tr>
                      <td colSpan="9" className="empty-state">No records for today.</td>
                    </tr>
                  ) : (
                    attendanceToday.map((att) => (
                      <tr key={att.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{att.profiles?.full_name || 'Staff'}</div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>{att.profiles?.employee_code} &middot; {att.profiles?.department}</div>
                        </td>
                        <td><span className={`badge badge-${att.status}`}>{att.status}</span></td>
                        <td>{fmtTime(att.check_in_time)}</td>
                        <td>{fmtTime(att.check_out_time)}</td>
                        <td>{fmtMinutes(workedMinutes(att))}</td>
                        <td>{att.distance_from_office_meters != null ? `${att.distance_from_office_meters} m` : '—'}</td>
                        <td>{att.liveness_score != null ? `${(att.liveness_score * 100).toFixed(0)}%` : '—'}</td>
                        <td>{att.match_similarity !== null ? `${(att.match_similarity * 100).toFixed(0)}%` : '—'}</td>
                        <td style={{ color: 'var(--fg-3)', fontSize: '0.8125rem' }}>{att.remarks || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* HOLIDAYS TAB */}
        {activeTab === 'holidays' && (
          <div className="section-card">
            <div className="section-card-header">
              <div>
                <h3 className="section-card-title">Company Holidays</h3>
                <p className="section-card-desc">Employees are exempt from absence marking on these dates</p>
              </div>
              <button onClick={() => setShowAddHolidayModal(true)} className="btn btn-primary btn-sm">
                <Plus size={14} />
                <span>Add Holiday</span>
              </button>
            </div>

            <div className="data-table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Title</th>
                    <th>Description</th>
                    <th style={{ width: 80 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {holidays.length === 0 ? (
                    <tr>
                      <td colSpan="4" className="empty-state">No holidays added yet.</td>
                    </tr>
                  ) : (
                    holidays.map((h) => (
                      <tr key={h.id}>
                        <td style={{ fontWeight: 600 }}>{h.holiday_date}</td>
                        <td>{h.title}</td>
                        <td style={{ color: 'var(--fg-3)' }}>{h.description || '—'}</td>
                        <td>
                          <button onClick={() => handleDeleteHoliday(h.id)} className="btn btn-danger btn-sm btn-icon">
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* LEAVES TAB */}
        {activeTab === 'leaves' && <LeaveApprovals user={user} scope="all" onToast={showToast} onChanged={loadAllData} />}

        {/* NEW HRMS MODULES */}
        {activeTab === 'corrections' && <CorrectionApprovals user={user} scope="all" onToast={(m) => { showToast(m); loadAllData(); }} />}
        {activeTab === 'payroll' && <PayrollAdmin onToast={showToast} />}
        {activeTab === 'reviews' && <ReviewsPanel user={user} onToast={showToast} />}
        {activeTab === 'policies' && <PoliciesPanel user={user} onToast={showToast} />}
        {activeTab === 'my-attendance' && <MyAttendance onToast={showToast} />}
        {activeTab === 'my-leaves' && <MyLeaves onToast={showToast} />}
        {activeTab === 'my-payslips' && <MyPayslips />}

        {/* LATE REPORTS TAB */}
        {activeTab === 'late-reports' && <LateReportsPanel onToast={showToast} />}

        {/* DAILY REPORTS TAB */}
        {activeTab === 'daily-reports' && <DailyReportsAdmin />}

        {/* DOCUMENTS TAB */}
        {activeTab === 'documents' && (
          <DocumentsPanel isFounder employees={employees} onToast={showToast} />
        )}

        {/* ACTIVITY LOG TAB */}
        {activeTab === 'activity' && <ActivityLogsPanel />}

        {/* SETTINGS TAB */}
        {activeTab === 'settings' && isAdmin && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 760 }}>
          {/* Branding */}
          <div className="section-card">
            <div className="section-card-header">
              <div>
                <h3 className="section-card-title">Company Branding</h3>
                <p className="section-card-desc">Your name and logo appear across the portal and login screen</p>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 20, marginBottom: 20, flexWrap: 'wrap' }}>
              <div
                style={{
                  width: 88, height: 88, borderRadius: 12, border: '1px dashed var(--border)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  background: 'var(--bg)', flexShrink: 0,
                }}
              >
                {companySettings?.logo_url ? (
                  <img
                    src={companySettings.logo_url}
                    alt="Company logo"
                    style={{ maxWidth: 72, maxHeight: 72, objectFit: 'contain' }}
                  />
                ) : (
                  <ImageIcon size={28} style={{ color: 'var(--fg-4)' }} />
                )}
              </div>

              <div style={{ flex: 1, minWidth: 220 }}>
                <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--fg)', marginBottom: 4 }}>
                  {companySettings?.logo_url ? 'Logo uploaded' : 'No logo uploaded'}
                </div>
                <p style={{ fontSize: '0.75rem', color: 'var(--fg-3)', marginBottom: 12 }}>
                  PNG, JPG, or SVG &middot; max 2 MB &middot; a square image works best
                </p>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <label className="btn btn-primary btn-sm" style={{ cursor: logoUploading ? 'default' : 'pointer' }}>
                    {logoUploading ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
                    <span>{logoUploading ? 'Uploading...' : companySettings?.logo_url ? 'Replace Logo' : 'Upload Logo'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleLogoUpload}
                      disabled={logoUploading}
                      style={{ display: 'none' }}
                    />
                  </label>
                  {companySettings?.logo_url && (
                    <button onClick={handleLogoRemove} className="btn btn-secondary btn-sm">
                      <Trash2 size={14} /> <span>Remove</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            <form onSubmit={handleUpdateSettings}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Company Name</label>
                <input
                  type="text"
                  className="form-input"
                  value={settingsForm.company_name}
                  onChange={(e) => setSettingsForm({ ...settingsForm, company_name: e.target.value })}
                  placeholder="e.g. Acme Technologies Pvt Ltd"
                  required
                />
                <p className="form-hint">Shown in the sidebar, login page, and page titles.</p>
              </div>
              <button type="submit" className="btn btn-primary" style={{ marginTop: 16 }}>
                Save Branding
              </button>
            </form>
          </div>

          <div className="section-card">
            <div className="section-card-header">
              <div>
                <h3 className="section-card-title">Geofence & Shift Configuration</h3>
                <p className="section-card-desc">Configure workplace coordinates and attendance rules</p>
              </div>
              <span className="badge badge-present" style={{ gap: 4 }}>
                <Radio size={12} /> Geofencing Active
              </span>
            </div>

            {/* Location Banner */}
            <div className="alert alert-info" style={{ marginBottom: 24, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <MapPin size={20} />
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{settingsForm.office_name || 'Main Workplace'}</div>
                  <div style={{ fontSize: '0.75rem', opacity: 0.8, fontFamily: 'var(--font-mono)' }}>
                    {settingsForm.office_latitude.toFixed(5)}, {settingsForm.office_longitude.toFixed(5)} &middot; {settingsForm.geofence_radius_meters}m radius
                  </div>
                </div>
              </div>
              <button type="button" onClick={useCurrentLocationForOffice} className="btn btn-secondary btn-sm" disabled={gpsDetecting}>
                <MapPin size={14} />
                <span>{gpsDetecting ? 'Detecting...' : 'Use My Location'}</span>
              </button>
            </div>

            <form onSubmit={handleUpdateSettings}>
              <div className="form-group">
                <label className="form-label">Office Name</label>
                <input type="text" className="form-input" value={settingsForm.office_name} onChange={(e) => setSettingsForm({ ...settingsForm, office_name: e.target.value })} placeholder="e.g. Headquarters" required />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="form-group">
                  <label className="form-label">Latitude</label>
                  <input type="number" step="any" className="form-input" value={settingsForm.office_latitude} onChange={(e) => setSettingsForm({ ...settingsForm, office_latitude: parseFloat(e.target.value) || 0 })} required />
                </div>
                <div className="form-group">
                  <label className="form-label">Longitude</label>
                  <input type="number" step="any" className="form-input" value={settingsForm.office_longitude} onChange={(e) => setSettingsForm({ ...settingsForm, office_longitude: parseFloat(e.target.value) || 0 })} required />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Geofence Radius (metres)</label>
                <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                  {[100, 200, 500, 1000].map((preset) => (
                    <button key={preset} type="button" onClick={() => setSettingsForm({ ...settingsForm, geofence_radius_meters: preset })}
                      className={`btn btn-sm ${settingsForm.geofence_radius_meters === preset ? 'btn-primary' : 'btn-secondary'}`}>
                      {preset}m
                    </button>
                  ))}
                </div>
                <input type="number" className="form-input" value={settingsForm.geofence_radius_meters} onChange={(e) => setSettingsForm({ ...settingsForm, geofence_radius_meters: parseFloat(e.target.value) || 100 })} required />
                <p className="form-hint">Employees outside {settingsForm.geofence_radius_meters}m can still check in, but you'll be notified.</p>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                <div className="form-group">
                  <label className="form-label">Shift Start</label>
                  <input type="text" className="form-input" value={settingsForm.work_start_time} onChange={(e) => setSettingsForm({ ...settingsForm, work_start_time: e.target.value })} required />
                </div>
                <div className="form-group">
                  <label className="form-label">Shift End</label>
                  <input type="text" className="form-input" value={settingsForm.work_end_time} onChange={(e) => setSettingsForm({ ...settingsForm, work_end_time: e.target.value })} required />
                </div>
                <div className="form-group">
                  <label className="form-label">Grace Period (min)</label>
                  <input type="number" className="form-input" value={settingsForm.grace_period_minutes} onChange={(e) => setSettingsForm({ ...settingsForm, grace_period_minutes: parseInt(e.target.value) || 0 })} required />
                </div>
              </div>

              <button type="submit" className="btn btn-primary btn-block" style={{ marginTop: 20 }}>
                Save Settings
              </button>
            </form>
          </div>

          <WorkPolicySettings settings={companySettings} onSaved={(m) => { showToast(m); loadAllData(); }} />
          </div>
        )}
      </div>

      {/* ADD EMPLOYEE MODAL */}
      {showAddEmployeeModal && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <div>
                <h3 className="modal-title">Add New Employee</h3>
                <p style={{ fontSize: '0.75rem', color: 'var(--fg-3)' }}>Create account then register face</p>
              </div>
              <button onClick={() => { setShowAddEmployeeModal(false); setCreatedEmployeeSuccess(null); }} className="btn btn-ghost btn-icon">
                <X size={18} />
              </button>
            </div>

            {addEmployeeError && (
              <div className="alert alert-error" style={{ marginBottom: 16 }}>
                <AlertTriangle size={16} /> <span>{addEmployeeError}</span>
              </div>
            )}

            {createdEmployeeSuccess ? (
              <div style={{ textAlign: 'center', padding: '12px 0' }}>
                <div style={{ width: 48, height: 48, borderRadius: '50%', background: 'var(--green-light)', color: 'var(--green)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
                  <CheckCircle2 size={28} />
                </div>
                <h4 style={{ fontSize: '1.125rem', fontWeight: 700, color: 'var(--fg)', marginBottom: 4 }}>Employee Created</h4>
                <p style={{ color: 'var(--fg-2)', fontSize: '0.875rem', marginBottom: 12 }}>
                  <strong>{createdEmployeeSuccess.full_name}</strong> &mdash; ID:
                </p>
                <div style={{ display: 'inline-block', background: 'var(--blue-light)', padding: '6px 20px', borderRadius: 8, fontWeight: 700, fontSize: '1.125rem', fontFamily: 'var(--font-mono)', color: 'var(--blue)', marginBottom: 20 }}>
                  {createdEmployeeSuccess.employee_code}
                </div>
                <p style={{ fontSize: '0.8125rem', color: 'var(--fg-3)', marginBottom: 20 }}>
                  You can register their face now or later from the employee list.
                </p>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button onClick={() => { setShowAddEmployeeModal(false); setEnrollTargetEmployee(createdEmployeeSuccess); setCreatedEmployeeSuccess(null); }} className="btn btn-primary" style={{ flex: 1 }}>
                    <ScanFace size={16} /> <span>Register Face Now</span>
                  </button>
                  <button onClick={() => { setShowAddEmployeeModal(false); setCreatedEmployeeSuccess(null); }} className="btn btn-secondary">
                    Later
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateEmployee}>
                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <label className="form-label" style={{ margin: 0 }}>Employee ID</label>
                    <span className="badge" style={{ background: 'var(--blue-light)', color: 'var(--blue)', fontSize: '0.6875rem' }}>Auto-Generated</span>
                  </div>
                  <input type="text" className="form-input" value={newEmployee.employee_code} onChange={(e) => setNewEmployee({ ...newEmployee, employee_code: e.target.value })} style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }} required />
                </div>

                <div className="form-group">
                  <label className="form-label">Full Name</label>
                  <input type="text" className="form-input" placeholder="Employee full name" value={newEmployee.full_name} onChange={(e) => setNewEmployee({ ...newEmployee, full_name: e.target.value })} required />
                </div>

                <div className="form-group">
                  <label className="form-label">Email</label>
                  <input type="email" className="form-input" placeholder="employee@company.com" value={newEmployee.email} onChange={(e) => setNewEmployee({ ...newEmployee, email: e.target.value })} required />
                </div>

                <div className="form-group">
                  <label className="form-label">Temporary Password</label>
                  <input type="password" className="form-input" placeholder="Min 6 characters" value={newEmployee.password} onChange={(e) => setNewEmployee({ ...newEmployee, password: e.target.value })} required />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div className="form-group">
                    <label className="form-label">Department</label>
                    <input type="text" className="form-input" value={newEmployee.department} onChange={(e) => setNewEmployee({ ...newEmployee, department: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Designation</label>
                    <input type="text" className="form-input" value={newEmployee.designation} onChange={(e) => setNewEmployee({ ...newEmployee, designation: e.target.value })} />
                  </div>
                </div>

                <RoleManagerFields actor={user} value={newEmployee} onChange={setNewEmployee} />
                <p className="form-hint">The employee must change this temporary password at first sign-in.</p>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
                  <button type="button" onClick={() => setShowAddEmployeeModal(false)} className="btn btn-secondary">Cancel</button>
                  <button type="submit" className="btn btn-primary" disabled={addEmployeeLoading}>
                    {addEmployeeLoading ? 'Creating...' : 'Create Employee'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ADD HOLIDAY MODAL */}
      {showAddHolidayModal && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h3 className="modal-title">Add Company Holiday</h3>
              <button onClick={() => setShowAddHolidayModal(false)} className="btn btn-ghost btn-icon">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleAddHoliday}>
              <div className="form-group">
                <label className="form-label">Date</label>
                <input type="date" className="form-input" value={newHoliday.holiday_date} onChange={(e) => setNewHoliday({ ...newHoliday, holiday_date: e.target.value })} required />
              </div>
              <div className="form-group">
                <label className="form-label">Title</label>
                <input type="text" className="form-input" placeholder="e.g. National Day" value={newHoliday.title} onChange={(e) => setNewHoliday({ ...newHoliday, title: e.target.value })} required />
              </div>
              <div className="form-group">
                <label className="form-label">Description (optional)</label>
                <input type="text" className="form-input" value={newHoliday.description} onChange={(e) => setNewHoliday({ ...newHoliday, description: e.target.value })} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
                <button type="button" onClick={() => setShowAddHolidayModal(false)} className="btn btn-secondary">Cancel</button>
                <button type="submit" className="btn btn-primary">Save Holiday</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RESET PASSWORD MODAL */}
      {resetTarget && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: 440 }}>
            <div className="modal-header">
              <div>
                <h3 className="modal-title">Reset Password</h3>
                <p style={{ fontSize: '0.75rem', color: 'var(--fg-3)' }}>
                  {resetTarget.full_name} &middot; {resetTarget.employee_code}
                </p>
              </div>
              <button onClick={() => setResetTarget(null)} className="btn btn-ghost btn-icon">
                <X size={18} />
              </button>
            </div>

            <div className="alert alert-info" style={{ marginBottom: 16 }}>
              <KeyRound size={16} />
              <span>Share the new password with the employee directly. They can sign in with it immediately.</span>
            </div>

            {resetError && (
              <div className="alert alert-error" style={{ marginBottom: 16 }}>
                <AlertTriangle size={16} /> <span>{resetError}</span>
              </div>
            )}

            <form onSubmit={handleResetPassword}>
              <div className="form-group">
                <label className="form-label">New Password</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="Minimum 6 characters"
                  value={resetPassword}
                  onChange={(e) => { setResetPassword(e.target.value); setResetError(''); }}
                  autoFocus
                  required
                />
                <p className="form-hint">Shown as plain text so you can copy it before sharing.</p>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
                <button type="button" onClick={() => setResetTarget(null)} className="btn btn-secondary">Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={resetLoading}>
                  {resetLoading ? 'Resetting...' : 'Reset Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EMPLOYEE DETAILS MODAL */}
      {detailsTarget && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: 680, maxHeight: '88vh', overflowY: 'auto' }}>
            <div className="modal-header">
              <div>
                <h3 className="modal-title">{detailsTarget.full_name}</h3>
                <p style={{ fontSize: '0.75rem', color: 'var(--fg-3)' }}>
                  {detailsTarget.employee_code} &middot; {detailsTarget.department} &middot; {detailsTarget.designation}
                </p>
              </div>
              <button onClick={() => { setDetailsTarget(null); setDetailsData(null); }} className="btn btn-ghost btn-icon">
                <X size={18} />
              </button>
            </div>

            {!detailsData ? (
              <div className="empty-state">Loading profile...</div>
            ) : !detailsData.details ? (
              <div className="alert alert-warning">
                <AlertTriangle size={16} />
                <span>This employee hasn't completed their profile yet. They'll be prompted on their next sign-in.</span>
              </div>
            ) : (
              <DetailsView profile={detailsData.profile} details={detailsData.details} />
            )}
          </div>
        </div>
      )}

      {editTarget && (
        <EditEmployeeModal actor={user} employee={editTarget} onClose={() => setEditTarget(null)}
          onSaved={(m) => { setEditTarget(null); showToast(m); loadAllData(); }} />
      )}
      {showImport && (
        <BulkImportModal onClose={() => setShowImport(false)}
          onDone={() => { setShowImport(false); showToast('Import finished'); loadAllData(); }} />
      )}
      {showPwd && (
        <ChangePasswordScreen user={user} onCancel={() => setShowPwd(false)}
          onDone={() => { setShowPwd(false); showToast('Password changed'); }} />
      )}

      {/* LOGO CROP MODAL */}
      {cropLogoUrl && (
        <LogoCropModal
          imageUrl={cropLogoUrl}
          uploading={logoUploading}
          onCancel={handleCropCancel}
          onConfirm={handleCropConfirm}
        />
      )}

      {/* FACE ENROLLMENT MODAL */}
      {enrollTargetEmployee && (
        <FaceEnrollmentModal
          employee={enrollTargetEmployee}
          onClose={() => setEnrollTargetEmployee(null)}
          onSuccess={() => {
            setEnrollTargetEmployee(null);
            showToast(`Face enrolled for ${enrollTargetEmployee.full_name}!`);
            loadAllData();
          }}
        />
      )}
    </div>
  );
}

function DetailsView({ profile, details }) {
  const Section = ({ title, rows }) => {
    const present = rows.filter(([, v]) => v);
    if (present.length === 0) return null;
    return (
      <div style={{ marginBottom: 20 }}>
        <h4 style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--fg-3)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 8 }}>
          {title}
        </h4>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px 16px' }}>
          {present.map(([label, value]) => (
            <div key={label}>
              <div style={{ fontSize: '0.6875rem', color: 'var(--fg-4)', marginBottom: 1 }}>{label}</div>
              <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--fg)', wordBreak: 'break-word' }}>{value}</div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const addr = (l1, l2, city, state, pin) =>
    [l1, l2, city, state, pin].filter(Boolean).join(', ');

  return (
    <div>
      <Section title="Personal" rows={[
        ['Date of Birth', profile.date_of_birth],
        ['Date of Joining', profile.date_of_joining],
        ['Gender', details.gender],
        ['Marital Status', details.marital_status],
        ['Blood Group', details.blood_group],
        ['Nationality', details.nationality],
      ]} />

      <Section title="Contact" rows={[
        ['Work Email', profile.email],
        ['Personal Email', details.personal_email],
        ['Mobile', profile.phone],
        ['Alternate Number', details.alternate_phone],
      ]} />

      <Section title="Address" rows={[
        ['Current Address', addr(details.address_line1, details.address_line2, details.city, details.state, details.pincode)],
        ['Permanent Address', addr(details.permanent_address_line1, details.permanent_address_line2, details.permanent_city, details.permanent_state, details.permanent_pincode)],
      ]} />

      <Section title="Bank & Tax" rows={[
        ['Account Holder', details.account_holder_name],
        ['Account Number', details.bank_account_number],
        ['IFSC Code', details.bank_ifsc_code],
        ['Bank', [details.bank_name, details.bank_branch].filter(Boolean).join(' — ')],
        ['PAN', details.pan_number],
        ['UPI ID', details.upi_id],
      ]} />

      <Section title="Family" rows={[
        ["Father's Name", details.father_name],
        ["Mother's Name", details.mother_name],
        ['Spouse', details.spouse_name],
      ]} />

      <Section title="Emergency Contacts" rows={[
        ['Primary', [details.emergency_contact_name, details.emergency_contact_relation, details.emergency_contact_phone].filter(Boolean).join(' · ')],
        ['Secondary', [details.emergency_contact_name_2, details.emergency_contact_relation_2, details.emergency_contact_phone_2].filter(Boolean).join(' · ')],
      ]} />
    </div>
  );
}
