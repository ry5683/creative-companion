import { Inter, Source_Serif_4 } from "next/font/google";

// The new look's typefaces (chosen 14 Dec): Inter for everything you read and press, Source Serif 4 for the headline and
// Companion's voice. Not fetched ahead unless a new-look page is shown (the new Home, the new sign-in).
export const sans = Inter({ subsets: ["latin"], variable: "--font-nh-sans", display: "swap", preload: false });
export const serif = Source_Serif_4({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-nh-serif", display: "swap", preload: false });
