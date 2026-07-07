import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Building2,
  Mail,
  Pencil,
  Phone,
  Plus,
  Star,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { api } from '@renderer/lib/api';
import { ApiError } from '@renderer/lib/HttpApiClient';
import { Button } from '@renderer/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@renderer/components/ui/card';
import { cn } from '@renderer/lib/utils';
import { CustomerFormDialog } from '@renderer/components/customers/CustomerFormDialog';
import {
  ContactFormDialog,
  type ContactFormInput,
} from '@renderer/components/customers/ContactFormDialog';
import { ConfirmDeleteDialog } from '@renderer/components/customers/ConfirmDeleteDialog';
import type {
  Contact,
  CreateContactInput,
  CreateCustomerInput,
  Customer,
  UpdateContactInput,
  UpdateCustomerInput,
} from '@shared/types';

const QK = {
  customers: ['customers'] as const,
  customer: (id: number) => ['customers', id] as const,
};

export function CustomersPage() {
  const qc = useQueryClient();

  const [selectedId, setSelectedId] = useState<number | null>(null);

  // Dialog state
  const [customerDialog, setCustomerDialog] = useState<{
    open: boolean;
    initial: Customer | null;
  }>({ open: false, initial: null });
  const [contactDialog, setContactDialog] = useState<{
    open: boolean;
    initial: Contact | null;
  }>({ open: false, initial: null });
  const [deleteCustomer, setDeleteCustomer] = useState<Customer | null>(null);
  const [deleteContact, setDeleteContact] = useState<Contact | null>(null);

  // 에러 상태는 컨텍스트별로 분리. 한 다이얼로그의 에러가 다른 다이얼로그를 오염시키지 않게.
  const [customerFormError, setCustomerFormError] = useState<string | null>(
    null,
  );
  const [contactFormError, setContactFormError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);

  const customersQuery = useQuery({
    queryKey: QK.customers,
    queryFn: () => api.customers.list(),
  });

  const customerQuery = useQuery({
    queryKey:
      selectedId !== null ? QK.customer(selectedId) : ['customers', 'none'],
    queryFn: () => api.customers.get(selectedId as number),
    enabled: selectedId !== null,
  });

  const createCustomer = useMutation({
    mutationFn: (input: CreateCustomerInput) => api.customers.create(input),
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: QK.customers });
      setSelectedId(created.id);
      setCustomerDialog({ open: false, initial: null });
      setCustomerFormError(null);
    },
    onError: (err: unknown) => setCustomerFormError(messageOf(err)),
  });

  const updateCustomer = useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: UpdateCustomerInput }) =>
      api.customers.update(id, patch),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: QK.customers });
      qc.invalidateQueries({ queryKey: QK.customer(updated.id) });
      setCustomerDialog({ open: false, initial: null });
      setCustomerFormError(null);
    },
    onError: (err: unknown) => setCustomerFormError(messageOf(err)),
  });

  const deleteCustomerMut = useMutation({
    mutationFn: (id: number) => api.customers.delete(id),
    onSuccess: (_, id) => {
      qc.invalidateQueries({ queryKey: QK.customers });
      if (selectedId === id) setSelectedId(null);
      setDeleteCustomer(null);
      setPageError(null);
    },
    onError: (err: unknown) => {
      setPageError(messageOf(err));
      setDeleteCustomer(null);
    },
  });

  const createContact = useMutation({
    mutationFn: (input: CreateContactInput) => api.contacts.create(input),
    onSuccess: () => {
      if (selectedId !== null) {
        qc.invalidateQueries({ queryKey: QK.customer(selectedId) });
      }
      setContactDialog({ open: false, initial: null });
      setContactFormError(null);
    },
    onError: (err: unknown) => setContactFormError(messageOf(err)),
  });

  const updateContact = useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: UpdateContactInput }) =>
      api.contacts.update(id, patch),
    onSuccess: () => {
      if (selectedId !== null) {
        qc.invalidateQueries({ queryKey: QK.customer(selectedId) });
      }
      setContactDialog({ open: false, initial: null });
      setContactFormError(null);
    },
    onError: (err: unknown) => setContactFormError(messageOf(err)),
  });

  const deleteContactMut = useMutation({
    mutationFn: (id: number) => api.contacts.delete(id),
    onSuccess: () => {
      if (selectedId !== null) {
        qc.invalidateQueries({ queryKey: QK.customer(selectedId) });
      }
      setDeleteContact(null);
      setPageError(null);
    },
    onError: (err: unknown) => {
      setPageError(messageOf(err));
      setDeleteContact(null);
    },
  });

  const customers = customersQuery.data ?? [];
  const detail = customerQuery.data ?? null;

  const handleCustomerSubmit = async (input: CreateCustomerInput) => {
    if (customerDialog.initial) {
      // CreateCustomerInput is structurally compatible with UpdateCustomerInput
      // (all fields of Update are optional supersets of Create's).
      await updateCustomer.mutateAsync({
        id: customerDialog.initial.id,
        patch: input,
      });
    } else {
      await createCustomer.mutateAsync(input);
    }
  };

  const handleContactSubmit = async (input: ContactFormInput) => {
    if (contactDialog.initial) {
      await updateContact.mutateAsync({
        id: contactDialog.initial.id,
        patch: input,
      });
    } else if (selectedId !== null) {
      await createContact.mutateAsync({ ...input, customer_id: selectedId });
    }
  };

  return (
    <div className="grid h-full grid-cols-[16rem_1fr] gap-6">
      {/* Sidebar: customer list */}
      <Card className="flex h-fit max-h-full flex-col overflow-hidden">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
          <CardTitle className="text-base">Customers</CardTitle>
          <Button
            size="sm"
            onClick={() => {
              setCustomerFormError(null);
              setCustomerDialog({ open: true, initial: null });
            }}
          >
            <Plus className="mr-1 h-4 w-4" />
            Add
          </Button>
        </CardHeader>
        <CardContent className="overflow-auto p-0">
          {customersQuery.isLoading ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">Loading…</p>
          ) : customers.length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">
              No customers yet. Click <strong>Add</strong> to register one.
            </p>
          ) : (
            <ul className="divide-y">
              {customers.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(c.id)}
                    className={cn(
                      'flex w-full items-center gap-2 px-4 py-3 text-left text-sm hover:bg-accent/50',
                      selectedId === c.id && 'bg-accent text-accent-foreground',
                    )}
                  >
                    <Building2 className="h-4 w-4 shrink-0" />
                    <span className="truncate">{c.company_name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Detail: selected customer + contacts */}
      <div className="space-y-4 overflow-auto">
        {pageError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="flex-1">{pageError}</div>
            <button
              type="button"
              onClick={() => setPageError(null)}
              className="text-xs underline opacity-70 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {selectedId === null ? (
          <Card>
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              Select a customer from the left, or add a new one.
            </CardContent>
          </Card>
        ) : customerQuery.isLoading ? (
          <Card>
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              Loading…
            </CardContent>
          </Card>
        ) : detail === null ? (
          <Card>
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              Customer not found.
            </CardContent>
          </Card>
        ) : (
          <>
            <Card>
              <CardHeader className="flex flex-row items-start justify-between space-y-0">
                <div>
                  <CardTitle>{detail.company_name}</CardTitle>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {[detail.domain, detail.aws_account_id]
                      .filter(Boolean)
                      .join(' · ') || 'No additional info'}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setCustomerFormError(null);
                      setCustomerDialog({ open: true, initial: detail });
                    }}
                  >
                    <Pencil className="mr-1 h-4 w-4" />
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => setDeleteCustomer(detail)}
                  >
                    <Trash2 className="mr-1 h-4 w-4" />
                    Delete
                  </Button>
                </div>
              </CardHeader>
              {detail.notes && (
                <CardContent>
                  <p className="text-sm">{detail.notes}</p>
                </CardContent>
              )}
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <CardTitle className="text-base">
                  Contacts ({detail.contacts.length})
                </CardTitle>
                <Button
                  size="sm"
                  onClick={() => {
                    setContactFormError(null);
                    setContactDialog({ open: true, initial: null });
                  }}
                >
                  <UserPlus className="mr-1 h-4 w-4" />
                  Add contact
                </Button>
              </CardHeader>
              <CardContent>
                {detail.contacts.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No contacts yet.
                  </p>
                ) : (
                  <ul className="divide-y">
                    {detail.contacts.map((c) => (
                      <li
                        key={c.id}
                        className="flex items-center justify-between gap-4 py-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-medium">{c.name}</span>
                            {c.is_primary && (
                              <Star
                                className="h-3.5 w-3.5 fill-yellow-400 text-yellow-400"
                                aria-label="primary"
                              />
                            )}
                            {c.role && (
                              <span className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                                {c.role}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center gap-3 text-xs text-muted-foreground">
                            <span className="flex items-center gap-1">
                              <Mail className="h-3 w-3" />
                              {c.email}
                            </span>
                            {c.phone && (
                              <span className="flex items-center gap-1">
                                <Phone className="h-3 w-3" />
                                {c.phone}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => {
                              setContactFormError(null);
                              setContactDialog({ open: true, initial: c });
                            }}
                            aria-label="Edit contact"
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => setDeleteContact(c)}
                            aria-label="Delete contact"
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>

      {/* Customer form */}
      <CustomerFormDialog
        open={customerDialog.open}
        onOpenChange={(open) =>
          setCustomerDialog((p) => ({ ...p, open }))
        }
        initial={customerDialog.initial}
        submitting={createCustomer.isPending || updateCustomer.isPending}
        errorMessage={customerFormError}
        onSubmit={handleCustomerSubmit}
      />

      {/* Contact form */}
      {selectedId !== null && (
        <ContactFormDialog
          open={contactDialog.open}
          onOpenChange={(open) =>
            setContactDialog((p) => ({ ...p, open }))
          }
          initial={contactDialog.initial}
          submitting={createContact.isPending || updateContact.isPending}
          errorMessage={contactFormError}
          onSubmit={handleContactSubmit}
        />
      )}

      {/* Delete confirmations */}
      <ConfirmDeleteDialog
        open={deleteCustomer !== null}
        onOpenChange={(open) => !open && setDeleteCustomer(null)}
        title="Delete customer?"
        description={
          deleteCustomer
            ? `"${deleteCustomer.company_name}" and all its contacts will be deleted. This cannot be undone.`
            : ''
        }
        pending={deleteCustomerMut.isPending}
        onConfirm={async () => {
          if (deleteCustomer) {
            await deleteCustomerMut.mutateAsync(deleteCustomer.id);
          }
        }}
      />

      <ConfirmDeleteDialog
        open={deleteContact !== null}
        onOpenChange={(open) => !open && setDeleteContact(null)}
        title="Delete contact?"
        description={
          deleteContact ? `"${deleteContact.name}" will be deleted.` : ''
        }
        pending={deleteContactMut.isPending}
        onConfirm={async () => {
          if (deleteContact) {
            await deleteContactMut.mutateAsync(deleteContact.id);
          }
        }}
      />
    </div>
  );
}

function messageOf(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return String(err);
}
