import { useCallback, useEffect, useRef, useState } from 'react';
import { FilesetResolver, FaceLandmarker } from '@mediapipe/tasks-vision';
import { fitLS, createNodDetector, createLongBlinkDetector } from './gestures';

// Tune these while the Debug panel is open (see README).
export const EYE_CFG = {
  detectEveryMs: 40,     // ~25 fps
  blinkFloor: 0.55,      // minimum "eyes closed" score; calibration may raise it
  nodMinAmp: 0.025,      // head-pitch change (landmark ratio) that counts as a nod
  scrollZone: 0.88,      // gaze below this fraction of the window height = "bottom of screen"
  scrollDwellMs: 1000,   // must stay there this long before scrolling starts
  scrollRepeatMs: 450,
  awayMs: 4000,          // face missing this long = looked away
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mean = (a, k) => a.reduce((s, x) => s + x[k], 0) / a.length;

export function useEyeTracking({
  enabled,
  debug = false,
  onLookAway,
  onLookBack,
  onLongBlinkSelect,
  onNodSelect,
  onScrollDown,
}) {
  const videoRef = useRef(null);
  const [status, setStatus] = useState('Off'); // Off | Initializing | Tracking | Unavailable
  const [errorMessage, setErrorMessage] = useState('');
  const [calibrated, setCalibrated] = useState(false);
  const [calibQuality, setCalibQuality] = useState(null); // RMS error as a fraction of window height
  const [metrics, setMetrics] = useState(null);
  const [lastEvent, setLastEvent] = useState(null);

  // Latest callbacks, so parent re-renders never restart the camera.
  const cbs = useRef({});
  cbs.current = { onLookAway, onLookBack, onLongBlinkSelect, onNodSelect, onScrollDown };

  const gazeYRef = useRef(null);      // gaze position in window pixels (null until calibrated)
  const modelRef = useRef(null);
  const blinkThreshRef = useRef(EYE_CFG.blinkFloor);
  const calibSamples = useRef(null);
  const live = useRef({});
  const streamRef = useRef(null);

  const emit = (name) => setLastEvent({ name, t: Date.now() });

  useEffect(() => {
    const stopAllTracks = () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      const v = videoRef.current;
      if (v?.srcObject) { v.srcObject.getTracks().forEach((t) => t.stop()); v.srcObject = null; }
    };

    if (!enabled) {
      stopAllTracks();
      gazeYRef.current = null;
      setStatus('Off');
      setErrorMessage('');
      return;
    }

    let cancelled = false;
    let landmarker = null;
    let rafId = null;

    const nod = createNodDetector({ minAmp: EYE_CFG.nodMinAmp });
    const blink = createLongBlinkDetector();

    async function init() {
      setStatus('Initializing');
      setErrorMessage('');
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Webcam API not supported (needs https or localhost).');

        const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
        landmarker = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: '/mediapipe/face_landmarker.task', delegate: 'CPU' },
          runningMode: 'VIDEO',
          numFaces: 1,
          outputFaceBlendshapes: true,
        });
        if (cancelled) { landmarker.close(); return; }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
          audio: false,
        });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;

        const video = videoRef.current;
        if (!video) throw new Error('Video element is not on the page.');
        video.srcObject = stream;
        await video.play();
        if (cancelled) { stopAllTracks(); return; }
        setStatus('Tracking');

        let lastVideoTime = -1, lastDetect = 0;
        let awaySince = null, isAway = false;
        let headS = null, gazeS = null;
        let scrollSince = null, lastScroll = 0;

        const loop = () => {
          if (cancelled || !landmarker) return;
          rafId = requestAnimationFrame(loop);
          const v = videoRef.current;
          if (!v) return;
          const now = performance.now();
          if (v.readyState < 2 || v.currentTime === lastVideoTime || now - lastDetect < EYE_CFG.detectEveryMs) return;
          lastVideoTime = v.currentTime;
          lastDetect = now;

          let res;
          try { res = landmarker.detectForVideo(v, now); } catch { return; }
          const lm = res.faceLandmarks?.[0];

          // ---- no face: away detection ----
          if (!lm) {
            live.current = { ...live.current, face: false };
            if (awaySince == null) awaySince = now;
            if (!isAway && now - awaySince > EYE_CFG.awayMs) {
              isAway = true; nod.reset(); blink.reset();
              emit('LOOK AWAY'); cbs.current.onLookAway?.();
            }
            return;
          }
          awaySince = null;
          if (isAway) { isAway = false; emit('BACK'); cbs.current.onLookBack?.(); }

          // ---- features ----
          const m = {};
          for (const c of res.faceBlendshapes?.[0]?.categories || []) m[c.categoryName] = c.score;
          const closed = Math.min(m.eyeBlinkLeft || 0, m.eyeBlinkRight || 0);   // both eyes shut
          const vert =
            ((m.eyeLookDownLeft || 0) + (m.eyeLookDownRight || 0)) / 2 -
            ((m.eyeLookUpLeft || 0) + (m.eyeLookUpRight || 0)) / 2;              // + = eyes pointing down
          // head pitch proxy: nose tip between the brow (168) and the chin (152); scale-free
          const head = (lm[1].y - lm[168].y) / (lm[152].y - lm[168].y || 1e-6);
          headS = headS == null ? head : headS * 0.5 + head * 0.5;

          if (calibSamples.current) calibSamples.current.push({ v: vert, head: headS, closed });

          // ---- gaze (vertical only) ----
          if (modelRef.current && closed < 0.3) {
            const w = modelRef.current;
            const y = Math.max(0, Math.min(window.innerHeight, vert * w[0] + headS * w[1] + w[2]));
            gazeS = gazeS == null ? y : gazeS * 0.75 + y * 0.25;
            gazeYRef.current = gazeS;
          }

          // ---- scroll: look at the bottom of the screen ----
          const gy = gazeYRef.current;
          if (gy != null && gy > window.innerHeight * EYE_CFG.scrollZone) {
            if (scrollSince == null) scrollSince = now;
            if (now - scrollSince >= EYE_CFG.scrollDwellMs && now - lastScroll >= EYE_CFG.scrollRepeatMs) {
              lastScroll = now; cbs.current.onScrollDown?.();
            }
          } else scrollSince = null;

          // ---- long blink ----
          if (blink.push(now, closed, blinkThreshRef.current)) { emit('LONG BLINK'); cbs.current.onLongBlinkSelect?.(); }

          // ---- nod (ignored while eyes are shut) ----
          if (closed < 0.4 && nod.push(now, headS)) { emit('NOD'); cbs.current.onNodSelect?.(); }

          live.current = {
            face: true, vert, head: headS, closed,
            blinkThresh: blinkThreshRef.current, nodAmp: nod.amp, nodMin: nod.cfg.minAmp,
            gazeY: gazeYRef.current,
          };
        };
        rafId = requestAnimationFrame(loop);
      } catch (err) {
        console.error('Eye tracking init failed:', err);
        stopAllTracks();
        if (!cancelled) {
          setStatus('Unavailable');
          setErrorMessage(err?.message || 'Camera permission denied or unavailable.');
        }
      }
    }

    init();
    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      landmarker?.close();
      stopAllTracks();
    };
  }, [enabled]);

  // Debug panel feed (only runs while Debug is on).
  useEffect(() => {
    if (!debug) return;
    const id = setInterval(() => setMetrics({ ...live.current }), 150);
    return () => clearInterval(id);
  }, [debug]);

  /**
   * Look at 5 dots from top to bottom. Learns (a) eye/head -> screen-height mapping, (b) your own
   * "eyes open" blink level so natural blinks and looking down are not mistaken for a long blink.
   */
  const calibrate = useCallback(async (onStep) => {
    const fractions = [0.1, 0.3, 0.5, 0.7, 0.9];
    const pts = [];
    const closedAll = [];
    try {
      for (const fr of fractions) {
        onStep(fr);
        await sleep(900);                       // eyes travel to the dot
        calibSamples.current = [];
        await sleep(1100);                      // collect
        const s = calibSamples.current;
        calibSamples.current = null;
        if (!s || s.length < 8) throw new Error('Face not detected. Face the camera in good light and try again.');
        pts.push({ f: [mean(s, 'v'), mean(s, 'head'), 1], y: fr * window.innerHeight });
        s.forEach((x) => closedAll.push(x.closed));
      }
      const w = fitLS(pts);
      const rms = Math.sqrt(pts.reduce((a, p) => a + (p.f[0] * w[0] + p.f[1] * w[1] + w[2] - p.y) ** 2, 0) / pts.length);
      closedAll.sort((a, b) => a - b);
      const p80 = closedAll[Math.floor(closedAll.length * 0.8)] || 0;
      blinkThreshRef.current = Math.max(EYE_CFG.blinkFloor, p80 + 0.25);
      modelRef.current = w;
      gazeYRef.current = null;
      setCalibQuality(rms / window.innerHeight);
      setCalibrated(true);
    } finally {
      calibSamples.current = null;
    }
  }, []);

  return { videoRef, status, errorMessage, calibrated, calibQuality, calibrate, gazeYRef, metrics, lastEvent };
}
