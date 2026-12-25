import type { Metadata } from "next";
import { Footer, Header } from "@/components/site/chrome";

export const metadata: Metadata = { title: "Privacy" };

export default function Privacy() {
  return (
    <>
      <div className="bg-ground"><Header /></div>
      <main className="mx-auto max-w-[44rem] space-y-6 px-5 py-16 text-lg sm:px-8">
        <h1 className="text-5xl">What happens to your photo</h1>
        <p>Your photo is made smaller in your browser before it leaves your device. That also removes location data stored by the camera.</p>
        <p>Our server holds it in memory for up to 30 minutes, and the finished picture for up to an hour. Neither is saved to disk. Your browser keeps the photo until you close or reload the page, and sends it again if our server has let go of it when you ask for another try-on. It is sent to Clothsy AI, which makes the try-on picture. Clothsy AI says uploaded photos are deleted automatically within 35 days.</p>
        <p>We only accept photos of adults who agree to this. Please don&apos;t add a photo of someone else.</p>
        <h2 className="pt-4 text-3xl">Your measurements</h2>
        <p>The movement test runs entirely in your browser. When it opens on a store&apos;s page, the store learns which size was advised, and nothing about your body. If you ask to compare with similar bodies, we store a broad range such as &quot;hip 96 to 104 cm&quot;, never your exact numbers or who you are.</p>
        <h2 className="pt-4 text-3xl">Checking the result</h2>
        <p>We compare the finished picture with the product photo. When the detailed check is on, a crop of the garment area is sent to the Claude API, which may keep it for up to 30 days.</p>
        <h2 className="pt-4 text-3xl">Garment photos, questions and voice</h2>
        <p>A photo of your own garment stays in your browser for the movement test. It leaves only if you press &quot;Read it for me&quot;, which sends the photo and the size chart text to the Claude API, or if you put the garment on your own photo, which sends it to Clothsy AI.</p>
        <p>A question about your fit goes to the Claude API with the facts from your report. If you speak it, the recording goes to Sarvam AI to be written down, and the answer goes there to be read aloud.</p>
        <h2 className="pt-4 text-3xl">Pictures made by AI</h2>
        <p>Every try-on picture is labelled as AI-generated, on the page and inside the file. Real fit, colour and drape can differ.</p>
      </main>
      <Footer />
    </>
  );
}
