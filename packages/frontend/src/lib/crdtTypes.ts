export interface CRDTDocument<T = unknown> {
  id: string;
  type: 'organization' | 'maintainer' | 'transaction' | 'draft';
  data: T;
  /**
   * Serialised Yjs state vector stored as a plain number array so IndexedDB
   * (via Dexie) can serialise it without needing special adapters.
   * Populated by the CRDT worker whenever a document is persisted.
   */
  yjsState?: number[];
  version: number;
  updatedAt: number;
  deleted?: boolean;
}

export interface SyncState {
  lastPullTime: number;
  lastPushTime: number;
  pendingChanges: number;
  isSyncing: boolean;
}
