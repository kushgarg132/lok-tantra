/**
 * Districts are on record (Story 11.1) but not public: their page comes with Story 11.6, and their holders wait for a State's
 * sample check (Story 11.3). Until then every public reader of Offices and places leaves them out with these filters.
 */
export const NOT_DISTRICT_OFFICE = { layer: { not: "DISTRICT" } } as const;
export const NOT_DISTRICT_PLACE = { kind: { not: "DISTRICT" } } as const;
