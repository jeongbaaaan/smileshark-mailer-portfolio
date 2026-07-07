import { useQuery } from '@tanstack/react-query';
import { api } from '@renderer/lib/api';
import type { SendHistoryEntry } from '@shared/types';

function formatWhen(utc: string): string {
  // SQLite CURRENT_TIMESTAMP는 UTC. 'Z'를 붙여 UTC로 파싱 후 로컬 표시.
  const d = new Date(utc.replace(' ', 'T') + 'Z');
  return Number.isNaN(d.getTime()) ? utc : d.toLocaleString('ko-KR');
}

function recipient(e: SendHistoryEntry): string {
  const name = e.contact_name ?? e.to_name ?? '';
  return name ? `${name} <${e.to_email ?? ''}>` : (e.to_email ?? '-');
}

export function HistoryPage() {
  const q = useQuery({
    queryKey: ['history'],
    queryFn: () => api.history.list(),
  });

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">발송 이력</h1>
        <p className="mt-1 text-muted-foreground">
          확장에서 “보냄 표시”한 기록. 발송 자체는 Gmail에서 이뤄지므로 수동 기록입니다.
        </p>
      </div>

      {q.isLoading && <p className="text-sm text-muted-foreground">불러오는 중…</p>}
      {q.isError && (
        <p className="text-sm text-destructive">
          이력을 불러오지 못했습니다. 백엔드가 실행 중인지 확인하세요.
        </p>
      )}

      {q.data && q.data.length === 0 && (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          아직 기록된 발송이 없습니다.
          <br />
          Gmail 확장 패널에서 메일을 보낸 뒤 “보냄 표시”를 누르면 여기에 쌓여요.
        </div>
      )}

      {q.data && q.data.length > 0 && (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">시각</th>
                <th className="px-3 py-2 font-medium">고객사</th>
                <th className="px-3 py-2 font-medium">받는사람</th>
                <th className="px-3 py-2 font-medium">템플릿</th>
                <th className="px-3 py-2 font-medium">제목</th>
              </tr>
            </thead>
            <tbody>
              {q.data.map((e) => (
                <tr key={e.id} className="border-b last:border-0">
                  <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                    {formatWhen(e.sent_at)}
                  </td>
                  <td className="px-3 py-2">{e.company_name ?? '—'}</td>
                  <td className="px-3 py-2">{recipient(e)}</td>
                  <td className="px-3 py-2">{e.template_name ?? '—'}</td>
                  <td className="px-3 py-2">{e.subject_rendered}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
