import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from './index';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** 통합 Postgres 스키마 파일 경로 (테스트 헬퍼도 참조). */
export const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

export function readSchemaSql(): string {
  return readFileSync(SCHEMA_PATH, 'utf-8');
}

/**
 * 스키마 + 시드를 idempotent하게 적용(ADR-0015).
 * `CREATE TABLE IF NOT EXISTS` + `INSERT ... ON CONFLICT DO NOTHING`이라 반복 호출 안전.
 */
export async function initSchema(db: Db): Promise<void> {
  await db.exec(readSchemaSql());
}
