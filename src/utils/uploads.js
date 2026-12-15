async function postJson(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    throw new Error(payload.error || 'Upload failed');
  }
  return res.json();
}

export function createUploadSession() {
  return postJson('/api/create-upload-session', {});
}

export function getUploadUrl(sessionId, fileName, contentType) {
  return postJson('/api/get-upload-url', { sessionId, fileName, contentType });
}
