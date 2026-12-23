import type { AllocationChannelOption } from '@lunja/contracts';
import type { Db } from '../db/pool.js';

/**
 * Channel → allocation pool mapping (Operating Model B).
 *
 * The direct family (`kind` direct + manual: website, front desk, phone) shares ONE direct pool anchored on the
 * direct website channel. Every other channel (OTAs, connectors) owns its own pool. Pools are stored on the anchor
 * channel id in `channel_allocations`; consumption is summed over all `memberCodes`.
 */

/** Account statuses that mean "this channel is disconnected": transfers to/from it are stopped. */
export const CHANNEL_DISCONNECTED_STATUSES = new Set(['disabled', 'error', 'not_connected']);

const CHANNEL_KINDS = new Set(['direct', 'manual', 'ota', 'connector']);

export async function getPoolChannels(db: Db, propertyId: string): Promise<AllocationChannelOption[]> {
  const res = await db.query(
    `SELECT c.id, c.code, c.name, c.kind,
            COALESCE(ca.status, 'not_connected') AS account_status
       FROM channels c
       LEFT JOIN channel_accounts ca ON ca.channel_id = c.id AND ca.property_id = $1
      WHERE c.active = true
      ORDER BY c.sort_order, c.code`,
    [propertyId],
  );
  const rows = res.rows.map((r) => ({
    id: r.id as string,
    code: r.code as string,
    name: r.name as string,
    kind: (CHANNEL_KINDS.has(r.kind as string) ? r.kind : 'ota') as AllocationChannelOption['kind'],
    accountStatus: String(r.account_status ?? 'not_connected'),
  }));
  const direct = rows.filter((r) => r.kind === 'direct' || r.kind === 'manual');
  const anchor = direct.find((r) => r.kind === 'direct') ?? direct[0];
  const pools: AllocationChannelOption[] = [];
  if (anchor) {
    pools.push({
      channelId: anchor.id,
      channelCode: anchor.code,
      channelName: anchor.kind === 'direct' ? `${anchor.name} + front desk` : anchor.name,
      kind: anchor.kind,
      isDirect: true,
      memberCodes: direct.map((d) => d.code),
      accountStatus: anchor.accountStatus,
      disconnected: CHANNEL_DISCONNECTED_STATUSES.has(anchor.accountStatus),
    });
  }
  for (const r of rows) {
    if (r.kind === 'direct' || r.kind === 'manual') continue;
    pools.push({
      channelId: r.id,
      channelCode: r.code,
      channelName: r.name,
      kind: r.kind,
      isDirect: false,
      memberCodes: [r.code],
      accountStatus: r.accountStatus,
      disconnected: CHANNEL_DISCONNECTED_STATUSES.has(r.accountStatus),
    });
  }
  return pools;
}

/** Resolve any channel code (member or anchor) to its pool. Returns null for unknown channels. */
export function resolvePool(pools: AllocationChannelOption[], channelCode: string | null | undefined): AllocationChannelOption | null {
  if (!channelCode) return null;
  return pools.find((p) => p.channelCode === channelCode || p.memberCodes.includes(channelCode)) ?? null;
}
