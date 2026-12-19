/** GET /api/views/bills: the stored bills shown on the Parliament tab of frontend/src/app/democracy-live (Story 5.8). */
export interface BillsViewItem {
  id: string;
  title: string;
  /** "constitutional" | "money" | "finance" | "bill" (not classified) */
  type: string | null; // null: hidden field
  introducedIn: string | null;
  introducedOn: string | null; // YYYY-MM-DD
  /** BILL_STATUSES of the prs-bills adapter: introduced, committee, passed-ls, passed-rs, passed, enacted, lapsed, withdrawn, negatived */
  status: string | null;
  /** Plain-language summary: AI-written and approved by a reviewer (Story 5.7), or null. */
  summary: string | null;
  /** True when the summary came through the bills feed: AI-written, then approved in the Review Queue. */
  summaryAi: boolean;
  ministry: string | null;
  /** Where this record came from and when it was last written from there (latest DataProvenance), or null for a hand-made row. */
  source: { publisher: string; url: string } | null;
  lastUpdated: string | null; // ISO time
}

export interface BillsView {
  bills: BillsViewItem[];
}
