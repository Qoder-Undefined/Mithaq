import { describe, it, expect } from 'vitest';
import { runOnce, type ClaimResult, type RunOnceStore } from '../../Backend/src/idempotency';

describe('runOnce claim race', () => {
  it('duplicate loser observes processedAt real or null and work runs once', async () => {
    let claimCount = 0;
    let resolveSecondClaim!: (result: ClaimResult) => void;
    const secondClaim = new Promise<ClaimResult>((resolve) => {
      resolveSecondClaim = resolve;
    });

    let workCalls = 0;
    const store: RunOnceStore = {
      async claim() {
        claimCount += 1;
        if (claimCount === 1) {
          return { claimed: true, processedAt: null };
        }
        return secondClaim;
      },
      async release() {},
      async markProcessed() {},
    };

    const work = async () => {
      workCalls += 1;
      return 'ok';
    };

    const firstCall = runOnce('same-key', work, store);
    const secondCall = runOnce('same-key', work, store);

    const firstOutcome = await firstCall;
    resolveSecondClaim({ claimed: false, processedAt: firstOutcome.processedAt });
    const secondOutcome = await secondCall;

    expect(workCalls).toBe(1);
    expect(firstOutcome).toMatchObject({ duplicate: false, value: 'ok' });
    expect(secondOutcome.duplicate).toBe(true);
    expect(
      secondOutcome.processedAt === null || typeof secondOutcome.processedAt === 'number',
    ).toBe(true);
  });

  it('releases the claim when work fails so the key can be retried', async () => {
    const releasedKeys: string[] = [];
    const store: RunOnceStore = {
      async claim() {
        return { claimed: true, processedAt: null };
      },
      release(key) {
        releasedKeys.push(key);
      },
      async markProcessed() {},
    };
    const workError = new Error('work failed');

    await expect(runOnce('retryable-key', () => Promise.reject(workError), store)).rejects.toBe(
      workError,
    );
    expect(releasedKeys).toEqual(['retryable-key']);
  });
});