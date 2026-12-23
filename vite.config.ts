// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, nitro (build-only using cloudflare as a default target),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import path from "node:path";

export default defineConfig({
  vite: {
    resolve: {
      alias: {
        "react-native": path.resolve(__dirname, "src/lib/react-native-web-shim.ts"),
        "@react-native/assets-registry/registry": "react-native-web/dist/cjs/modules/AssetRegistry/index.js",
        "@react-native/assets-registry": "react-native-web/dist/cjs/modules/AssetRegistry/index.js",
        "expo-task-manager": path.resolve(__dirname, "src/lib/native-stubs.ts"),
        "expo-notifications": path.resolve(__dirname, "src/lib/native-stubs.ts"),
        "expo-modules-core": path.resolve(__dirname, "src/lib/native-stubs.ts"),
      },
    },
  },
  // The app renders pages on a server. On Netlify that server is a function.
  nitro: { preset: "netlify" },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
