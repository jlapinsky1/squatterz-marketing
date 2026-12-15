import {
  getServiceClient, verifyCommercialClient,
  jsonResponse, errorResponse,
} from './_shared/supabase.js';
import { linkUploadSessionPhotos } from './_shared/commercialRequest.js';
import { workflowLog, logEmailSteps } from './_shared/workflowLog.js';
import { addressParts, requestRivetEstimate } from './_shared/rivetEstimate.js';
import { businessNameForUser, contractorFrom, escapeHtml, mailDisplayName } from './_shared/contractorMail.js';

export default async function handler(req) {
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405);

  let followupLogged = false;
  try {
    const clientAuth = await verifyCommercialClient(req);
    if (!clientAuth) return errorResponse('Unauthorized', 401);
    const { user, client } = clientAuth;

    const {
      propertyId, unit, description, preferredDate,
      accessNotes, photoPaths, draft, uploadSessionId, idempotencyKey,
    } = await req.json();

    if (!propertyId) return errorResponse('propertyId is required');
    const isDraft = draft === true;

    const supabase = getServiceClient();

    if (idempotencyKey) {
      const { data: existingJob } = await supabase
        .from('jobs')
        .select('id, property_id')
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();

      if (existingJob) {
        const { data: ownedProperty } = await supabase
          .from('properties')
          .select('id, address')
          .eq('id', existingJob.property_id)
          .eq('client_id', client.id)
          .maybeSingle();

        if (ownedProperty) {
          await workflowLog({
            workflow: 'request', step: 'followup_stored', outcome: 'ok',
            userId: user.id, clientId: client.id, jobId: existingJob.id,
            propertyId: existingJob.property_id,
          });
          followupLogged = true;
          const where = addressParts(ownedProperty.address);
          await requestRivetEstimate({
            userId: user.id,
            email: user.email,
            clientId: client.id,
            jobId: existingJob.id,
            propertyId: existingJob.property_id,
            idempotencyKey,
            name: client.contact_name,
            phone: client.phone,
            ...where,
            description,
            accessNotes,
          });
          return jsonResponse({ jobId: existingJob.id, alreadySubmitted: true }, 200);
        }
      }
    }

    // Verify property belongs to this client
    const { data: property } = await supabase
      .from('properties')
      .select('id, name, address, primary_contact_email')
      .eq('id', propertyId)
      .eq('client_id', client.id)
      .single();

    if (!property) return errorResponse('Property not found', 404);

    // Create the job
    const { data: job, error: jobErr } = await supabase
      .from('jobs')
      .insert({
        property_id: propertyId,
        unit: unit || null,
        description: description || null,
        preferred_date: preferredDate ? new Date(preferredDate).toISOString() : null,
        access_notes: accessNotes || null,
        status: isDraft ? 'draft' : 'pending_review',
        idempotency_key: idempotencyKey || null,
      })
      .select('id')
      .single();

    if (jobErr) {
      console.error('create-commercial-job insert error:', jobErr);
      await workflowLog({
        workflow: 'request', step: 'followup_stored', outcome: 'failed',
        userId: user.id, clientId: client.id, propertyId, error: jobErr,
      });
      followupLogged = true;
      return errorResponse('Failed to create job', 500);
    }
    await workflowLog({
      workflow: 'request', step: 'followup_stored', outcome: 'ok',
      userId: user.id, clientId: client.id, jobId: job.id, propertyId,
    });
    followupLogged = true;

    // Link submission photos (direct paths or upload session)
    const paths = Array.isArray(photoPaths) ? photoPaths : [];
    if (paths.length > 0) {
      const photoRecords = paths.map((path) => ({
        job_id: job.id,
        kind: 'submission',
        storage_path: path,
        caption: null,
      }));
      const { error: photoErr } = await supabase
        .from('job_photos')
        .insert(photoRecords);
      if (photoErr) console.error('Photo link error:', photoErr);
    }

    let sessionPhotoCount = 0;
    if (uploadSessionId) {
      sessionPhotoCount = await linkUploadSessionPhotos(
        supabase,
        uploadSessionId,
        job.id,
        user.id,
      );
    }

    const totalPhotos = paths.length + sessionPhotoCount;

    // Draft jobs do not trigger any notifications.
    // complete-onboarding.js transitions them to pending_review and sends emails.
    if (isDraft) {
      return jsonResponse({ jobId: job.id }, 201);
    }

    const where = addressParts(property.address);
    await requestRivetEstimate({
      userId: user.id,
      email: user.email,
      clientId: client.id,
      jobId: job.id,
      propertyId,
      idempotencyKey: idempotencyKey || job.id,
      name: client.contact_name,
      phone: client.phone,
      ...where,
      description,
      accessNotes,
      preferredDate,
    });

    // --- Emails (both awaited so they complete before function exits) ---
    const resendKey = process.env.RESEND_API_KEY;
    const siteUrl = process.env.URL || 'https://gosquatterz.com';
    const businessName = mailDisplayName(await businessNameForUser(supabase, user.id)) || 'Your contractor';
    const safeName = escapeHtml(businessName);
    const from = contractorFrom(businessName);

    // Get client email from auth
    const { data: { user: authUser } } = await supabase.auth.admin.getUserById(user.id);
    const clientEmail = authUser?.email;

    const shortId = `#${job.id.slice(0, 8).toUpperCase()}`;

    if (resendKey) {
      const emailPromises = [];

      // Admin notification
      const adminEmail = process.env.ADMIN_EMAIL;
      if (adminEmail) {
        emailPromises.push(
          fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              from,
              to: [adminEmail],
              subject: `New commercial job request ${shortId} - ${property.name}`,
              html: `
                <div style="font-family:sans-serif;max-width:520px;padding:24px;">
                  <h2>New Commercial Job Request</h2>
                  <p><strong>Job:</strong> ${shortId}</p>
                  <p><strong>Client:</strong> ${client.company_name || client.contact_name || 'Unknown'}</p>
                  <p><strong>Property:</strong> ${property.name} - ${property.address}</p>
                  ${unit ? `<p><strong>Unit:</strong> ${unit}</p>` : ''}
                  ${description ? `<p><strong>Description:</strong> ${description}</p>` : ''}
                  ${preferredDate ? `<p><strong>Preferred Date:</strong> ${new Date(preferredDate).toLocaleDateString()}</p>` : ''}
                  ${totalPhotos > 0 ? `<p><strong>Photos:</strong> ${totalPhotos} submitted</p>` : ''}
                  <p><a href="${siteUrl}/admin">Review in Admin →</a></p>
                </div>
              `,
            }),
          }).then((res) => (res.ok ? { ok: true } : { ok: false, error: `email ${res.status}` }))
            .catch((e) => ({ ok: false, error: e.message || 'Admin email failed' }))
        );
      }

      // Client confirmation
      if (clientEmail) {
        emailPromises.push(
          fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              from,
              to: [clientEmail],
              subject: `Request received - ${shortId}`,
              html: `
                <div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;background:#0a0f0d;color:#fff;border-radius:12px;">
                  <div style="text-align:center;margin-bottom:24px;">
                    <span style="font-size:20px;font-weight:900;">${safeName}</span>
                    <div style="color:#22c55e;font-size:10px;letter-spacing:0.2em;font-weight:600;text-transform:uppercase;margin-top:4px;">Commercial Services</div>
                  </div>
                  <h1 style="font-size:20px;font-weight:900;margin:0 0 12px;text-align:center;">Request received!</h1>
                  <p style="color:rgba(255,255,255,0.55);font-size:14px;line-height:1.6;margin:0 0 24px;text-align:center;">
                    Hi ${client.contact_name ? client.contact_name.split(' ')[0] : 'there'},<br><br>
                    We've got your work order for <strong style="color:#fff;">${property.name}</strong>${unit ? ` (Unit ${unit})` : ''}.
                    We'll review it and send you an estimate within one business day.
                  </p>
                  <div style="background:#111;border:1px solid #222;border-radius:10px;padding:16px 20px;margin-bottom:24px;">
                    <div style="display:flex;justify-content:space-between;margin-bottom:8px;">
                      <span style="color:rgba(255,255,255,0.4);font-size:13px;">Reference</span>
                      <span style="color:#22c55e;font-family:monospace;font-weight:700;font-size:13px;">${shortId}</span>
                    </div>
                    <div style="display:flex;justify-content:space-between;">
                      <span style="color:rgba(255,255,255,0.4);font-size:13px;">Status</span>
                      <span style="color:#fff;font-size:13px;font-weight:600;">Under review</span>
                    </div>
                  </div>
                  <p style="color:rgba(255,255,255,0.3);font-size:12px;text-align:center;">
                    You can track this request in your <a href="${siteUrl}/portal" style="color:#22c55e;">client portal</a>.
                  </p>
                </div>
              `,
            }),
          }).then((res) => (res.ok ? { ok: true } : { ok: false, error: `email ${res.status}` }))
            .catch((e) => ({ ok: false, error: e.message || 'Client confirmation email failed' }))
        );
      }

      const results = await Promise.all(emailPromises);
      let cursor = 0;
      const adminResult = adminEmail ? results[cursor++] : { ok: false, error: 'ADMIN_EMAIL is not set' };
      const clientResult = clientEmail ? results[cursor++] : { ok: false, error: 'Client email is missing' };
      await logEmailSteps({
        userId: user.id,
        email: clientEmail,
        clientId: client.id,
        jobId: job.id,
        result: {
          clientSent: clientResult?.ok === true,
          adminSent: adminResult?.ok === true,
          clientError: clientResult?.error,
          adminError: adminResult?.error,
        },
      });
    } else {
      await logEmailSteps({
        userId: user.id,
        email: clientEmail,
        clientId: client.id,
        jobId: job.id,
        result: { clientSent: false, adminSent: false, error: 'RESEND_API_KEY is not set' },
      });
    }

    return jsonResponse({ jobId: job.id }, 201);
  } catch (e) {
    console.error('create-commercial-job error:', e);
    if (!followupLogged) {
      await workflowLog({
        workflow: 'request', step: 'followup_stored', outcome: 'failed',
        error: e,
      });
    }
    return errorResponse('Server error', 500);
  }
}

export const config = { path: '/api/create-commercial-job' };
