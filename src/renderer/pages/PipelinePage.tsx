import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@renderer/lib/api';
import { PIPELINE_STAGES, type Customer, type PipelineStage } from '@shared/types';
import { Button } from '@renderer/components/ui/button';

const QK = ['customers'] as const;

export function PipelinePage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: QK, queryFn: () => api.customers.list() });
  const [editingId, setEditingId] = useState<number | null>(null);

  const mutate = useMutation({
    mutationFn: (vars: { id: number; patch: Parameters<typeof api.customers.update>[1] }) =>
      api.customers.update(vars.id, vars.patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK }),
  });

  const customers = q.data ?? [];
  const cold = customers.filter((c) => !c.stage);
  const byStage = (stage: PipelineStage) => customers.filter((c) => c.stage === stage);

  function onDrop(stage: PipelineStage, e: React.DragEvent) {
    e.preventDefault();
    const id = Number(e.dataTransfer.getData('text/plain'));
    if (id) mutate.mutate({ id, patch: { stage } });
  }

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">파이프라인</h1>
          <p className="mt-1 text-muted-foreground">
            초도미팅 이후 계정만 관리하는 개인용 보드. 카드를 끌어 단계를 옮기세요.
          </p>
        </div>
        {cold.length > 0 && (
          <label className="text-sm text-muted-foreground">
            계정 올리기{' '}
            <select
              className="ml-1 rounded-md border px-2 py-1 text-sm"
              value=""
              onChange={(e) => {
                const id = Number(e.target.value);
                if (id) mutate.mutate({ id, patch: { stage: '초도미팅' } });
              }}
            >
              <option value="">콜드 고객사 선택…</option>
              {cold.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.company_name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {q.isLoading && <p className="text-sm text-muted-foreground">불러오는 중…</p>}
      {q.isError && (
        <p className="text-sm text-destructive">
          불러오지 못했습니다. 백엔드 실행 중인지 확인하세요.
        </p>
      )}

      <div className="flex gap-3 overflow-x-auto pb-4">
        {PIPELINE_STAGES.map((stage) => {
          const cards = byStage(stage);
          return (
            <div
              key={stage}
              className="flex w-64 shrink-0 flex-col rounded-lg border bg-muted/30"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => onDrop(stage, e)}
            >
              <div className="flex items-center justify-between border-b px-3 py-2">
                <span className="text-sm font-medium">{stage}</span>
                <span className="rounded-full bg-muted px-2 text-xs text-muted-foreground">
                  {cards.length}
                </span>
              </div>
              <div className="flex flex-1 flex-col gap-2 p-2">
                {cards.map((c) => (
                  <Card
                    key={c.id}
                    customer={c}
                    editing={editingId === c.id}
                    onToggleEdit={() =>
                      setEditingId(editingId === c.id ? null : c.id)
                    }
                    onSave={(patch) => {
                      mutate.mutate({ id: c.id, patch });
                      setEditingId(null);
                    }}
                  />
                ))}
                {cards.length === 0 && (
                  <p className="px-1 py-4 text-center text-xs text-muted-foreground/60">
                    여기로 카드를 끌어오세요
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Card({
  customer,
  editing,
  onToggleEdit,
  onSave,
}: {
  customer: Customer;
  editing: boolean;
  onToggleEdit: () => void;
  onSave: (patch: { next_action?: string | null; next_action_date?: string | null; stage?: null }) => void;
}) {
  const [action, setAction] = useState(customer.next_action ?? '');
  const [date, setDate] = useState(customer.next_action_date ?? '');

  if (editing) {
    return (
      <div className="rounded-md border bg-background p-2 shadow-sm">
        <p className="mb-2 text-sm font-medium">{customer.company_name}</p>
        <input
          className="mb-1 w-full rounded border px-2 py-1 text-xs"
          placeholder="다음 액션"
          value={action}
          onChange={(e) => setAction(e.target.value)}
        />
        <input
          type="date"
          className="mb-2 w-full rounded border px-2 py-1 text-xs"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <div className="flex gap-1">
          <Button
            size="sm"
            className="h-7 flex-1 text-xs"
            onClick={() =>
              onSave({ next_action: action || null, next_action_date: date || null })
            }
          >
            저장
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 text-xs"
            title="파이프라인에서 제거"
            onClick={() => onSave({ stage: null })}
          >
            제거
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      draggable
      onDragStart={(e) => e.dataTransfer.setData('text/plain', String(customer.id))}
      onClick={onToggleEdit}
      className="cursor-grab rounded-md border bg-background p-2 shadow-sm hover:border-foreground/30 active:cursor-grabbing"
    >
      <p className="text-sm font-medium">{customer.company_name}</p>
      {customer.next_action ? (
        <p className="mt-1 text-xs text-muted-foreground">{customer.next_action}</p>
      ) : (
        <p className="mt-1 text-xs text-muted-foreground/50">다음 액션 없음</p>
      )}
      {customer.next_action_date && (
        <p className="mt-1 text-xs text-accent-foreground">📅 {customer.next_action_date}</p>
      )}
    </div>
  );
}
