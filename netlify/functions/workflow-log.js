import {
  getServiceClient, verifyCommercialClient, checkRateLimit, getClientIp,
  jsonResponse, errorResponse,
} from './_shared/supabase.js';
import { workflowLog } from './_shared/workflowLog.js';

const CLIENT_STEPS = new Set([
  'portal:signed_in',
  'portal:dashboard_shown',
  'properties:property_saved',
]);

export default async function handler(req) {
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405);

  try {
    const body = await req.json().catch(() => null);
    const workflow = String(body?.workflow || '');
    const step = String(body?.step || '');
    const outcome = body?.outcome === 'ok' || body?.outcome === 'failed' ? body.outcome : '';
    if (!CLIENT_STEPS.has(`${workflow}:${step}`) || !outcome) {
      return errorResponse('Unknown step.');
    }

    const auth = await verifyCommercialClient(req);
    if (!auth) {
      if (!(workflow === 'portal' && step === 'signed_in' && outcome === 'failed')) {
        return errorResponse('Unauthorized', 401);
      }
      const supabase = getServiceClient();
      const allowed = await checkRateLimit(supabase, getClientIp(req), 'workflow-log', 3600, 10);
      if (!allowed) return errorResponse('Too many attempts. Wait and try again.', 429);
      await workflowLog({
        workflow,
        step,
        outcome,
        email: typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 200) : null,
        error: body.error,
      });
      return jsonResponse({ logged: true });
    }

    const supabase = getServiceClient();
    const allowed = await checkRateLimit(supabase, `client:${auth.user.id}`, 'workflow-log', 3600, 120);
    if (!allowed) return errorResponse('Too many attempts. Wait and try again.', 429);

    await workflowLog({
      workflow,
      step,
      outcome,
      userId: auth.user.id,
      email: auth.user.email,
      clientId: auth.client.id,
      jobId: body.jobId || null,
      propertyId: body.propertyId || null,
      error: outcome === 'failed' ? body.error : null,
    });
    return jsonResponse({ logged: true });
  } catch (err) {
    console.error('workflow-log error:', `${err?.message || err}`.replace(/\s+/g, ' ').slice(0, 180));
    return errorResponse('Could not record that step.', 500);
  }
}

export const config = { path: '/api/workflow-log' };
