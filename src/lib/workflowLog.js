import { supabase } from './supabase';

const CLIENT_STEPS = new Set([
  'portal:signed_in',
  'portal:dashboard_shown',
  'properties:property_saved',
]);

export function reportWorkflow(fields) {
  const key = `${fields.workflow}:${fields.step}`;
  if (!CLIENT_STEPS.has(key)) return;
  const outcome = fields.outcome === 'failed' ? 'failed' : 'ok';
  supabase.auth.getSession().then(({ data }) => {
    const token = data?.session?.access_token;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    fetch('/api/workflow-log', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        workflow: fields.workflow,
        step: fields.step,
        outcome,
        error: fields.error ? String(fields.error.message || fields.error).slice(0, 500) : null,
        email: fields.email || null,
        jobId: fields.jobId || null,
        propertyId: fields.propertyId || null,
      }),
    }).catch(() => {});
  }).catch(() => {});
}

export function isCredentialFailure(message) {
  return /invalid login credentials|invalid email or password/i.test(String(message || ''));
}
