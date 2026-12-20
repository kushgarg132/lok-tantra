/** POST /api/reports answers 201 with the private status token (Story 13.4); it is shown once and never stored by us in clear. */
export type ReportFiled = { token: string };

/** GET /api/reports/:token: status only, never the report text (CV-FR-19). `ref` is the normalised Fact reference. */
export type ReportStatus = { ref: string; status: "open" | "accepted" | "rejected"; createdAt: string };
