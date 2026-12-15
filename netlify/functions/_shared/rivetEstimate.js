import { workflowLog } from './workflowLog.js';

/**
 * The Squatterz form is the Rivet embed for one business slug.
 * Submission opens a Rivet upload session and booking, then scores it,
 * the same calls the hosted form makes. The portal account stays here.
 * A Rivet failure does not undo the Squatterz job.
 */
export async function requestRivetEstimate(fields) {
  const common = {
    workflow: 'request',
    step: 'rivet_requested',
    userId: fields.userId || null,
    email: fields.email || null,
    clientId: fields.clientId || null,
    jobId: fields.jobId || null,
    propertyId: fields.propertyId || null,
  };
  const slug = String(process.env.RIVET_BUSINESS_SLUG || '').trim();
  if (!slug) {
    await workflowLog({ ...common, outcome: 'failed', error: 'RIVET_BUSINESS_SLUG is not set' });
    return;
  }
  const zip = String(fields.zip || '').match(/\d{5}/)?.[0] || '';
  if (!zip || !fields.name || !fields.phone || !fields.street || !fields.city) {
    await workflowLog({
      ...common,
      outcome: 'failed',
      error: 'The Rivet request needs a name, phone, street, city, and ZIP.',
    });
    return;
  }

  const base = String(process.env.RIVET_URL || 'https://myrivet.io').replace(/\/$/, '');
  try {
    const sessionRes = await fetch(`${base}/api/create-upload-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ businessSlug: slug }),
    });
    const session = await sessionRes.json().catch(() => ({}));
    if (!sessionRes.ok || !session.sessionId) {
      await workflowLog({
        ...common,
        outcome: 'failed',
        error: session.error || `Rivet session ${sessionRes.status}`,
      });
      return;
    }

    const bookingRes = await fetch(`${base}/api/create-booking`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: session.sessionId,
        idempotencyKey: fields.idempotencyKey,
        businessSlug: slug,
        customerName: fields.name,
        customerPhone: fields.phone,
        customerEmail: fields.email || null,
        address: fields.street,
        city: fields.city,
        state: fields.state || null,
        zip,
        fullAddress: fields.fullAddress || `${fields.street}, ${fields.city} ${zip}`,
        description: fields.description || null,
        preferredDate: fields.preferredDate || null,
        skipCustomerEmail: true,
      }),
    });
    const booking = await bookingRes.json().catch(() => ({}));
    if (!bookingRes.ok || !booking.bookingId) {
      await workflowLog({
        ...common,
        outcome: 'failed',
        error: booking.error || `Rivet booking ${bookingRes.status}`,
      });
      return;
    }

    if (booking.businessId) {
      await fetch(`${base}/api/process-handyman-booking`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId: booking.bookingId, businessId: booking.businessId }),
      }).catch(() => {});
    }
    await workflowLog({ ...common, outcome: 'ok' });
  } catch (err) {
    await workflowLog({ ...common, outcome: 'failed', error: err });
  }
}

export function addressParts(address) {
  const parts = String(address || '').split(',').map((part) => part.trim()).filter(Boolean);
  const tail = parts[2] || '';
  return {
    street: parts[0] || '',
    city: parts[1] || '',
    state: (tail.match(/[A-Za-z]{2}/) || [])[0] || '',
    zip: (String(address || '').match(/\b(\d{5})\b/) || [])[1] || '',
    fullAddress: String(address || ''),
  };
}
