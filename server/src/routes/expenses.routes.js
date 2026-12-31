import Expense from '../models/Expense.js';

const APPROVERS = ['ceo', 'gm', 'finance', 'accountant', 'branch'];
const text = (value, max = 500) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

export default async function expenseRoutes(fastify) {
  fastify.get('/api/expenses', { preHandler: [fastify.authenticate] }, async (request) => {
    return Expense.find(fastify.scopeFilter(request, 'branchRef', 'outlet')).sort({ createdAt: -1 });
  });

  fastify.post('/api/expenses', { preHandler: [fastify.authenticate] }, async (request, reply) => {
    const body = request.body || {};
    const isCompanyWide = ['super_admin', 'ceo', 'gm'].includes(request.user.role);
    const branchRef = isCompanyWide ? (body.branchRef || request.user.branchIds?.[0]) : request.user.branchIds?.[0];
    const outlet = isCompanyWide ? (body.outlet || request.user.outletIds?.[0]) : request.user.outletIds?.[0];
    if (!isCompanyWide && (!branchRef || !outlet)) return reply.code(400).send({ error: 'A branch and outlet assignment are required' });
    const amount = Math.round(Number(body.amount) * 100) / 100;
    const description = text(body.description);
    const category = text(body.category, 80);
    if (!description || !category) return reply.code(400).send({ error: 'Description and category are required' });
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) return reply.code(400).send({ error: 'Enter an amount greater than zero' });
    // Every new expense waits for approval, whatever the request claims.
    const expense = await Expense.create({
      description, amount, category, branch: text(body.branch, 120) || undefined, hasReceipt: body.hasReceipt === true,
      branchRef: branchRef || undefined, outlet: outlet || undefined,
      submittedBy: request.user.name, submittedById: request.user.id, status: 'pending',
    });
    return reply.code(201).send(expense);
  });

  fastify.patch('/api/expenses/:id', { preHandler: [fastify.authenticate, fastify.requirePermission('expenses.manage', ...APPROVERS)] }, async (request, reply) => {
    const { status } = request.body || {};
    if (!['approved', 'rejected'].includes(status)) return reply.code(400).send({ error: 'Status must be approved or rejected' });
    const expense = await Expense.findOne({ _id: request.params.id, ...fastify.scopeFilter(request, 'branchRef', 'outlet') });
    if (!expense) return reply.code(404).send({ error: 'Expense not found' });
    if (expense.status !== 'pending') return reply.code(409).send({ error: `This expense was already ${expense.status}` });
    const owner = ['super_admin', 'ceo'].includes(request.user.role);
    if (!owner && expense.submittedById && String(expense.submittedById) === request.user.id) {
      return reply.code(403).send({ error: 'You cannot approve or reject your own expense' });
    }
    // Conditional update: two people deciding at the same moment cannot both win.
    const decided = await Expense.findOneAndUpdate({ _id: expense._id, status: 'pending' }, { status, decidedBy: request.user.id, decidedAt: new Date() }, { new: true });
    if (!decided) return reply.code(409).send({ error: 'This expense was just decided by someone else' });
    return decided;
  });
}
