import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Lab } from "@/components/lab/lab";
import { Header } from "@/components/site/chrome";
import { PreloadTest } from "@/components/site/preload";
import { GARMENTS, getGarment } from "@/lib/catalog";

type Props = { params: Promise<{ id: string }> };

export const generateStaticParams = () => GARMENTS.map((g) => ({ id: g.id }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: getGarment((await params).id)?.title };
}

export default async function TestPage({ params }: Props) {
  const garment = getGarment((await params).id);
  if (!garment) notFound();
  return (
    <div className="bg-ground [--bar:4rem]">
      <PreloadTest garment={garment} />
      <Header full />
      <main><Lab garment={garment} /></main>
    </div>
  );
}
