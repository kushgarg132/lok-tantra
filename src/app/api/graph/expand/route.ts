export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { z } from "zod";
import { GraphService } from "@/lib/services/graph.service";
import { isRealIsoDate, todayInIndia } from "@/lib/services/temporal-graph";

// Not a list endpoint: one-hop neighborhood of a single node, so no pagination.
const QuerySchema = z.object({
  nodeId: z.string().min(1).max(64),
  date:   z.string().refine(isRealIsoDate, "date must be a real YYYY-MM-DD date").optional(),
});

export async function GET(request: Request) {
  try {
    const parsed = QuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid query parameters", details: parsed.error.issues }, { status: 400 });
    }
    const { nodeId, date = todayInIndia() } = parsed.data;
    const data = await GraphService.expandNode(nodeId, date);
    if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ data: { nodes: data.nodes, edges: data.edges } });
  } catch (error) {
    console.error("[API:graph/expand]", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
