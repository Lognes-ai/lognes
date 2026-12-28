import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export async function readText(path: string) {
  try {
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

export async function writeText(path: string, contents: string) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, contents.endsWith("\n") ? contents : `${contents}\n`);
}

export async function ensureLine(path: string, line: string) {
  const current = (await readText(path)) ?? "";
  if (current.split("\n").some((row) => row.trim() === line)) return false;
  const next = current && !current.endsWith("\n") ? `${current}\n${line}\n` : `${current}${line}\n`;
  await writeText(path, next);
  return true;
}

export function upsertEnv(contents: string, values: Record<string, string>) {
  let next = contents;
  for (const [key, value] of Object.entries(values)) {
    const line = `${key}=${value}`;
    const pattern = new RegExp(`^${key}=.*$`, "m");
    if (pattern.test(next)) next = next.replace(pattern, line);
    else next = `${next}${next && !next.endsWith("\n") ? "\n" : ""}${line}\n`;
  }
  return next;
}

export function readEnvValue(contents: string | null, key: string) {
  if (!contents) return null;
  const match = contents.match(new RegExp(`^${key}=(.*)$`, "m"));
  const value = match?.[1]?.trim();
  return value ? value.replace(/^["']|["']$/g, "") : null;
}
