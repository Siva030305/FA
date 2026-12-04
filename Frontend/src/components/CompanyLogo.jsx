import React, { useState } from 'react';
import { Shield } from 'lucide-react';

/**
 * Renders the white-label company logo, falling back to the default shield mark
 * when none is configured or the image fails to load.
 */
export default function CompanyLogo({ logoUrl, size = 18, boxSize, className, style }) {
  const [failed, setFailed] = useState(false);
  const box = boxSize || size + 18;

  if (logoUrl && !failed) {
    return (
      <img
        src={logoUrl}
        alt="Company logo"
        onError={() => setFailed(true)}
        className={className}
        style={{
          width: box,
          height: box,
          objectFit: 'contain',
          borderRadius: 8,
          background: '#fff',
          padding: 3,
          flexShrink: 0,
          ...style,
        }}
      />
    );
  }

  return (
    <div
      className={className || 'sidebar-logo-icon'}
      style={{ width: box, height: box, flexShrink: 0, ...style }}
    >
      <Shield size={size} />
    </div>
  );
}
