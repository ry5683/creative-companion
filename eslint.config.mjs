import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Browser tools that rebuild public/fontindex.json, run by hand (see their README).
    "scripts/font-index/**",
    // The click-through of the new design: exported pages and their prebuilt design runtime.
    "public/prototype/**",
  ]),
]);

export default eslintConfig;
