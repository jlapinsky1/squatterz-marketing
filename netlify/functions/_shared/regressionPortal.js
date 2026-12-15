const FLOW_EMAIL = /^jonathanlapinsky1\+flow\d+@gmail\.com$/i;
const PORTAL_E2E_EMAIL = 'jonathanlapinsky1+portal-e2e@gmail.com';

export function isRegressionPortal({ email, companyName }) {
  const normalized = String(email || '').trim().toLowerCase();
  const company = String(companyName || '').trim();
  if (FLOW_EMAIL.test(normalized) && company.startsWith('Flow Regression ')) return true;
  if (normalized === PORTAL_E2E_EMAIL && company === 'Portal Test Properties') return true;
  return false;
}
