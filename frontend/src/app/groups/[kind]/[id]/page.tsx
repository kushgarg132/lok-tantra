import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { coveragePublic } from "@shared/flags";
import { GroupTemplate } from "@/components/coverage/GroupTemplate";
import { coverageGet } from "@/lib/api/coverage";
import { t } from "@/lib/i18n";
import { GROUP_KINDS, GROUP_SORT_KEYS, type GroupView } from "@/types/views/group";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ kind: string; id: string }>; searchParams: Promise<{ sort?: string | string[]; offset?: string | string[] }> };

/** An unknown sort or page shows the default one; only an unknown group is a 404. cache(): metadata and page share one request. */
const load = cache(async (kind: string, id: string, sort: string, offset: string): Promise<GroupView | null> => {
  if (!(GROUP_KINDS as readonly string[]).includes(kind) || !/^[A-Za-z0-9-]{1,100}$/.test(id)) return null;
  const q = new URLSearchParams();
  if ((GROUP_SORT_KEYS as readonly string[]).includes(sort.replace("-", ""))) q.set("sort", sort);
  if (/^\d{1,5}$/.test(offset)) q.set("offset", offset);
  return coverageGet<GroupView>(`/api/groups/${kind}/${id}${q.size ? `?${q}` : ""}`);
});
const read = async ({ params, searchParams }: Params) => {
  const [{ kind, id }, q] = await Promise.all([params, searchParams]);
  const last = (v?: string | string[]) => [v].flat().pop() ?? "";
  return load(kind, id, last(q.sort), last(q.offset));
};

export async function generateMetadata(props: Params): Promise<Metadata> {
  const robots = coveragePublic() ? undefined : { index: false };
  const group = await read(props).catch(() => null);
  return group ? { title: group.title, description: t("group.description", { title: group.title }), robots } : { robots };
}

export default async function GroupPage(props: Params) {
  const group = await read(props);
  if (!group) notFound();
  return <GroupTemplate group={group} />;
}
