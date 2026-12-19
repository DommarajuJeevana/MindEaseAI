import sqlite3
import json
from pathlib import Path
from typing import Dict, Any, List

DB_PATH = Path(__file__).parent / "mindease.db"
MIN_ANSWERS_FOR_RECOMMENDATION = 3


def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_conn()
    cur = conn.cursor()

    cur.execute("""
    CREATE TABLE IF NOT EXISTS documents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
    """)

    cur.execute("""
    CREATE TABLE IF NOT EXISTS paragraphs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        document_id INTEGER NOT NULL,
        idx INTEGER NOT NULL,
        original_text TEXT NOT NULL,
        is_heading INTEGER DEFAULT 0,
        FOREIGN KEY (document_id) REFERENCES documents(id)
    )
    """)

    cur.execute("""
    CREATE TABLE IF NOT EXISTS struggle_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id TEXT NOT NULL,
        document_id INTEGER NOT NULL,
        paragraph_id INTEGER NOT NULL,
        trigger_source TEXT NOT NULL,
        duration_sec REAL DEFAULT 0,
        reread_count INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
    """)

    cur.execute("""
    CREATE TABLE IF NOT EXISTS help_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id TEXT NOT NULL,
        paragraph_id INTEGER NOT NULL,
        support_type TEXT NOT NULL,
        simplified_text TEXT NOT NULL,
        terms_json TEXT NOT NULL,
        meaning_verified INTEGER, -- 1=verified, 0=needs review, NULL=fallback/unverified
        is_fallback INTEGER DEFAULT 0,
        verification_notes TEXT,
        quiz_correct INTEGER, -- NULL until answered
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
    """)

    cur.execute("""
    CREATE TABLE IF NOT EXISTS learning_profile (
        student_id TEXT NOT NULL,
        support_type TEXT NOT NULL,
        uses INTEGER DEFAULT 0,
        correct_answers INTEGER DEFAULT 0,
        total_questions INTEGER DEFAULT 0,
        PRIMARY KEY (student_id, support_type)
    )
    """)

    conn.commit()
    conn.close()


def _ensure_student_profile(cur, student_id: str):
    for support in ["simple_words", "short_chunks", "examples", "audio"]:
        cur.execute(
            """INSERT OR IGNORE INTO learning_profile
               (student_id, support_type, uses, correct_answers, total_questions)
               VALUES (?, ?, 0, 0, 0)""",
            (student_id, support),
        )


def save_document(title: str, sections: List[Dict[str, Any]]) -> Dict[str, Any]:
    conn = get_conn()
    cur = conn.cursor()
    cur.execute("INSERT INTO documents (title) VALUES (?)", (title,))
    doc_id = cur.lastrowid
    saved = []
    for idx, sec in enumerate(sections):
        is_heading = 1 if sec.get("is_heading") else 0
        cur.execute(
            "INSERT INTO paragraphs (document_id, idx, original_text, is_heading) VALUES (?, ?, ?, ?)",
            (doc_id, idx, sec["text"], is_heading),
        )
        saved.append({
            "id": cur.lastrowid,
            "idx": idx,
            "original_text": sec["text"],
            "is_heading": bool(is_heading),
        })
    conn.commit()
    conn.close()
    return {"id": doc_id, "title": title, "paragraphs": saved}


def log_struggle(student_id: str, doc_id: int, paragraph_id: int, source: str, duration: float, rereads: int):
    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        """INSERT INTO struggle_events
           (student_id, document_id, paragraph_id, trigger_source, duration_sec, reread_count)
           VALUES (?, ?, ?, ?, ?, ?)""",
        (student_id, doc_id, paragraph_id, source, round(max(0.0, duration), 1), max(0, rereads)),
    )
    conn.commit()
    conn.close()


