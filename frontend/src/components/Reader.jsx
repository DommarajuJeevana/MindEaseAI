import React, { useEffect, useRef, useState } from 'react';
import { requestStruggleHelp, submitQuizAnswer } from '../api';
import { useEyeTracking } from '../hooks/useEyeTracking';
import CalibrationOverlay from './CalibrationOverlay';
import GazeDebug from './GazeDebug';

export default function Reader({ documentData, onProfileUpdated, highContrast, onToggleContrast }) {
  const [fontSize, setFontSize] = useState(18);
  const [lineHeight, setLineHeight] = useState(1.7);
  const [dyslexiaFont, setDyslexiaFont] = useState(false);

  const [activeIdx, setActiveIdx] = useState(0);
  const [speakingIdx, setSpeakingIdx] = useState(null);
  const [eyeEnabled, setEyeEnabled] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [calibrating, setCalibrating] = useState(false);
  const [debugOn, setDebugOn] = useState(false);
  const paraRefs = useRef([]);

  const [offerPrompt, setOfferPrompt] = useState(null);
  const [breakAlert, setBreakAlert] = useState(false);
  const [helpMap, setHelpMap] = useState({});
  const [loadingId, setLoadingId] = useState(null);
  const [quizFeedback, setQuizFeedback] = useState({});

  const activeParagraph = documentData.paragraphs[activeIdx];

  // Reading-time struggle detector (works independently of camera)
  useEffect(() => {
    if (!activeParagraph) return;
    const timer = setTimeout(() => {
      if (!helpMap[activeParagraph.id]) {
        setOfferPrompt({
          paragraphId: activeParagraph.id,
          source: 'reading_time',
        });
      }
    }, 25000);
    return () => clearTimeout(timer);
  }, [activeIdx, activeParagraph, helpMap]);

  const stopSpeech = () => {
    window.speechSynthesis.cancel();
    setSpeakingIdx(null);
  };

  const speakParagraph = (text, idx) => {
    stopSpeech();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 0.95;
    utter.onend = () => setSpeakingIdx(null);
    setSpeakingIdx(idx);
    window.speechSynthesis.speak(utter);
  };

  // Long blink or nod = "select": accept the help offer, or help with the paragraph being read.
  const handleSelect = (gesture) => {
    if (loadingId != null) return;
    if (offerPrompt) triggerHelp(offerPrompt.paragraphId, `gaze_${gesture}`);
    else if (activeParagraph) triggerHelp(activeParagraph.id, `gaze_${gesture}`);
  };

  const {
    videoRef, status: eyeStatus, errorMessage,
    calibrated, calibQuality, calibrate, gazeYRef, metrics, lastEvent,
  } = useEyeTracking({
    enabled: eyeEnabled,
    debug: debugOn,
    onLookAway: () => {
      stopSpeech();
      setBreakAlert(true);
    },
    onLookBack: () => {},
    onScrollDown: () => window.scrollBy({ top: 140, behavior: 'smooth' }),
    onLongBlinkSelect: () => handleSelect('blink'),
    onNodSelect: () => handleSelect('nod'),
  });

  // Offer calibration as soon as the camera is tracking.
  useEffect(() => {
    if (eyeEnabled && eyeStatus === 'Tracking' && !calibrated) setCalibrating(true);
  }, [eyeEnabled, eyeStatus, calibrated]);

  // Once calibrated, the paragraph you are LOOKING at becomes the active one (needs ~0.5 s of steady gaze).
  useEffect(() => {
    if (!eyeEnabled || !calibrated) return;
    let cand = -1;
    let since = 0;
    const id = setInterval(() => {
      const y = gazeYRef.current;
      if (y == null) return;
      let best = -1;
      let bestD = Infinity;
      paraRefs.current.forEach((el, i) => {
        if (!el) return;
        const r = el.getBoundingClientRect();
        const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
        if (d < bestD) { bestD = d; best = i; }
      });
      const now = performance.now();
      if (best !== cand) { cand = best; since = now; }
      else if (best >= 0 && now - since > 500) setActiveIdx(best);
    }, 150);
    return () => clearInterval(id);
  }, [eyeEnabled, calibrated, gazeYRef]);

  const triggerHelp = async (paragraphId, triggerSource = 'manual_button', supportType = null) => {
    setOfferPrompt(null);
    setLoadingId(paragraphId);
    try {
      const data = await requestStruggleHelp({
        document_id: documentData.id,
        paragraph_id: paragraphId,
        trigger_source: triggerSource,
        duration_sec: 15,
        reread_count: triggerSource === 'manual_button' ? 1 : 2,
        support_type: supportType,
      });
      setHelpMap((prev) => ({ ...prev, [paragraphId]: data }));
      onProfileUpdated?.();
    } catch (e) {
      alert(e.message);
    } finally {
      setLoadingId(null);
    }
  };

  const answerQuiz = async (paragraphId, sessionId, supportType, qIdx, isCorrect) => {
    const key = `${paragraphId}_${qIdx}`;
    setQuizFeedback((prev) => ({ ...prev, [key]: isCorrect }));
    await submitQuizAnswer(sessionId, supportType, isCorrect);
    onProfileUpdated?.();
  };

  const statusClass = eyeStatus.toLowerCase();

  return (
    <div>
      {/* Accessibility & Eye-Tracking Toolbar */}
      <div className="card">
        <div className="controls-bar">
          <div className="controls-group">
            <label style={{ fontSize: '0.88rem' }}>
              Size: {fontSize}px{' '}
              <input
                type="range"
                min="14"
                max="26"
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
              />
            </label>
            <label style={{ fontSize: '0.88rem' }}>
              Spacing:{' '}
              <input
                type="range"
                min="1.3"
                max="2.4"
                step="0.1"
                value={lineHeight}
                onChange={(e) => setLineHeight(Number(e.target.value))}
              />
            </label>
            <button className="btn" onClick={() => setDyslexiaFont((v) => !v)}>
              {dyslexiaFont ? 'Standard Font' : 'Dyslexia Font'}
            </button>
            <button className="btn" onClick={onToggleContrast}>
              {highContrast ? 'Light Mode' : 'High Contrast'}
            </button>
          </div>

          <div className="controls-group">
            <button
              className={`btn ${eyeEnabled ? 'btn-warn' : 'btn-primary'}`}
              onClick={() => setEyeEnabled((v) => !v)}
            >
              {eyeEnabled ? 'Disable Eye Tracking' : 'Enable Eye Tracking'}
            </button>
            {eyeEnabled && eyeStatus === 'Tracking' && (
              <>
                <button className="btn" onClick={() => setCalibrating(true)}>
                  {calibrated ? 'Recalibrate' : 'Calibrate'}
                </button>
                <button className="btn" onClick={() => setDebugOn((v) => !v)}>
                  {debugOn ? 'Hide debug' : 'Debug'}
                </button>
              </>
            )}
            <span className="status-pill" title={errorMessage || `Eye tracking status: ${eyeStatus}`}>
              <span className={`status-dot ${statusClass}`} />
              {eyeStatus}
            </span>
            {eyeEnabled && eyeStatus === 'Tracking' && (
              <label style={{ fontSize: '0.82rem', color: 'var(--muted)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={showPreview}
                  onChange={(e) => setShowPreview(e.target.checked)}
                />{' '}
                Show preview
              </label>
            )}
          </div>
        </div>

        {/* Video stays completely hidden unless user opts into debug preview while actively tracking */}
        <video
          ref={videoRef}
          playsInline
          muted
          className={eyeEnabled && eyeStatus === 'Tracking' && showPreview ? 'debug-preview' : 'sr-only-video'}
        />

        {eyeEnabled && eyeStatus === 'Unavailable' && errorMessage && (
          <div style={{ marginTop: 10, fontSize: '0.85rem', color: 'var(--warn-text)' }}>
            Eye tracking unavailable ({errorMessage}). Reading timer and manual help still work normally.
          </div>
        )}
      </div>

      {breakAlert && (
        <div className="card" style={{ borderColor: 'var(--warn-border)', background: 'var(--warn-bg)', color: 'var(--warn-text)' }}>
          <strong>Time for a quick breather?</strong> You looked away for a moment, so audio was paused.
          <button className="btn" style={{ marginLeft: 12 }} onClick={() => setBreakAlert(false)}>
            Resume Reading
          </button>
        </div>
      )}

      {/* Paragraphs */}
      {documentData.paragraphs.map((p, idx) => {
        const help = helpMap[p.id];
        return (
          <div
            key={p.id}
            ref={(el) => (paraRefs.current[idx] = el)}
            onClick={() => setActiveIdx(idx)}
            className={`paragraph-box ${idx === activeIdx || idx === speakingIdx ? 'active' : ''} ${
              dyslexiaFont ? 'dyslexia-font' : ''
            }`}
            style={{ fontSize: `${fontSize}px`, lineHeight }}
          >
            <div className="paragraph-header">
              <small style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>Paragraph {idx + 1}</small>
              <div className="paragraph-actions">
                <button
                  className="btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    speakingIdx === idx ? stopSpeech() : speakParagraph(p.original_text, idx);
                  }}
                >
                  {speakingIdx === idx ? 'Stop Audio' : 'Read Aloud'}
                </button>
                <button
                  className="btn btn-warn"
                  disabled={loadingId === p.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerHelp(p.id, 'manual_button');
                  }}
                >
                  {loadingId === p.id ? 'Simplifying...' : 'This is hard'}
                </button>
              </div>
            </div>

            <p style={{ margin: 0 }}>{p.original_text}</p>

            {/* Theme-aware Simplified & Meaning-Checked Panel */}
            {help && (
              <div className="help-panel" onClick={(e) => e.stopPropagation()}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                  <strong>Simplified Help ({help.support_type.replace('_', ' ')})</strong>
                  <span className="badge">
                    {help.meaning_verified ? 'Meaning Verified' : 'Needs Review'}
                  </span>
                </div>

                <p style={{ whiteSpace: 'pre-line', marginTop: 4 }}>{help.simplified_text}</p>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                  {['simple_words', 'short_chunks', 'examples'].map((mode) => (
                    <button
                      key={mode}
                      className="btn"
                      onClick={() => triggerHelp(p.id, 'manual_button', mode)}
                    >
                      Try: {mode.replace('_', ' ')}
                    </button>
                  ))}
                </div>

                {help.terms_kept?.length > 0 && (
                  <div style={{ fontSize: '0.88rem', marginBottom: 10 }}>
                    <strong>Key terms kept:</strong>{' '}
                    {help.terms_kept.map((t, i) => (
                      <span key={i} style={{ marginRight: 12 }}>
                        <em>{t.term}</em> — {t.meaning}
                      </span>
                    ))}
                  </div>
                )}

                {help.questions?.map((q, qIdx) => {
                  const key = `${p.id}_${qIdx}`;
                  const feedback = quizFeedback[key];
                  return (
                    <div key={qIdx} className="quiz-block">
                      <div style={{ fontWeight: 600, marginBottom: 8 }}>Quick check: {q.question}</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {q.options.map((opt, optIdx) => (
                          <button
                            key={optIdx}
                            className="btn"
                            style={{ textAlign: 'left' }}
                            onClick={() =>
                              answerQuiz(p.id, help.session_id, help.support_type, qIdx, optIdx === q.correct_index)
                            }
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                      {feedback !== undefined && (
                        <div
                          style={{
                            marginTop: 8,
                            fontWeight: 600,
                            color: feedback ? 'var(--success-text)' : 'var(--warn-text)',
                          }}
                        >
                          {feedback
                            ? 'Great job! Profile updated with what helped you.'
                            : 'Not quite — try another mode like "examples" above.'}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      {calibrating && (
        <CalibrationOverlay calibrate={calibrate} onDone={() => setCalibrating(false)} />
      )}
      {debugOn && eyeEnabled && (
        <GazeDebug metrics={metrics} lastEvent={lastEvent} gazeYRef={gazeYRef} calibrated={calibrated} calibQuality={calibQuality} />
      )}

      {/* Non-intrusive Help Offer Banner */}
      {offerPrompt && (
        <div className="modal-banner">
          <div style={{ fontWeight: 600, marginBottom: 6 }}>Need a hand with this paragraph?</div>
          <p style={{ fontSize: '0.9rem', margin: '0 0 10px' }}>
            MindEase noticed extra time here. Want a simpler version that keeps the key terms?
          </p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn btn-primary"
              onClick={() => triggerHelp(offerPrompt.paragraphId, offerPrompt.source)}
            >
              Yes, simplify it
            </button>
            <button className="btn" onClick={() => setOfferPrompt(null)}>
              I&apos;m okay
            </button>
          </div>
        </div>
      )}
    </div>
  );
}