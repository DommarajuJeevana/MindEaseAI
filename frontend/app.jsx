import React, { useEffect, useState } from 'react';
import { uploadPdf, pasteDocument, fetchDashboard } from './api';
import Reader from './components/Reader';
import Dashboard from './components/Dashboard';

const SAMPLE_BIOLOGY = `Photosynthesis is the process by which green plants and certain organisms use sunlight, water, and carbon dioxide to synthesize glucose and release oxygen. It takes place inside chloroplasts containing the green pigment chlorophyll.

During cellular respiration, mitochondria break down glucose in the presence of oxygen to generate ATP, which serves as the primary energy currency powering nearly all cellular activities.`;

export default function App() {
  const [tab, setTab] = useState('reader');
  const [documentData, setDocumentData] = useState(null);
  const [pastedText, setPastedText] = useState(SAMPLE_BIOLOGY);
  const [dashboardData, setDashboardData] = useState(null);
  const [error, setError] = useState('');
  const [highContrast, setHighContrast] = useState(false);

  const refreshDashboard = async () => {
    try {
      setDashboardData(await fetchDashboard());
    } catch (e) {
      console.warn(e);
    }
  };

  useEffect(() => {
    refreshDashboard();
  }, []);

  const handleUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const doc = await uploadPdf(file);
      setDocumentData(doc);
      refreshDashboard();
    } catch (err) {
      setError(err.message);
    }
  };

  const handlePaste = async () => {
    setError('');
    try {
      const doc = await pasteDocument('Biology Study Sample', pastedText);
      setDocumentData(doc);
      refreshDashboard();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className={`app-shell ${highContrast ? 'high-contrast' : ''}`}>
      <header className="topbar">
        <div className="brand">MindEase AI</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            className="btn"
            onClick={() => setHighContrast((v) => !v)}
          >
            {highContrast ? 'Light Mode' : 'High Contrast'}
          </button>
          <button
            className={`btn ${tab === 'reader' ? 'btn-primary' : ''}`}
            onClick={() => setTab('reader')}
          >
            Reader
          </button>
          <button
            className={`btn ${tab === 'dashboard' ? 'btn-primary' : ''}`}
            onClick={() => {
              refreshDashboard();
              setTab('dashboard');
            }}
          >
            Teacher & Student Dashboard
          </button>
        </div>
      </header>

      <main className="container">
        {tab === 'reader' ? (
          <>
            {!documentData ? (
              <div className="card">
                <h2 style={{ marginTop: 0 }}>Start Reading with MindEase AI</h2>
                <p style={{ color: 'var(--muted)' }}>
                  Upload a PDF or paste study material below. The camera is optional and runs locally.
                </p>
                {error && <p style={{ color: '#ef4444' }}>{error}</p>}

                <div style={{ marginBottom: 14 }}>
                  <label className="btn btn-primary" style={{ display: 'inline-block' }}>
                    Upload PDF
                    <input type="file" accept=".pdf" hidden onChange={handleUpload} />
                  </label>
                </div>

                <textarea
                  rows={6}
                  style={{
                    width: '100%',
                    padding: 12,
                    borderRadius: 8,
                    border: '1px solid var(--border)',
                    background: 'var(--surface)',
                    color: 'var(--text)',
                    fontFamily: 'inherit',
                  }}
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                />
                <div style={{ marginTop: 10 }}>
                  <button className="btn btn-primary" onClick={handlePaste}>
                    Open Pasted Text in Reader
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div
                  style={{
                    marginBottom: 14,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 10,
                  }}
                >
                  <strong>{documentData.title}</strong>
                  <button className="btn" onClick={() => setDocumentData(null)}>
                    Load Another Document
                  </button>
                </div>
                <Reader
                  documentData={documentData}
                  onProfileUpdated={refreshDashboard}
                  highContrast={highContrast}
                  onToggleContrast={() => setHighContrast((v) => !v)}
                />
              </>
            )}
          </>
        ) : (
          <Dashboard data={dashboardData} />
        )}
      </main>
    </div>
  );
}