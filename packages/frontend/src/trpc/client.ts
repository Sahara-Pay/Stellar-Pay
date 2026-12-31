/**
 * @file client.ts
 * @description tRPC client configuration for the Stellar-Pay frontend, with differential synchronization link.
 */

import { createTRPCProxyClient, httpLink, splitLink, wsLink, createWSClient, type TRPCLink } from '@trpc/client';
import { observable } from '@trpc/server/observable';
import type { AppRouter } from '@backend/trpc/router';
import { applyPatch } from './diff';

// Client-side cache to hold the last known states and their hashes
const clientStateCache: Record<string, { hash: string; data: unknown }> = {};

interface DiffEnvelope {
  status: 'no_change' | 'diff' | 'full';
  hash: string;
  data?: unknown;
  patch?: import('./diff').PatchOperation[];
}

/**
 * Custom tRPC link that handles differential synchronization by tracking state hashes,
 * appending the 'x-state-hash' header to requests, and applying RFC 6902 JSON patches to responses.
 */
export const diffSyncLink: TRPCLink<AppRouter> = () => {
  return ({ next, op }) => {
    return observable((observer) => {
      // Determine a unique cache key based on procedure path and input parameters
      const cacheKey = `${op.path}:${JSON.stringify(op.input)}`;
      const cached = clientStateCache[cacheKey];
      
      // If we have a last known state for this query, append the state hash header
      if (cached) {
        const existingHeaders =
          op.context && typeof op.context['headers'] === 'object' && op.context['headers'] !== null
            ? (op.context['headers'] as Record<string, string>)
            : {};
        op.context = {
          ...op.context,
          headers: {
            ...existingHeaders,
            'x-state-hash': cached.hash,
          },
        };
      }
      
      return next(op).subscribe({
        next(value) {
          const res = value.result;
          
          if (res && 'data' in res && res.data && typeof res.data === 'object' && 'status' in res.data) {
            const envelope = res.data as DiffEnvelope;
            const mutableRes = res as { data: unknown };
            
            if (envelope.status === 'no_change') {
              if (cached) {
                // Reconstruct the response with cached data
                mutableRes.data = cached.data;
              }
            } else if (envelope.status === 'diff') {
              if (cached && envelope.patch) {
                // Apply the patch to the old state to get the new state
                const newData = applyPatch(cached.data, envelope.patch);
                // Update client cache
                clientStateCache[cacheKey] = { hash: envelope.hash, data: newData };
                mutableRes.data = newData;
              }
            } else if (envelope.status === 'full') {
              // Store the new state in cache
              clientStateCache[cacheKey] = { hash: envelope.hash, data: envelope.data };
              mutableRes.data = envelope.data;
            }
          }
          
          observer.next(value);
        },
        error(err) {
          observer.error(err);
        },
        complete() {
          observer.complete();
        },
      });
    });
  };
};

// Get the backend URL from environment variables
const getBaseUrl = () => {
  if (typeof window !== 'undefined') {
    // Browser should use relative URL
    return '';
  }
  
  // Server-side rendering should use the backend URL
  if (process.env.NEXT_PUBLIC_BACKEND_URL) {
    return process.env.NEXT_PUBLIC_BACKEND_URL.replace('/api/v1/contract', '');
  }
  
  // Default to localhost for development
  return 'http://localhost:3001';
};

const getWsUrl = () => {
  if (typeof window !== 'undefined') {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return process.env.NEXT_PUBLIC_WS_URL || (protocol + '//localhost:3002');
  }
  return process.env.NEXT_PUBLIC_WS_URL || 'ws://localhost:3002';
};

const wsClient = typeof window !== 'undefined'
  ? createWSClient({ url: getWsUrl() })
  : null;

// Create the tRPC client
export const trpcClient = createTRPCProxyClient<AppRouter>({
  links: [
    diffSyncLink,
    splitLink({
      condition: (op) => op.type === 'subscription',
      true: wsLink({ client: wsClient! }),
      false: httpLink({
        url: `${getBaseUrl()}/trpc`,
        headers: () => {
          return {};
        },
      }),
    }),
  ],
});

// Export the client for use in components
export default trpcClient;
