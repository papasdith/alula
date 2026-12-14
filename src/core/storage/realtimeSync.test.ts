import { beforeEach, describe, expect, it } from 'vitest';
import {
  enqueueLatestWrite,
  isLocalWriteFresh,
  resetWriteQueueForTest,
} from './realtimeSync';

describe('realtimeSync write queue', () => {
  beforeEach(() => {
    resetWriteQueueForTest();
  });

  it('serializes writes per key and coalesces intermediate snapshots (latest-wins)', async () => {
    const executed: number[] = [];
    let releaseFirst!: () => void;

    const p1 = enqueueLatestWrite('student-layer:s1:p1', async () => {
      executed.push(1);
      await new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
    });

    // While write 1 is in-flight, queue writes 2, 3, 4; only write 4 should run next
    const p2 = enqueueLatestWrite('student-layer:s1:p1', async () => {
      executed.push(2);
    });
    const p3 = enqueueLatestWrite('student-layer:s1:p1', async () => {
      executed.push(3);
    });
    const p4 = enqueueLatestWrite('student-layer:s1:p1', async () => {
      executed.push(4);
    });

    expect(isLocalWriteFresh('student-layer:s1:p1')).toBe(true);
    expect(executed).toEqual([1]);

    releaseFirst();
    await Promise.all([p1, p2, p3, p4]);

    expect(executed).toEqual([1, 4]);
    expect(isLocalWriteFresh('student-layer:s1:p1', 5000)).toBe(true);
    expect(isLocalWriteFresh('student-layer:other', 5000)).toBe(false);
  });

  it('continues draining subsequent writes even if an earlier write rejects', async () => {
    const executed: string[] = [];
    let rejectFirst!: (err: Error) => void;

    const p1 = enqueueLatestWrite('feedback-layer:s1:p1', async () => {
      executed.push('first');
      await new Promise<void>((_, reject) => {
        rejectFirst = reject;
      });
    });

    const p2 = enqueueLatestWrite('feedback-layer:s1:p1', async () => {
      executed.push('second');
    });

    rejectFirst(new Error('network blip'));

    await expect(p1).rejects.toThrow('network blip');
    await expect(p2).resolves.toBeUndefined();
    expect(executed).toEqual(['first', 'second']);
  });
});
