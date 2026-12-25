import { notFound } from "next/navigation";
import { Studio } from "@/components/stage/studio";

/** Where the site's own pictures are taken. It exists only on a developer's machine. See tools/pictures. */
export default function StudioPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <Studio />;
}
