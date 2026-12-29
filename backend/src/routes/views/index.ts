import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { actsView } from "./acts";
import { billsView } from "./bills";
import { bureaucracyView } from "./bureaucracy";
import { citizenActionView } from "./citizen-action";
import { constitutionView } from "./constitution";
import { electionsView } from "./elections";
import { hierarchyView } from "./hierarchy";
import { judiciaryView } from "./judiciary";
import { jurisdictionView } from "./jurisdiction";
import { learnView } from "./learn";
import { officeView } from "./office";
import { partiesView } from "./parties";
import { personView } from "./person";
import { photoCreditsView } from "./photo-credits";
import { powerView } from "./power";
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
    bureaucracyView, citizenActionView, constitutionView, electionsView, judiciaryView, jurisdictionView,
    learnView, partiesView, personView, representativesView, timelineView,
    actsView, // Story 5.9
    billsView, // Story 5.8
    officeView, // Story 9.11
    powerView, // redesign phase 3
    hierarchyView, // redesign phase 4a
    photoCreditsView, // redesign phase 4a
  ]) {
    await app.register(view);
  }
};
