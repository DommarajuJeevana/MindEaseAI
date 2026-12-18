export async function uploadPdf(file) {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch('/api/documents/upload', { method: 'POST', body: form });
  if (!res.ok) throw new Error((await res.json()).detail || 'Upload failed');
  return res.json();
}

export async function pasteDocument(title, text) {
  const res = await fetch('/api/documents/paste', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, text }),
  });
  if (!res.ok) throw new Error((await res.json()).detail || 'Could not save text');
  return res.json();
}

export async function requestStruggleHelp(payload) {
  const res = await fetch('/api/struggle/help', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error((await res.json()).detail || 'Help request failed');
  return res.json();
}

export async function submitQuizAnswer(session_id, support_type, is_correct) {
  const res = await fetch('/api/quiz/answer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session_id, support_type, is_correct }),
  });
  if (!res.ok) throw new Error('Could not save quiz answer');
  return res.json();
}

export async function fetchDashboard() {
  const res = await fetch('/api/dashboard');
  if (!res.ok) throw new Error('Could not load dashboard');
  return res.json();
}