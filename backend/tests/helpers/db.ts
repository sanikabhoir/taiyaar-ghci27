/** Shared in-memory MongoDB for API tests (no Docker needed). */
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

let server: MongoMemoryServer | null = null;

export async function startTestDb(): Promise<void> {
  server = await MongoMemoryServer.create();
  await mongoose.connect(server.getUri("taiyaar_test"));
}

export async function stopTestDb(): Promise<void> {
  await mongoose.disconnect();
  if (server) await server.stop();
  server = null;
}

export async function clearTestDb(): Promise<void> {
  const collections = await mongoose.connection.db!.collections();
  for (const c of collections) await c.deleteMany({});
}
