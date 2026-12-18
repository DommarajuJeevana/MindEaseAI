// Copies the WASM runtime from the installed npm package into public/ so the JS and WASM versions always match.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
const src = 'node_modules/@mediapipe/tasks-vision/wasm';
const dst = 'public/mediapipe/wasm';
if (!existsSync(src)) { console.warn('[sync-mediapipe] run "npm install" first'); process.exit(0); }
mkdirSync(dst, { recursive: true });
cpSync(src, dst, { recursive: true });
console.log('[sync-mediapipe] copied wasm from the installed @mediapipe/tasks-vision');
