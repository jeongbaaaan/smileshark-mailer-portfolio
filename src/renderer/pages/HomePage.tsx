import { useEffect, useState } from 'react';
import { api } from '@renderer/lib/api';
import { Card, CardContent, CardHeader, CardTitle } from '@renderer/components/ui/card';

type HealthState =
  | { status: 'loading' }
  | { status: 'ok'; ts: string }
  | { status: 'error'; message: string };

export function HomePage() {
  const [health, setHealth] = useState<HealthState>({ status: 'loading' });

  useEffect(() => {
    let mounted = true;
    api.health
      .check()
      .then((r) => {
        if (mounted) setHealth({ status: 'ok', ts: r.ts });
      })
      .catch((e: unknown) => {
        if (mounted) {
          setHealth({
            status: 'error',
            message: e instanceof Error ? e.message : String(e),
          });
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">SmileShark Mailer</h1>
        <p className="mt-1 text-muted-foreground">
          관리 콘솔 — 고객·템플릿을 관리하고, 발송은 Gmail 크롬 확장으로 처리합니다.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Backend status</CardTitle>
        </CardHeader>
        <CardContent className="font-mono text-sm">
          {health.status === 'loading' && '⏳ checking…'}
          {health.status === 'ok' && `✅ Backend OK at ${health.ts}`}
          {health.status === 'error' && `❌ ${health.message}`}
        </CardContent>
      </Card>
    </div>
  );
}
