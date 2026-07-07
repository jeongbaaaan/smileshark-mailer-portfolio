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
import type { Contact, CreateContactInput } from '@shared/types';

/**
 * 폼은 항상 name + email을 채워 제출. customer_id는 호출자가 주입한다.
 * onSubmit 입력은 CreateContactInput에서 customer_id를 뺀 형태.
 */
export type ContactFormInput = Omit<CreateContactInput, 'customer_id'>;

export interface ContactFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: Contact | null;
  onSubmit: (input: ContactFormInput) => Promise<void>;
  submitting?: boolean;
  errorMessage?: string | null;
}

export function ContactFormDialog({
  open,
  onOpenChange,
  initial,
  onSubmit,
  submitting,
  errorMessage,
}: ContactFormDialogProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('');
  const [phone, setPhone] = useState('');
  const [isPrimary, setIsPrimary] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? '');
    setEmail(initial?.email ?? '');
    setRole(initial?.role ?? '');
    setPhone(initial?.phone ?? '');
    setIsPrimary(initial?.is_primary ?? false);
  }, [open, initial?.id]);

  const isEdit = !!initial;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmit({
      name,
      email,
      role: role || null,
      phone: phone || null,
      is_primary: isPrimary,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit contact' : 'Add contact'}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? 'Update contact information.'
              : 'Register a new contact under this customer.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="contact_name">
                Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="contact_name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="이지인"
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="contact_email">
                Email <span className="text-destructive">*</span>
              </Label>
              <Input
                id="contact_email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="jiin@evnsolution.com"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="contact_role">Role</Label>
              <Input
                id="contact_role"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="팀장"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="contact_phone">Phone</Label>
              <Input
                id="contact_phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="010-1234-5678"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={isPrimary}
              onChange={(e) => setIsPrimary(e.target.checked)}
              className="h-4 w-4 rounded border-input"
            />
            Primary contact for this company
          </label>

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
