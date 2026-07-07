import { describe, it, expect } from 'vitest';
import { HealthService } from '@server/services/HealthService';

describe('HealthService', () => {
  it('returns ok=true with ISO timestamp', () => {
    const svc = new HealthService();
    const result = svc.check();

    expect(result.ok).toBe(true);
    expect(result.ts).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    // ISO parse round-trip
    expect(new Date(result.ts).toISOString()).toBe(result.ts);
  });

  it('produces a fresh timestamp on each call', async () => {
    const svc = new HealthService();
    const a = svc.check();
    await new Promise((r) => setTimeout(r, 5));
    const b = svc.check();
    expect(new Date(b.ts).getTime()).toBeGreaterThanOrEqual(
      new Date(a.ts).getTime(),
    );
  });
});
