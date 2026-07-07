import { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@renderer/components/ui/dialog';
import { Button } from '@renderer/components/ui/button';
import { Input } from '@renderer/components/ui/input';
import { Label } from '@renderer/components/ui/label';
import type { Customer, CreateCustomerInput } from '@shared/types';

/**
 * 폼은 항상 회사명(company_name)을 채워서 제출한다.
 * 그래서 onSubmit의 입력은 CreateCustomerInput으로 통일한다 —
 * 호출자가 수정 모드면 이 값을 UpdateCustomerInput으로 받는다(구조적 서브타입).
 */
export interface CustomerFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: Customer | null;
  onSubmit: (input: CreateCustomerInput) => Promise<void>;
  submitting?: boolean;
  errorMessage?: string | null;
}

/**
 * 회사 생성/수정 폼.
 *
 * `initial`이 주어지면 수정 모드, 없으면 생성 모드.
 * 호출자가 `onSubmit`을 처리하며, 호출자가 다이얼로그 닫기를 결정한다.
 */
export function CustomerFormDialog({
  open,
  onOpenChange,
  initial,
  onSubmit,
  submitting,
  errorMessage,
}: CustomerFormDialogProps) {
  const [companyName, setCompanyName] = useState('');
  const [domain, setDomain] = useState('');
  const [awsAccountId, setAwsAccountId] = useState('');
  const [notes, setNotes] = useState('');

  // 다이얼로그가 열릴 때 + initial id가 바뀔 때만 리셋한다.
  // 객체 reference 대신 id에 의존해 중간에 부모가 새 객체를 만들어도 폼이 흔들리지 않게 함.
  useEffect(() => {
    if (!open) return;
    setCompanyName(initial?.company_name ?? '');
    setDomain(initial?.domain ?? '');
    setAwsAccountId(initial?.aws_account_id ?? '');
    setNotes(initial?.notes ?? '');
  }, [open, initial?.id]);

  const isEdit = !!initial;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmit({
      company_name: companyName,
      domain: domain || null,
      aws_account_id: awsAccountId || null,
      notes: notes || null,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit customer' : 'Add customer'}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? 'Update the company information.'
              : 'Register a new customer company.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="company_name">
              Company name <span className="text-destructive">*</span>
            </Label>
            <Input
              id="company_name"
              required
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="이브이앤솔루션"
              autoFocus
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="domain">Domain</Label>
              <Input
                id="domain"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                placeholder="evnsolution.com"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="aws_account_id">AWS account ID</Label>
              <Input
                id="aws_account_id"
                value={awsAccountId}
                onChange={(e) => setAwsAccountId(e.target.value)}
                placeholder="123456789012"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="notes">Notes</Label>
            <Input
              id="notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="자유 메모"
            />
          </div>

          {errorMessage && (
            <p className="text-sm text-destructive" role="alert">
              {errorMessage}
            </p>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Saving…' : isEdit ? 'Save' : 'Create'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
