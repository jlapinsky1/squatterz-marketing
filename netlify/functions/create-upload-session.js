import {
  getServiceClient, verifyTurnstile, checkRateLimit,
  getClientIp, jsonResponse, errorResponse,
} from './_shared/supabase.js';

export default async function handler(req) {
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405);

  try {
    const body = await req.json().catch(() => ({}));
    const ip = getClientIp(req);
    const supabase = getServiceClient();

    const allowed = await checkRateLimit(supabase, ip, 'create-upload-session', 600, 20);
    if (!allowed) return errorResponse('Too many requests. Please wait a few minutes.', 429);

    if (body.turnstileToken) {
      const result = await verifyTurnstile(body.turnstileToken, ip);
      if (!result.success) return errorResponse(result.error, 403);
    }

    const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const { data, error } = await supabase
      .from('upload_sessions')
      .insert({
        ip_address: ip,
        turnstile_verified: !!body.turnstileToken,
        expires_at: expiresAt,
      })
      .select('id, max_photos, max_file_bytes, expires_at')
      .single();

    if (error) {
      console.error('Session creation error:', error);
      return errorResponse('Session insert failed', 500);
    }

    return jsonResponse({
      sessionId: data.id,
      maxPhotos: data.max_photos,
      maxFileBytes: data.max_file_bytes,
      expiresAt: data.expires_at,
    });
  } catch (e) {
    console.error('create-upload-session error:', e);
    return errorResponse('Server error', 500);
  }
}

export const config = { path: '/api/create-upload-session' };
