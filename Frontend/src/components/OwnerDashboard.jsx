import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import Sidebar from './Sidebar';
import FaceEnrollmentModal from './FaceEnrollmentModal';
import {
  Users,
  Calendar,
  Clock,
  Settings as SettingsIcon,
  CheckCircle,
  AlertTriangle,
  XCircle,
  UserPlus,
  ScanFace,
  Plus,
  Trash2,
  MapPin,
  RefreshCw,
  LogOut,
  Sparkles,
  Shield,
  Coffee,
  Check,
  X,
  Menu,
  Sun,
  Radio,
  ArrowRight,
  CheckCircle2
} from 'lucide-react';

export default function OwnerDashboard({ user, onLogout, onOpenKiosk }) {
  const [activeTab, setActiveTab] = useState('overview');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [employees, setEmployees] = useState([]);
  const [attendanceToday, setAttendanceToday] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [companySettings, setCompanySettings] = useState(null);
  const [leaveRequests, setLeaveRequests] = useState([]);
  const [loading, setLoading] = useState(true);

  // Modals & Popups
  const [showAddEmployeeModal, setShowAddEmployeeModal] = useState(false);
  const [createdEmployeeSuccess, setCreatedEmployeeSuccess] = useState(null);
  const [enrollTargetEmployee, setEnrollTargetEmployee] = useState(null);
  const [showAddHolidayModal, setShowAddHolidayModal] = useState(false);

  // Forms
  const [newEmployee, setNewEmployee] = useState({
    full_name: '',
    email: '',
    password: '',
    employee_code: '',
    department: 'Engineering',
    designation: 'Developer',
    phone: '',
  });
  const [addEmployeeLoading, setAddEmployeeLoading] = useState(false);
  const [addEmployeeError, setAddEmployeeError] = useState('');

  const [newHoliday, setNewHoliday] = useState({
    holiday_date: '',
    title: '',
    description: '',
  });

  const [settingsForm, setSettingsForm] = useState({
    company_name: '',
    office_name: '',
    office_latitude: 12.9716,
    office_longitude: 77.5946,
    geofence_radius_meters: 100,
    work_start_time: '09:00:00',
    work_end_time: '18:00:00',
    grace_period_minutes: 15,
  });

  const [gpsDetecting, setGpsDetecting] = useState(false);
  const [toast, setToast] = useState('');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  };

  const loadAllData = async () => {
    setLoading(true);
    try {
      const [empData, attData, holData, setts, lvs] = await Promise.all([
        api.getEmployees().catch(() => []),
        api.getTodayAttendance().catch(() => []),
        api.getHolidays().catch(() => []),
        api.getSettings().catch(() => null),
        api.getLeaveRequests().catch(() => []),
      ]);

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

  useEffect(() => {
    loadAllData();
  }, []);

  // Fetch the next unique Employee ID when opening the Add Employee modal
  const openAddEmployeeModal = async () => {
    setAddEmployeeError('');
    setCreatedEmployeeSuccess(null);
    setShowAddEmployeeModal(true);
    try {
      const res = await api.getNextEmployeeCode();
      setNewEmployee((prev) => ({
        ...prev,
        employee_code: res.next_employee_code || 'EMP-001',
      }));
    } catch {
      setNewEmployee((prev) => ({ ...prev, employee_code: 'EMP-001' }));
    }
  };

  // STEP 1: Create Employee Account
  const handleCreateEmployee = async (e) => {
    e.preventDefault();
    setAddEmployeeLoading(true);
    setAddEmployeeError('');

    try {
      const res = await api.createEmployee(newEmployee);
      setCreatedEmployeeSuccess(res.employee);
      showToast(`Employee ${res.employee.full_name} created with ID ${res.employee.employee_code}!`);
      loadAllData();
    } catch (err) {
      setAddEmployeeError(err.message || 'Failed to create employee. Please try again.');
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
    } catch (err) {
      alert(err.message || 'Failed to add holiday');
    }
  };

  const handleDeleteHoliday = async (id) => {
    if (!confirm('Remove this holiday?')) return;
    try {
      await api.deleteHoliday(id);
      showToast('Holiday removed');
      loadAllData();
    } catch (err) {
      alert(err.message || 'Failed to delete holiday');
    }
  };

  const handleUpdateSettings = async (e) => {
    e.preventDefault();
    try {
      await api.updateSettings(settingsForm);
      showToast('Office geofence & shift configuration updated successfully!');
      loadAllData();
    } catch (err) {
      showToast(err.message || 'Failed to update settings');
    }
  };

  const handleTriggerMorningRoutine = async () => {
    try {
      const res = await api.triggerMorningAbsenceRoutine();
      showToast(`Morning check finished: ${res.records_processed} records updated`);
      loadAllData();
    } catch (err) {
      alert(err.message || 'Error executing routine');
    }
  };

  const handleReviewLeave = async (id, status) => {
    try {
      await api.reviewLeave(id, { status });
      showToast(`Leave request ${status}`);
      loadAllData();
    } catch (err) {
      alert(err.message || 'Error reviewing leave');
    }
  };

  // Detect Founder's Current Location for Workplace Geofence
  const useCurrentLocationForOffice = () => {
    if (!navigator.geolocation) {
      alert('Geolocation is not supported by your browser.');
      return;
    }
    setGpsDetecting(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setSettingsForm((prev) => ({
          ...prev,
          office_latitude: parseFloat(pos.coords.latitude.toFixed(6)),
          office_longitude: parseFloat(pos.coords.longitude.toFixed(6)),
        }));
        setGpsDetecting(false);
        showToast(`Office coordinates set to your current GPS: ${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`);
      },
      (err) => {
        setGpsDetecting(false);
        alert('Could not access current GPS location. Please allow browser location permissions.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  // Metrics
  const totalEmployees = employees.length;
  const presentToday = attendanceToday.filter((a) => a.status === 'present').length;
  const lateToday = attendanceToday.filter((a) => a.status === 'late').length;
  const absentToday = attendanceToday.filter((a) => a.status === 'absent').length;

  return (
    <div className="dashboard-layout">
      {/* Toast Notification */}
      {toast && (
        <div style={{
          position: 'fixed',
          top: '20px',
          right: '20px',
          background: 'rgba(16, 185, 129, 0.95)',
          color: '#ffffff',
          padding: '12px 20px',
          borderRadius: 'var(--radius-pill)',
          boxShadow: '0 10px 25px rgba(0,0,0,0.15)',
          zIndex: 1000,
          fontWeight: 700,
          display: 'flex',
          alignItems: 'center',
          gap: '8px'
        }}>
          <CheckCircle size={18} />
          <span>{toast}</span>
        </div>
      )}

      {/* LEFT SIDEBAR (SAFENod Reference) */}
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenKiosk={onOpenKiosk}
        onAddEmployee={openAddEmployeeModal}
        isFounder={true}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      {/* MAIN CONTENT AREA */}
      <div className="dashboard-main">
        {/* Top Header Bar */}
        <header style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '20px',
          paddingBottom: '16px',
          borderBottom: '1.5px solid var(--border-light)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              onClick={() => setMobileSidebarOpen(true)}
              className="btn btn-secondary"
              style={{ padding: '8px', display: 'flex' }}
            >
              <Menu size={20} />
            </button>

            <div>
              <h1 style={{ fontSize: '1.45rem', fontWeight: 800, color: '#042f2e', margin: 0 }}>
                {companySettings?.company_name || 'FaceNod'}
              </h1>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                AI Facial Recognition & Geofencing System
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              onClick={() => setActiveTab('settings')}
              className="btn btn-secondary"
              style={{ fontSize: '0.85rem', padding: '8px 16px' }}
            >
              <SettingsIcon size={16} />
              <span>Geofence & Shifts</span>
            </button>

            <button
              onClick={onLogout}
              className="btn btn-secondary"
              title="Sign Out"
              style={{ padding: '8px 12px' }}
            >
              <LogOut size={16} />
            </button>

            <div style={{
              width: '40px',
              height: '40px',
              borderRadius: '50%',
              background: 'linear-gradient(135deg, #00d2d3 0%, #10b981 100%)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: '0.95rem'
            }}>
              {user?.full_name ? user.full_name[0].toUpperCase() : 'B'}
            </div>
          </div>
        </header>

        {/* Top Greeting Banner */}
        <div className="top-greeting-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{
              width: '56px',
              height: '56px',
              borderRadius: '50%',
              background: '#ffffff',
              boxShadow: '0 4px 14px rgba(0, 210, 211, 0.25)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#00d2d3'
            }}>
              <Shield size={28} />
            </div>
            <div>
              <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#065f46', marginBottom: '2px' }}>
                Founder Control Portal
              </div>
              <h2 style={{ fontSize: '1.7rem', fontWeight: 800, color: '#0f172a' }}>
                Good to see you, {user?.full_name || 'Boss'}
              </h2>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                Workplace Geofence: <strong>{companySettings?.office_name || 'Main Office'}</strong> ({companySettings?.geofence_radius_meters || 100}m radius)
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', textAlign: 'right' }}>
            <Sun size={28} color="#f59e0b" />
            <div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>29°C</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Workplace Active</div>
            </div>
          </div>
        </div>

        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '16px', marginBottom: '24px' }}>
              <div className="app-card" style={{ padding: '22px' }}>
                <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem', textTransform: 'uppercase', fontWeight: 800 }}>Total Staff</span>
                <h3 style={{ fontSize: '2.2rem', marginTop: '4px', color: '#0f172a' }}>{totalEmployees}</h3>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>Registered team members</span>
              </div>

              <div className="app-card" style={{ padding: '22px', borderLeft: '4px solid #10b981' }}>
                <span style={{ color: '#065f46', fontSize: '0.8rem', textTransform: 'uppercase', fontWeight: 800 }}>Present Today</span>
                <h3 style={{ fontSize: '2.2rem', marginTop: '4px', color: '#10b981' }}>{presentToday}</h3>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>On-time arrivals</span>
              </div>

              <div className="app-card" style={{ padding: '22px', borderLeft: '4px solid #f59e0b' }}>
                <span style={{ color: '#92400e', fontSize: '0.8rem', textTransform: 'uppercase', fontWeight: 800 }}>Late Today</span>
                <h3 style={{ fontSize: '2.2rem', marginTop: '4px', color: '#f59e0b' }}>{lateToday}</h3>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>Past grace period</span>
              </div>

              <div className="app-card" style={{ padding: '22px', borderLeft: '4px solid #ef4444' }}>
                <span style={{ color: '#991b1b', fontSize: '0.8rem', textTransform: 'uppercase', fontWeight: 800 }}>Absent Today</span>
                <h3 style={{ fontSize: '2.2rem', marginTop: '4px', color: '#ef4444' }}>{absentToday}</h3>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>Morning auto-marked</span>
              </div>
            </div>

            <div className="app-card" style={{ padding: '24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                <div>
                  <h3 style={{ fontSize: '1.25rem', fontWeight: 800 }}>Recent Attendance Activity</h3>
                  <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                    Live facial verification events with geofence validation
                  </p>
                </div>
                <button onClick={handleTriggerMorningRoutine} className="btn btn-secondary" style={{ fontSize: '0.85rem' }}>
                  <RefreshCw size={15} />
                  <span>Run Morning Check</span>
                </button>
              </div>

              {attendanceToday.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '36px', color: 'var(--text-dim)' }}>
                  No check-ins recorded yet for today. Use the scanner to mark attendance.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {attendanceToday.map((att) => (
                    <div
                      key={att.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '14px 18px',
                        borderRadius: 'var(--radius-md)',
                        background: 'var(--bg-page-soft)',
                        border: '1px solid var(--border-light)'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                        <div style={{
                          width: '42px',
                          height: '42px',
                          borderRadius: '50%',
                          background: '#00d2d3',
                          color: '#ffffff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 700
                        }}>
                          {att.profiles?.full_name ? att.profiles.full_name[0] : 'U'}
                        </div>
                        <div>
                          <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '0.95rem' }}>
                            {att.profiles?.full_name || 'Staff Member'} ({att.profiles?.employee_code || 'EMP'})
                          </div>
                          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                            {att.profiles?.department || 'Department'} • {att.check_in_time ? new Date(att.check_in_time).toLocaleTimeString() : 'Pending'}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        {att.distance_from_office_meters !== null && (
                          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                            📍 {att.distance_from_office_meters}m from office
                          </span>
                        )}
                        <span className={`badge badge-${att.status}`}>
                          {att.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: EMPLOYEES (Separated Step 1 Creation & Step 2 Face Registration) */}
        {activeTab === 'employees' && (
          <div className="app-card" style={{ padding: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <div>
                <h3 style={{ fontSize: '1.25rem', fontWeight: 800 }}>Staff Directory</h3>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                  Step 1: Add Employee (auto ID) • Step 2: Register 6 face captures (location-independent).
                </p>
              </div>
              <button onClick={openAddEmployeeModal} className="btn btn-cyan">
                <UserPlus size={18} />
                <span>Add Employee (Step 1)</span>
              </button>
            </div>

            <div className="data-table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Employee ID</th>
                    <th>Full Name</th>
                    <th>Department</th>
                    <th>Email</th>
                    <th>Face Vectors</th>
                    <th>Status</th>
                    <th>Step 2: Face Enrollment</th>
                  </tr>
                </thead>
                <tbody>
                  {employees.length === 0 ? (
                    <tr>
                      <td colSpan="7" style={{ textAlign: 'center', padding: '32px', color: 'var(--text-dim)' }}>
                        No employees registered yet. Click "Add Employee" to create your first team member.
                      </td>
                    </tr>
                  ) : (
                    employees.map((emp) => (
                      <tr key={emp.id}>
                        <td>
                          <span style={{
                            background: '#e0f2fe',
                            color: '#0369a1',
                            padding: '4px 10px',
                            borderRadius: 'var(--radius-pill)',
                            fontWeight: 800,
                            fontFamily: 'var(--font-mono)',
                            fontSize: '0.82rem'
                          }}>
                            {emp.employee_code || 'EMP'}
                          </span>
                        </td>
                        <td><strong>{emp.full_name}</strong></td>
                        <td>{emp.department} • {emp.designation}</td>
                        <td>{emp.email}</td>
                        <td>
                          {emp.face_enrolled ? (
                            <span className="badge badge-present">
                              <CheckCircle size={12} />
                              Enrolled (6 Poses)
                            </span>
                          ) : (
                            <span className="badge badge-absent">
                              <XCircle size={12} />
                              Needs Face Scan
                            </span>
                          )}
                        </td>
                        <td>
                          <span style={{ color: emp.is_active ? '#059669' : '#dc2626', fontWeight: 700, fontSize: '0.85rem' }}>
                            {emp.is_active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td>
                          <button
                            onClick={() => setEnrollTargetEmployee(emp)}
                            className="btn btn-secondary"
                            style={{
                              padding: '7px 14px',
                              fontSize: '0.82rem',
                              gap: '6px',
                              borderColor: emp.face_enrolled ? 'var(--border-light)' : 'var(--brand-cyan)'
                            }}
                          >
                            <ScanFace size={16} color="#00d2d3" />
                            <span>{emp.face_enrolled ? 'Update Face (6)' : 'Register Face (Step 2)'}</span>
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

        {/* TAB 3: ATTENDANCE MONITOR */}
        {activeTab === 'attendance' && (
          <div className="app-card" style={{ padding: '24px' }}>
            <h3 style={{ fontSize: '1.25rem', fontWeight: 800, marginBottom: '6px' }}>Today's Full Attendance Ledger</h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '20px' }}>
              GPS geofence distances, ArcFace cosine similarity, and anti-spoofing scores.
            </p>

            <div className="data-table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Status</th>
                    <th>Check-In Time</th>
                    <th>Geofence Distance</th>
                    <th>Anti-Spoofing</th>
                    <th>ArcFace Match</th>
                    <th>Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {attendanceToday.length === 0 ? (
                    <tr>
                      <td colSpan="7" style={{ textAlign: 'center', padding: '32px', color: 'var(--text-dim)' }}>
                        No records for today.
                      </td>
                    </tr>
                  ) : (
                    attendanceToday.map((att) => (
                      <tr key={att.id}>
                        <td>
                          <strong>{att.profiles?.full_name || 'Staff'}</strong>
                          <span style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                            {att.profiles?.employee_code} • {att.profiles?.department}
                          </span>
                        </td>
                        <td>
                          <span className={`badge badge-${att.status}`}>
                            {att.status}
                          </span>
                        </td>
                        <td>
                          {att.check_in_time ? new Date(att.check_in_time).toLocaleTimeString() : '—'}
                        </td>
                        <td>{att.distance_from_office_meters !== null ? `${att.distance_from_office_meters} m` : '—'}</td>
                        <td>{att.liveness_score !== null ? `${(att.liveness_score * 100).toFixed(0)}%` : '—'}</td>
                        <td>{att.match_similarity !== null ? `${(att.match_similarity * 100).toFixed(0)}%` : '—'}</td>
                        <td style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>{att.remarks || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: HOLIDAYS */}
        {activeTab === 'holidays' && (
          <div className="app-card" style={{ padding: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <div>
                <h3 style={{ fontSize: '1.25rem', fontWeight: 800 }}>Company Holidays</h3>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                  Employees will not be marked absent on configured holidays.
                </p>
              </div>
              <button onClick={() => setShowAddHolidayModal(true)} className="btn btn-cyan">
                <Plus size={18} />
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
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {holidays.length === 0 ? (
                    <tr>
                      <td colSpan="4" style={{ textAlign: 'center', padding: '32px', color: 'var(--text-dim)' }}>
                        No holidays added yet.
                      </td>
                    </tr>
                  ) : (
                    holidays.map((h) => (
                      <tr key={h.id}>
                        <td><strong>{h.holiday_date}</strong></td>
                        <td>{h.title}</td>
                        <td style={{ color: 'var(--text-muted)' }}>{h.description || '—'}</td>
                        <td>
                          <button onClick={() => handleDeleteHoliday(h.id)} className="btn btn-danger" style={{ padding: '6px 12px' }}>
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

        {/* TAB 5: LEAVES */}
        {activeTab === 'leaves' && (
          <div className="app-card" style={{ padding: '24px' }}>
            <h3 style={{ fontSize: '1.25rem', fontWeight: 800, marginBottom: '6px' }}>Leave Requests</h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '20px' }}>
              Approved leaves exempt employees from automated morning absence marking.
            </p>

            <div className="data-table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Type</th>
                    <th>Duration</th>
                    <th>Reason</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {leaveRequests.length === 0 ? (
                    <tr>
                      <td colSpan="6" style={{ textAlign: 'center', padding: '32px', color: 'var(--text-dim)' }}>
                        No leave requests.
                      </td>
                    </tr>
                  ) : (
                    leaveRequests.map((req) => (
                      <tr key={req.id}>
                        <td>
                          <strong>{req.profiles?.full_name || 'Staff'}</strong>
                          <span style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                            {req.profiles?.department}
                          </span>
                        </td>
                        <td><strong style={{ textTransform: 'capitalize' }}>{req.leave_type}</strong></td>
                        <td>{req.start_date} to {req.end_date} ({req.days_count}d)</td>
                        <td style={{ color: 'var(--text-muted)' }}>{req.reason}</td>
                        <td>
                          <span className={`badge badge-${req.status === 'approved' ? 'present' : req.status === 'rejected' ? 'absent' : 'leave'}`}>
                            {req.status}
                          </span>
                        </td>
                        <td>
                          {req.status === 'pending' ? (
                            <div style={{ display: 'flex', gap: '6px' }}>
                              <button onClick={() => handleReviewLeave(req.id, 'approved')} className="btn btn-cyan" style={{ padding: '6px 10px' }}>
                                <Check size={14} />
                              </button>
                              <button onClick={() => handleReviewLeave(req.id, 'rejected')} className="btn btn-danger" style={{ padding: '6px 10px' }}>
                                <X size={14} />
                              </button>
                            </div>
                          ) : (
                            <span style={{ fontSize: '0.8rem', color: 'var(--text-dim)' }}>Reviewed</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 6: GEOFENCING & SHIFTS (Requirement 1 & 5) */}
        {activeTab === 'settings' && (
          <div className="app-card" style={{ padding: '32px', maxWidth: '780px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '20px' }}>
              <div>
                <h3 style={{ fontSize: '1.35rem', fontWeight: 800 }}>Company Geofence & Shifts</h3>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                  Configure workplace coordinates and permitted attendance check-in radius.
                </p>
              </div>
              <span className="badge badge-present" style={{ gap: '6px' }}>
                <Radio size={12} />
                Strict Geofencing Active
              </span>
            </div>

            {/* Visual Geofence Map / Radar Banner */}
            <div style={{
              background: 'linear-gradient(135deg, #e0f9f5 0%, #edfbf7 100%)',
              border: '1.5px solid var(--brand-cyan-border)',
              borderRadius: 'var(--radius-lg)',
              padding: '20px 24px',
              marginBottom: '24px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '16px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                <div style={{
                  width: '54px',
                  height: '54px',
                  borderRadius: '50%',
                  background: '#00d2d3',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 0 20px rgba(0, 210, 211, 0.4)'
                }}>
                  <MapPin size={28} />
                </div>
                <div>
                  <div style={{ fontWeight: 800, fontSize: '1.05rem', color: '#042f2e' }}>
                    {settingsForm.office_name || 'Main Workplace'} Center
                  </div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-body)', marginTop: '2px', fontFamily: 'var(--font-mono)' }}>
                    Lat: {settingsForm.office_latitude.toFixed(5)} • Long: {settingsForm.office_longitude.toFixed(5)}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: '#065f46', fontWeight: 700, marginTop: '4px' }}>
                    ✅ Radius: {settingsForm.geofence_radius_meters}m • Face Enrollment is unrestricted from anywhere.
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={useCurrentLocationForOffice}
                className="btn btn-cyan"
                style={{ padding: '10px 18px', fontSize: '0.88rem', whiteSpace: 'nowrap' }}
                disabled={gpsDetecting}
              >
                <MapPin size={16} />
                <span>{gpsDetecting ? 'Detecting GPS...' : 'Use My Current Location'}</span>
              </button>
            </div>

            <form onSubmit={handleUpdateSettings}>
              <div className="form-group">
                <label className="form-label">Workplace / Office Name</label>
                <input
                  type="text"
                  className="form-input-pill"
                  value={settingsForm.office_name}
                  onChange={(e) => setSettingsForm({ ...settingsForm, office_name: e.target.value })}
                  placeholder="e.g. Headquarters Campus"
                  required
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                <div className="form-group">
                  <label className="form-label">Office Latitude</label>
                  <input
                    type="number"
                    step="any"
                    className="form-input-pill"
                    value={settingsForm.office_latitude}
                    onChange={(e) => setSettingsForm({ ...settingsForm, office_latitude: parseFloat(e.target.value) || 0 })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Office Longitude</label>
                  <input
                    type="number"
                    step="any"
                    className="form-input-pill"
                    value={settingsForm.office_longitude}
                    onChange={(e) => setSettingsForm({ ...settingsForm, office_longitude: parseFloat(e.target.value) || 0 })}
                    required
                  />
                </div>
              </div>

              {/* Radius Presets and Custom Input */}
              <div className="form-group" style={{ marginBottom: '24px' }}>
                <label className="form-label">Geofence Radius (in Metres)</label>
                <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
                  {[100, 200, 500, 1000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSettingsForm({ ...settingsForm, geofence_radius_meters: preset })}
                      className="btn"
                      style={{
                        padding: '6px 16px',
                        fontSize: '0.82rem',
                        background: settingsForm.geofence_radius_meters === preset ? '#00d2d3' : 'var(--bg-page-soft)',
                        color: settingsForm.geofence_radius_meters === preset ? '#042f2e' : 'var(--text-body)',
                        border: `1.5px solid ${settingsForm.geofence_radius_meters === preset ? '#00d2d3' : 'var(--border-light)'}`,
                        fontWeight: 700
                      }}
                    >
                      {preset} m
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  className="form-input-pill"
                  value={settingsForm.geofence_radius_meters}
                  onChange={(e) => setSettingsForm({ ...settingsForm, geofence_radius_meters: parseFloat(e.target.value) || 100 })}
                  placeholder="Custom radius in metres"
                  required
                />
                <small style={{ color: 'var(--text-dim)', fontSize: '0.78rem', display: 'block', marginTop: '6px' }}>
                  Employees must be within this distance ({settingsForm.geofence_radius_meters}m) from workplace coordinates to mark check-in.
                </small>
              </div>

              {/* Shift Timing Rules */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">Shift Start Time</label>
                  <input
                    type="text"
                    className="form-input-pill"
                    value={settingsForm.work_start_time}
                    onChange={(e) => setSettingsForm({ ...settingsForm, work_start_time: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Shift End Time</label>
                  <input
                    type="text"
                    className="form-input-pill"
                    value={settingsForm.work_end_time}
                    onChange={(e) => setSettingsForm({ ...settingsForm, work_end_time: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Grace Period (Mins)</label>
                  <input
                    type="number"
                    className="form-input-pill"
                    value={settingsForm.grace_period_minutes}
                    onChange={(e) => setSettingsForm({ ...settingsForm, grace_period_minutes: parseInt(e.target.value) || 0 })}
                    required
                  />
                </div>
              </div>

              <button type="submit" className="btn btn-cyan" style={{ width: '100%', marginTop: '16px', padding: '14px' }}>
                Save Geofence Coordinates & Shift Settings
              </button>
            </form>
          </div>
        )}
      </div>

      {/* MODAL: ADD EMPLOYEE (Step 1 with Automatic Employee ID) */}
      {showAddEmployeeModal && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ padding: '32px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <div>
                <h3 style={{ fontSize: '1.3rem', fontWeight: 800, color: '#0f172a' }}>
                  Step 1: Add New Employee
                </h3>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  Generates unique Employee ID & creates profile
                </span>
              </div>
              <button
                onClick={() => {
                  setShowAddEmployeeModal(false);
                  setCreatedEmployeeSuccess(null);
                }}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
              >
                <X size={20} />
              </button>
            </div>

            {addEmployeeError && (
              <div style={{
                background: 'var(--accent-rose-light)',
                border: '1px solid var(--accent-rose-border)',
                color: 'var(--accent-rose)',
                padding: '12px 16px',
                borderRadius: '12px',
                marginBottom: '18px',
                fontSize: '0.86rem',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}>
                <AlertTriangle size={18} />
                <span>{addEmployeeError}</span>
              </div>
            )}

            {/* Success Card after Step 1 is done -> Offers Step 2 (Face Registration) */}
            {createdEmployeeSuccess ? (
              <div style={{
                background: 'var(--accent-green-light)',
                border: '1.5px solid var(--accent-green-border)',
                padding: '24px 20px',
                borderRadius: 'var(--radius-lg)',
                textAlign: 'center'
              }}>
                <div style={{
                  width: '54px',
                  height: '54px',
                  borderRadius: '50%',
                  background: '#10b981',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 12px'
                }}>
                  <CheckCircle2 size={32} />
                </div>
                <h4 style={{ fontSize: '1.2rem', fontWeight: 800, color: '#065f46', marginBottom: '4px' }}>
                  Employee Created Successfully!
                </h4>
                <p style={{ color: 'var(--text-body)', fontSize: '0.9rem', marginBottom: '16px' }}>
                  <strong>{createdEmployeeSuccess.full_name}</strong> was registered with unique ID:
                </p>
                <div style={{
                  display: 'inline-block',
                  background: '#ffffff',
                  padding: '8px 24px',
                  borderRadius: 'var(--radius-pill)',
                  fontWeight: 800,
                  fontSize: '1.25rem',
                  fontFamily: 'var(--font-mono)',
                  color: '#0369a1',
                  border: '2px solid #bae6fd',
                  marginBottom: '24px'
                }}>
                  {createdEmployeeSuccess.employee_code}
                </div>

                <div style={{
                  background: 'rgba(255,255,255,0.7)',
                  padding: '14px',
                  borderRadius: '12px',
                  fontSize: '0.85rem',
                  color: 'var(--text-muted)',
                  marginBottom: '20px'
                }}>
                  💡 <strong>Step 2 (Face Registration):</strong> Location is not restricted! You can capture their 6 face photos now or do it later from the employee list.
                </div>

                <div style={{ display: 'flex', gap: '10px' }}>
                  <button
                    onClick={() => {
                      setShowAddEmployeeModal(false);
                      setEnrollTargetEmployee(createdEmployeeSuccess);
                      setCreatedEmployeeSuccess(null);
                    }}
                    className="btn btn-cyan"
                    style={{ flex: 1, padding: '12px' }}
                  >
                    <ScanFace size={18} />
                    <span>Proceed to Face Scan (Step 2)</span>
                  </button>
                  <button
                    onClick={() => {
                      setShowAddEmployeeModal(false);
                      setCreatedEmployeeSuccess(null);
                    }}
                    className="btn btn-secondary"
                  >
                    Done / Enroll Later
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateEmployee}>
                {/* Auto Generated Employee ID field */}
                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <label className="form-label" style={{ margin: 0 }}>Unique Employee ID</label>
                    <span style={{
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      color: '#0369a1',
                      background: '#e0f2fe',
                      padding: '2px 8px',
                      borderRadius: '999px'
                    }}>
                      ⚡ Auto-Generated
                    </span>
                  </div>
                  <input
                    type="text"
                    className="form-input-pill"
                    value={newEmployee.employee_code}
                    onChange={(e) => setNewEmployee({ ...newEmployee, employee_code: e.target.value })}
                    style={{ background: '#f8fafc', fontWeight: 700, fontFamily: 'var(--font-mono)' }}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Full Name</label>
                  <input
                    type="text"
                    className="form-input-pill"
                    placeholder="e.g. Gayathri"
                    value={newEmployee.full_name}
                    onChange={(e) => setNewEmployee({ ...newEmployee, full_name: e.target.value })}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Official Email</label>
                  <input
                    type="email"
                    className="form-input-pill"
                    placeholder="employee@company.com"
                    value={newEmployee.email}
                    onChange={(e) => setNewEmployee({ ...newEmployee, email: e.target.value })}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Temporary Password</label>
                  <input
                    type="password"
                    className="form-input-pill"
                    placeholder="Minimum 6 characters"
                    value={newEmployee.password}
                    onChange={(e) => setNewEmployee({ ...newEmployee, password: e.target.value })}
                    required
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="form-group">
                    <label className="form-label">Department</label>
                    <input
                      type="text"
                      className="form-input-pill"
                      value={newEmployee.department}
                      onChange={(e) => setNewEmployee({ ...newEmployee, department: e.target.value })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Designation</label>
                    <input
                      type="text"
                      className="form-input-pill"
                      value={newEmployee.designation}
                      onChange={(e) => setNewEmployee({ ...newEmployee, designation: e.target.value })}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' }}>
                  <button
                    type="button"
                    onClick={() => setShowAddEmployeeModal(false)}
                    className="btn btn-secondary"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-cyan"
                    disabled={addEmployeeLoading}
                  >
                    {addEmployeeLoading ? 'Creating Employee...' : 'Register Employee (Step 1)'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* MODAL: ADD HOLIDAY */}
      {showAddHolidayModal && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ padding: '32px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 800 }}>Add Company Holiday</h3>
              <button onClick={() => setShowAddHolidayModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleAddHoliday}>
              <div className="form-group">
                <label className="form-label">Holiday Date</label>
                <input
                  type="date"
                  className="form-input-pill"
                  value={newHoliday.holiday_date}
                  onChange={(e) => setNewHoliday({ ...newHoliday, holiday_date: e.target.value })}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">Holiday Title</label>
                <input
                  type="text"
                  className="form-input-pill"
                  placeholder="e.g. Festival / National Day"
                  value={newHoliday.title}
                  onChange={(e) => setNewHoliday({ ...newHoliday, title: e.target.value })}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">Description (Optional)</label>
                <input
                  type="text"
                  className="form-input-pill"
                  value={newHoliday.description}
                  onChange={(e) => setNewHoliday({ ...newHoliday, description: e.target.value })}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' }}>
                <button type="button" onClick={() => setShowAddHolidayModal(false)} className="btn btn-secondary">
                  Cancel
                </button>
                <button type="submit" className="btn btn-cyan">
                  Save Holiday
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: STEP 2 - 6-PHOTO FACE ENROLLMENT (LOCATION INDEPENDENT) */}
      {enrollTargetEmployee && (
        <FaceEnrollmentModal
          employee={enrollTargetEmployee}
          onClose={() => setEnrollTargetEmployee(null)}
          onSuccess={() => {
            setEnrollTargetEmployee(null);
            showToast(`6 ArcFace vector templates enrolled for ${enrollTargetEmployee.full_name}!`);
            loadAllData();
          }}
        />
      )}
    </div>
  );
}
