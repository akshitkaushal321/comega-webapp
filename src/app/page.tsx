import { Navbar } from "@/components/navbar";
import { Hero } from "@/components/marketing/Hero";
import { BentoFeatures } from "@/components/marketing/BentoFeatures";
import { HowItWorks } from "@/components/marketing/HowItWorks";
import { CpieSection } from "@/components/marketing/CpieSection";
import { Sism } from "@/components/marketing/Sism";
import { About } from "@/components/marketing/About";
import { Pricing } from "@/components/marketing/Pricing";
import { Faq } from "@/components/marketing/Faq";
import { FinalCta } from "@/components/marketing/FinalCta";
import { Footer } from "@/components/marketing/Footer";
import { ScrollProgress } from "@/components/marketing/ScrollProgress";
import { MarketingEffects } from "@/components/marketing/MarketingEffects";

export default function HomePage() {
  return (
    <main className="comega-site min-h-screen overflow-hidden">
      <ScrollProgress />
      <MarketingEffects />
      <Navbar />
      <Hero />
      <BentoFeatures />
      <HowItWorks />
      <CpieSection />
      <Sism />
      <About />
      <Pricing />
      <Faq />
      <FinalCta />
      <Footer />
    </main>
  );
}
