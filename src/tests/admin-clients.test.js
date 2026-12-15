import { describe, it, expect, vi, beforeEach } from 'vitest';

function makeReq(method, body) {
  return {
    method,
    headers: { get: () => 'Bearer test-token' },
    json: vi.fn().mockResolvedValue(body),
  };
}

describe('admin-clients', () => {
  let handler;
  let verifyAdmin;
  let supabaseMock;

  beforeEach(async () => {
    vi.resetModules();
    verifyAdmin = vi.fn().mockResolvedValue({ id: 'admin-1', email: 'staff@squatterz.com' });
    supabaseMock = {
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({
          data: {
            id: '11111111-1111-1111-1111-111111111111',
            user_id: 'user-1',
            company_name: 'Portal Test Properties',
            contact_name: 'Portal Test',
          },
          error: null,
        }),
      })),
      auth: {
        verifyOtp: vi.fn().mockResolvedValue({
          data: { session: { access_token: 'access-1', refresh_token: 'refresh-1' } },
          error: null,
        }),
        admin: {
          getUserById: vi.fn().mockResolvedValue({
            data: { user: { id: 'user-1', email: 'client@example.com' } },
            error: null,
          }),
          generateLink: vi.fn().mockResolvedValue({
            data: { properties: { hashed_token: 'hash-1', verification_type: 'magiclink' } },
            error: null,
          }),
          listUsers: vi.fn(),
        },
      },
    };
    vi.doMock('../../netlify/functions/_shared/supabase.js', () => ({
      getServiceClient: () => supabaseMock,
      verifyAdmin,
      checkRateLimit: vi.fn().mockResolvedValue(true),
      jsonResponse: (body, status = 200) => ({ body, status }),
      errorResponse: (msg, status = 400) => ({ body: { error: msg }, status }),
    }));
    ({ default: handler } = await import('../../netlify/functions/admin-clients.js'));
  });

  it('rejects a caller who is not an admin', async () => {
    verifyAdmin.mockResolvedValue(null);
    const res = await handler(makeReq('GET'));
    expect(res.status).toBe(401);
  });

  it('returns a one-time portal token for a client', async () => {
    const res = await handler(makeReq('POST', { clientId: '11111111-1111-1111-1111-111111111111' }));
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBe('access-1');
    expect(res.body.refreshToken).toBe('refresh-1');
    expect(res.body.email).toBe('client@example.com');
    expect(supabaseMock.auth.verifyOtp).toHaveBeenCalledWith({
      token_hash: 'hash-1',
      type: 'email',
    });
  });
});
