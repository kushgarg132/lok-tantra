export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { z } from "zod";
import { GraphService, MAX_TEMPORAL_DEPTH } from "@/lib/services/graph.service";
import { isRealIsoDate, todayInIndia } from "@/lib/services/temporal-graph";

// Not a list endpoint: the subgraph is bounded by depth (max 3) over the national layer, so no pagination.
const QuerySchema = z.object({
  date:  z.string().refine(isRealIsoDate, "date must be a real YYYY-MM-DD date").optional(),
  depth: z.coerce.number().int().min(1).max(MAX_TEMPORAL_DEPTH).default(2),
});

export async function GET(request: Request) {
  try {
    const parsed = QuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid query parameters", details: parsed.error.issues }, { status: 400 });
    }
    const { date = todayInIndia(), depth } = parsed.data;
    const data = await GraphService.getTemporalSubgraph(date, depth);
    return NextResponse.json({ data });
  } catch (error) {
    console.error("[API:graph/temporal]", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
