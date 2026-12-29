import Approval from '../models/Approval.js';

const text = (value, max = 500) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

export default async function approvalRoutes(fastify) {
  fastify.get('/api/approvals', { preHandler: [fastify.authenticate] }, async () => {
    return Approval.find().sort({ createdAt: -1 });
  });

  fastify.post('/api/approvals', { preHandler: [fastify.authenticate] }, async (request, reply) => {
    const body = request.body || {};
    const amount = Math.round(Number(body.amount) * 100) / 100;
    const type = text(body.type, 80);
    const description = text(body.description);
    if (!type || !description) return reply.code(400).send({ error: 'Type and description are required' });
    if (!Number.isFinite(amount) || amount < 0) return reply.code(400).send({ error: 'Enter a valid amount' });
    const approval = await Approval.create({
      type, description, amount,
      priority: ['low', 'medium', 'high'].includes(body.priority) ? body.priority : 'medium',
      requestedBy: request.user.name || 'Staff', requestedById: request.user.id, status: 'pending',
    });
    return reply.code(201).send(approval);
  });

  fastify.patch(
    '/api/approvals/:id',
    { preHandler: [fastify.authenticate, fastify.requireRole('ceo', 'gm', 'finance')] },
    async (request, reply) => {
      const { status } = request.body || {};
      if (!['approved', 'rejected'].includes(status)) return reply.code(400).send({ error: 'Status must be approved or rejected' });
      const current = await Approval.findById(request.params.id);
      if (!current) return reply.code(404).send({ error: 'Approval not found' });
      if (current.status !== 'pending') return reply.code(409).send({ error: `This request was already ${current.status}` });
      if (request.user.role !== 'super_admin' && current.requestedById && String(current.requestedById) === request.user.id) {
        return reply.code(403).send({ error: 'You cannot decide your own request' });
      }
      const approval = await Approval.findOneAndUpdate({ _id: current._id, status: 'pending' }, { status, decidedBy: request.user.id, decidedAt: new Date() }, { new: true });
      if (!approval) return reply.code(409).send({ error: 'This request was just decided by someone else' });
      return approval;
    }
  );
}
