import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, LogOut, Search } from 'lucide-react';
import { supabase } from '../utils/supabaseClient';
import ClientPortal from './ClientPortal';

const SUPPORT_FLAG = 'squatterz_support_portal';

async function adminFetch(path, options = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');
  const res = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
      ...options.headers,
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed: ${res.status}`);
  return body;
}

function clientLabel(client) {
  return client.companyName || client.contactName || client.email || 'Client portal';
}

function asVerificationType(value) {
  if (value === 'invite' || value === 'email' || value === 'magiclink') return value;
  return 'magiclink';
}

export default function CommercialAdminPage() {
  const navigate = useNavigate();
  const [authed, setAuthed] = useState(undefined);
  const [sessionUserId, setSessionUserId] = useState(undefined);
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [openingId, setOpeningId] = useState(null);
  const [actionError, setActionError] = useState(null);

  useEffect(() => {
    if (!supabase) { navigate('/admin/login'); return; }
    let cancelled = false;
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!cancelled) setSessionUserId(session?.user?.id ?? null);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!cancelled) setSessionUserId(session?.user?.id ?? null);
    });
    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [navigate]);

  useEffect(() => {
    if (sessionUserId === undefined) return;
    if (!sessionUserId) {
      navigate('/admin/login');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const body = await adminFetch('/api/admin-clients');
        if (cancelled) return;
        setClients(body.clients || []);
        setAuthed(true);
      } catch (e) {
        if (cancelled) return;
        const message = e?.message || '';
        const notAdmin = message.includes('401') || /unauthorized/i.test(message);
        if (notAdmin && sessionStorage.getItem(SUPPORT_FLAG)) {
          setAuthed('portal');
          return;
        }
        navigate('/admin/login', {
          replace: true,
          state: {
            error: notAdmin
              ? 'This account is signed in, but it is not on the admin list.'
              : 'Signed in, but client portals could not be loaded. Try again in a minute.',
          },
        });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [navigate, sessionUserId]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter((client) => (
      clientLabel(client).toLowerCase().includes(q)
      || (client.contactName || '').toLowerCase().includes(q)
      || (client.email || '').toLowerCase().includes(q)
    ));
  }, [clients, query]);

  const openPortal = useCallback(async (client) => {
    if (openingId) return;
    setOpeningId(client.id);
    setActionError(null);
    try {
      const body = await adminFetch('/api/admin-clients', {
        method: 'POST',
        body: JSON.stringify({ clientId: client.id }),
      });
      if (!body.tokenHash) throw new Error('Could not open that portal.');
      sessionStorage.setItem(SUPPORT_FLAG, clientLabel(client));
      const { error } = await supabase.auth.verifyOtp({
        token_hash: body.tokenHash,
        type: asVerificationType(body.verificationType),
      });
      if (error) throw new Error('Could not open that portal. Try again.');
    } catch (e) {
      sessionStorage.removeItem(SUPPORT_FLAG);
      setActionError(e?.message || 'Could not open that portal.');
    } finally {
      setOpeningId(null);
    }
  }, [openingId]);

  async function signOut() {
    await supabase.auth.signOut();
    navigate('/admin/login');
  }

  if (authed === 'portal') return <ClientPortal />;

  if (authed === undefined || loading) {
    return (
      <div className="min-h-screen bg-[#0a0f0d] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-[#22c55e] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0a0f0d] text-white font-sans antialiased">
      <header className="border-b border-white/5">
        <div className="max-w-3xl mx-auto px-5 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#22c55e]" />
            <span className="font-bold text-sm">Client portals</span>
          </div>
          <button
            type="button"
            onClick={signOut}
            className="flex items-center gap-1.5 text-sm text-white/40 hover:text-white"
          >
            <LogOut className="w-4 h-4" /> Sign out
          </button>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-5 py-8 space-y-6">
        <div>
          <h1 className="text-2xl font-black">Client portals</h1>
          <p className="text-sm text-white/45 mt-1">
            Open a portal to see what that client sees. Sign out when you are done, then sign back into admin.
          </p>
        </div>

        {actionError && (
          <div className="bg-red-400/10 border border-red-400/20 rounded-xl p-4 text-sm text-red-300">
            {actionError}
          </div>
        )}

        <label className="block">
          <span className="sr-only">Search</span>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Company, contact, or email"
              className="w-full bg-white/5 border border-white/10 rounded-xl pl-10 pr-3 py-3 text-sm outline-none focus:border-white/25"
            />
          </div>
        </label>

        {shown.length === 0 ? (
          <p className="text-sm text-white/40">
            {clients.length === 0
              ? 'No client portals yet. A portal is created when someone submits their first job request.'
              : 'No portals match that search.'}
          </p>
        ) : (
          <ul className="border border-white/10 rounded-2xl divide-y divide-white/8 overflow-hidden">
            {shown.map((client) => {
              const opening = openingId === client.id;
              const disabled = Boolean(openingId) || !client.email;
              return (
                <li key={client.id} className="flex items-center justify-between gap-4 px-4 py-4 bg-white/[0.02]">
                  <div className="min-w-0">
                    <p className="font-semibold truncate">{clientLabel(client)}</p>
                    <p className="text-sm text-white/45 truncate">
                      {client.email || 'No login'}
                      {client.contactName && client.companyName ? ` · ${client.contactName}` : ''}
                      {` · ${client.propertyCount} ${client.propertyCount === 1 ? 'property' : 'properties'}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => openPortal(client)}
                    className="shrink-0 bg-[#22c55e] hover:bg-[#16a34a] disabled:opacity-40 text-black font-bold text-sm px-4 py-2 rounded-full"
                  >
                    {opening ? 'Opening…' : !client.email ? 'No login' : 'Open portal'}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}
