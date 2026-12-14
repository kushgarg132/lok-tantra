import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { bureaucracyView } from "./bureaucracy";
import { citizenActionView } from "./citizen-action";
import { constitutionView } from "./constitution";
import { electionsView } from "./elections";
import { judiciaryView } from "./judiciary";
import { learnView } from "./learn";
import { partiesView } from "./parties";
import { powerStructureView } from "./power-structure";
import { representativesView } from "./representatives";
import { timelineView } from "./timeline";

/**
 * Page views (Story 6.4): GET /api/views/<page> returns exactly the props one frontend page
 * renders, with only the fields it needs. These are bounded civic datasets (seeded reference
 * data), so they are not paginated; the frontend caches each one with its page's revalidate.
 * Response types live in shared/src/types/views/<page>.ts.
 */
export const viewRoutes: FastifyPluginAsyncZod = async (app) => {
  for (const view of [
    bureaucracyView, citizenActionView, constitutionView, electionsView, judiciaryView,
    learnView, partiesView, powerStructureView, representativesView, timelineView,
  ]) {
    await app.register(view);
  }
};
