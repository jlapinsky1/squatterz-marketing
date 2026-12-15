import {
  getServiceClient,
  checkRateLimit,
  getClientIp,
  jsonResponse,
  errorResponse,
} from './_shared/supabase.js';
import { workflowLog } from './_shared/workflowLog.js';

export default async function handler(req) {
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405);

  try {
    const { email } = await req.json();
    if (!email || typeof email !== 'string') {
      return errorResponse('Email is required.');
    }

    const normalized = email.trim().toLowerCase();
    if (!normalized.includes('@')) {
      return errorResponse('Invalid email address.');
    }

    const supabase = getServiceClient();
    const ip = getClientIp(req);

    const allowed = await checkRateLimit(supabase, ip, 'check-commercial-email', 3600, 30);
    if (!allowed) return errorResponse('Too many requests. Please try again later.', 429);

    const { data: exists, error } = await supabase.rpc('commercial_email_registered', {
      p_email: normalized,
    });

    if (error) {
      console.error('check-commercial-email rpc error');
      await workflowLog({
        workflow: 'request', step: 'email_checked', outcome: 'failed',
        email: normalized, error,
      });
      return errorResponse('Unable to verify email.', 500);
    }

    await workflowLog({
      workflow: 'request', step: 'email_checked', outcome: 'ok',
      email: normalized,
    });
    return jsonResponse({ exists: !!exists });
  } catch (err) {
    console.error('check-commercial-email error');
    await workflowLog({
      workflow: 'request', step: 'email_checked', outcome: 'failed',
      error: err || 'Server error',
    });
    return errorResponse('Server error', 500);
  }
}

export const config = { path: '/api/check-commercial-email' };
