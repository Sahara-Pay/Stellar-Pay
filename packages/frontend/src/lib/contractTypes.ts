/**
 * @file contractTypes.ts
 * @description Shared TypeScript types that mirror the PayoutRegistry Soroban
 * contract's data structures.
 */

/** Mirrors the `Organization` contracttype from PayoutRegistry. */
export interface Organization {
  /** Short Symbol identifier (up to 9 chars). */
  id: string;
  /** Human-readable name. */
  name: string;
  /** Stellar address of the organization admin. */
  admin: string;
  /** IPFS Content Identifier for extended metadata (Logo, Description). */
  metadataCid?: string | undefined;
}

/** Claimable balance for a maintainer, enriched with XLM conversion. */
export interface MaintainerBalance {
  address: string;
  /** Raw balance in stroops (as bigint to avoid precision loss). */
  stroops: bigint;
  /** Human-readable XLM amount string (e.g. "1.2500000"). */
  xlm: string;
  /** True if this is an optimistic update and hasn't been confirmed yet. */
  isPending?: boolean;
}
