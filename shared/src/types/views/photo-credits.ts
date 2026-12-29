/** GET /api/views/photo-credits: the author and licence of every photo we show, by person, A to Z. */
export interface PhotoCredits { items: { name: string; author: string; licence: string; page: string }[]; total: number }
