import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, FileText, Trash2, AlertCircle, Loader2 } from 'lucide-react';
import { api } from '@renderer/lib/api';
import { ApiError } from '@renderer/lib/HttpApiClient';
import { Button } from '@renderer/components/ui/button';
import { TipTapEditor } from '@renderer/components/editor/TipTapEditor';
import { cn } from '@renderer/lib/utils';
import type { Template, TemplateSummary } from '@shared/types';

const QK = {
  list: ['templates'] as const,
  detail: (id: number) => ['templates', id] as const,
};

const EMPTY_FORM = { name: '', subject_template: '', body_html_template: '' };

export function TemplatesPage() {
  const qc = useQueryClient();

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: QK.list,
    queryFn: () => api.templates.list(),
  });

  const detailQuery = useQuery({
    queryKey: QK.detail(selectedId!),
    queryFn: () => api.templates.get(selectedId!),
    enabled: selectedId !== null && !isCreating,
  });

  // Sync form when detail loads.
  const detail = detailQuery.data as Template | null | undefined;
  const [lastLoadedId, setLastLoadedId] = useState<number | null>(null);
  if (detail && detail.id !== lastLoadedId) {
    setLastLoadedId(detail.id);
    setForm({
      name: detail.name,
      subject_template: detail.subject_template,
      body_html_template: detail.body_html_template,
    });
  }

  const createMut = useMutation({
    mutationFn: () => api.templates.create(form),
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: QK.list });
      setIsCreating(false);
      setSelectedId(created.id);
      setLastLoadedId(created.id);
      setFormError(null);
    },
    onError: (err: unknown) => {
      setFormError(err instanceof ApiError ? err.message : 'Save failed.');
    },
  });

  const updateMut = useMutation({
    mutationFn: () => api.templates.update(selectedId!, form),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.list });
      qc.invalidateQueries({ queryKey: QK.detail(selectedId!) });
      setFormError(null);
    },
    onError: (err: unknown) => {
      setFormError(err instanceof ApiError ? err.message : 'Save failed.');
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: number) => api.templates.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.list });
      setSelectedId(null);
      setIsCreating(false);
      setForm(EMPTY_FORM);
      setFormError(null);
    },
    onError: (err: unknown) => {
      setFormError(err instanceof ApiError ? err.message : 'Delete failed.');
    },
  });

  const handleSelect = (t: TemplateSummary) => {
    setSelectedId(t.id);
    setIsCreating(false);
    setFormError(null);
  };

  const handleNewTemplate = () => {
    setSelectedId(null);
    setIsCreating(true);
    setLastLoadedId(null);
    setForm(EMPTY_FORM);
    setFormError(null);
  };

  const handleSave = () => {
    if (!form.name.trim()) {
      setFormError('Template name is required.');
      return;
    }
    if (!form.subject_template.trim()) {
      setFormError('Email subject is required.');
      return;
    }
    if (isCreating) {
      createMut.mutate();
    } else {
      updateMut.mutate();
    }
  };

  const isSaving = createMut.isPending || updateMut.isPending;
  const panelTitle = isCreating ? 'New Template' : (detail?.name ?? '');
  const showPanel = isCreating || selectedId !== null;

  return (
    <div className="flex h-full gap-0">
      {/* Left: list */}
      <div className="flex w-64 flex-shrink-0 flex-col border-r">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <h2 className="text-sm font-semibold">Templates</h2>
          <Button size="sm" variant="ghost" onClick={handleNewTemplate} title="New template">
            <Plus className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex-1 overflow-auto py-1">
          {listQuery.isLoading && (
            <div className="flex items-center justify-center py-8 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
            </div>
          )}
          {listQuery.isError && (
            <p className="px-3 py-4 text-xs text-destructive">Failed to load templates.</p>
          )}
          {listQuery.data?.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => handleSelect(t)}
              className={cn(
                'flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-accent/50',
                !isCreating && selectedId === t.id && 'bg-accent font-medium',
              )}
            >
              <FileText className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
              <span className="truncate">{t.name}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Right: editor */}
      {showPanel ? (
        <div className="flex flex-1 flex-col gap-4 overflow-auto p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">
              {isCreating ? 'New Template' : panelTitle}
            </h2>
            <div className="flex items-center gap-2">
              {!isCreating && selectedId !== null && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => deleteMut.mutate(selectedId)}
                  disabled={deleteMut.isPending}
                  className="text-destructive hover:text-destructive"
                  title="Delete template"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
              <Button onClick={handleSave} disabled={isSaving} size="sm">
                {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save
              </Button>
            </div>
          </div>

          {formError && (
            <div className="flex items-center gap-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <AlertCircle className="h-4 w-4 flex-shrink-0" />
              {formError}
            </div>
          )}

          {/* Template name */}
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-muted-foreground">
              Template name
            </label>
            <input
              className="rounded-md border bg-background px-3 py-2 text-sm outline-none ring-offset-background focus:ring-2 focus:ring-ring"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="예: AWS 파트너십 미팅 공유"
            />
          </div>

          {/* Email subject */}
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-muted-foreground">
              Email subject
            </label>
            <input
              className="rounded-md border bg-background px-3 py-2 text-sm outline-none ring-offset-background focus:ring-2 focus:ring-ring"
              value={form.subject_template}
              onChange={(e) =>
                setForm((f) => ({ ...f, subject_template: e.target.value }))
              }
              placeholder="예: [스마일샤크] {{고객사명}} 미팅 내용 공유드립니다"
            />
          </div>

          {/* TipTap body */}
          <div className="flex flex-col gap-1 flex-1">
            <label className="text-xs font-medium text-muted-foreground">
              Body
            </label>
            <TipTapEditor
              value={form.body_html_template}
              onChange={(html) =>
                setForm((f) => ({ ...f, body_html_template: html }))
              }
              className="flex-1"
            />
          </div>
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center text-muted-foreground">
          <div className="text-center">
            <FileText className="mx-auto mb-3 h-10 w-10 opacity-30" />
            <p className="text-sm">Select a template to edit, or create a new one.</p>
            <Button className="mt-4" size="sm" onClick={handleNewTemplate}>
              <Plus className="mr-2 h-4 w-4" />
              New Template
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
