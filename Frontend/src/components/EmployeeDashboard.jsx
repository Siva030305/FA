import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import Sidebar from './Sidebar';
import DocumentsPanel from './DocumentsPanel';
import { DailyReportForm } from './DailyReportPanel';
import {
  Calendar, Clock, CheckCircle, AlertTriangle, XCircle,
  ScanFace, Plus, User, Coffee, Check, X, Menu,
  Mail, Phone, Building, Briefcase, Hash, Pencil
} from 'lucide-react';

const TAB_TITLES = {
  profile: 'My Profile',
  attendance: 'Attendance',
  leaves: 'Leave Management',
  'daily-report': 'Daily Work Report',
  documents: 'My Documents',
};

export default function EmployeeDashboard({ user, companyName, logoUrl, onEditProfile, onLogout }) {
  const [activeTab, setActiveTab] = useState('profile');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [history, setHistory] = useState([]);
  const [todayRecord, setTodayRecord] = useState(null);
  const [leaveBalance, setLeaveBalance] = useState(null);
  const [leaveRequests, setLeaveRequests] = useState([]);
  const [loading, setLoading] = useState(true);

  const [showApplyLeaveModal, setShowApplyLeaveModal] = useState(false);
  const [newLeave, setNewLeave] = useState({
    leave_type: 'casual', start_date: '', end_date: '', reason: '',
  });

  const [toast, setToast] = useState('');
  const showToast = (msg) => { setToast(msg); setTimeout(() => setToast(''), 3500); };

  const loadData = async () => {
    setLoading(true);
    try {
      const [histData, todayData, balData, reqData] = await Promise.all([
        api.getAttendanceHistory().catch(() => []),
        api.getTodayAttendance().catch(() => []),
        api.getLeaveBalance().catch(() => null),
        api.getLeaveRequests().catch(() => []),
      ]);
      setHistory(histData || []);
      if (todayData && todayData.length > 0) setTodayRecord(todayData[0]);
      setLeaveBalance(balData);
      setLeaveRequests(reqData || []);
    } catch (err) {
      console.error('Error loading employee data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, []);

  const handleApplyLeave = async (e) => {
    e.preventDefault();
    try {
      await api.applyLeave(newLeave);
      showToast('Leave request submitted!');
      setShowApplyLeaveModal(false);
      setNewLeave({ leave_type: 'casual', start_date: '', end_date: '', reason: '' });
      loadData();
    } catch (err) { alert(err.message || 'Failed to submit leave'); }
  };

  const presentDays = history.filter((h) => h.status === 'present').length;
  const lateDays = history.filter((h) => h.status === 'late').length;
  const absentDays = history.filter((h) => h.status === 'absent').length;

  const todayStatusColor = todayRecord
    ? (todayRecord.status === 'present' ? 'var(--green)' : todayRecord.status === 'late' ? 'var(--amber)' : 'var(--red)')
    : 'var(--fg-3)';

  const todayStatusText = todayRecord
    ? (todayRecord.status === 'present' ? 'Present (On Time)' :
       todayRecord.status === 'late' ? 'Marked Late' :
       todayRecord.status === 'on_leave' ? 'On Leave' : 'Absent')
    : 'Not Checked In';

  return (
    <div className="dashboard-layout">
      {toast && (
        <div className="toast">
          <CheckCircle size={16} />
          <span>{toast}</span>
        </div>
      )}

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
                {TAB_TITLES[activeTab] || 'My Portal'}
              </h1>
              <p style={{ fontSize: '0.75rem', color: 'var(--fg-3)' }}>
                {user?.employee_code || 'EMP'} &middot; {user?.department || 'Staff'}
              </p>
            </div>
          </div>
          <button onClick={() => { window.location.hash = '#/kiosk'; }} className="btn btn-primary btn-sm">
            <ScanFace size={14} />
            <span>Face Check-In</span>
          </button>
        </div>

        {/* Today's Status Banner */}
        <div className="section-card" style={{ marginBottom: 24, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ fontSize: '0.6875rem', textTransform: 'uppercase', fontWeight: 700, color: 'var(--fg-4)', letterSpacing: '0.05em', marginBottom: 2 }}>
              Today's Status
            </div>
            <div style={{ fontSize: '1.125rem', fontWeight: 700, color: todayStatusColor }}>
              {todayStatusText}
            </div>
            {todayRecord?.check_in_time && (
              <div style={{ fontSize: '0.75rem', color: 'var(--fg-3)', marginTop: 2 }}>
                Checked in at {new Date(todayRecord.check_in_time).toLocaleTimeString()}
              </div>
            )}
          </div>
          <button onClick={() => { window.location.hash = '#/kiosk'; }} className="btn btn-secondary btn-sm">
            <ScanFace size={14} />
            <span>{todayRecord?.check_in_time ? 'Re-Verify' : 'Check In Now'}</span>
          </button>
        </div>

        {/* PROFILE TAB */}
        {activeTab === 'profile' && (
          <div className="section-card">
            <div className="section-card-header">
              <div>
                <h3 className="section-card-title">Personal Information</h3>
                <p className="section-card-desc">Your profile, bank, and emergency contact details</p>
              </div>
              <button onClick={onEditProfile} className="btn btn-secondary btn-sm">
                <Pencil size={14} /> <span>Edit Full Profile</span>
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 20, marginBottom: 28, paddingBottom: 24, borderBottom: '1px solid var(--border)' }}>
              <div className="profile-avatar" style={{ width: 72, height: 72, fontSize: '1.5rem' }}>
                {user?.full_name ? user.full_name[0].toUpperCase() : 'E'}
              </div>
              <div>
                <h2 style={{ fontSize: '1.375rem', fontWeight: 700, color: 'var(--fg)', marginBottom: 2 }}>
                  {user?.full_name || 'Employee'}
                </h2>
                <p style={{ fontSize: '0.875rem', color: 'var(--fg-3)' }}>
                  {user?.designation || 'Staff'} &middot; {user?.department || 'Department'}
                </p>
                <span className={`badge ${user?.is_active !== false ? 'badge-present' : 'badge-absent'}`} style={{ marginTop: 6 }}>
                  {user?.is_active !== false ? 'Active' : 'Inactive'}
                </span>
              </div>
            </div>

            <div className="profile-info-grid">
              <div className="profile-field">
                <div className="profile-field-icon"><Hash size={16} /></div>
                <div>
                  <div className="profile-field-label">Employee ID</div>
                  <div className="profile-field-value">{user?.employee_code || '—'}</div>
                </div>
              </div>
              <div className="profile-field">
                <div className="profile-field-icon"><Mail size={16} /></div>
                <div>
                  <div className="profile-field-label">Email</div>
                  <div className="profile-field-value">{user?.email || '—'}</div>
                </div>
              </div>
              <div className="profile-field">
                <div className="profile-field-icon"><Building size={16} /></div>
                <div>
                  <div className="profile-field-label">Department</div>
                  <div className="profile-field-value">{user?.department || '—'}</div>
                </div>
              </div>
              <div className="profile-field">
                <div className="profile-field-icon"><Briefcase size={16} /></div>
                <div>
                  <div className="profile-field-label">Designation</div>
                  <div className="profile-field-value">{user?.designation || '—'}</div>
                </div>
              </div>
              <div className="profile-field">
                <div className="profile-field-icon"><Phone size={16} /></div>
                <div>
                  <div className="profile-field-label">Phone</div>
                  <div className="profile-field-value">{user?.phone || 'Not provided'}</div>
                </div>
              </div>
              <div className="profile-field">
                <div className="profile-field-icon"><ScanFace size={16} /></div>
                <div>
                  <div className="profile-field-label">Face Enrollment</div>
                  <div className="profile-field-value">{user?.face_enrolled ? 'Enrolled' : 'Not Enrolled'}</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ATTENDANCE TAB */}
        {activeTab === 'attendance' && (
          <div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 16, marginBottom: 24 }}>
              <div className="stat-card">
                <div className="stat-card-icon" style={{ background: 'var(--green-light)', color: 'var(--green)' }}>
                  <CheckCircle size={20} />
                </div>
                <div>
                  <div className="stat-card-label">Present</div>
                  <div className="stat-card-value" style={{ color: 'var(--green)' }}>{presentDays}</div>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-card-icon" style={{ background: 'var(--amber-light)', color: 'var(--amber)' }}>
                  <Clock size={20} />
                </div>
                <div>
                  <div className="stat-card-label">Late</div>
                  <div className="stat-card-value" style={{ color: 'var(--amber)' }}>{lateDays}</div>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-card-icon" style={{ background: 'var(--red-light)', color: 'var(--red)' }}>
                  <XCircle size={20} />
                </div>
                <div>
                  <div className="stat-card-label">Absent</div>
                  <div className="stat-card-value" style={{ color: 'var(--red)' }}>{absentDays}</div>
                </div>
              </div>
            </div>

            <div className="section-card">
              <div className="section-card-header">
                <h3 className="section-card-title">Attendance History</h3>
              </div>
              <div className="data-table-container">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Status</th>
                      <th>Check-In</th>
                      <th>Distance</th>
                      <th>Liveness</th>
                      <th>Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.length === 0 ? (
                      <tr><td colSpan="6" className="empty-state">No records found.</td></tr>
                    ) : (
                      history.map((rec) => (
                        <tr key={rec.id}>
                          <td style={{ fontWeight: 600 }}>{rec.attendance_date}</td>
                          <td><span className={`badge badge-${rec.status}`}>{rec.status}</span></td>
                          <td>{rec.check_in_time ? new Date(rec.check_in_time).toLocaleTimeString() : '—'}</td>
                          <td>{rec.distance_from_office_meters !== null ? `${rec.distance_from_office_meters} m` : '—'}</td>
                          <td>{rec.liveness_score !== null ? `${(rec.liveness_score * 100).toFixed(0)}%` : '—'}</td>
                          <td style={{ color: 'var(--fg-3)' }}>{rec.remarks || '—'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* LEAVES TAB */}
        {activeTab === 'leaves' && (
          <div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 16, marginBottom: 24 }}>
              <div className="stat-card">
                <div className="stat-card-icon" style={{ background: 'var(--blue-light)', color: 'var(--blue)' }}>
                  <Calendar size={20} />
                </div>
                <div>
                  <div className="stat-card-label">Annual Leave</div>
                  <div className="stat-card-value">
                    {(leaveBalance?.annual_leave_total || 12) - (leaveBalance?.annual_leave_used || 0)}
                    <span style={{ fontSize: '0.75rem', color: 'var(--fg-4)', fontWeight: 400 }}> / 12</span>
                  </div>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-card-icon" style={{ background: 'var(--red-light)', color: 'var(--red)' }}>
                  <AlertTriangle size={20} />
                </div>
                <div>
                  <div className="stat-card-label">Sick Leave</div>
                  <div className="stat-card-value">
                    {(leaveBalance?.sick_leave_total || 6) - (leaveBalance?.sick_leave_used || 0)}
                    <span style={{ fontSize: '0.75rem', color: 'var(--fg-4)', fontWeight: 400 }}> / 6</span>
                  </div>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-card-icon" style={{ background: 'var(--amber-light)', color: 'var(--amber)' }}>
                  <Coffee size={20} />
                </div>
                <div>
                  <div className="stat-card-label">Casual Leave</div>
                  <div className="stat-card-value">
                    {(leaveBalance?.casual_leave_total || 6) - (leaveBalance?.casual_leave_used || 0)}
                    <span style={{ fontSize: '0.75rem', color: 'var(--fg-4)', fontWeight: 400 }}> / 6</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="section-card">
              <div className="section-card-header">
                <div>
                  <h3 className="section-card-title">My Leave Requests</h3>
                  <p className="section-card-desc">Approved leaves exempt you from absence marking</p>
                </div>
                <button onClick={() => setShowApplyLeaveModal(true)} className="btn btn-primary btn-sm">
                  <Plus size={14} />
                  <span>Apply for Leave</span>
                </button>
              </div>

              <div className="data-table-container">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Dates</th>
                      <th>Days</th>
                      <th>Reason</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leaveRequests.length === 0 ? (
                      <tr><td colSpan="5" className="empty-state">No leave applications filed.</td></tr>
                    ) : (
                      leaveRequests.map((req) => (
                        <tr key={req.id}>
                          <td style={{ fontWeight: 600, textTransform: 'capitalize' }}>{req.leave_type}</td>
                          <td>{req.start_date} to {req.end_date}</td>
                          <td>{req.days_count}d</td>
                          <td style={{ color: 'var(--fg-3)' }}>{req.reason}</td>
                          <td>
                            <span className={`badge badge-${req.status === 'approved' ? 'present' : req.status === 'rejected' ? 'absent' : 'leave'}`}>
                              {req.status}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* DAILY REPORT TAB */}
        {activeTab === 'daily-report' && <DailyReportForm onToast={showToast} />}

        {/* DOCUMENTS TAB */}
        {activeTab === 'documents' && (
          <DocumentsPanel isFounder={false} onToast={showToast} />
        )}
      </div>

      {/* APPLY LEAVE MODAL */}
      {showApplyLeaveModal && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h3 className="modal-title">Apply for Leave</h3>
              <button onClick={() => setShowApplyLeaveModal(false)} className="btn btn-ghost btn-icon">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleApplyLeave}>
              <div className="form-group">
                <label className="form-label">Leave Type</label>
                <select className="form-input" value={newLeave.leave_type} onChange={(e) => setNewLeave({ ...newLeave, leave_type: e.target.value })}>
                  <option value="casual">Casual Leave</option>
                  <option value="sick">Sick Leave</option>
                  <option value="annual">Annual Leave</option>
                  <option value="unpaid">Unpaid Leave</option>
                </select>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="form-group">
                  <label className="form-label">Start Date</label>
                  <input type="date" className="form-input" value={newLeave.start_date} onChange={(e) => setNewLeave({ ...newLeave, start_date: e.target.value })} required />
                </div>
                <div className="form-group">
                  <label className="form-label">End Date</label>
                  <input type="date" className="form-input" value={newLeave.end_date} onChange={(e) => setNewLeave({ ...newLeave, end_date: e.target.value })} required />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Reason</label>
                <textarea className="form-input" rows={3} placeholder="Reason for taking leave" value={newLeave.reason} onChange={(e) => setNewLeave({ ...newLeave, reason: e.target.value })} required />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
                <button type="button" onClick={() => setShowApplyLeaveModal(false)} className="btn btn-secondary">Cancel</button>
                <button type="submit" className="btn btn-primary">Submit Request</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
