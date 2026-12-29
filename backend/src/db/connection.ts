/**
 * MongoDB connection. Uses MONGODB_URI (docker-compose MongoDB on 27017 by default).
 * USE_MEMORY_DB=true starts an embedded mongod (mongodb-memory-server) for laptops
 * without Docker; its data is kept in backend/.mongo-data between runs.
 */
import path from "node:path";
import mongoose from "mongoose";
import { BACKEND_DIR, getSettings } from "../settings.js";

let embedded: { stop: () => Promise<boolean> } | null = null;

export async function connectDb(uri?: string): Promise<string> {
  const settings = getSettings();
  let target = uri ?? settings.mongodbUri;
  if (!uri && settings.useMemoryDb) {
    const fs = await import("node:fs");
    const { MongoMemoryServer } = await import("mongodb-memory-server");
    const dbPath = process.env.MEMORY_DB_PATH || path.join(BACKEND_DIR, ".mongo-data");
    fs.mkdirSync(dbPath, { recursive: true });
    // Random free port, so it never clashes with a Docker MongoDB on 27017.
    const server = await MongoMemoryServer.create({ instance: { dbPath, storageEngine: "wiredTiger" } });
    embedded = server;
    target = server.getUri("taiyaar");
  }
  await mongoose.connect(target);
  return target;
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
  if (embedded) await embedded.stop();
  embedded = null;
}
