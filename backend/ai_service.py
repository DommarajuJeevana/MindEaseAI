import os
import json
import re
import random
from concurrent.futures import ThreadPoolExecutor
from typing import Dict, Any, List
from dotenv import load_dotenv

load_dotenv()

API_KEY = os.getenv("OPENAI_API_KEY", "").strip()
MODEL = os.getenv("OPENAI_MODEL", "gpt-4o-mini")

client = None
if API_KEY and API_KEY != "your_openai_api_key_here":
    from openai import OpenAI
    client = OpenAI(api_key=API_KEY)


def _safe_json_loads(text: str) -> Dict[str, Any]:
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", text, re.S)
        if match:
            return json.loads(match.group(0))
        raise


def _shuffle_question(q: Dict[str, Any]) -> Dict[str, Any]:
    options = list(q.get("options", []))
    correct_idx = q.get("correct_index", 0)
    if not options or correct_idx >= len(options):
        return q
    correct_text = options[correct_idx]
    random.shuffle(options)
    return {
        "question": q["question"],
        "options": options,
        "correct_index": options.index(correct_text),
    }


def _fallback_pipeline(original_text: str, support_type: str) -> Dict[str, Any]:
    """Honest offline fallback: never claims AI meaning verification."""
    known_terms = {
        "ATP": "the cell's main energy molecule",
        "photosynthesis": "how plants turn sunlight, water, and CO2 into food",
        "chlorophyll": "the green pigment that absorbs sunlight",
        "mitochondria": "the part of a cell that makes energy",
        "cellular respiration": "how cells break down glucose to make ATP",
        "glucose": "a simple sugar used for energy",
    }
    terms_found = [
        {"term": term, "meaning": meaning}
        for term, meaning in known_terms.items()
        if re.search(rf"\b{re.escape(term)}\b", original_text, re.I)
    ]

    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", original_text) if s.strip()]
    if support_type == "short_chunks":
        simplified = "\n• " + "\n• ".join(sentences)
    elif support_type == "examples":
        simplified = f"{original_text}\n\nNote: Add an OPENAI_API_KEY in backend/.env for tailored AI examples."
    else:
        simplified = " ".join(sentences)
        for item in terms_found:
            simplified = re.sub(
                rf"\b({re.escape(item['term'])})\b",
                rf"\1 ({item['meaning']})",
                simplified,
                count=1,
                flags=re.I,
            )

    questions: List[Dict[str, Any]] = []
    if terms_found:
        t = terms_found[0]
        questions.append(_shuffle_question({
            "question": f"According to this paragraph, what is '{t['term']}'?",
            "options": [
                t["meaning"].capitalize(),
                "The outer wall of the nucleus",
                "A waste gas released only at night",
            ],
            "correct_index": 0,
        }))

    return {
        "simplified_text": simplified,
        "terms_kept": terms_found,
        "meaning_verified": None,  # Honest: no AI verifier ran
        "is_fallback": True,
        "verification_notes": "Offline gloss mode: AI simplification and meaning verification are off.",
        "questions": questions,
    }


def _generate_quiz(original_text: str) -> List[Dict[str, Any]]:
    quiz_prompt = f"""Create 1 to 2 short multiple-choice comprehension questions based strictly on this paragraph.
Vary which option is correct and make distractors plausible.

Paragraph:
\"\"\"{original_text}\"\"\"

Return strict JSON:
{{
  "questions": [
    {{
      "question": "string",
      "options": ["option A", "option B", "option C"],
      "correct_index": 1
    }}
  ]
}}"""
    resp = client.chat.completions.create(
        model=MODEL,
        response_format={"type": "json_object"},
        messages=[{"role": "user", "content": quiz_prompt}],
        temperature=0.4,
    )
    data = _safe_json_loads(resp.choices[0].message.content)
    return [_shuffle_question(q) for q in data.get("questions", [])[:2]]


def _simplify_and_check(original_text: str, support_type: str) -> Dict[str, Any]:
    style_instruction = {
        "simple_words": "Rewrite using short sentences and simple everyday words. Keep every technical term and put a short plain meaning in parentheses beside each.",
        "short_chunks": "Break the idea into 3-4 short, scannable bullet points. Keep every technical term with a brief meaning in parentheses.",
        "examples": "Rewrite simply while keeping every technical term (with short meanings), and add one relatable everyday analogy.",
        "audio": "Rewrite in smooth, natural, easy-to-listen-to spoken sentences. Keep technical terms with brief explanations.",
    }.get(support_type, "Rewrite simply while keeping all technical terms.")

    simp_prompt = f"""You are MindEase AI, an accessible learning assistant.
{style_instruction}

Original paragraph:
\"\"\"{original_text}\"\"\"

Return strict JSON:
{{
  "simplified_text": "string",
  "terms_kept": [{{"term": "string", "meaning": "short plain meaning"}}]
}}"""
    simp_resp = client.chat.completions.create(
        model=MODEL,
        response_format={"type": "json_object"},
        messages=[{"role": "user", "content": simp_prompt}],
        temperature=0.3,
    )
    simp_data = _safe_json_loads(simp_resp.choices[0].message.content)

    check_prompt = f"""Compare the ORIGINAL paragraph and the SIMPLIFIED version.
Check if any key fact, relationship, or technical term was lost or changed.

ORIGINAL:
\"\"\"{original_text}\"\"\"

SIMPLIFIED:
\"\"\"{simp_data.get('simplified_text', '')}\"\"\"

Return strict JSON:
{{
  "meaning_verified": true,
  "missing_items": ["list any missing term or fact"],
  "verification_notes": "1 short sentence summarizing accuracy",
  "corrected_text": "if meaning_verified is false, provide a fixed version restoring missing facts; else empty string"
}}"""
    check_resp = client.chat.completions.create(
        model=MODEL,
        response_format={"type": "json_object"},
        messages=[{"role": "user", "content": check_prompt}],
        temperature=0.1,
    )
    check_data = _safe_json_loads(check_resp.choices[0].message.content)

    final_text = simp_data.get("simplified_text", original_text)
    verified = bool(check_data.get("meaning_verified", False))
    notes = check_data.get("verification_notes", "")

    if not verified and check_data.get("corrected_text"):
        # Do NOT blindly claim verified after editing—mark as needing review
        final_text = check_data["corrected_text"]
        verified = False
        notes = f"Auto-adjusted to restore missing items; please review. ({notes})"

    return {
        "simplified_text": final_text,
        "terms_kept": simp_data.get("terms_kept", []),
        "meaning_verified": verified,
        "is_fallback": False,
        "verification_notes": notes,
    }


def simplify_and_verify(original_text: str, support_type: str = "simple_words") -> Dict[str, Any]:
    if not client:
        return _fallback_pipeline(original_text, support_type)

    # Run quiz generation in parallel with simplify+check to reduce wait time
    with ThreadPoolExecutor(max_workers=2) as pool:
        simp_future = pool.submit(_simplify_and_check, original_text, support_type)
        quiz_future = pool.submit(_generate_quiz, original_text)
        result = simp_future.result()
        result["questions"] = quiz_future.result()
    return result