# tRPC Architecture in Stellar-Pay

This document describes the end-to-end type-safe API layer connecting the Next.js frontend and Fastify backend in the Stellar-Pay monorepo.

## Overview

tRPC provides compile-time type safety between `@stellar-pay/frontend` and `@stellar-pay/backend` without code generation, alongside differential synchronization (RFC 6902 JSON Patch) and Redis-backed token-bucket rate limiting.

## Architecture

### Backend (`packages/backend/src/trpc/`)

- **Router** (`router.ts`, `webhookRouter.ts`): Defines all tRPC procedures, input Zod schemas, and context types.
- **Server** (`server.ts`): Fastify route integration, query complexity validation, differential synchronization (`diff.ts`), and Redis state-hash caching.
- **Rate Limiting** (`tokenBucketMiddleware.ts`): Pre-handler middleware enforcing route-weighted Redis token-bucket quotas.
- **Security** (`securityMiddleware.ts`): Input sanitization and AST-based XSS/injection filtering.

### Frontend (`packages/frontend/src/trpc/`)

- **Client** (`client.ts`): Configures the tRPC client with a differential sync link (`diff.ts`) that sends `x-state-hash` headers and reconstructs patched payloads transparently.
- **Provider** (`provider.tsx`): Wraps the Next.js App Router with React Query and tRPC context.
- **Hooks** (`src/hooks/useTRPCQuery.ts`): Typed React Query hooks for organizations, contract status, analytics, and stats.

## Differential Synchronization

Query responses are hashed using deterministic serialization (`cyrb53`). Clients pass their last known `x-state-hash`:

1. **`no_change`**: Hashes match; the backend returns a minimal envelope with no payload duplication.
2. **`diff`**: Prior state is cached in Redis; the backend returns an RFC 6902 JSON Patch delta.
3. **`full`**: Initial query or cache miss; the backend returns the full typed payload and new hash.
