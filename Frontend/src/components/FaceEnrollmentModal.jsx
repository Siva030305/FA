import React, { useState, useRef, useEffect } from 'react';
import { api } from '../services/api';
import { Camera, X, AlertCircle, RefreshCw, CheckCircle2, ScanFace } from 'lucide-react';

const POSES = [
  { id: 0, title: 'Straight (Frontal)', instruction: 'Look directly into the camera with a neutral face.' },
  { id: 1, title: 'Turn Slight Left', instruction: 'Gently turn your head about 15° to your left.' },
  { id: 2, title: 'Turn Slight Right', instruction: 'Gently turn your head about 15° to your right.' },
  { id: 3, title: 'Tilt Head Up', instruction: 'Tilt your chin slightly upwards.' },
  { id: 4, title: 'Tilt Head Down', instruction: 'Tilt your chin slightly downwards.' },
  { id: 5, title: 'Smile / Expression', instruction: 'Smile naturally or show a pleasant expression.' },
];

export default function FaceEnrollmentModal({ employee, onClose, onSuccess }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const [currentStep, setCurrentStep] = useState(0);
  const [capturedBlobs, setCapturedBlobs] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      });
      if (videoRef.current) videoRef.current.srcObject = stream;
      streamRef.current = stream;
    } catch {
      setError('Camera access denied. Please allow webcam permissions.');
    }
  };

  const stopCamera = () => {
    if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
  };

  useEffect(() => { startCamera(); return () => stopCamera(); }, []);

  const handleCapturePose = async () => {
    if (!videoRef.current) return;
    setError('');

    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.95));
    const newBlobs = [...capturedBlobs, blob];
    setCapturedBlobs(newBlobs);

    if (currentStep < 5) {
      setCurrentStep(currentStep + 1);
    } else {
      handleUploadEmbeddings(newBlobs);
    }
  };

  const handleReset = () => {
    setCapturedBlobs([]);
    setCurrentStep(0);
    setError('');
  };

  const handleUploadEmbeddings = async (blobs) => {
    setSubmitting(true);
    setError('');
    try {
      const imageFiles = blobs.map((b, idx) => new File([b], `pose_${idx + 1}.jpg`, { type: 'image/jpeg' }));
      await api.registerFaces(employee.id, imageFiles);
      setSuccessMsg(`Successfully registered 6 face templates for ${employee.full_name}!`);
      setTimeout(() => onSuccess(), 1500);
    } catch (err) {
      setError(err.message || 'Failed to process faces. Ensure face is clearly visible.');
      setCapturedBlobs([]);
      setCurrentStep(0);
    } finally {
      setSubmitting(false);
    }
  };

  const activePose = POSES[currentStep] || POSES[0];

  return (
    <div className="modal-overlay">
      <div className="modal-content" style={{ maxWidth: 520 }}>
        {/* Header */}
        <div className="modal-header">
          <div>
            <h3 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ScanFace size={18} style={{ color: 'var(--blue)' }} />
              Face Enrollment — {employee.full_name}
            </h3>
            <p style={{ fontSize: '0.75rem', color: 'var(--fg-3)' }}>6 guided pose captures</p>
          </div>
          <button onClick={onClose} className="btn btn-ghost btn-icon"><X size={18} /></button>
        </div>

        {/* Progress Bar */}
        <div style={{ display: 'flex', gap: 4, marginBottom: 16 }}>
          {POSES.map((_, idx) => (
            <div key={idx} style={{
              flex: 1, height: 4, borderRadius: 2,
              background: idx < capturedBlobs.length ? 'var(--green)' : idx === currentStep ? 'var(--blue)' : 'var(--border)',
              transition: 'background 0.3s'
            }} />
          ))}
        </div>

        {/* Pose Instruction */}
        <div className="alert alert-info" style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: '0.6875rem', fontWeight: 700, textTransform: 'uppercase', opacity: 0.7 }}>
              Capture {currentStep + 1} of 6
            </div>
            <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{activePose.title}</div>
            <div style={{ fontSize: '0.8125rem', opacity: 0.8 }}>{activePose.instruction}</div>
          </div>
          <span className="badge" style={{ background: 'var(--blue-light)', color: 'var(--blue)', fontWeight: 700 }}>
            {currentStep + 1}/6
          </span>
        </div>

        {/* Camera Viewport */}
        <div className="scanner-viewport" style={{ maxHeight: 320, marginBottom: 0 }}>
          <video ref={videoRef} autoPlay playsInline muted className="scanner-video" />
          <div className="face-oval-guide" style={{ width: 180, height: 240 }} />
        </div>

        {/* Error / Success */}
        {error && (
          <div className="alert alert-error" style={{ marginTop: 12 }}>
            <AlertCircle size={16} /> <span>{error}</span>
          </div>
        )}
        {successMsg && (
          <div className="alert alert-success" style={{ marginTop: 12 }}>
            <CheckCircle2 size={16} /> <span>{successMsg}</span>
          </div>
        )}

        {/* Actions */}
        <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
          {capturedBlobs.length > 0 && !submitting && (
            <button onClick={handleReset} className="btn btn-secondary btn-sm">
              <RefreshCw size={14} /> <span>Reset</span>
            </button>
          )}
          <button onClick={handleCapturePose} className="btn btn-primary" style={{ flex: 1 }} disabled={submitting}>
            <Camera size={16} />
            <span>
              {submitting ? 'Processing...' : currentStep === 5 ? 'Capture Final Pose (6/6)' : `Capture Pose ${currentStep + 1}`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
