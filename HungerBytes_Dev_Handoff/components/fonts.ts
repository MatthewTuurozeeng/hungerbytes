// Load the two fonts from the Figma file. Import in app/layout.tsx:
//   import { spaceGrotesk, inter } from "@/components/fonts";
//   <html lang="en" className={`${spaceGrotesk.variable} ${inter.variable}`}>
import { Inter, Space_Grotesk } from "next/font/google";

export const spaceGrotesk = Space_Grotesk({ subsets: ["latin"], weight: ["700"], variable: "--font-space-grotesk", display: "swap" });
export const inter = Inter({ subsets: ["latin"], weight: ["400", "600", "700"], variable: "--font-inter", display: "swap" });
