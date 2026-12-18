import React, { useEffect, useRef, useState } from 'react';

export default function CalibrationOverlay({ calibrate, onDone }) {
  const [frac, setFrac] = useState(0.1);
  const [error, setError] = useState('');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // StrictMode runs effects twice in dev
    started.current = true;
    calibrate(setFrac).then(onDone).catch((e) => setError(e.message));
  }, [calibrate, onDone]);

  return (
    <div
      role="dialog"
      aria-label="Camera calibration"
      style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(10,20,30,0.9)', color: '#fff', display: 'grid', placeItems: 'center', textAlign: 'center' }}
    >
      {error ? (
        <div>
          <p style={{ color: '#fca5a5', fontWeight: 700 }}>{error}</p>
          <button className="btn" onClick={onDone}>Close</button>
        </div>
      ) : (
        <>
          <p style={{ position: 'absolute', top: '45%', margin: 0, fontSize: '1.2rem', padding: '0 24px' }}>
            Follow the yellow dot with your eyes. Keep your head still and face the camera.
          </p>
          <span
            style={{
              position: 'absolute', left: '50%', top: `${frac * 100}%`, width: 28, height: 28, margin: '-14px 0 0 -14px',
              borderRadius: '50%', background: '#ffd34d', boxShadow: '0 0 0 8px rgba(255,211,77,0.3)', transition: 'top 0.4s',
            }}
          />
        </>
      )}
    </div>
  );
}
