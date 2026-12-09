// Draws the iPhone app's icons (light and dark, 1024px, no transparency, as
// Apple wants) from the same mark and colors as the web app's icon
// (src/lib/appIcon.tsx). Run again whenever ICON_VERSION changes:
//   npm run ios:icons
import { writeFileSync } from "node:fs";
import { createJiti } from "jiti";
import sharp from "sharp";

const jiti = createJiti(import.meta.url);
const { markSvg } = await jiti.import("../src/lib/mark.ts");
const { DOCK_COLORS } = await jiti.import("../src/lib/dockIcon.ts");

const out = new URL("../ios/App/App/Assets.xcassets/AppIcon.appiconset/", import.meta.url);
for (const theme of ["light", "dark"]) {
  const c = DOCK_COLORS[theme];
  const svg = markSvg({ you: c.you, companion: c.companion, idea: c.idea, ground: c.ground, scale: 0.72 });
  const png = await sharp(Buffer.from(svg), { density: 600 }).resize(1024, 1024).flatten({ background: c.ground }).removeAlpha().png().toBuffer();
  writeFileSync(new URL(`AppIcon-${theme}.png`, out), png);
  console.log(`AppIcon-${theme}.png`);
}
