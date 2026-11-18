import path from "node:path";
import { it } from "vitest";
import { CREATOR_NAME, WEDDING_A, WEDDING_B } from "./fixtures";
import { seedCreator, seedWedding } from "./transfer";

/**
 * Adds the fictional creator, with its writing samples, and both fictional
 * weddings to the app's own data folder, so the learning loop can be tried
 * in the browser. It adds; it never changes or removes anything.
 */
it("adds the fictional creator and weddings", async () => {
  process.env.CC_DATA_DIR = process.env.CC_DATA_DIR ?? path.resolve("data");
  const creatorId = await seedCreator(CREATOR_NAME);
  await seedWedding(creatorId, WEDDING_A);
  await seedWedding(creatorId, WEDDING_B);
  console.log(
    `\nAdded "${CREATOR_NAME} (fictional)" with six writing samples and two fictional weddings.\n` +
      `In the app, choose it under "Working as", open Brand voice to create and approve its profile, then open a wedding.\n`,
  );
});
