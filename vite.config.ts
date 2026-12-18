import tailwindcss from "@tailwindcss/vite";
import { Unhead } from "@unhead/react/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  plugins: [react(), tailwindcss(), Unhead()],
  resolve: {
    alias: {
      "@": decodeURIComponent(new URL("./src", import.meta.url).pathname),
    },
  },
  build: {
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "react-vendor", test: /node_modules\/(react|react-dom|scheduler|zustand)/ },
            { name: "gsap", test: /node_modules\/gsap/ },
            { name: "three-core", test: /node_modules\/three\/build\/three\.(core|module)/ },
            { name: "three-tsl", test: /node_modules\/three\/build\/three\.tsl/ },
            { name: "three-webgpu", test: /node_modules\/three\/build\/three\.webgpu/ },
            { name: "three-addons", test: /node_modules\/three\/examples\/jsm/ },
            { name: "r3f", test: /node_modules\/@react-three\/fiber/ },
          ],
        },
      },
    },
  },
  fmt: {
    sortImports: true,
    sortPackageJson: true,
    sortTailwindcss: true,
  },
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
});
