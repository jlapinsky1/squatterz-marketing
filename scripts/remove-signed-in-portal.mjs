export async function readPortalToken(page) {
  return page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (!key.includes('auth-token')) continue;
      try {
        const parsed = JSON.parse(localStorage.getItem(key) || 'null');
        if (parsed?.access_token) return parsed.access_token;
        if (parsed?.currentSession?.access_token) return parsed.currentSession.access_token;
      } catch {
        /* ignore malformed storage */
      }
    }
    return null;
  });
}

export async function deleteSignedInPortal(page) {
  const token = await readPortalToken(page);
  if (!token) return { status: 0, body: { error: 'No portal session' } };
  return page.evaluate(async (accessToken) => {
    const res = await fetch('/api/delete-regression-portal', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
  }, token);
}

export async function signInAndDeletePortal(page, { site, email, password }) {
  await page.goto(`${site}/portal/login`, { waitUntil: 'networkidle' });
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log In' }).click();
  await page.waitForURL('**/portal', { timeout: 20000 });
  return deleteSignedInPortal(page);
}
