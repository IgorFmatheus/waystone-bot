import { describe, expect, it } from 'vitest';
import { msUntilHour } from './maintenance.service.js';

const HOUR = 60 * 60 * 1000;

describe('msUntilHour', () => {
  it('marca para hoje quando a hora ainda não passou, senão para amanhã', () => {
    expect(msUntilHour(new Date(2026, 11, 25, 4, 30), 6)).toBe(1.5 * HOUR);
    expect(msUntilHour(new Date(2026, 11, 25, 6, 0), 6)).toBe(24 * HOUR);
    expect(msUntilHour(new Date(2026, 11, 25, 23, 0), 6)).toBe(7 * HOUR);
  });
});
