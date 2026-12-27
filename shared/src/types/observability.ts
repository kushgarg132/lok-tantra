// Wire (JSON) types of GET /api/admin/observability and /observability/alerts.
// Dates are ISO strings. The backend lib types re-export these (lib/observability/*).

export type ScraperSource =
  | "ADR_MYNETA"
  | "ECI_PORTAL"
  | "PRS_INDIA"
  | "SUPREME_COURT"
  | "INDIA_CODE_API"
  | "IMAGE_INGEST"
  | "WIKIDATA"
  | "SANSAD"
  | "CABSEC" // Story 9.4: Cabinet Secretariat, Union Council of Ministers
  | "STATE_PORTAL" // Story 9.5: State government portals (state-rosters-*)
  | "UNION_BODIES" // Story 9.7: the own sites of constitutional and statutory bodies (union-bodies)
  | "HIGH_COURTS" // Story 9.9: High Court sites (judges-*)
  | "LGD" // Story 11.1: Local Government Directory, manual imports only
  | "HAND_ENTRY"; // Story 9.2: manual imports only, so not in the scraper health list

export interface ScraperHealth {
  source:               ScraperSource;
  status:               "healthy" | "degraded" | "down" | "unknown";
  lastSuccess:          string | null;
  lastError:            { ts: number; message?: string } | null;
  consecutiveFailures:  number;
  successRate:          number;
  avgDurationMs:        number;
  runsLast24h:          number;
}

export interface FreshnessEntry {
  source:      string;
  url:         string;
  lastFetched: string | null;
  ageHours:    number | null;
  status:      "fresh" | "aging" | "stale" | "never";
  fetchCount:  number;
  srcStatus:   string;
}

/** An alert rule as sent to clients (the backend's AlertRule adds its `check` function). */
export interface AlertRuleInfo {
  id:       string;
  name:     string;
  severity: "critical" | "warning" | "info";
}

export interface AlertEvaluation {
  rule:     AlertRuleInfo;
  fired:    boolean;
  message?: string;
  context?: Record<string, unknown>;
}

/** A stored alert event (`history` of /observability/alerts). */
export interface AlertEvent {
  id:         string;
  rule:       string;
  severity:   string;
  message:    string;
  context:    unknown;
  resolvedAt: string | null;
  createdAt:  string;
}
