import { describe, it, expect, vi, beforeEach } from 'vitest';
import { isRegressionPortal } from '../../netlify/functions/_shared/regressionPortal.js';

function makeReq() {
  return { method: 'POST', headers: { get: () => 'Bearer test-token' } };
}

describe('isRegressionPortal', () => {
  it('matches the flow regression account', () => {
    expect(isRegressionPortal({
      email: 'jonathanlapinsky1+flow1797336937862@gmail.com',
      companyName: 'Flow Regression 1797336937862',
    })).toBe(true);
  });

  it('matches the first manual portal test', () => {
    expect(isRegressionPortal({
      email: 'jonathanlapinsky1+portal-e2e@gmail.com',
      companyName: 'Portal Test Properties',
    })).toBe(true);
  });

  it('leaves a real client alone', () => {
    expect(isRegressionPortal({
      email: 'owner@apexproperties.com',
      companyName: 'Apex Property Management',
    })).toBe(false);
    expect(isRegressionPortal({
      email: 'jonathanlapinsky1+flow1797336937862@gmail.com',
      companyName: 'Apex Property Management',
    })).toBe(false);
    expect(isRegressionPortal({
      email: 'jonathanlapinsky1@gmail.com',
      companyName: 'Flow Regression 1',
    })).toBe(false);
  });
});

describe('delete-regression-portal', () => {
  let handler;
  let verifyCommercialClient;
  let deleteUser;

  beforeEach(async () => {
    vi.resetModules();
    deleteUser = vi.fn().mockResolvedValue({ error: null });
    verifyCommercialClient = vi.fn().mockResolvedValue({
      user: { id: 'user-1', email: 'jonathanlapinsky1+flow1@gmail.com' },
      client: { id: 'client-1', company_name: 'Flow Regression 1' },
    });
    vi.doMock('../../netlify/functions/_shared/supabase.js', () => ({
      getServiceClient: () => ({
        from: (table) => {
          if (table === 'admin_users') {
            return {
              select: () => ({
                eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
              }),
            };
          }
          if (table === 'properties') {
            return { select: () => ({ eq: async () => ({ data: [], error: null }) }) };
          }
          throw new Error(`unexpected table ${table}`);
        },
        auth: { admin: { deleteUser } },
      }),
      verifyCommercialClient,
      checkRateLimit: vi.fn().mockResolvedValue(true),
      jsonResponse: (body, status = 200) => ({ body, status }),
      errorResponse: (msg, status = 400) => ({ body: { error: msg }, status }),
    }));
    ({ default: handler } = await import('../../netlify/functions/delete-regression-portal.js'));
  });

  it('rejects someone who is not signed in', async () => {
    verifyCommercialClient.mockResolvedValue(null);
    const res = await handler(makeReq());
    expect(res.status).toBe(401);
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it('refuses a real client', async () => {
    verifyCommercialClient.mockResolvedValue({
      user: { id: 'user-2', email: 'owner@apexproperties.com' },
      client: { id: 'client-2', company_name: 'Apex Property Management' },
    });
    const res = await handler(makeReq());
    expect(res.status).toBe(403);
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it('deletes the signed-in regression portal', async () => {
    const res = await handler(makeReq());
    expect(res.status).toBe(200);
    expect(res.body.removed).toBe(true);
    expect(deleteUser).toHaveBeenCalledWith('user-1');
  });
});