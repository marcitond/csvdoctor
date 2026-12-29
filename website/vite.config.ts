import { defineConfig } from "vite";

export default defineConfig({
  base: "/csvdoctor/",
  build: {
    target: "es2022",
    sourcemap: false,
  },
  worker: {
    format: "es",
  },
});
