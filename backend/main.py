from contextlib import asynccontextmanager
from fastapi import FastAPI, UploadFile, File, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional

from database import (
    init_db,
    save_document,
    log_struggle,
    save_help_session,
    record_quiz_result,
    get_dashboard_data,
    get_conn,
)
from pdf_service import extract_paragraphs_from_pdf, split_into_paragraphs
from ai_service import simplify_and_verify


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(title="MindEase AI API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


class PasteTextRequest(BaseModel):
    title: str = "Pasted Study Material"
    text: str


class StruggleSignalRequest(BaseModel):
    student_id: str = "student_1"
    document_id: int
    paragraph_id: int
    trigger_source: str  # 'manual_button', 'reading_time', 'gaze_stare', 'gaze_reread'
    duration_sec: float = 0.0
    reread_count: int = 0
    support_type: Optional[str] = None


class SwitchModeRequest(BaseModel):
    student_id: str = "student_1"
    paragraph_id: int
    support_type: str


class QuizAnswerRequest(BaseModel):
    student_id: str = "student_1"
    session_id: int
    support_type: str
    is_correct: bool


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.post("/api/documents/upload")
async def upload_pdf(file: UploadFile = File(...)):
    if not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are supported.")
    sections = extract_paragraphs_from_pdf(await file.read())
    if not sections:
        raise HTTPException(status_code=400, detail="Could not extract readable text from this PDF.")
    return save_document(file.filename, sections)


@app.post("/api/documents/paste")
def paste_text(payload: PasteTextRequest):
    sections = split_into_paragraphs(payload.text)
    if not sections:
        raise HTTPException(status_code=400, detail="Please enter at least one paragraph.")
    return save_document(payload.title, sections)


def _run_help(student_id: str, paragraph_id: int, support_type: Optional[str]):
    conn = get_conn()
    row = conn.execute("SELECT original_text FROM paragraphs WHERE id = ?", (paragraph_id,)).fetchone()
    conn.close()
    if not row:
        raise HTTPException(status_code=404, detail="Paragraph not found.")

    dashboard = get_dashboard_data(student_id)
    chosen_support = support_type or dashboard["default_support_key"]

    ai_result = simplify_and_verify(row["original_text"], chosen_support)
    session_id = save_help_session(
        student_id=student_id,
        paragraph_id=paragraph_id,
        support_type=chosen_support,
        simplified_text=ai_result["simplified_text"],
        terms=ai_result["terms_kept"],
        meaning_verified=ai_result["meaning_verified"],
        is_fallback=ai_result["is_fallback"],
        verification_notes=ai_result["verification_notes"],
    )
    return {
        "session_id": session_id,
        "paragraph_id": paragraph_id,
        "support_type": chosen_support,
        **ai_result,
    }


@app.post("/api/struggle/help")
def handle_struggle(payload: StruggleSignalRequest):
    log_struggle(
        payload.student_id,
        payload.document_id,
        payload.paragraph_id,
        payload.trigger_source,
        payload.duration_sec,
        payload.reread_count,
    )
    return _run_help(payload.student_id, payload.paragraph_id, payload.support_type)


@app.post("/api/struggle/mode")
def switch_mode(payload: SwitchModeRequest):
    """Switches simplification mode WITHOUT logging a new struggle event."""
    return _run_help(payload.student_id, payload.paragraph_id, payload.support_type)


@app.post("/api/quiz/answer")
def submit_quiz_answer(payload: QuizAnswerRequest):
    recorded = record_quiz_result(
        payload.student_id, payload.session_id, payload.support_type, payload.is_correct
    )
    if not recorded:
        return {"status": "already_answered", "dashboard": get_dashboard_data(payload.student_id)}
    return {"status": "recorded", "dashboard": get_dashboard_data(payload.student_id)}


@app.get("/api/dashboard")
def dashboard(student_id: str = Query("student_1")):
    return get_dashboard_data(student_id)