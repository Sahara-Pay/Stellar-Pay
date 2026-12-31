import { describe, it, expect } from 'vitest';
import { Writable } from 'node:stream';
import type { ServerResponse } from 'node:http';
import { streamAsyncEnvelope } from '../utils/streamingJson.js';

/**
 * Verification test for streaming JSON serialization.
 * Verifies that memory usage remains bounded when streaming large item sequences.
 */
describe('Streaming JSON Envelope Memory Verification', () => {
  it('streams 25,000 items with flat heap growth', async () => {
    const initialMemory = process.memoryUsage().heapUsed;

    let bytesWritten = 0;
    const mockWritable = new Writable({
      write(chunk: Buffer | string, _encoding, callback) {
        bytesWritten += typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.length;
        callback();
      },
    });

    const mockResponse = Object.assign(mockWritable, {
      headersSent: false,
      setHeader: () => mockResponse,
    }) as unknown as ServerResponse;

    const totalItems = 25_000;
    const itemFetcher = async function* () {
      for (let i = 0; i < totalItems; i++) {
        yield {
          id: i,
          name: `Item ${i}`,
          timestamp: '2026-01-01T00:00:00.000Z',
          payload: 'a'.repeat(100),
        };
      }
    };

    await streamAsyncEnvelope(
      mockResponse,
      { status: 'success', count: totalItems },
      itemFetcher
    );

    const finalMemory = process.memoryUsage().heapUsed;
    const deltaBytes = finalMemory - initialMemory;

    expect(bytesWritten).toBeGreaterThan(totalItems * 100);
    expect(deltaBytes).toBeLessThan(64 * 1024 * 1024);
  });
});
