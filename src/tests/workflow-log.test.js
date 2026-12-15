import { describe, it, expect, vi, beforeEach } from 'vitest';

function makeReq(body, token = 'Bearer test-token') {
  return {
    method: 'POST',
    headers: {
      get: (name) => (name === 'authorization' ? token : null),
    },
    json: vi.fn().mockResolvedValue(body),
  };
}

describe('workflow-log', () => {
  let handler;
  let workflowLog;
  let verifyCommercialClient;

  beforeEach(async () => {
    vi.resetModules();
    workflowLog = vi.fn().mockResolvedValue(undefined);
    verifyCommercialClient = vi.fn().mockResolvedValue(null);
    vi.doMock('../../netlify/functions/_shared/supabase.js', () => ({
      getServiceClient: () => ({}),
      verifyCommercialClient,
      checkRateLimit: vi.fn().mockResolvedValue(true),
      getClientIp: () => '127.0.0.1',
      jsonResponse: (body, status = 200) => new Response(JSON.stringify(body), { status }),
      errorResponse: (error, status = 400) => new Response(JSON.stringify({ error }), { status }),
    }));
    vi.doMock('../../netlify/functions/_shared/workflowLog.js', () => ({
      workflowLog,
      logEmailSteps: vi.fn(),
    }));
    handler = (await import('../../netlify/functions/workflow-log.js')).default;
  });

  it('rejects a step the portal is not allowed to report', async () => {
    const res = await handler(makeReq({ workflow: 'request', step: 'job_stored', outcome: 'failed' }));
    expect(res.status).toBe(400);
    expect(workflowLog).not.toHaveBeenCalled();
  });

  it('rejects a dashboard failure when nobody is signed in', async () => {
    const res = await handler(makeReq({ workflow: 'portal', step: 'dashboard_shown', outcome: 'failed' }));
    expect(res.status).toBe(401);
    expect(workflowLog).not.toHaveBeenCalled();
  });

  it('records a sign-in failure before a session exists', async () => {
    const res = await handler(makeReq({
      workflow: 'portal',
      step: 'signed_in',
      outcome: 'failed',
      email: 'Client@Example.com',
      error: 'Auth retry',
    }, null));
    expect(res.status).toBe(200);
    expect(workflowLog).toHaveBeenCalledWith(expect.objectContaining({
      workflow: 'portal',
      step: 'signed_in',
      outcome: 'failed',
      email: 'client@example.com',
    }));
  });

  it('records a signed-in portal step from the session, not the request body', async () => {
    verifyCommercialClient.mockResolvedValue({
      user: { id: 'user-1', email: 'real@example.com' },
      client: { id: 'client-1' },
    });
    const res = await handler(makeReq({
      workflow: 'portal',
      step: 'dashboard_shown',
      outcome: 'ok',
      email: 'spoof@example.com',
    }));
    expect(res.status).toBe(200);
    expect(workflowLog).toHaveBeenCalledWith(expect.objectContaining({
      workflow: 'portal',
      step: 'dashboard_shown',
      outcome: 'ok',
      userId: 'user-1',
      email: 'real@example.com',
      clientId: 'client-1',
    }));
  });
});

describe('workflowLog line', () => {
  it('prints one Squatterz JSON line', async () => {
    vi.doUnmock('../../netlify/functions/_shared/workflowLog.js');
    vi.resetModules();
    const lines = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((line) => lines.push(line));
    const { workflowLog } = await import('../../netlify/functions/_shared/workflowLog.js');
    await workflowLog({ workflow: 'portal', step: 'signed_in', outcome: 'ok', email: 'a@b.com' });
    spy.mockRestore();
    const parsed = JSON.parse(lines.at(-1));
    expect(parsed).toMatchObject({
      jops: true,
      app_id: 'squatterz',
      workflow: 'portal',
      step: 'signed_in',
      outcome: 'ok',
      email: 'a@b.com',
    });
  });
});
