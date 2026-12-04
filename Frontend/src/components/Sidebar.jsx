import React from 'react';
import CompanyLogo from './CompanyLogo';
import {
  Home, Users, FileText, Coffee, Calendar, Settings,
  ScanFace, LogOut, User, X, Activity, FolderOpen, ClipboardList, Clock
} from 'lucide-react';

export default function Sidebar({
  activeTab,
  onSelectTab,
  onAddEmployee,
  isFounder,
  mobileOpen,
  onCloseMobile,
  companyName,
  logoUrl,
  user,
  onLogout
}) {
  const handleNav = (tabId) => {
    onSelectTab(tabId);
    if (onCloseMobile) onCloseMobile();
  };

  const founderTabs = [
    { section: 'Main' },
    { id: 'overview', label: 'Dashboard', icon: Home },
    { id: 'employees', label: 'Employees', icon: Users },
    { section: 'Attendance & Time' },
    { id: 'attendance', label: 'Attendance Log', icon: FileText },
    { id: 'late-reports', label: 'Late Reports', icon: Clock },
    { id: 'leaves', label: 'Leave Requests', icon: Coffee },
    { section: 'Work & Records' },
    { id: 'daily-reports', label: 'Daily Reports', icon: ClipboardList },
    { id: 'documents', label: 'Documents', icon: FolderOpen },
    { id: 'activity', label: 'Activity Log', icon: Activity },
    { section: 'Organization' },
    { id: 'holidays', label: 'Holidays', icon: Calendar },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const employeeTabs = [
    { section: 'My Portal' },
    { id: 'profile', label: 'My Profile', icon: User },
    { id: 'attendance', label: 'Attendance', icon: FileText },
    { id: 'leaves', label: 'Leave Management', icon: Coffee },
    { section: 'Work & Records' },
    { id: 'daily-report', label: 'Daily Report', icon: ClipboardList },
    { id: 'documents', label: 'My Documents', icon: FolderOpen },
  ];

  const tabs = isFounder ? founderTabs : employeeTabs;

  return (
    <>
      {mobileOpen && (
        <div
          onClick={onCloseMobile}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(2px)', zIndex: 45 }}
        />
      )}

      <aside className={`dashboard-sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
        {/* Logo */}
        <div className="sidebar-logo">
          <CompanyLogo logoUrl={logoUrl} size={18} />
          <div style={{ overflow: 'hidden' }}>
            <div className="sidebar-logo-text">{companyName || 'HRMS'}</div>
            <div className="sidebar-logo-sub">{isFounder ? 'Admin Portal' : 'Employee Portal'}</div>
          </div>
          {mobileOpen && (
            <button onClick={onCloseMobile} className="btn btn-ghost btn-icon" style={{ marginLeft: 'auto', color: 'var(--sidebar-text)' }}>
              <X size={18} />
            </button>
          )}
        </div>

        {/* Navigation */}
        <nav className="sidebar-nav">
          {tabs.map((item, idx) => {
            if (item.section) {
              return <div key={`s-${idx}`} className="sidebar-section-label">{item.section}</div>;
            }
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                onClick={() => handleNav(item.id)}
                className={`sidebar-nav-item ${activeTab === item.id ? 'active' : ''}`}
              >
                <Icon size={16} />
                <span>{item.label}</span>
              </button>
            );
          })}

          {/* Kiosk link */}
          <div className="sidebar-section-label" style={{ marginTop: 8 }}>Quick Actions</div>
          <button
            onClick={() => { window.location.hash = '#/kiosk'; }}
            className="sidebar-nav-item"
            style={{ color: 'var(--sidebar-active-fg)' }}
          >
            <ScanFace size={16} />
            <span>Attendance Kiosk</span>
          </button>
        </nav>

        {/* Footer - User info */}
        <div className="sidebar-footer">
          <div className="sidebar-user">
            <div className="sidebar-avatar">
              {user?.full_name ? user.full_name[0].toUpperCase() : 'U'}
            </div>
            <div style={{ flex: 1, overflow: 'hidden' }}>
              <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--sidebar-fg)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {user?.full_name || 'User'}
              </div>
              <div style={{ fontSize: '0.6875rem', color: 'var(--sidebar-muted)' }}>
                {isFounder ? 'Administrator' : user?.employee_code || 'Employee'}
              </div>
            </div>
            <button
              onClick={onLogout}
              className="btn btn-ghost btn-icon"
              title="Sign Out"
              style={{ color: 'var(--sidebar-text)', flexShrink: 0 }}
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
