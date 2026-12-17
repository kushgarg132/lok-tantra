// Manual import (Story 8.8): wire shapes of /api/admin/imports, and the limits both sides check. Dates are ISO strings.

/** File types a manual import may carry; each adapter lists the ones it accepts. */
export const IMPORT_TYPES = ["csv", "json", "html", "pdf", "xlsx"] as const;
export type ImportType = (typeof IMPORT_TYPES)[number];

export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

/** Recorded on the UpdateRun of an import; never the file content. */
export interface ImportMeta { fileName: string; size: number; sha256: string; url: string; key: string; uploadedBy: string }

export interface ImportAdapter {
  id: string;
  importTypes: readonly ImportType[];
  needsKey: boolean;
  /** What the key is, when it is required. */
  keyHint: string | null;
}

/** POST answer (202): the file passed the checks and waits in the source-sync queue. */
export interface ImportAccepted { jobId: string; adapter: string; proposals: number; sha256: string }

export interface ImportRun {
  id: string;
  source: string;
  status: string;
  heldReason: string | null;
  startedAt: string;
  finishedAt: string | null;
  importMeta: ImportMeta | null;
}

export interface ImportListResponse { data: ImportRun[]; total: number; limit: number; offset: number }
