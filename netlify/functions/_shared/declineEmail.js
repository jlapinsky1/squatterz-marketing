/**
 * Shared decline notification email for residential and commercial requests.
 */

const DEFAULT_MESSAGE = `Thank you for your request. Unfortunately, we do not have crew availability to take on your job at this time. We pride ourselves on being a locally owned and operated business with a small team, and we want to make sure every job we accept gets our full attention.

We appreciate your consideration and hope to serve you again in the future.`;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildDeclineEmailHtml({ firstName, contextLine, businessName, phone, customMessage }) {
  const greeting = firstName ? `Hi ${escapeHtml(firstName)},` : 'Hi there,';
  const body = escapeHtml(customMessage || DEFAULT_MESSAGE).replace(/\n/g, '<br>');
  const safeName = escapeHtml(businessName || 'Your contractor');
  const phoneLine = phone
    ? `<p style="color:rgba(255,255,255,0.45);font-size:13px;line-height:1.6;margin:0;text-align:center;">Questions? Call ${escapeHtml(phone)}.</p>`
    : '';

  return `
    <div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;background:#0a0f0d;color:#fff;border-radius:12px;">
      <div style="text-align:center;margin-bottom:24px;">
        <span style="font-size:20px;font-weight:900;">${safeName}</span>
      </div>
      <h1 style="font-size:20px;font-weight:900;margin:0 0 16px;text-align:center;">Update on your request</h1>
      <p style="color:rgba(255,255,255,0.75);font-size:14px;line-height:1.6;margin:0 0 12px;">${greeting}</p>
      ${contextLine ? `<p style="color:rgba(255,255,255,0.55);font-size:13px;line-height:1.5;margin:0 0 16px;">Regarding: <strong style="color:#fff;">${escapeHtml(contextLine)}</strong></p>` : ''}
      <p style="color:rgba(255,255,255,0.65);font-size:14px;line-height:1.7;margin:0 0 24px;">${body}</p>
      ${phoneLine}
    </div>
  `;
}

export async function sendDeclineEmail({
  to,
  firstName,
  contextLine,
  businessName,
  phone,
  customMessage,
  subject,
}) {
  const resendKey = process.env.RESEND_API_KEY;
  if (!resendKey || !to) {
    return { sent: false, reason: !resendKey ? 'RESEND_API_KEY not configured' : 'No recipient email' };
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: `${String(businessName || 'Squatterz').replace(/[<>"\r\n]/g, '').trim().slice(0, 80) || 'Squatterz'} <${process.env.MAIL_FROM_ADDRESS || 'noreply@gosquatterz.com'}>`,
      to: [to],
      subject: subject || 'Update on your request',
      html: buildDeclineEmailHtml({ firstName, contextLine, businessName, phone, customMessage }),
    }),
  });

  if (!res.ok) {
    const err = await res.text().catch(() => '');
    console.error('Decline email send failed:', res.status, err);
    return { sent: false, reason: `Email API error (${res.status})` };
  }

  return { sent: true };
}

export { DEFAULT_MESSAGE };
