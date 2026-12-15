import { workflowLog } from './workflowLog.js';

/**
 * The Squatterz form is the Rivet embed for one business slug.
 * Submission opens a Rivet upload session and booking, then runs the
 * junk-removal estimate. It does not run the handyman estimator.
 * The portal account stays here. A Rivet failure does not undo the Squatterz job.
 */

const ITEM_WORDS = [
  'sleeper sofa', 'sofa bed', 'hide-a-bed', 'couch', 'sofa',
  'refrigerator', 'fridge', 'washer', 'dryer', 'dishwasher', 'oven', 'stove',
  'mattress', 'piano', 'hot tub', 'safe', 'pool table', 'treadmill',
];

const QUANTITY_RULES = [
  [/apartment|unit cleanout|eviction|turnover|whole house|full cleanout/, 'Whole house / cleanout'],
  [/multiple room|bulk trash|illegal dump/, 'Multiple rooms'],
  [/dumpster|room worth/, 'A room worth of stuff'],
  [/furniture|appliance|couch|sofa|single item/, 'A few items (1-5)'],
];

export function junkBookingFields({ service, description, accessNotes }) {
  const text = [service, description, accessNotes].filter(Boolean).join(' ');
  const lower = text.toLowerCase();
  let accessType = null;
  if (/curbside|already outside|driveway/.test(lower)) accessType = 'curbside';
  else if (/garage/.test(lower)) accessType = 'garage';
  else if (/basement/.test(lower)) accessType = 'basement';
  else if (/upstairs|second floor|2nd floor/.test(lower)) accessType = 'upstairs';
  else if (/first floor|inside/.test(lower)) accessType = 'first_floor';

  let stairs = null;
  if (/no stairs|no stair/.test(lower)) stairs = 'none';
  else if (/multiple flight|two flight|2 flights|several flight/.test(lower)) stairs = 'multiple';
  else if (/one flight|flight of stairs|\bstairs\b|\bstair\b|upstairs|basement/.test(lower)) stairs = 'one_flight';

  let elevator = null;
  if (/no elevator/.test(lower)) elevator = 'no';
  else if (/elevator/.test(lower)) elevator = 'yes';

  const quantity = (QUANTITY_RULES.find(([pattern]) => pattern.test(lower)) || [])[1] || null;
  const detectedItems = ITEM_WORDS.filter((word) => lower.includes(word)).map((item) => ({ item }));
  return { quantity, accessType, stairs, elevator, detectedItems };
}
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

    const junk = junkBookingFields(fields);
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
        quantity: junk.quantity,
        accessType: junk.accessType,
        stairs: junk.stairs,
        elevator: junk.elevator,
        detectedItems: junk.detectedItems,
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

    if (!booking.businessId) {
      await workflowLog({
        ...common,
        outcome: 'failed',
        error: 'The booking was stored and Rivet did not return the junk-removal account.',
      });
      return;
    }
    const scoredRes = await fetch(`${base}/api/process-junk-booking`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookingId: booking.bookingId, businessId: booking.businessId }),
    });
    const scored = await scoredRes.json().catch(() => ({}));
    if (!scoredRes.ok || scored.engine !== 'junk_removal') {
      await workflowLog({
        ...common,
        outcome: 'failed',
        error: scored.error || `Junk estimate ${scoredRes.status}`,
      });
      return;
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
