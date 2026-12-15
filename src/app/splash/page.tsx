import type { Metadata } from "next";
import { SplashExperience } from "@/components/splash/splash-experience";
import "./splash.css";

export const metadata: Metadata = {
  title: "Starting",
  description: "Comega is starting.",
};

export default function SplashPage() {
  return <SplashExperience />;
}
