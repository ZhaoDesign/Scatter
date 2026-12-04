import { resolve } from "node:path";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, "src/main/index.ts"),
          depthWorker: resolve(__dirname, "src/main/depthWorker.ts")
        },
        output: {
          entryFileNames: "[name].js"
        }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: resolve(__dirname, "src/preload/index.ts")
      }
    }
  },
  renderer: {
    root: resolve(__dirname, "src/renderer"),
    plugins: [react()],
    build: {
      // 动作预设 GLB 必须内联成 data: URL：打包后 renderer 走 file://，
      // fetch 读不到磁盘上的 .glb 文件；内联后 GLTFLoader.loadAsync(dataUrl)
      // 在 dev（http）与打包后（file://）都能读。只内联 directorDesk/motion
      // 下的 GLB，其余资源保持原有行为。
      assetsInlineLimit: (filePath) =>
        filePath.includes("directorDesk/motion/") && filePath.endsWith(".glb")
    }
  }
});
