import {
  getServiceClient, verifyCommercialClient, checkRateLimit,
  jsonResponse, errorResponse,
} from './_shared/supabase.js';
import { isRegressionPortal } from './_shared/regressionPortal.js';

async function removePortalFiles(supabase, clientId) {
  const { data: properties, error: propErr } = await supabase
    .from('properties')
    .select('id')
    .eq('client_id', clientId);
  if (propErr) throw propErr;
  const propertyIds = (properties || []).map((row) => row.id);
  if (!propertyIds.length) return;

  const { data: jobs, error: jobErr } = await supabase
    .from('jobs')
    .select('id')
    .in('property_id', propertyIds);
  if (jobErr) throw jobErr;
  const jobIds = (jobs || []).map((row) => row.id);

  if (jobIds.length) {
    const { error } = await supabase.from('invoices').delete().in('job_id', jobIds);
    if (error) throw error;
    const { data: photos, error: photoErr } = await supabase
      .from('job_photos')
      .select('storage_path')
      .in('job_id', jobIds);
    if (photoErr) throw photoErr;
    const paths = (photos || []).map((row) => row.storage_path).filter(Boolean);
    if (paths.length) {
      const { error: storageErr } = await supabase.storage.from('job-photos').remove(paths);
      if (storageErr) throw storageErr;
    }
  }

  const { error: invoiceErr } = await supabase.from('invoices').delete().in('property_id', propertyIds);
  if (invoiceErr) throw invoiceErr;
}

export default async function handler(req) {
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405);

  try {
    const auth = await verifyCommercialClient(req);
    if (!auth) return errorResponse('Unauthorized', 401);

    const supabase = getServiceClient();
    const allowed = await checkRateLimit(
      supabase,
      `client:${auth.user.id}`,
      'delete-regression-portal',
      3600,
      10,
    );
    if (!allowed) return errorResponse('Too many attempts. Wait and try again.', 429);

    const email = String(auth.user.email || '').trim().toLowerCase();
    const companyName = auth.client.company_name || '';
    if (!isRegressionPortal({ email, companyName })) {
      return errorResponse('That portal is not a regression account.', 403);
    }

    const { data: admin, error: adminErr } = await supabase
      .from('admin_users')
      .select('user_id')
      .eq('user_id', auth.user.id)
      .maybeSingle();
    if (adminErr) throw adminErr;
    if (admin) return errorResponse('Refusing to delete an admin user.', 403);

    await removePortalFiles(supabase, auth.client.id);
    const { error: deleteErr } = await supabase.auth.admin.deleteUser(auth.user.id);
    if (deleteErr) return errorResponse('Could not remove that portal.', 500);

    return jsonResponse({ removed: true, companyName });
  } catch (err) {
    console.error('delete-regression-portal error:', `${err?.message || err}`.replace(/\s+/g, ' ').slice(0, 180));
    return errorResponse('Could not remove that portal.', 500);
  }
}

export const config = { path: '/api/delete-regression-portal' };
