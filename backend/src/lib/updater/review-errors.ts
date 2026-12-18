// Review outcomes the admin routes map to HTTP codes (Story 5.3). Kept apart from review.ts so route tests can mock the service.

/** 404: no such proposal or run. */
export class ReviewNotFound extends Error { name = "ReviewNotFound"; }
/** 409: the item was applied, rejected or released meanwhile. */
export class ReviewConflict extends Error { name = "ReviewConflict"; }
/** 409: the item changed since the reviewer saw it, or its AI field is still pending (Story 5.7); the message says which. */
export class ReviewStale extends ReviewConflict { name = "ReviewStale"; }
/** 422: the change could not be applied; the message is the applier's reason. */
export class ReviewRejected extends Error { name = "ReviewRejected"; }
/** 400: the request asks for something the item does not allow (a locked field, an unknown person). */
export class ReviewInvalid extends Error { name = "ReviewInvalid"; }
