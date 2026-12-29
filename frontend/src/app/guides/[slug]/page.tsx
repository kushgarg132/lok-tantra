import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Guide } from "@/components/guides/Guide";
import { GUIDES } from "@/data/guides";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => GUIDES.map(({ slug }) => ({ slug }));
const find = async (params: Props["params"]) => { const { slug } = await params; return GUIDES.find((g) => g.slug === slug); };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const guide = await find(params);
  return guide ? { title: guide.title, description: guide.lead } : {};
}

export default async function GuidePage({ params }: Props) {
  const guide = await find(params);
  if (!guide) notFound();
  return <Guide guide={guide} />;
}
