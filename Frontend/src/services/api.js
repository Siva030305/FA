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
  getTodayAttendance: () => request('/attendance/today'),
  getAttendanceHistory: (startDate, endDate) => {
    const params = new URLSearchParams();
    if (startDate) params.append('start_date', startDate);
    if (endDate) params.append('end_date', endDate);
    return request(`/attendance/history?${params.toString()}`);
  },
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
  getLeaveBalance: () => request('/leaves/balance'),
  getLeaveRequests: () => request('/leaves/requests'),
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
};
