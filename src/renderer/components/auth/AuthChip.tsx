import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@renderer/lib/api';
import { Button } from '@renderer/components/ui/button';
import { Mail, LogOut, Loader2, AlertCircle, X } from 'lucide-react';

/**
 * Compact connection-status chip for the app header.
 *
 * Behavior:
 * - Disconnected → "Connect Gmail" button that opens the consent URL in a new
 *   tab and starts polling `status` until connected (with a hard timeout).
 * - Connected    → "✉️ jb.jang@smileshark.kr" + a Disconnect icon button.
 *
 * Polling vs BroadcastChannel: a new tab can't reliably postMessage back to
 * the SPA tab (the callback HTML is served by Fastify, different origin once
 * Vite proxies aren't involved). Polling every 1.5s for up to 2 minutes is
 * the simplest portable option.
 */

const POLL_INTERVAL_MS = 1500;
const POLL_TIMEOUT_MS = 2 * 60 * 1000;

const AUTH_QK = ['auth', 'status'] as const;

export function AuthChip() {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: AUTH_QK,
    queryFn: () => api.auth.status(),
    staleTime: 30_000,
  });

  const [polling, setPolling] = useState(false);
  const [pollError, setPollError] = useState<string | null>(null);

  // While polling, refetch every POLL_INTERVAL_MS until connected or timeout.
  useEffect(() => {
    if (!polling) return;
    const startedAt = Date.now();
    let cancelled = false;

    const tick = async () => {
      if (cancelled) return;
      try {
        const fresh = await qc.fetchQuery({
          queryKey: AUTH_QK,
          queryFn: () => api.auth.status(),
          // Override the parent useQuery's staleTime: 30_000. While polling we
          // need every tick to hit the server — otherwise we'd miss the moment
          // the callback completes for up to 30s.
          staleTime: 0,
        });
        if (fresh.connected) {
          setPolling(false);
          return;
        }
      } catch (err) {
        // Network blip — keep trying.
        if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
          setPolling(false);
          setPollError(
            err instanceof Error ? err.message : 'Connection check failed.',
          );
          return;
        }
      }
      if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
        setPolling(false);
        setPollError(
          'Timed out waiting for the consent screen. Try again, or check the new tab for an error.',
        );
        return;
      }
      setTimeout(tick, POLL_INTERVAL_MS);
    };
    setTimeout(tick, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
    };
  }, [polling, qc]);

  const startMut = useMutation({
    mutationFn: () => api.auth.start(),
    onSuccess: ({ authUrl }) => {
      setPollError(null);
      // Defense in depth: server response should never be anything but a Google
      // consent URL. If it ever is, refuse to open it.
      if (!authUrl.startsWith('https://accounts.google.com/')) {
        setPollError('Unexpected auth URL from server. Refusing to open.');
        return;
      }
      // Open in a new tab. `noopener` is intentionally omitted so the callback
      // tab's script can call window.close() — see ADR-0009.
      window.open(authUrl, '_blank');
      setPolling(true);
    },
    onError: (err: unknown) => {
      setPollError(err instanceof Error ? err.message : 'Failed to start auth.');
    },
  });

  const disconnectMut = useMutation({
    mutationFn: () => api.auth.disconnect(),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: AUTH_QK });
      setPollError(null);
    },
    onError: (err: unknown) => {
      setPollError(err instanceof Error ? err.message : 'Failed to disconnect.');
    },
  });

  if (status.isLoading) {
    return (
      <span className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading…
      </span>
    );
  }

  // Status endpoint can fail when OAuth env isn't configured (404). Show a
  // muted hint rather than a red banner — Slice 2 isn't fully set up yet.
  if (status.isError) {
    return (
      <span
        className="flex items-center gap-2 text-xs text-muted-foreground"
        title="OAuth not configured. Copy .env.example to .env and fill in credentials."
      >
        <AlertCircle className="h-3.5 w-3.5" />
        OAuth not configured
      </span>
    );
  }

  const data = status.data;
  if (data?.connected) {
    return (
      <div className="flex items-center gap-2">
        <span
          className="flex items-center gap-1.5 rounded-md bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700"
          title={`Scopes: ${data.scopes?.join(', ') ?? 'unknown'}`}
        >
          <Mail className="h-3.5 w-3.5" />
          {data.email}
        </span>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => disconnectMut.mutate()}
          disabled={disconnectMut.isPending}
          title="Disconnect"
          aria-label="Disconnect Gmail"
        >
          <LogOut className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      {pollError && (
        <span className="text-xs text-destructive" role="alert">
          {pollError}
        </span>
      )}
      {polling ? (
        <>
          <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Waiting for consent…
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => { setPolling(false); setPollError(null); }}
            title="Cancel"
            aria-label="Cancel connection"
          >
            <X className="h-4 w-4" />
          </Button>
        </>
      ) : (
        <Button
          size="sm"
          onClick={() => startMut.mutate()}
          disabled={startMut.isPending}
        >
          <Mail className="mr-2 h-4 w-4" />
          Connect Gmail
        </Button>
      )}
    </div>
  );
}
