import { MotionRoot } from "@/components/motion-root";
import { Closing } from "@/components/sections/closing";
import { Extension } from "@/components/sections/extension";
import { Features } from "@/components/sections/features";
import { Footer } from "@/components/sections/footer";
import { Header } from "@/components/sections/header";
import { Hero } from "@/components/sections/hero";
import { HowItWorks } from "@/components/sections/how-it-works";
import { Why } from "@/components/sections/why";
import { StructuredData } from "@/components/structured-data";

export default function Home() {
  return (
    <>
      <a href="#main" className="absolute -left-[999rem] z-50 bg-sheet px-4 py-3 text-ink focus:top-2 focus:left-2">
        Skip to content
      </a>
      <Header />
      <main id="main">
        <Hero />
        <Extension />
        <Why />
        <Features />
        <HowItWorks />
        <Closing />
      </main>
      <Footer />
      <MotionRoot />
      <StructuredData />
    </>
  );
}
