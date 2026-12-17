import { cache } from "react";
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { coveragePublic } from "@shared/flags";
import { PersonTemplate } from "@/components/coverage/PersonTemplate";
import { coverageGet } from "@/lib/api/coverage";
import { t } from "@/lib/i18n";
import type { PersonView } from "@/types/views/person";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

/** The slug is `<id>-<name>`; only the id is looked up. cache(): the metadata and the page share one request. */
const load = cache(async (slug: string): Promise<PersonView | null> => {
  const id = slug.split("-")[0];
  return /^[A-Za-z0-9]{1,64}$/.test(id) ? coverageGet<PersonView>(`/api/views/person/${id}`) : null;
});

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const robots = coveragePublic() ? undefined : { index: false };
  const person = await load((await params).slug).catch(() => null);
  return person
    ? { title: person.name.value, description: t("person.description", { name: person.name.value }), alternates: { canonical: `/p/${person.slug}` }, robots }
    : { robots };
}

export default async function PersonPage({ params }: Params) {
  const { slug } = await params;
  const person = await load(slug);
  if (!person) notFound();
  if (slug !== person.slug) permanentRedirect(`/p/${person.slug}`);
  return <PersonTemplate person={person} />;
}
