// Pure helpers (no React, no camera) so they can be unit-tested with synthetic signals.

/** Least squares for y = f0*w0 + f1*w1 + f2*w2 (ridge-regularised). samples: [{ f:[a,b,1], y }] */
export function fitLS(samples, ridge = 1e-3) {
  const n = 3;
  const A = Array.from({ length: n }, () => Array(n + 1).fill(0));
  for (const { f, y } of samples) {
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) A[i][j] += f[i] * f[j];
      A[i][n] += f[i] * y;
    }
  }
  for (let i = 0; i < n; i++) A[i][i] += ridge;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]];
    for (let r = i + 1; r < n; r++) {
      const k = A[r][i] / A[i][i];
      for (let c = i; c <= n; c++) A[r][c] -= k * A[i][c];
    }
  }
  const w = Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = A[i][n];
    for (let j = i + 1; j < n; j++) s -= A[i][j] * w[j];
    w[i] = s / A[i][i];
  }
  return w;
}

/**
 * Nod = head-pitch signal moves away from where it started and comes back within windowMs.
 * Sign-agnostic on purpose (works whichever direction "down" is in the landmark ratio).
 */
export function createNodDetector({ windowMs = 1200, minAmp = 0.025, returnFrac = 0.6, cooldownMs = 1500 } = {}) {
  const cfg = { windowMs, minAmp, returnFrac, cooldownMs };
  let buf = [];
  let last = -1e9;
  let amp = 0;
  const avg = (a) => a.reduce((s, x) => s + x.h, 0) / a.length;
  return {
    cfg,
    get amp() { return amp; },
    reset() { buf = []; amp = 0; },
    push(now, h) {
      buf.push({ t: now, h });
      while (buf.length && now - buf[0].t > cfg.windowMs) buf.shift();
      amp = 0;
      if (buf.length < 8) return false;
      const start = avg(buf.slice(0, 3));
      const end = avg(buf.slice(-3));
      let pd = 0, pi = 0;
      for (let i = 0; i < buf.length; i++) {
        const d = Math.abs(buf[i].h - start);
        if (d > pd) { pd = d; pi = i; }
      }
      amp = pd;
      if (pd < cfg.minAmp) return false;
      const returned = 1 - Math.abs(end - start) / pd;       // 1 = fully back to the start
      if (returned < cfg.returnFrac || pi < 2 || pi > buf.length - 3) return false;
      if (now - last < cfg.cooldownMs) return false;
      last = now; buf = [];
      return true;
    },
  };
}

/** Long blink: both eyes closed (score >= threshold) for minMs. Fires once, re-arms after eyes reopen. */
export function createLongBlinkDetector({ minMs = 450, cooldownMs = 1200, hysteresis = 0.15 } = {}) {
  let since = null, armed = true, last = -1e9;
  return {
    reset() { since = null; armed = true; },
    push(now, closedScore, threshold) {
      if (closedScore >= threshold) {
        if (since == null) since = now;
        if (armed && now - since >= minMs && now - last >= cooldownMs) { armed = false; last = now; return true; }
      } else if (closedScore < threshold - hysteresis) {
        since = null; armed = true;
      }
      return false;
    },
  };
}
