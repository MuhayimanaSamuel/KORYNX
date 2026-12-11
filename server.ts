import "dotenv/config";
import http from "http";
import path from "path";
import express from "express";
import { createServer as createViteServer } from "vite";
import { createApiRouter } from "./src/server/routes.ts";
import { attachRealtimeWebSocket } from "./src/server/realtime.ts";
import { seedDemoAccount } from "./src/server/store.ts";

async function startServer() {
  const app = express();
  const port =
    process.env.NODE_ENV === "production" ? Number(process.env.PORT) || 3000 : 3000;

  app.set("trust proxy", 1);
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: false }));

  // Ensure demo sandbox is ready on boot
  await seedDemoAccount();

  app.use("/api", createApiRouter());

  const server = http.createServer(app);
  attachRealtimeWebSocket(server);

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  server.listen(port, "0.0.0.0", () => {
    console.log(`KORYNX server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start KORYNX server:", err);
  process.exit(1);
});
