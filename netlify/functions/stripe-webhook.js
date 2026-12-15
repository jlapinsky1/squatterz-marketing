import { getServiceClient } from './_shared/supabase.js';
import { getStripeClient, calculateDepositCents } from './_shared/stripe.js';
import { contractorFrom } from './_shared/contractorMail.js';

function respond(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export default async function handler(req) {
  if (req.method !== 'POST') return respond({ error: 'Method not allowed' }, 405);

  let rawBody;
  try {
    rawBody = Buffer.from(await req.arrayBuffer());
  } catch {
    return respond({ error: 'Bad request' }, 400);
  }

  const sig = req.headers.get('stripe-signature');
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!sig || !webhookSecret) return respond({ error: 'Bad request' }, 400);

  const stripe = getStripeClient();
  let event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret);
  } catch (e) {
    console.error('Webhook signature verification failed:', e.message);
    return respond({ error: 'Bad request' }, 400);
  }

  const supabase = getServiceClient();

  try {
    const { error: insertErr } = await supabase
      .from('processed_stripe_events')
      .insert({
        stripe_event_id: event.id,
        event_type: event.type,
        processing_status: 'processing',
      });

    if (insertErr?.code === '23505') {
      const { data: existing } = await supabase
        .from('processed_stripe_events')
        .select('processing_status')
        .eq('stripe_event_id', event.id)
        .single();
      if (existing?.processing_status === 'processed' || existing?.processing_status === 'processing') {
        return respond({ received: true, idempotent: true });
      }
    }
  } catch (e) {
    console.error('Idempotency check error:', e.message);
  }

  try {
    switch (event.type) {
      case 'invoice_payment.paid': {
        const invPayment = event.data.object;
        const inv = await stripe.invoices.retrieve(invPayment.invoice);
        if (inv.metadata?.job_id) {
          await handleCommercialInvoicePaymentPaid(supabase, inv, invPayment);
        }
        break;
      }
      case 'invoice.paid': {
        const inv = event.data.object;
        if (inv.metadata?.job_id) await handleCommercialInvoicePaid(supabase, inv);
        break;
      }
      default:
        break;
    }
  } catch (e) {
    console.error(`Webhook handler error for ${event.type}:`, e.message);
    await supabase
      .from('processed_stripe_events')
      .update({ processing_status: 'failed', error_message: e.message?.slice(0, 500) || 'Unknown error' })
      .eq('stripe_event_id', event.id);
    return respond({ error: 'Processing failed' }, 500);
  }

  await supabase
    .from('processed_stripe_events')
    .update({ processing_status: 'processed', processed_at: new Date().toISOString() })
    .eq('stripe_event_id', event.id);

  return respond({ received: true });
}

async function handleCommercialInvoicePaymentPaid(supabase, invoice, invoicePayment) {
  const jobId = invoice.metadata?.job_id;
  if (!jobId) return;

  const { data: job, error } = await supabase
    .from('jobs')
    .select('id, status, stripe_invoice_id, stripe_deposit_payment_intent_id, deposit_confirmed_at')
    .eq('id', jobId)
    .single();

  if (error || !job) throw new Error(`Commercial job not found: ${jobId}`);
  if (job.stripe_invoice_id !== invoice.id) return;

  const piId = invoicePayment.payment?.payment_intent;
  const amountPaid = invoicePayment.amount_paid;
  const requiredDeposit = calculateDepositCents(invoice.amount_due);
  const isDepositPI = piId === job.stripe_deposit_payment_intent_id;

  if ((isDepositPI || !job.deposit_confirmed_at) && amountPaid >= requiredDeposit && !job.deposit_confirmed_at) {
    await supabase
      .from('jobs')
      .update({
        status: 'scheduled',
        deposit_confirmed_at: new Date().toISOString(),
        stripe_deposit_payment_intent_id: piId || job.stripe_deposit_payment_intent_id,
      })
      .eq('id', jobId);

    const adminEmail = process.env.ADMIN_EMAIL;
    const resendKey = process.env.RESEND_API_KEY;
    if (adminEmail && resendKey) {
      await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: contractorFrom('Squatterz'),
          to: [adminEmail],
          subject: `Deposit received - job ${jobId.slice(0, 8).toUpperCase()}`,
          html: `<p>Deposit confirmed for job ${jobId}. The job is now scheduled.</p><p><a href="${process.env.URL || 'https://gosquatterz.com'}/admin">View in admin</a></p>`,
        }),
      }).catch((e) => console.error('Admin deposit notification failed:', e.message));
    }
  }
}

async function handleCommercialInvoicePaid(supabase, invoice) {
  const jobId = invoice.metadata?.job_id;
  if (!jobId || invoice.amount_remaining !== 0) return;

  const { data: job } = await supabase
    .from('jobs')
    .select('id, stripe_invoice_id, financially_completed_at')
    .eq('id', jobId)
    .single();

  if (!job || job.stripe_invoice_id !== invoice.id || job.financially_completed_at) return;

  await supabase
    .from('jobs')
    .update({ financially_completed_at: new Date().toISOString() })
    .eq('id', jobId);
}

export const config = { path: '/api/stripe-webhook' };
