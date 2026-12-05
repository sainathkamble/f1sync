import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const apiUrl = env.VITE_API_URL || (mode === "development" ? "http://localhost:8000" : "");

  return {
    define: !env.VITE_API_URL
      ? { "import.meta.env.VITE_API_URL": JSON.stringify(apiUrl) }
      : {},
    server: {
      proxy: {
        "/api": {
          target: apiUrl || "http://localhost:8000",
          changeOrigin: true,
          secure: false,
          rewrite: (path) => path.replace(/^\/api/, ""),
        },
      },
    },
    plugins: [
      react(),
      tailwindcss(),
    ],
  };
});