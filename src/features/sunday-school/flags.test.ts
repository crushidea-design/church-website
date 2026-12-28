import { afterEach, describe, expect, it, vi } from 'vitest';
import { watchSchoolFlag } from './flags';

const listener = vi.hoisted(() => ({
  stop: vi.fn(),
  next: (_enabled: boolean) => {},
  fail: () => {},
}));
vi.mock('../../lib/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(),
  onSnapshot: (_ref: unknown, next: (doc: unknown) => void, fail: () => void) => {
    listener.next = enabled => next({ data: () => ({ sunday_school_2027: enabled }) });
    listener.fail = fail;
    return listener.stop;
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
  listener.stop.mockClear();
});

describe('school first visit', () => {
  it('can show a public page early and still follows later changes', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    const update = vi.fn();
    const stop = watchSchoolFlag(update, Promise.resolve(true));
    await Promise.resolve();
    expect(update).toHaveBeenCalledWith(true);
    listener.next(false);
    expect(update).toHaveBeenLastCalledWith(false);
    listener.next(true);
    expect(update).toHaveBeenLastCalledWith(true);
    stop();
    expect(listener.stop).toHaveBeenCalledOnce();
  });

  it.each(['off', 'failed', 'expired'])('waits for the listener when the quick read is %s', async state => {
    vi.spyOn(performance, 'now').mockReturnValue(state === 'expired' ? 5001 : 1000);
    const update = vi.fn();
    const stop = watchSchoolFlag(update, state === 'failed' ? Promise.reject() : Promise.resolve(state !== 'off'));
    await Promise.resolve();
    expect(update).not.toHaveBeenCalled();
    listener.next(true);
    expect(update).toHaveBeenCalledWith(true);
    stop();
  });

  it.each(['snapshot', 'error', 'unmount'])('ignores late success after %s', async state => {
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const update = vi.fn();
    const stop = watchSchoolFlag(update, Promise.resolve(true));
    if (state === 'snapshot') listener.next(false);
    else if (state === 'error') listener.fail();
    else stop();
    await Promise.resolve();
    expect(update.mock.calls).toEqual(state === 'unmount' ? [] : [[false]]);
    if (state !== 'unmount') stop();
  });
});
