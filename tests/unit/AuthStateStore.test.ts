import { describe, it, expect } from 'vitest';
import { AuthStateStore } from '@server/infra/oauth/AuthStateStore';

describe('AuthStateStore', () => {
  it('stores and takes back the verifier', () => {
    const s = new AuthStateStore();
    s.put('state-1', 'verifier-A');
    expect(s.size()).toBe(1);
    const entry = s.take('state-1');
    expect(entry?.verifier).toBe('verifier-A');
    expect(s.size()).toBe(0);
  });

  it('returns null for unknown state', () => {
    const s = new AuthStateStore();
    expect(s.take('never-existed')).toBeNull();
  });

  it('take is single-use even on rapid calls', () => {
    const s = new AuthStateStore();
    s.put('s', 'v');
    expect(s.take('s')?.verifier).toBe('v');
    expect(s.take('s')).toBeNull();
  });

  it('drops entries older than TTL', () => {
    let t = 1_000_000;
    const s = new AuthStateStore({ ttlMs: 5_000, now: () => t });
    s.put('s', 'v');
    t += 6_000;
    expect(s.take('s')).toBeNull();
  });

  it('keeps entries within TTL', () => {
    let t = 1_000_000;
    const s = new AuthStateStore({ ttlMs: 5_000, now: () => t });
    s.put('s', 'v');
    t += 4_999;
    expect(s.take('s')?.verifier).toBe('v');
  });

  it('sweep() removes expired entries without affecting fresh ones', () => {
    let t = 1_000_000;
    const s = new AuthStateStore({ ttlMs: 5_000, now: () => t });
    s.put('old', 'v1');
    t += 6_000;
    s.put('fresh', 'v2');
    s.sweep();
    expect(s.size()).toBe(1);
    expect(s.take('fresh')?.verifier).toBe('v2');
  });
});
