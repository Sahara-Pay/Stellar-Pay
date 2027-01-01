import { describe, it, expect } from 'vitest';
import { trpcClient } from '../client';

describe('trpc client', () => {
  it('imports and exposes a client proxy', () => {
    expect(trpcClient).toBeTruthy();
    expect(['object', 'function']).toContain(typeof trpcClient);
    expect(trpcClient.organization).toBeDefined();
  });
});
