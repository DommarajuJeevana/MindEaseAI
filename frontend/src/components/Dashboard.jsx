import React from 'react';

export default function Dashboard({ data }) {
  if (!data) return <div className="card">Loading learning profile...</div>;

  return (
    <div>
      <div className="grid-2">
        <div className="card">
          <div style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>Recommended Default Support</div>
          <div style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--primary)', marginTop: 4 }}>
            {data.recommended_support.replace('_', ' ')}
          </div>
        </div>
        <div className="card">
          <div style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>Documents Studied</div>
          <div style={{ fontSize: '1.35rem', fontWeight: 700 }}>{data.summary.docs}</div>
        </div>
        <div className="card">
          <div style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>Struggle Signals Handled</div>
          <div style={{ fontSize: '1.35rem', fontWeight: 700 }}>{data.summary.struggles}</div>
        </div>
        <div className="card">
          <div style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>Correct Comprehension Checks</div>
          <div style={{ fontSize: '1.35rem', fontWeight: 700 }}>{data.summary.correct}</div>
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>What Helps Best (Learning Profile)</h3>
        {data.learning_profile.map((row) => (
          <div key={row.support_type} style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.92rem' }}>
              <span>
                <strong>{row.support_type.replace('_', ' ')}</strong> ({row.uses} uses, {row.correct_answers}/
                {row.total_questions} correct)
              </span>
              <span>{row.effectiveness}%</span>
            </div>
            <div style={{ height: 10, background: '#e2e8f0', borderRadius: 99, overflow: 'hidden', marginTop: 4 }}>
              <div
                style={{
                  width: `${row.effectiveness}%`,
                  height: '100%',
                  background: 'var(--primary)',
                }}
              />
            </div>
          </div>
        ))}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Recent Struggle Hotspots</h3>
        {data.recent_struggles.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>No struggle events logged yet.</p>
        ) : (
          data.recent_struggles.map((s) => (
            <div
              key={s.id}
              style={{
                padding: '10px 0',
                borderBottom: '1px solid var(--border)',
                display: 'flex',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <div>
                <strong>Paragraph {s.paragraph_idx + 1}:</strong> {s.preview}...
              </div>
              <span className="badge">{s.trigger_source.replace('_', ' ')}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}