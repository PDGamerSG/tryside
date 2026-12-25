import { notFound } from "next/navigation";
import { Lab } from "@/components/lab/lab";
import { PreloadTest } from "@/components/site/preload";
import { getGarment } from "@/lib/catalog";

/** The same test without site navigation, meant for an iframe on a product page. */
export default async function Widget({ params }: { params: Promise<{ id: string }> }) {
  const garment = getGarment((await params).id);
  if (!garment) notFound();
  return <main className="bg-ground"><PreloadTest garment={garment} /><Lab garment={garment} store /></main>;
}
