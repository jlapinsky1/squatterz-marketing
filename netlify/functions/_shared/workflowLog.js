/**
 * One JSON line per catalog step. A failed line is posted to JOPS
 * when JOPS_URL and JOPS_INTAKE_TOKEN are set. Logging never throws.
 */
export function workflowLog(fields) {
  try {
    const line = {
      jops: true,
      app_id: 'squatterz',
      workflow: fields.workflow,
      step: fields.step,
      outcome: fields.outcome,
      workItemId: fields.jobId ?? fields.workItemId ?? null,
      clientId: fields.clientId ?? null,
      propertyId: fields.propertyId ?? null,
      userId: fields.userId ?? null,
      email: fields.email ?? null,
      error: fields.error ? String(fields.error.message || fields.error).slice(0, 500) : null,
    };
    console.log(JSON.stringify(line));
    const url = process.env.JOPS_URL;
    const token = process.env.JOPS_INTAKE_TOKEN;
    if (url && token && fields.outcome === 'failed') {
      return fetch(`${String(url).replace(/\/$/, '')}/alerts/log`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(line),
      }).then((response) => {
        if (!response.ok) console.error(`jops intake rejected ${response.status}`);
      }).catch((err) => {
        console.error(`jops intake failed ${err && err.message ? err.message : err}`);
      });
    }
  } catch {
    // A log failure must not change the response the customer gets.
  }
  return Promise.resolve();
}

export function logEmailSteps({ userId, email, clientId, jobId, result }) {
  const mailed = result || {};
  const steps = [
    workflowLog({
      workflow: 'request',
      step: 'request_emailed',
      outcome: mailed.clientSent ? 'ok' : 'failed',
      userId,
      email,
      clientId,
      jobId,
      error: mailed.clientSent ? null : (mailed.clientError || mailed.error || 'Request email was not sent'),
    }),
    workflowLog({
      workflow: 'request',
      step: 'admin_alerted',
      outcome: mailed.adminSent ? 'ok' : 'failed',
      userId,
      email,
      clientId,
      jobId,
      error: mailed.adminSent ? null : (mailed.adminError || mailed.error || 'Admin alert was not sent'),
    }),
  ];
  if (Object.prototype.hasOwnProperty.call(mailed, 'accountSent')) {
    steps.push(workflowLog({
      workflow: 'request',
      step: 'account_emailed',
      outcome: mailed.accountSent ? 'ok' : 'failed',
      userId,
      email,
      clientId,
      jobId,
      error: mailed.accountSent ? null : (mailed.accountError || mailed.error || 'Account email was not sent'),
    }));
  }
  return Promise.all(steps);
}
