const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api';

let isRefreshing = false;
let refreshPromise = null;

async function tryRefreshToken() {
  const refreshToken = localStorage.getItem('refresh_token');
  if (!refreshToken) return false;

  if (isRefreshing) {
    return refreshPromise;
  }

  isRefreshing = true;
  refreshPromise = (async () => {
    try {
      const response = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.access_token) {
        localStorage.setItem('access_token', data.access_token);
        localStorage.setItem('refresh_token', data.refresh_token);
        localStorage.setItem('user_profile', JSON.stringify(data.user));
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      isRefreshing = false;
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

async function request(endpoint, options = {}) {
  const token = localStorage.getItem('access_token');
  const headers = {
    ...(options.headers || {}),
  };

  if (token && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });

  if (response.status === 401 && endpoint !== '/auth/refresh' && endpoint !== '/auth/login') {
    const refreshed = await tryRefreshToken();
    if (refreshed) {
      const newToken = localStorage.getItem('access_token');
      headers['Authorization'] = `Bearer ${newToken}`;
      const retryResponse = await fetch(`${API_BASE}${endpoint}`, {
        ...options,
        headers,
      });
      const retryData = await retryResponse.json().catch(() => ({}));
      if (!retryResponse.ok) {
        throw new Error(retryData.detail || retryData.message || 'Request failed');
      }
      return retryData;
    }
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const errorMsg = data.detail || data.message || 'Request failed';
    throw new Error(errorMsg);
  }

  return data;
}

// Authenticated binary download (PDF/CSV/XLSX) — saves the file in the browser.
async function download(endpoint, fallbackName) {
  const doFetch = () => fetch(`${API_BASE}${endpoint}`, {
    headers: { Authorization: `Bearer ${localStorage.getItem('access_token') || ''}` },
  });
  let res = await doFetch();
  if (res.status === 401 && (await tryRefreshToken())) res = await doFetch();
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.detail || 'Download failed');
  }
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') || '';
  const m = cd.match(/filename="?([^";]+)"?/);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = m ? m[1] : fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const json = (method, body) => ({ method, body: JSON.stringify(body ?? {}) });
const qs = (params = {}) => {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') q.append(k, v); });
  const s = q.toString();
  return s ? `?${s}` : '';
};

export const api = {
  // Auth & Founder Setup
  getFounderStatus: () => request('/auth/founder-status'),
  founderSignup: (payload) =>
    request('/auth/founder/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (payload) =>
    request('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  refreshToken: (refreshToken) =>
    request('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refresh_token: refreshToken }),
    }),
  founderForgotPassword: (email) =>
    request('/auth/founder/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  getMe: () => request('/auth/me'),
  resetEmployeePassword: (employeeId, newPassword) =>
    request('/auth/reset-employee-password', {
      method: 'POST',
      body: JSON.stringify({ employee_id: employeeId, new_password: newPassword }),
    }),

  // Employees Management (Founder)
  getEmployees: () => request('/employees'),
  getNextEmployeeCode: () => request('/employees/next-code'),
  createEmployee: (payload) =>
    request('/employees', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateEmployee: (id, payload) =>
    request(`/employees/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // Face Enrollment (6 Images)
  registerFaces: (employeeId, imageFiles) => {
    const formData = new FormData();
    formData.append('employee_id', employeeId);
    imageFiles.forEach((file) => {
      formData.append('images', file);
    });
    return request('/enrollment/register-faces', {
      method: 'POST',
      body: formData,
    });
  },

  // Attendance & Verification
  checkIn: ({ imageBlob, latitude, longitude, userId }) => {
    const formData = new FormData();
    formData.append('image', imageBlob, 'checkin.jpg');
    formData.append('latitude', latitude);
    formData.append('longitude', longitude);
    if (userId) {
      formData.append('user_id', userId);
    }
    return request('/attendance/check-in', {
      method: 'POST',
      body: formData,
    });
  },
  getTodayAttendance: (scope) => request(`/attendance/today${qs({ scope })}`),
  getAttendanceHistory: (startDate, endDate, extra = {}) =>
    request(`/attendance/history${qs({ start_date: startDate, end_date: endDate, ...extra })}`),
  getAttendanceSummary: (params = {}) => request(`/attendance/summary${qs(params)}`),
  triggerMorningAbsenceRoutine: () =>
    request('/attendance/run-morning-routine', { method: 'POST' }),

  // Settings & Geofence
  getSettings: () => request('/settings'),
  updateSettings: (payload) =>
    request('/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  getHolidays: () => request('/settings/holidays'),
  addHoliday: (payload) =>
    request('/settings/holidays', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteHoliday: (id) =>
    request(`/settings/holidays/${id}`, { method: 'DELETE' }),

  // Notifications (Admin)
  getNotifications: (limit = 50, unreadOnly = false) =>
    request(`/notifications?limit=${limit}&unread_only=${unreadOnly}`),
  getUnreadCount: () => request('/notifications/unread-count'),
  markNotificationRead: (id) =>
    request(`/notifications/${id}/read`, { method: 'PUT' }),
  markAllNotificationsRead: () =>
    request('/notifications/mark-all-read', { method: 'PUT' }),
  deleteNotification: (id) =>
    request(`/notifications/${id}`, { method: 'DELETE' }),

  // Leaves
  getLeaveBalance: (params = {}) => request(`/leaves/balance${qs(params)}`),
  getLeaveRequests: (scope = 'mine', status) => request(`/leaves/requests${qs({ scope, status_filter: status })}`),
  cancelLeave: (id) => request(`/leaves/request/${id}/cancel`, { method: 'POST' }),
  adjustLeaveBalance: (employeeId, payload) => request(`/leaves/balance/${employeeId}`, json('PUT', payload)),
  applyLeave: (payload) =>
    request('/leaves/request', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  reviewLeave: (id, payload) =>
    request(`/leaves/request/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // Profile completion
  getMyProfile: () => request('/profile/me'),
  completeProfile: (payload) =>
    request('/profile/complete', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getEmployeeDetails: (employeeId) => request(`/profile/${employeeId}/details`),

  // Activity Logs
  getActivityLogs: (limit = 100, offset = 0) =>
    request(`/activity-logs?limit=${limit}&offset=${offset}`),

  // Documents
  getDocumentTypes: () => request('/documents/types'),
  getDocuments: (employeeId) =>
    request(`/documents${employeeId ? `?employee_id=${employeeId}` : ''}`),
  uploadDocument: (formData) =>
    request('/documents/upload', { method: 'POST', body: formData }),
  getDocumentDownloadUrl: (id) => request(`/documents/${id}/download`),
  deleteDocument: (id) =>
    request(`/documents/${id}`, { method: 'DELETE' }),

  // Reports & Analytics
  getLateAttendanceReport: (startDate, endDate) => {
    const qs = new URLSearchParams();
    if (startDate) qs.append('start_date', startDate);
    if (endDate) qs.append('end_date', endDate);
    return request(`/reports/late-attendance?${qs.toString()}`);
  },
  getCelebrations: (days = 30) => request(`/reports/celebrations?days=${days}`),

  // Daily Reports
  submitDailyReport: (payload) =>
    request('/daily-reports', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getDailyReports: (params = {}) => {
    const qs = new URLSearchParams();
    if (params.employee_id) qs.append('employee_id', params.employee_id);
    if (params.date) qs.append('date', params.date);
    if (params.start_date) qs.append('start_date', params.start_date);
    if (params.end_date) qs.append('end_date', params.end_date);
    return request(`/daily-reports?${qs.toString()}`);
  },
  getMissingDailyReports: (date) =>
    request(`/daily-reports/missing${date ? `?date=${date}` : ''}`),

  // White-label branding
  uploadLogo: (formData) =>
    request('/settings/logo', { method: 'POST', body: formData }),
  removeLogo: () => request('/settings/logo', { method: 'DELETE' }),

  // Account
  changePassword: (current_password, new_password) =>
    request('/auth/change-password', json('POST', { current_password, new_password })),

  // People
  getDirectory: () => request('/employees/directory'),
  getManagers: () => request('/employees/managers'),
  getMyTeam: () => request('/employees/my-team'),
  deactivateEmployee: (id, payload) => request(`/employees/${id}/deactivate`, json('POST', payload)),
  downloadImportTemplate: () => download('/employees/import/template', 'employee_import_template.xlsx'),
  importEmployees: (file) => {
    const fd = new FormData();
    fd.append('file', file);
    return request('/employees/import', { method: 'POST', body: fd });
  },

  // My notifications (every user)
  getMyNotifications: (limit = 30) => request(`/me/notifications?limit=${limit}`),
  getMyUnreadCount: () => request('/me/notifications/unread-count'),
  markMyNotificationRead: (id) => request(`/me/notifications/${id}/read`, { method: 'PUT' }),
  markAllMyNotificationsRead: () => request('/me/notifications/read-all', { method: 'PUT' }),

  // Attendance corrections
  getCorrections: (scope = 'mine', status) => request(`/corrections${qs({ scope, status_filter: status })}`),
  submitCorrection: (payload) => request('/corrections', json('POST', payload)),
  reviewCorrection: (id, payload) => request(`/corrections/${id}`, json('PUT', payload)),
  cancelCorrection: (id) => request(`/corrections/${id}/cancel`, { method: 'POST' }),

  // Policies
  getPolicies: () => request('/policies'),
  getPendingPolicyCount: () => request('/policies/pending-count'),
  publishPolicy: (formData) => request('/policies', { method: 'POST', body: formData }),
  getPolicyDownloadUrl: (id) => request(`/policies/${id}/download`),
  acknowledgePolicy: (id) => request(`/policies/${id}/acknowledge`, { method: 'POST' }),
  getPolicyAcks: (id) => request(`/policies/${id}/acknowledgements`),
  remindPolicy: (id) => request(`/policies/${id}/remind`, { method: 'POST' }),
  archivePolicy: (id) => request(`/policies/${id}`, { method: 'DELETE' }),

  // Performance reviews
  getReviews: (scope = 'mine') => request(`/reviews${qs({ scope })}`),
  getCompetencies: () => request('/reviews/competencies'),
  createReview: (payload) => request('/reviews', json('POST', payload)),
  updateReview: (id, payload) => request(`/reviews/${id}`, json('PUT', payload)),
  submitReview: (id) => request(`/reviews/${id}/submit`, { method: 'POST' }),
  acknowledgeReview: (id, employee_comments) => request(`/reviews/${id}/acknowledge`, json('POST', { employee_comments })),
  deleteReview: (id) => request(`/reviews/${id}`, { method: 'DELETE' }),

  // Payroll
  getSalaryStructures: () => request('/payroll/structures'),
  saveSalaryStructure: (userId, payload) => request(`/payroll/structures/${userId}`, json('PUT', payload)),
  previewSalary: (payload) => request('/payroll/preview', json('POST', payload)),
  generatePayroll: (year, month) => request('/payroll/generate', json('POST', { year, month })),
  getPayrollRecords: (year, month) => request(`/payroll/records${qs({ year, month })}`),
  getPayrollSummary: (year, month) => request(`/payroll/summary${qs({ year, month })}`),
  editPayrollRecord: (id, payload) => request(`/payroll/records/${id}`, json('PUT', payload)),
  finalizePayroll: (year, month) => request('/payroll/finalize', json('POST', { year, month })),
  markPayrollPaid: (year, month, paid_on) => request('/payroll/mark-paid', json('POST', { year, month, paid_on })),
  reopenPayrollRecord: (id) => request(`/payroll/records/${id}/reopen`, { method: 'POST' }),
  exportPayroll: (year, month) => download(`/payroll/export${qs({ year, month })}`, `payroll_${year}_${month}.csv`),
  getMyPayslips: () => request('/payroll/my-payslips'),
  downloadPayslip: (id) => download(`/payroll/records/${id}/payslip`, 'payslip.pdf'),
};
