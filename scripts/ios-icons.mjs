// Draws the iPhone app's icons (light and dark, 1024px, no transparency, as
// Apple wants) from the same pictures as the web app's icon
// (src/lib/appIconPictures.ts). Run again whenever ICON_VERSION changes:
//   npm run ios:icons
import { writeFileSync } from "node:fs";
import { createJiti } from "jiti";
import sharp from "sharp";

const jiti = createJiti(import.meta.url);
const { ICON_JPEG } = await jiti.import("../src/lib/appIconPictures.ts");

const out = new URL("../ios/App/App/Assets.xcassets/AppIcon.appiconset/", import.meta.url);
for (const theme of ["light", "dark"]) {
  const png = await sharp(Buffer.from(ICON_JPEG[theme], "base64")).resize(1024, 1024, { kernel: "lanczos3" }).removeAlpha().png().toBuffer();
  writeFileSync(new URL(`AppIcon-${theme}.png`, out), png);
  console.log(`AppIcon-${theme}.png`);
}
