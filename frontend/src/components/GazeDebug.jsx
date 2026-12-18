import React, { useEffect, useRef, useState } from 'react';

const fmt = (x, d = 2) => (typeof x === 'number' ? x.toFixed(d) : '-');

// Live numbers + a red line where the app thinks you are looking.
export default function GazeDebug({ metrics, lastEvent, gazeYRef, calibrated, calibQuality }) {
  const lineRef = useRef(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    let raf;
    const tick = () => {
      const y = gazeYRef.current;
      if (lineRef.current) {
        lineRef.current.style.display = y == null ? 'none' : 'block';
        if (y != null) lineRef.current.style.transform = `translateY(${y}px)`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const t = setInterval(() => setNow(Date.now()), 300);
    return () => { cancelAnimationFrame(raf); clearInterval(t); };
  }, [gazeYRef]);

  const m = metrics || {};
  const flash = lastEvent && now - lastEvent.t < 1500 ? lastEvent.name : '-';
  const row = (k, v, hint) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
      <span style={{ opacity: 0.75 }}>{k}</span><span>{v}{hint ? <small style={{ opacity: 0.6 }}> {hint}</small> : null}</span>
    </div>
  );

  return (
    <>
      <div ref={lineRef} style={{ position: 'fixed', left: 0, top: 0, width: '100%', height: 0, borderTop: '2px solid #ef4444', zIndex: 40, pointerEvents: 'none', display: 'none' }} />
      <div style={{ position: 'fixed', left: 12, bottom: 12, zIndex: 45, width: 270, padding: 10, borderRadius: 10, background: 'rgba(15,23,42,0.92)', color: '#e2e8f0', font: '12px/1.5 ui-monospace, monospace' }}>
        <div style={{ fontWeight: 700, marginBottom: 4 }}>Eye tracking debug</div>
        {row('face found', m.face ? 'yes' : 'NO')}
        {row('calibrated', calibrated ? `yes (err ${fmt((calibQuality || 0) * 100, 0)}% of screen)` : 'NO')}
        {row('gaze Y', fmt(m.gazeY, 0), 'px (red line)')}
        {row('eyes closed', fmt(m.closed), `need ${fmt(m.blinkThresh)} for 0.45s`)}
        {row('eye vertical', fmt(m.vert))}
        {row('head pitch', fmt(m.head, 3))}
        {row('nod size', fmt(m.nodAmp, 3), `need ${fmt(m.nodMin, 3)}`)}
        <div style={{ marginTop: 6, color: flash === '-' ? '#94a3b8' : '#86efac', fontWeight: 700 }}>last event: {flash}</div>
      </div>
    </>
  );
}
