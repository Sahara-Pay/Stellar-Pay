/**
 * @file apiKeyAuth.ts
 * @description Fastify plugin for API key authentication guard.
 *
 * This plugin provides an authentication guard that validates API keys
 * from Authorization: Bearer headers for read-only endpoints.
 * It ensures API keys are strictly restricted to GET requests and
 * validates organization access.
 */

import type { FastifyRequest, FastifyReply } from 'fastify';
import { ApiKeyService, type ApiKeyData } from '../services/apiKeyService.js';

// ─── Types ────────────────────────────────────────────────────────────────

declare module 'fastify' {
  interface FastifyRequest {
    apiKey?: ApiKeyData;
  }
}

// ─── Validation Hook ──────────────────────────────────────────────────────

const apiKeyService = new ApiKeyService();

export async function validateApiKey(request: FastifyRequest, reply: FastifyReply) {
  // Only apply to GET requests
  if (request.method !== 'GET') {
    return;
  }

  // Check for Authorization header
  const authHeader = request.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return reply.status(401).send({
      error: 'Unauthorized',
      message: 'API key required. Use Authorization: Bearer <api-key>',
    });
  }

  // Extract API key from Bearer token
  const apiKey = authHeader.replace('Bearer ', '').trim();
  if (!apiKey) {
    return reply.status(401).send({
      error: 'Unauthorized',
      message: 'Invalid API key format',
    });
  }

  // Validate the API key
  const apiKeyData = await apiKeyService.validateApiKey(apiKey);
  if (!apiKeyData) {
    return reply.status(401).send({
      error: 'Unauthorized',
      message: 'Invalid or inactive API key',
    });
  }

  // Attach API key data to request for later use
  request.apiKey = apiKeyData;
}
