import {
  getServiceClient, verifyAdmin, checkRateLimit,
  jsonResponse, errorResponse,
} from './_shared/supabase.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function listUsers(supabase) {
  const users = [];
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const batch = data?.users || [];
    users.push(...batch);
    if (batch.length < 200) break;
  }
  return users;
}

export default async function handler(req) {
  if (req.method !== 'GET' && req.method !== 'POST') return errorResponse('Method not allowed', 405);

  try {
    const admin = await verifyAdmin(req);
    if (!admin) return errorResponse('Unauthorized', 401);

    const supabase = getServiceClient();
    const endpoint = req.method === 'GET' ? 'admin-clients' : 'admin-open-portal';
    const max = req.method === 'GET' ? 60 : 30;
    const allowed = await checkRateLimit(supabase, `admin:${admin.id}`, endpoint, 3600, max);
    if (!allowed) return errorResponse('Too many attempts. Wait and try again.', 429);

    if (req.method === 'GET') {
      const [{ data: clients, error: clientErr }, { data: properties, error: propErr }, users] = await Promise.all([
        supabase
          .from('commercial_clients')
          .select('id, company_name, contact_name, phone, user_id, created_at')
          .order('company_name'),
        supabase.from('properties').select('client_id'),
        listUsers(supabase),
      ]);
      if (clientErr) throw clientErr;
      if (propErr) throw propErr;

      const emailByUser = new Map(users.map((user) => [user.id, user.email || null]));
      const propertyCount = new Map();
      for (const property of properties || []) {
        propertyCount.set(property.client_id, (propertyCount.get(property.client_id) || 0) + 1);
      }

      const rows = (clients || [])
        .map((client) => ({
          id: client.id,
          companyName: client.company_name || '',
          contactName: client.contact_name || '',
          phone: client.phone || '',
          email: emailByUser.get(client.user_id) || null,
          propertyCount: propertyCount.get(client.id) || 0,
          createdAt: client.created_at,
        }))
        .sort((a, b) => (a.companyName || a.contactName || a.email || '').localeCompare(
          b.companyName || b.contactName || b.email || '',
          undefined,
          { sensitivity: 'base' },
        ));

      return jsonResponse({ clients: rows });
    }

    const body = await req.json().catch(() => null);
    const clientId = String(body?.clientId || '').trim();
    if (!UUID.test(clientId)) return errorResponse('Choose a client.');

    const { data: client, error: clientErr } = await supabase
      .from('commercial_clients')
      .select('id, user_id, company_name, contact_name')
      .eq('id', clientId)
      .maybeSingle();
    if (clientErr) throw clientErr;
    if (!client?.user_id) return errorResponse('That portal has no login.', 404);

    const { data: userResult, error: userErr } = await supabase.auth.admin.getUserById(client.user_id);
    if (userErr) throw userErr;
    const email = String(userResult?.user?.email || '').trim().toLowerCase();
    if (!email) return errorResponse('That portal has no login.', 404);

    const link = await supabase.auth.admin.generateLink({
      type: 'magiclink',
      email,
    });
    const hashedToken = link?.data?.properties?.hashed_token;
    const verificationType = link?.data?.properties?.verification_type;
    const otpType = verificationType === 'magiclink' || !verificationType ? 'email' : verificationType;
    if (link?.error || !hashedToken) return errorResponse('Could not open that portal.', 500);

    const { data: verified, error: verifyErr } = await supabase.auth.verifyOtp({
      token_hash: hashedToken,
      type: otpType,
    });
    const accessToken = verified?.session?.access_token;
    const refreshToken = verified?.session?.refresh_token;
    if (verifyErr || !accessToken || !refreshToken) return errorResponse('Could not open that portal.', 500);

    return jsonResponse({
      accessToken,
      refreshToken,
      email,
      companyName: client.company_name || client.contact_name || email,
    });
  } catch (err) {
    console.error('admin-clients error:', `${err?.message || err}`.replace(/\s+/g, ' ').slice(0, 180));
    return errorResponse('Could not load client portals.', 500);
  }
}

export const config = { path: '/api/admin-clients' };
