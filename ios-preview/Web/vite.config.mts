import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const project = fileURLToPath(new URL("../../battery-prototype/", import.meta.url));
const web = fileURLToPath(new URL("./", import.meta.url));

export default {
  root: project,
  base: "./",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [{
    name: "离线资源地址",
    enforce: "pre",
    transform(code: string, id: string) {
      if (id.startsWith(resolve(project, "src/mobile/"))) {
        return code.replaceAll('"/assets/', '"./assets/');
      }
    },
  }],
  build: {
    outDir: resolve(web, "../.build/Web"),
    emptyOutDir: true,
    lib: { entry: resolve(project, "src/main.tsx"), name: "BatteryPreview", formats: ["iife"], fileName: () => "battery.js", cssFileName: "battery" },
  },
};
