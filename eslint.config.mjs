import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Mistakes that pass every other check and only show up for a customer.
  // These rules read the types, so they are slower: only src/ gets them.
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      // Work that was started and forgotten: if it fails, nobody hears about it.
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: false }],
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/only-throw-error": "error",
      // A new kind of post, plan or platform that one of the lists forgot.
      "@typescript-eslint/switch-exhaustiveness-check": ["error", { considerDefaultExhaustiveForUnions: true }],
      // Two files that need each other can't be understood or fixed one at a time.
      "import/no-cycle": ["error", { allowUnsafeDynamicCyclicDependency: true }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Browser tools that rebuild public/fontindex.json, run by hand (see their README).
    "scripts/font-index/**",
  ]),
]);

export default eslintConfig;
