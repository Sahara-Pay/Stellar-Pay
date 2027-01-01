import { describe, it, expect, vi, beforeEach } from 'vitest';
import Fastify from 'fastify';
import { Keypair } from '@stellar/stellar-sdk';

const { upsertMock, deleteMock, updateManyMock } = vi.hoisted(() => ({
  upsertMock: vi.fn(),
  deleteMock: vi.fn(),
  updateManyMock: vi.fn(),
}));

vi.mock('../../services/db.js', () => ({
  prisma: {
    maintainerNotification: {
      upsert: upsertMock,
      delete: deleteMock,
      updateMany: updateManyMock,
    },
  },
}));

import { notificationController } from '../notificationController.js';

describe('notificationController', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  async function buildApp() {
    const app = Fastify({ logger: false });
    app.post('/api/v1/notifications/preferences', notificationController.saveEmailPreference);
    app.delete('/api/v1/notifications/preferences', notificationController.deleteEmailPreference);
    app.get('/api/v1/notifications/unsubscribe', notificationController.unsubscribe);
    return app;
  }

  it('rejects missing or empty token on GET /unsubscribe without querying Prisma', async () => {
    const app = await buildApp();

    const missingRes = await app.inject({
      method: 'GET',
      url: '/api/v1/notifications/unsubscribe',
    });
    expect(missingRes.statusCode).toBe(400);
    expect(updateManyMock).not.toHaveBeenCalled();

    const blankRes = await app.inject({
      method: 'GET',
      url: '/api/v1/notifications/unsubscribe?token=%20%20',
    });
    expect(blankRes.statusCode).toBe(400);
    expect(updateManyMock).not.toHaveBeenCalled();

    await app.close();
  });

  it('unsubscribes matching maintainer when valid token is provided', async () => {
    updateManyMock.mockResolvedValueOnce({ count: 1 });
    const app = await buildApp();

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/notifications/unsubscribe?token=valid-unsubscribe-jwt',
    });

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(updateManyMock).toHaveBeenCalledWith({
      where: { unsubscribeToken: 'valid-unsubscribe-jwt' },
      data: { optIn: false },
    });

    await app.close();
  });

  it('validates payload schema and Ed25519 signature on POST and DELETE /preferences', async () => {
    upsertMock.mockResolvedValueOnce({});
    deleteMock.mockResolvedValueOnce({});
    const app = await buildApp();
    const keypair = Keypair.random();
    const message = 'Authorize Stellar-Pay notifications';
    const signature = keypair.sign(Buffer.from(message)).toString('base64');

    const badEmailRes = await app.inject({
      method: 'POST',
      url: '/api/v1/notifications/preferences',
      payload: {
        address: keypair.publicKey(),
        email: 'not-an-email',
        signature,
        message,
      },
    });
    expect(badEmailRes.statusCode).toBe(400);
    expect(upsertMock).not.toHaveBeenCalled();

    const badSigRes = await app.inject({
      method: 'POST',
      url: '/api/v1/notifications/preferences',
      payload: {
        address: keypair.publicKey(),
        email: 'dev@stellar-pay.io',
        signature: Keypair.random().sign(Buffer.from(message)).toString('base64'),
        message,
      },
    });
    expect(badSigRes.statusCode).toBe(401);
    expect(upsertMock).not.toHaveBeenCalled();

    const okRes = await app.inject({
      method: 'POST',
      url: '/api/v1/notifications/preferences',
      payload: {
        address: keypair.publicKey(),
        email: 'dev@stellar-pay.io',
        signature,
        message,
      },
    });
    expect(okRes.statusCode).toBe(200);
    expect(upsertMock).toHaveBeenCalledTimes(1);

    const delRes = await app.inject({
      method: 'DELETE',
      url: '/api/v1/notifications/preferences',
      payload: {
        address: keypair.publicKey(),
        signature,
        message,
      },
    });
    expect(delRes.statusCode).toBe(200);
    expect(deleteMock).toHaveBeenCalledWith({
      where: { walletAddress: keypair.publicKey() },
    });

    await app.close();
  });
});
