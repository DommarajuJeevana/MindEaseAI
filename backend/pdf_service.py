import re
from typing import List, Dict, Any
import fitz  # PyMuPDF

FOOTER_PATTERN = re.compile(r"page\s+\d+\s+of\s+\d+$", re.I)


def _is_heading(line: str) -> bool:
    stripped = line.strip()
    if len(stripped) < 6 or len(stripped) > 85:
        return False
    # Numbered section heading like "1. Photosynthesis and Light Capture"
    if re.match(r"^\d+\.\s+[A-Z]", stripped) and not stripped.endswith("."):
        return True
    # Multi-word ALL-CAPS title (prevents lone tokens like "ATP" from being headings)
    words = stripped.split()
    if len(words) >= 2 and stripped.isupper() and not stripped.endswith("."):
        return True
    return False


def _dehyphenate(text: str) -> str:
    # Only rejoin words split across a line break (e.g., "photo-\nsynthesis"), keep "well-known"
    return re.sub(r"([a-zA-Z])-\s*\n\s*([a-z])", r"\1\2", text)


def _split_long_block(text: str, max_chars: int = 600) -> List[str]:
    if len(text) <= max_chars:
        return [text]
    sentences = re.split(r"(?<=[.!?])\s+", text)
    chunks, current = [], ""
    for sentence in sentences:
        if current and len(current) + len(sentence) + 1 > max_chars:
            chunks.append(current.strip())
            current = sentence
        else:
            current = f"{current} {sentence}".strip()
    if current:
        chunks.append(current.strip())
    return chunks


def _merge_lines(lines: List[str]) -> List[Dict[str, Any]]:
    sections: List[Dict[str, Any]] = []
    buffer = ""

    def flush_buffer():
        nonlocal buffer
        if buffer:
            for chunk in _split_long_block(buffer):
                sections.append({"text": chunk, "is_heading": False})
            buffer = ""

    for raw in lines:
        line = re.sub(r"\s+", " ", raw).strip()
        if not line:
            flush_buffer()
            continue
        if FOOTER_PATTERN.search(line):
            continue
        if _is_heading(line):
            flush_buffer()
            sections.append({"text": line, "is_heading": True})
            continue

        if not buffer:
            buffer = line
        elif re.search(r"[.!?]$", buffer) and len(buffer) > 220 and line[0].isupper():
            flush_buffer()
            buffer = line
        else:
            buffer = f"{buffer} {line}"

    flush_buffer()
    return sections


def split_into_paragraphs(raw_text: str) -> List[Dict[str, Any]]:
    cleaned = _dehyphenate(re.sub(r"\r\n?", "\n", raw_text).strip())
    return _merge_lines(cleaned.split("\n"))


def extract_paragraphs_from_pdf(file_bytes: bytes) -> List[Dict[str, Any]]:
    doc = fitz.open(stream=file_bytes, filetype="pdf")
    all_lines: List[str] = []
    for page in doc:
        page_text = _dehyphenate(page.get_text("text"))
        all_lines.extend(page_text.split("\n"))
        all_lines.append("")
    doc.close()
    return _merge_lines(all_lines)