def save_help_session(
    student_id: str,
    paragraph_id: int,
    support_type: str,
    simplified_text: str,
    terms: List[Dict[str, str]],
    meaning_verified,
    is_fallback: bool,
    verification_notes: str,
) -> int:
    conn = get_conn()
    cur = conn.cursor()
    _ensure_student_profile(cur, student_id)
    verified_val = None if meaning_verified is None else (1 if meaning_verified else 0)
    cur.execute(
        """INSERT INTO help_sessions
           (student_id, paragraph_id, support_type, simplified_text, terms_json,
            meaning_verified, is_fallback, verification_notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            student_id,
            paragraph_id,
            support_type,
            simplified_text,
            json.dumps(terms),
            verified_val,
            1 if is_fallback else 0,
            verification_notes,
        ),
    )
    session_id = cur.lastrowid
    cur.execute(
        "UPDATE learning_profile SET uses = uses + 1 WHERE student_id = ? AND support_type = ?",
        (student_id, support_type),
    )
    conn.commit()
    conn.close()
    return session_id


def record_quiz_result(student_id: str, session_id: int, support_type: str, is_correct: bool) -> bool:
    """Locks each session to one recorded answer. Returns False if already answered."""
    conn = get_conn()
    cur = conn.cursor()
    _ensure_student_profile(cur, student_id)

    row = cur.execute(
        "SELECT quiz_correct FROM help_sessions WHERE id = ? AND student_id = ?",
        (session_id, student_id),
    ).fetchone()
    if not row or row["quiz_correct"] is not None:
        conn.close()
        return False

    cur.execute(
        "UPDATE help_sessions SET quiz_correct = ? WHERE id = ? AND student_id = ?",
        (1 if is_correct else 0, session_id, student_id),
    )
    cur.execute(
        """UPDATE learning_profile
           SET total_questions = total_questions + 1,
               correct_answers = correct_answers + ?
           WHERE student_id = ? AND support_type = ?""",
        (1 if is_correct else 0, student_id, support_type),
    )
    conn.commit()
    conn.close()
    return True


def get_dashboard_data(student_id: str) -> Dict[str, Any]:
    conn = get_conn()
    cur = conn.cursor()
    _ensure_student_profile(cur, student_id)

    profile_rows = cur.execute(
        "SELECT * FROM learning_profile WHERE student_id = ?", (student_id,)
    ).fetchall()

    profile = []
    best_support = None
    best_score = -1.0
    total_answered = 0

    for row in profile_rows:
        total_answered += row["total_questions"]
        acc = (row["correct_answers"] / row["total_questions"]) if row["total_questions"] > 0 else 0.0
        profile.append({
            "support_type": row["support_type"],
            "uses": row["uses"],
            "correct_answers": row["correct_answers"],
            "total_questions": row["total_questions"],
            "effectiveness": round(acc * 100, 1),
            "enough_data": row["total_questions"] >= MIN_ANSWERS_FOR_RECOMMENDATION,
        })
        if row["total_questions"] >= MIN_ANSWERS_FOR_RECOMMENDATION and acc > best_score:
            best_score = acc
            best_support = row["support_type"]

    struggles = cur.execute(
        """SELECT s.id, s.paragraph_id, s.trigger_source, s.duration_sec, s.reread_count, s.created_at,
                  p.idx as paragraph_idx, substr(p.original_text, 1, 90) as preview
           FROM struggle_events s
           JOIN paragraphs p ON p.id = s.paragraph_id
           WHERE s.student_id = ?
           ORDER BY s.created_at DESC
           LIMIT 20""",
        (student_id,),
    ).fetchall()

    totals = cur.execute(
        """SELECT
             (SELECT COUNT(*) FROM documents) as docs,
             (SELECT COUNT(*) FROM struggle_events WHERE student_id = ?) as struggles,
             (SELECT COUNT(*) FROM help_sessions WHERE student_id = ?) as helps,
             (SELECT COUNT(*) FROM help_sessions WHERE student_id = ? AND quiz_correct = 1) as correct""",
        (student_id, student_id, student_id),
    ).fetchone()

    conn.close()
    return {
        "student_id": student_id,
        "recommended_support": best_support or "Not enough data yet (need 3+ answers)",
        "default_support_key": best_support or "simple_words",
        "min_answers_required": MIN_ANSWERS_FOR_RECOMMENDATION,
        "total_answered": total_answered,
        "summary": dict(totals),
        "learning_profile": profile,
        "recent_struggles": [dict(r) for r in struggles],
    }