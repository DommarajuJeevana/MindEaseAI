# MindEase AI

A reading helper for students with reading difficulties (for example dyslexia). It notices when a student
is struggling, offers an easier version that keeps the technical terms, checks that no key fact was lost,
asks a short question to see if the help worked, and keeps a learning profile for the teacher.

MindEase does not diagnose or treat any disability.

## How it works
1. **Reader:** upload a PDF or paste text. Text is split into paragraphs (PyMuPDF). Text-to-speech uses the browser.
2. **Struggle detection:** reading-time on a paragraph, or the "This is hard" button, offers help. Content never changes on its own.
3. **Simplifier + meaning checker:** an LLM rewrites the paragraph, keeping technical terms with short meanings. A second check flags lost terms or facts.
4. **Comprehension check:** short quiz questions after the help. Answers update the learning profile.
5. **Dashboard:** which supports (simple words, short chunks, examples) worked for the student.
6. **Optional camera layer:** gaze to paragraph, look-away pause, hands-free scroll, select by long blink or nod.

Without an API key the backend uses a small built-in fallback, so the app still runs. It is much weaker than the real model, so use a key for demos.

## Folder structure
```
MindEaseAI/
  backend/
    main.py            FastAPI app and routes
    ai_service.py      simplifier, meaning checker, quiz generation (OpenAI, with fallback)
    pdf_service.py     PDF and pasted-text paragraph splitting
    database.py        SQLite tables and dashboard queries
    requirements.txt
    .env.example       copy to .env and add your key
  frontend/
    src/
      app.jsx
      api.js
      components/      Reader, Dashboard, CalibrationOverlay, GazeDebug
      hooks/           useEyeTracking (camera), gestures (nod, blink, gaze fit)
    public/mediapipe/  face model and WASM runtime (served locally, no CDN)
    scripts/           sync-mediapipe.mjs
    package.json, vite.config.js
```

## Setup
You need Python 3.10+ and Node 18+.

### Backend
```
cd backend
python -m venv venv
venv\Scripts\activate            # Windows
# source venv/bin/activate       # macOS / Linux
pip install -r requirements.txt
copy .env.example .env           # macOS / Linux: cp .env.example .env
# open .env and set OPENAI_API_KEY
uvicorn main:app --reload --port 8000
```
Check it: http://localhost:8000/api/health should return `{"status":"ok"}`.
The SQLite file `mindease.db` is created automatically on first start.

### Frontend
```
cd frontend
npm install
npm run dev
```
Open http://localhost:5173. Vite forwards `/api` to the backend on port 8000, so start the backend first.
`npm run dev` also copies the MediaPipe WASM files from the installed package into `public/mediapipe/wasm`,
so the JavaScript and WASM versions always match.

## Using the camera features
The camera is optional, runs entirely in the browser, and no video is saved or uploaded. It needs `localhost` or https.

1. Click **Enable Eye Tracking** and allow the camera. A calibration screen opens: follow the yellow dot with your eyes, head still.
2. Read normally. The paragraph you look at (about half a second) becomes the active one.
3. **Scroll:** look at the bottom of the screen for about a second.
4. **Select:** a long blink (about half a second) or a nod accepts the help offer. With no offer showing, it helps with the paragraph you are reading.
5. **Look away:** if your face leaves the camera for 4 seconds, audio pauses and a break message appears.
6. Click **Debug** to see live values and a red line showing where the app thinks you are looking.

### Tuning (top of `frontend/src/hooks/useEyeTracking.js`)
| Problem | Change |
|---|---|
| Nod never fires | Lower `nodMinAmp` to about 60% of the "nod size" shown while nodding |
| Nod fires while reading | Raise `nodMinAmp` above the largest "nod size" seen while reading |
| Long blink never fires | Lower `blinkFloor` if "eyes closed" never reaches the "need" value |
| Red line is far off | Recalibrate; do it again if you move the camera or resize the window |

Webcam gaze here is vertical-only and coarse: it can tell paragraphs apart, not lines or words.
Lighting and camera angle matter a lot. Always keep the **This is hard** button as the demo fallback.

## API routes
| Method | Route | Purpose |
|---|---|---|
| GET | `/api/health` | Health check |
| POST | `/api/documents/upload` | Upload a PDF |
| POST | `/api/documents/paste` | Paste text |
| POST | `/api/struggle/help` | Simplify a paragraph, check meaning, make quiz |
| POST | `/api/struggle/mode` | Try another support type |
| POST | `/api/quiz/answer` | Record a quiz answer |
| GET | `/api/dashboard` | Learning profile and struggle history |

## Troubleshooting
- **Camera stays on "Initializing" or says Unavailable:** open the browser console. Make sure `public/mediapipe/face_landmarker.task` exists, run `npm run dev` (not `vite` directly) so the WASM is synced, and use `localhost`, not a LAN IP.
- **Blank page or API errors:** is the backend running on port 8000? Check `/api/health`.
- **Answers look basic or generic:** the backend is in fallback mode. Check that `backend/.env` exists and has a valid key, then restart uvicorn.
- **Port already in use:** stop the old process or change the port in `vite.config.js` and the uvicorn command.

## Known limitations
- The learning profile is global, not per student, and needs several answers before its suggestions mean much.
- Struggle events logged from the reader currently store a fixed `duration_sec`, so treat that dashboard number as indicative only.
- Quiz questions come from the same paragraph the student just read, so results show short-term recall, not long-term learning.
- The built-in fallback simplifier only knows a handful of terms.

## Security
Never commit `backend/.env` or `mindease.db`. They are in `.gitignore`. If a key was ever shared in a zip or repo, revoke it and create a new one.
