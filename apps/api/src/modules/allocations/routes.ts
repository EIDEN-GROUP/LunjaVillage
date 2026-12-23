import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  ALLOCATION_DEFAULT_RANGE_DAYS,
  ALLOCATION_MAX_RANGE_DAYS,
  ALLOCATION_TRANSFER_STATUSES,
  allocationBoardQuerySchema,
  allocationPlanDeleteSchema,
  allocationPlanSchema,
  allocationSettingsUpdateSchema,
  allocationTransferApproveSchema,
  allocationTransferCreateSchema,
  allocationTransferRejectSchema,
} from '@lunja/contracts';
import { getPool } from '../../db/pool.js';
import { requireAuth, requirePermission, sessionOf } from '../../lib/auth.js';
import { Errors } from '../../lib/errors.js';
import { ok, parse } from '../../lib/http.js';
import { addDays, daysBetween, todayInTz } from '../../lib/time.js';
import {
  approveTransfer,
  disableAllocationPlan,
  getAllocationBoard,
  getAllocationSettings,
  getAllocationSuggestions,
  listTransfers,
  proposeTransfer,
  rejectTransfer,
  setAllocationPlan,
  updateAllocationSettings,
  type AllocationActor,
} from '../../lib/allocations.js';

/**
 * Operating Model B — channel allocation pools, pace alerts and transfer approvals (Team Guide phase 3).
 *
 * Permissions: `allocations:read` (board, suggestions, transfers, settings), `allocations:write` (plan, settings,
 * propose), `allocations:approve` (approve / reject a proposed transfer). Transfers above the configured threshold
 * additionally require a General Manager or Owner role. No automatic transfers exist: nothing moves without approval.
 */

const transferListQuerySchema = z.object({
  status: z.enum(ALLOCATION_TRANSFER_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

function actorOf(request: FastifyRequest): AllocationActor {
  const user = sessionOf(request);
  return { id: user.id, email: user.email, roles: user.roles };
}

function resolveRange(request: FastifyRequest, q: { from?: string; to?: string }, maxDays: number): { from: string; to: string } {
  const user = sessionOf(request);
  const from = q.from ?? todayInTz(user.property.timezone);
  const to = q.to ?? addDays(from, Math.min(ALLOCATION_DEFAULT_RANGE_DAYS, maxDays));
  if (from >= to) throw Errors.validation([{ path: 'to', message: 'The end date must be after the start date' }]);
  if (daysBetween(from, to) > maxDays) throw Errors.validation([{ path: 'to', message: `Ranges are limited to ${maxDays} nights` }]);
  return { from, to };
}

export async function allocationsRoutes(app: FastifyInstance): Promise<void> {
  /** Board: every (date, category) with sellable capacity, pools (allocated/booked/held/free), pace level, alerts. */
  app.get('/allocations/board', { preHandler: [requireAuth, requirePermission('allocations:read')] }, async (request) => {
    const user = sessionOf(request);
    const q = parse(allocationBoardQuerySchema, request.query ?? {});
    const { from, to } = resolveRange(request, q, ALLOCATION_MAX_RANGE_DAYS);
    return ok(await getAllocationBoard(getPool(), user.property.id, { from, to, unitTypeId: q.unitTypeId ?? null }));
  });

  app.get('/allocations/settings', { preHandler: [requireAuth, requirePermission('allocations:read')] }, async (request) => {
    const user = sessionOf(request);
    return ok(await getAllocationSettings(getPool(), user.property.id));
  });

  /** Policy: kill switch (transfersEnabled), large-transfer threshold, direct safety stock and 70/85/95 thresholds. */
  app.patch('/allocations/settings', { preHandler: [requireAuth, requirePermission('allocations:write')] }, async (request) => {
    const user = sessionOf(request);
    const input = parse(allocationSettingsUpdateSchema, request.body ?? {});
    return ok(await updateAllocationSettings(getPool(), user.property.id, actorOf(request), input));
  });

  /** Set the pool plan for a category and date range — switches those category-dates to allocated mode. */
  app.put('/allocations/plan', { preHandler: [requireAuth, requirePermission('allocations:write')] }, async (request) => {
    const user = sessionOf(request);
    const input = parse(allocationPlanSchema, request.body ?? {});
    return ok(await setAllocationPlan(getPool(), user.property.id, actorOf(request), input));
  });

  /** Disable allocation mode for a category and date range (those nights go back to shared inventory). */
  app.delete('/allocations/plan', { preHandler: [requireAuth, requirePermission('allocations:write')] }, async (request) => {
    const user = sessionOf(request);
    const input = parse(allocationPlanDeleteSchema, request.body ?? {});
    return ok(await disableAllocationPlan(getPool(), user.property.id, actorOf(request), input));
  });

  /** Transfer suggestions for pools at/above the suggestion threshold that have a donor pool with spare free units. */
  app.get('/allocations/suggestions', { preHandler: [requireAuth, requirePermission('allocations:read')] }, async (request) => {
    const user = sessionOf(request);
    const q = parse(allocationBoardQuerySchema, request.query ?? {});
    const { from, to } = resolveRange(request, q, ALLOCATION_MAX_RANGE_DAYS);
    const suggestions = await getAllocationSuggestions(getPool(), user.property.id, { from, to, unitTypeId: q.unitTypeId ?? null });
    return ok(suggestions, { total: suggestions.length });
  });

  app.get('/allocations/transfers', { preHandler: [requireAuth, requirePermission('allocations:read')] }, async (request) => {
    const user = sessionOf(request);
    const q = parse(transferListQuerySchema, request.query ?? {});
    const transfers = await listTransfers(getPool(), user.property.id, { status: q.status, limit: q.limit });
    return ok(transfers, { total: transfers.length });
  });

  /** Step 1–2: calculate free units (keeping the direct safety stock) and record a proposal for approval. */
  app.post('/allocations/transfers', { preHandler: [requireAuth, requirePermission('allocations:write')] }, async (request, reply) => {
    const user = sessionOf(request);
    const input = parse(allocationTransferCreateSchema, request.body ?? {});
    const transfer = await proposeTransfer(getPool(), user.property.id, actorOf(request), input);
    return reply.status(201).send(ok(transfer));
  });

  /** Step 3–5: approve (accept / edit / reject), update both pools atomically, verify & log. */
  app.post('/allocations/transfers/:id/approve', { preHandler: [requireAuth, requirePermission('allocations:approve')] }, async (request) => {
    const user = sessionOf(request);
    const { id } = request.params as { id: string };
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw Errors.notFound('Allocation transfer');
    const edit = parse(allocationTransferApproveSchema, request.body ?? {});
    return ok(await approveTransfer(getPool(), user.property.id, actorOf(request), id, edit));
  });

  app.post('/allocations/transfers/:id/reject', { preHandler: [requireAuth, requirePermission('allocations:approve')] }, async (request) => {
    const user = sessionOf(request);
    const { id } = request.params as { id: string };
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw Errors.notFound('Allocation transfer');
    const input = parse(allocationTransferRejectSchema, request.body ?? {});
    return ok(await rejectTransfer(getPool(), user.property.id, actorOf(request), id, input.reason ?? null));
  });
}
