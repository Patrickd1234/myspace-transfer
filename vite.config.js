import react from "@vitejs/plugin-react"
import { defineConfig } from "vitest/config"

export default defineConfig({
  root: "frontend",
  envDir: "..", // .env sits next to package.json
  plugins: [react()],
  build: { outDir: "../dist", emptyOutDir: true },
  // One worker keeps this fast on a computer with little memory.
  test: { root: ".", include: ["tests/ui/**/*.test.jsx"], environment: "jsdom", pool: "threads", maxWorkers: 1 },
})
