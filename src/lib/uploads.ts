import "server-only";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { prisma } from "./db";

/** Legacy location of files saved before storage moved into the database. */
export const UPLOAD_DIR = path.join(process.cwd(), "uploads");

export async function putFile(key: string, data: Buffer) {
  await prisma.fileBlob.create({ data: { key, data: new Uint8Array(data) } });
}

export async function getFile(key: string): Promise<Uint8Array | null> {
  const b = await prisma.fileBlob.findUnique({ where: { key } });
  if (b) return b.data;
  const disk = await readFile(path.join(UPLOAD_DIR, path.basename(key))).catch(() => null);
  return disk ? new Uint8Array(disk) : null;
}
