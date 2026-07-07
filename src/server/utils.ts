/**
 * 서비스 공통 유틸. CustomerService/ContactService가 공유한다.
 */

import type { Contact } from '@shared/types';

export interface ContactRow {
  id: number;
  customer_id: number;
  name: string;
  email: string;
  role: string | null;
  phone: string | null;
  is_primary: boolean;
  created_at: string;
  updated_at: string;
}

export function rowToContact(row: ContactRow): Contact {
  // Postgres BOOLEAN → JS boolean 그대로.
  return { ...row, is_primary: Boolean(row.is_primary) };
}

/**
 * 입력 문자열을 trim하고, 비어있거나 null/undefined면 null을 반환.
 * 데이터 저장 시 "빈 문자열"과 "값 없음"을 단일하게 null로 통일하기 위해 사용.
 */
export function trimmedOrNull(v: string | null | undefined): string | null {
  if (v === undefined || v === null) return null;
  const trimmed = v.trim();
  return trimmed.length === 0 ? null : trimmed;
}
