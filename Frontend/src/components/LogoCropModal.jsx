import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  X, ZoomIn, ZoomOut, RotateCw, RotateCcw, Check, Loader2, Move,
} from 'lucide-react';

const VIEW_SIZE = 320;
const CROP_SIZE = 240;
const OUT_SIZE = 512;

export default function LogoCropModal({ imageUrl, uploading, onCancel, onConfirm }) {
  const imgRef = useRef(null);
  const draggingRef = useRef(false);
  const lastPosRef = useRef({ x: 0, y: 0 });

  const [naturalSize, setNaturalSize] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0);
  const [bgMode, setBgMode] = useState('transparent'); // 'transparent' | 'white'
  const [isDragging, setIsDragging] = useState(false);

  const baseScale = naturalSize
    ? Math.min(CROP_SIZE / naturalSize.w, CROP_SIZE / naturalSize.h)
    : 1;

  const handleImageLoad = (e) => {
    const img = e.currentTarget;
    const w = img.naturalWidth || 512;
    const h = img.naturalHeight || 512;
    setNaturalSize({ w, h });
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setRotation(0);
  };

  const handlePointerDown = (e) => {
    if (uploading) return;
    e.preventDefault();
    draggingRef.current = true;
    setIsDragging(true);
    lastPosRef.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e) => {
    if (!draggingRef.current) return;
    const dx = e.clientX - lastPosRef.current.x;
    const dy = e.clientY - lastPosRef.current.y;
    lastPosRef.current = { x: e.clientX, y: e.clientY };
    setOffset((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
  };

  const handlePointerUp = (e) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
  };

  const handleWheel = useCallback((e) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.1 : -0.1;
    setZoom((z) => Math.min(5, Math.max(0.4, Number((z + delta).toFixed(2)))));
  }, []);

  useEffect(() => {
    const el = document.getElementById('logo-crop-viewport');
    if (!el) return;
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [handleWheel]);

  const handleReset = () => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setRotation(0);
  };

  const handleConfirm = async () => {
    if (!imgRef.current || !naturalSize || uploading) return;

    const canvas = document.createElement('canvas');
    canvas.width = OUT_SIZE;
    canvas.height = OUT_SIZE;
    const ctx = canvas.getContext('2d');

    if (bgMode === 'white') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, OUT_SIZE, OUT_SIZE);
    } else {
      ctx.clearRect(0, 0, OUT_SIZE, OUT_SIZE);
    }

    const ratio = OUT_SIZE / CROP_SIZE;
    const effectiveScale = baseScale * zoom * ratio;

    ctx.save();
    ctx.translate(OUT_SIZE / 2 + offset.x * ratio, OUT_SIZE / 2 + offset.y * ratio);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(effectiveScale, effectiveScale);
    ctx.drawImage(
      imgRef.current,
      -naturalSize.w / 2,
      -naturalSize.h / 2,
      naturalSize.w,
      naturalSize.h
    );
    ctx.restore();

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png', 0.95));
    if (blob) {
      onConfirm(blob);
    }
  };

  const maskBorder = (VIEW_SIZE - CROP_SIZE) / 2;
  const effectiveDisplayScale = baseScale * zoom;

  return (
    <div className="modal-overlay" style={{ zIndex: 120 }}>
      <div className="modal-content" style={{ maxWidth: 440, padding: 24 }}>
        {/* Header */}
        <div className="modal-header" style={{ marginBottom: 14 }}>
          <div>
            <h3 className="modal-title">Adjust Company Logo</h3>
            <p style={{ fontSize: '0.75rem', color: 'var(--fg-3)', marginTop: 2 }}>
              Drag to reposition &middot; Scroll or slide to zoom
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={uploading}
            className="btn btn-ghost btn-icon"
          >
            <X size={18} />
          </button>
        </div>

        {/* Crop Viewport */}
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 16 }}>
          <div
            id="logo-crop-viewport"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{
              position: 'relative',
              width: VIEW_SIZE,
              height: VIEW_SIZE,
              borderRadius: 12,
              overflow: 'hidden',
              background:
                bgMode === 'white'
                  ? '#f8fafc'
                  : 'repeating-conic-gradient(#1e293b 0% 25%, #0f172a 0% 50%) 50% / 20px 20px',
              cursor: isDragging ? 'grabbing' : 'grab',
              touchAction: 'none',
              userSelect: 'none',
            }}
          >
            {/* Image */}
            <img
              ref={imgRef}
              src={imageUrl}
              alt="Crop preview"
              onLoad={handleImageLoad}
              draggable={false}
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                width: naturalSize ? naturalSize.w : 'auto',
                height: naturalSize ? naturalSize.h : 'auto',
                maxWidth: 'none',
                maxHeight: 'none',
                transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) rotate(${rotation}deg) scale(${effectiveDisplayScale})`,
                transformOrigin: 'center center',
                pointerEvents: 'none',
              }}
            />

            {/* Darkened outer mask (WhatsApp-style frame) */}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                borderStyle: 'solid',
                borderColor: 'rgba(15, 23, 42, 0.58)',
                borderWidth: maskBorder,
                pointerEvents: 'none',
              }}
            >
              {/* Crisp crop box border */}
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  border: '2px solid rgba(255, 255, 255, 0.9)',
                  borderRadius: 8,
                  boxSizing: 'border-box',
                  position: 'relative',
                }}
              >
                {/* 3x3 rule-of-thirds grid visible while dragging */}
                {isDragging && (
                  <>
                    <div style={{ position: 'absolute', left: '33.33%', top: 0, bottom: 0, width: 1, background: 'rgba(255,255,255,0.35)' }} />
                    <div style={{ position: 'absolute', left: '66.66%', top: 0, bottom: 0, width: 1, background: 'rgba(255,255,255,0.35)' }} />
                    <div style={{ position: 'absolute', top: '33.33%', left: 0, right: 0, height: 1, background: 'rgba(255,255,255,0.35)' }} />
                    <div style={{ position: 'absolute', top: '66.66%', left: 0, right: 0, height: 1, background: 'rgba(255,255,255,0.35)' }} />
                  </>
                )}
              </div>
            </div>

            {/* Subtle drag hint */}
            {!isDragging && (
              <div
                style={{
                  position: 'absolute',
                  bottom: 8,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  background: 'rgba(15, 23, 42, 0.72)',
                  color: '#fff',
                  fontSize: '0.6875rem',
                  padding: '3px 10px',
                  borderRadius: 999,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  pointerEvents: 'none',
                  whiteSpace: 'nowrap',
                }}
              >
                <Move size={11} /> Drag to adjust
              </div>
            )}
          </div>
        </div>

        {/* Zoom Slider */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))))}
            disabled={uploading}
            title="Zoom out"
          >
            <ZoomOut size={14} />
          </button>
          <input
            type="range"
            min="0.4"
            max="5"
            step="0.05"
            value={zoom}
            onChange={(e) => setZoom(parseFloat(e.target.value))}
            disabled={uploading}
            style={{ flex: 1, accentColor: 'var(--blue)' }}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setZoom((z) => Math.min(5, Number((z + 0.15).toFixed(2))))}
            disabled={uploading}
            title="Zoom in"
          >
            <ZoomIn size={14} />
          </button>
        </div>

        {/* Toolbar: Rotate, Reset, Background */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
            paddingBottom: 16,
            borderBottom: '1px solid var(--border)',
            marginBottom: 16,
          }}
        >
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setRotation((r) => (r + 90) % 360)}
              disabled={uploading}
            >
              <RotateCw size={14} /> <span>Rotate</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleReset}
              disabled={uploading}
            >
              <RotateCcw size={14} /> <span>Reset</span>
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.75rem', color: 'var(--fg-3)' }}>
            <span>Bg:</span>
            <button
              type="button"
              className={`btn btn-sm ${bgMode === 'transparent' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setBgMode('transparent')}
              disabled={uploading}
              style={{ padding: '4px 10px', fontSize: '0.75rem' }}
            >
              Transparent
            </button>
            <button
              type="button"
              className={`btn btn-sm ${bgMode === 'white' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setBgMode('white')}
              disabled={uploading}
              style={{ padding: '4px 10px', fontSize: '0.75rem' }}
            >
              White
            </button>
          </div>
        </div>

        {/* Actions */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onCancel}
            disabled={uploading}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleConfirm}
            disabled={uploading || !naturalSize}
          >
            {uploading ? (
              <>
                <Loader2 size={15} className="spin" /> <span>Uploading...</span>
              </>
            ) : (
              <>
                <Check size={15} /> <span>Save &amp; Upload</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
