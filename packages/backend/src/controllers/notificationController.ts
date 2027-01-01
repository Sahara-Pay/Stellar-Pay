import { FastifyRequest, FastifyReply } from 'fastify';
import { Keypair } from '@stellar/stellar-sdk';
import { z } from 'zod';
import { prisma } from '../services/db.js';
import { JWT_SECRET } from '../config/env.js';
import jwt from 'jsonwebtoken';

const SaveEmailPreferenceSchema = z.object({
  address: z.string().trim().startsWith('G').length(56),
  email: z.string().trim().email().max(254),
  signature: z.string().min(1),
  message: z.string().min(1).max(1024),
});

const DeleteEmailPreferenceSchema = z.object({
  address: z.string().trim().startsWith('G').length(56),
  signature: z.string().min(1),
  message: z.string().min(1).max(1024),
});

const UnsubscribeQuerySchema = z.object({
  token: z.string().trim().min(1),
});

export const notificationController = {
  /**
   * Securely save email preference using a cryptographic signature.
   */
  async saveEmailPreference(request: FastifyRequest, reply: FastifyReply) {
    const parsed = SaveEmailPreferenceSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'Bad Request',
        message: 'Invalid notification preference payload.',
        details: parsed.error.issues,
      });
    }
    const { address, email, signature, message } = parsed.data;

    try {
      // 1. Verify the signature to prove wallet ownership
      const keypair = Keypair.fromPublicKey(address);
      const isValid = keypair.verify(Buffer.from(message), Buffer.from(signature, 'base64'));

      if (!isValid) {
        return reply.status(401).send({ error: 'Unauthorized', message: 'Invalid signature provided.' });
      }

      // 2. Generate an unsubscribe token (for GDPR compliance)
      const unsubscribeToken = jwt.sign({ address }, JWT_SECRET, { expiresIn: '10y' });

      // 3. Upsert into database (Hard delete/GDPR compliance enabled)
      await prisma.maintainerNotification.upsert({
        where: { walletAddress: address },
        update: { email, optIn: true, unsubscribeToken },
        create: { walletAddress: address, email, optIn: true, unsubscribeToken },
      });

      return reply.send({ success: true, message: 'Notification preferences saved.' });
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Internal Server Error' });
    }
  },

  /**
   * GDPR Compliance: Hard delete email data.
   */
  async deleteEmailPreference(request: FastifyRequest, reply: FastifyReply) {
    const parsed = DeleteEmailPreferenceSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'Bad Request',
        message: 'Invalid delete preference payload.',
        details: parsed.error.issues,
      });
    }
    const { address, signature, message } = parsed.data;

    const keypair = Keypair.fromPublicKey(address);
    if (!keypair.verify(Buffer.from(message), Buffer.from(signature, 'base64'))) {
      return reply.status(401).send({ error: 'Unauthorized' });
    }

    await prisma.maintainerNotification.delete({
      where: { walletAddress: address },
    });

    return reply.send({ success: true, message: 'Data purged successfully.' });
  },

  /**
   * Handle one-click unsubscribe via token.
   */
  async unsubscribe(request: FastifyRequest, reply: FastifyReply) {
    const parsed = UnsubscribeQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.status(400).send('Invalid unsubscribe token.');
    }
    const { token } = parsed.data;

    try {
      await prisma.maintainerNotification.updateMany({
        where: { unsubscribeToken: token },
        data: { optIn: false },
      });

      return reply.type('text/html').send('<h1>You have been successfully unsubscribed.</h1>');
    } catch {
      return reply.status(400).send('Invalid unsubscribe token.');
    }
  },
};
