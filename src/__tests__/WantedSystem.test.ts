import { describe, expect, it, vi } from 'vitest';
import { CommandBus } from '@/engine/CommandBus';
import {
  EVADE_SECONDS,
  STAR_THRESHOLDS,
  computeWantedStars,
  heatForStars,
} from '@/gameplay/WantedSystem';

describe('WantedSystem pursuit logic', () => {
  it('maps heat monotonically across 0 to 5 star thresholds', () => {
    expect(computeWantedStars(-10)).toBe(0);
    expect(computeWantedStars(0)).toBe(0);
    expect(computeWantedStars(STAR_THRESHOLDS[1] - 1)).toBe(0);
    expect(computeWantedStars(STAR_THRESHOLDS[1])).toBe(1);
    expect(computeWantedStars(STAR_THRESHOLDS[2])).toBe(2);
    expect(computeWantedStars(STAR_THRESHOLDS[3])).toBe(3);
    expect(computeWantedStars(STAR_THRESHOLDS[4])).toBe(4);
    expect(computeWantedStars(STAR_THRESHOLDS[5])).toBe(5);
    expect(computeWantedStars(999)).toBe(5);
  });

  it('round-trips heatForStars back to the exact star level', () => {
    for (const s of [0, 1, 2, 3, 4, 5] as const) {
      expect(computeWantedStars(heatForStars(s))).toBe(s);
    }
    expect(EVADE_SECONDS).toBeGreaterThanOrEqual(10);
  });

  it('dispatches wanted and prop-reset commands through CommandBus', () => {
    const bus = new CommandBus();
    const handler = vi.fn(() => undefined);
    bus.setHandler(handler);

    bus.dispatch({ type: 'SET_WANTED_LEVEL', stars: 3 });
    bus.dispatch({ type: 'ADD_WANTED_HEAT', amount: 25 });
    bus.dispatch({ type: 'CLEAR_WANTED' });
    bus.dispatch({ type: 'RESET_PROPS' });

    expect(handler).toHaveBeenCalledTimes(4);
    expect(handler).toHaveBeenNthCalledWith(1, { type: 'SET_WANTED_LEVEL', stars: 3 });
    expect(handler).toHaveBeenNthCalledWith(2, { type: 'ADD_WANTED_HEAT', amount: 25 });
    expect(handler).toHaveBeenNthCalledWith(3, { type: 'CLEAR_WANTED' });
    expect(handler).toHaveBeenNthCalledWith(4, { type: 'RESET_PROPS' });
  });
});
