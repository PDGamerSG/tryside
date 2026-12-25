import type { Metadata } from "next";
import { NewGarment } from "@/components/lab/new-garment";
import { Header } from "@/components/site/chrome";

export const metadata: Metadata = { title: "Test your own garment" };

export default function NewPage() {
  return <div className="min-h-svh bg-ground [--bar:4rem]"><Header full /><main><NewGarment /></main></div>;
}
