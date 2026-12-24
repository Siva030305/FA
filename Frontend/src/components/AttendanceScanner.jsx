import React, { useState, useRef, useEffect } from 'react';
import { api } from '../services/api';
import { Camera, MapPin, CheckCircle, AlertTriangle, RotateCcw, ArrowLeft, Shield } from 'lucide-react';

export default function AttendanceScanner({ standalone, currentUser, onBack }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const [coords, setCoords] = useState(null);
  const [geoError, setGeoError] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const fetchLocation = () => {
    if (!navigator.geolocation) { setGeoError('Geolocation not supported'); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy) });
        setGeoError('');
      },
      () => setGeoError('Location access denied. Required for attendance.'),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      });
      if (videoRef.current) videoRef.current.srcObject = stream;
      streamRef.current = stream;
      setCameraActive(true);
      setError('');
    } catch {
      setError('Camera access denied. Please allow camera permissions.');
    }
  };

  const stopCamera = () => {
    if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
    setCameraActive(false);
  };

  useEffect(() => {
    fetchLocation();
    startCamera();
    return () => stopCamera();
  }, []);

  const handleCapture = async () => {
    if (!coords) { setError('Waiting for GPS location...'); fetchLocation(); return; }
    if (!videoRef.current) return;

    setCapturing(true);
    setError('');
    setResult(null);

    try {
      const video = videoRef.current;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext('2d');
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.95));
      const res = await api.checkIn({
        imageBlob: blob,
        latitude: coords.latitude,
        longitude: coords.longitude,
        userId: currentUser?.id || null,
      });
      setResult(res);
    } catch (err) {
      setError(err.message || 'Verification failed.');
    } finally {
      setCapturing(false);
    }
  };

  return (
    <div className="kiosk-page">
      <div className="kiosk-card">
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {onBack && (
              <button onClick={onBack} className="btn btn-secondary btn-sm">
                <ArrowLeft size={14} />
              </button>
            )}
            <div>
              <h2 style={{ fontSize: '1.125rem', fontWeight: 800 }}>My Attendance</h2>
              <p style={{ color: 'var(--fg-3)', fontSize: '0.75rem' }}>Mark login and logout for Employees.</p>
            </div>
          </div>
          <button onClick={fetchLocation} className="btn btn-secondary btn-sm" title="Refresh GPS">
            <RotateCcw size={14} />
          </button>
        </div>

        {/* Camera Viewport - Circular */}
        <div className="scanner-viewport">
          <video ref={videoRef} autoPlay playsInline muted className="scanner-video" />
          <div className="face-oval-guide" />
          {cameraActive && <div className="scanner-laser" />}
          {!cameraActive && (
            <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'var(--fg-4)' }}>
              <Shield size={32} style={{ marginBottom: 8, opacity: 0.5 }} />
              <p style={{ fontSize: '0.8125rem' }}>Fetching location...</p>
              <p style={{ fontSize: '0.72rem', marginTop: 4 }}>Camera will start automatically</p>
            </div>
          )}
        </div>

        {/* Capture Button */}
        <div style={{ marginTop: 20 }}>
          <button onClick={handleCapture} className="btn btn-primary btn-block btn-xl" disabled={capturing || !coords}>
            <Camera size={18} />
            <span>{capturing ? 'Verifying...' : 'Capture & Mark Attendance'}</span>
          </button>
        </div>

        {/* Error */}
        {error && (
          <div className="alert alert-error" style={{ marginTop: 16, marginBottom: 0 }}>
            <AlertTriangle size={16} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {/* Result */}
        {result && (
          <div className={`alert ${result.is_late && result.action !== 'check_out' ? 'alert-warning' : 'alert-success'}`} style={{ marginTop: 16, marginBottom: 0, flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <CheckCircle size={18} />
              <strong style={{ fontSize: '0.9375rem' }}>{result.message}</strong>
              <span className={`badge ${result.action === 'check_out' ? 'badge-on' : result.is_late ? 'badge-late' : 'badge-present'}`} style={{ marginLeft: 'auto' }}>{result.action === 'check_out' ? 'checked out' : result.status}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8, fontSize: '0.8125rem' }}>
              <div><strong>Name:</strong> {result.employee?.full_name || 'Verified'} ({result.employee?.employee_code || '—'})</div>
              <div><strong>Distance:</strong> {result.distance_meters}m</div>
              <div><strong>Liveness:</strong> {(result.liveness_score * 100).toFixed(0)}%</div>
              <div><strong>Face Match:</strong> {(result.match_similarity * 100).toFixed(0)}%</div>
            </div>
            {result.warnings && result.warnings.length > 0 && (
              <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                {result.warnings.map((w, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8125rem', color: 'var(--amber-dark)', background: 'var(--amber-light)', padding: '6px 10px', borderRadius: 6 }}>
                    <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Status Panels */}
        <div className="kiosk-status-row">
          <div className="kiosk-status-pill">
            <label style={{ color: cameraActive ? 'var(--green-dark)' : 'var(--amber-dark)' }}>Face Status</label>
            <div className="value">{cameraActive ? 'Camera active' : 'Starting camera...'}</div>
          </div>
          <div className="kiosk-status-pill">
            <label style={{ color: coords ? 'var(--green-dark)' : 'var(--red-dark)' }}>Current Location</label>
            <div className="value">
              {coords ? `${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}` : (geoError || 'Fetching location...')}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
