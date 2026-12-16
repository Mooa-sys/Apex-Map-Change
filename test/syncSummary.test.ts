import { describe, expect, it } from 'vitest';
import { syncSummary } from '../src/renderer/src/language';

describe('sync summary', () => {
  const checked = new Date(2026, 11, 31, 16, 42);
  const updated = new Date(2026, 11, 31, 16, 4).toISOString();

  it('shows separate local check and publication times without repeating today', () => {
    expect(syncSummary('zh', checked.getTime(), checked.toISOString(), updated))
      .toBe('上次检查 16:42 · 数据更新 16:04');
    expect(syncSummary('en', checked.getTime(), checked.toISOString(), updated))
      .toBe('Checked 16:42 · Updated 16:04');
  });

  it('adds dates independently across local midnight', () => {
    const next = new Date(2027, 0, 1, 0, 1);
    expect(syncSummary('zh', next.getTime(), next.toISOString(), updated))
      .toBe('上次检查 00:01 · 数据更新 12/31 16:04');
    expect(syncSummary('en', next.getTime(), checked.toISOString(), updated))
      .toBe('Checked 12/31 16:42 · Updated 12/31 16:04');
  });

  it('does not infer a successful check from cached data or an unavailable schedule', () => {
    expect(syncSummary('zh', checked.getTime(), undefined, updated)).toBe('上次检查 — · 数据更新 16:04');
    expect(syncSummary('en', checked.getTime())).toBe('Schedule unavailable');
  });
});
