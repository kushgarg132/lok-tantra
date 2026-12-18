import { prisma } from "@/lib/db";

/**
 * Why an adapter may not run (CV-NFR-13, Story 5.6): its Source row is missing or its `permissionStatus` is not "granted".
 * Null when it may run. Read before any request, so a locked Source is never fetched.
 */
export async function permissionLock(adapterId: string): Promise<string | null> {
  const s = await prisma.source.findUnique({ where: { name: adapterId }, select: { permissionStatus: true } });
  if (s?.permissionStatus === "granted") return null;
  return `${adapterId}: permission ${s ? `"${s.permissionStatus}"` : "not registered"} in the Source register; bulk use needs "granted"`;
}
