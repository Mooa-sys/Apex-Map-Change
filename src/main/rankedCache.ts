import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

// A failed cache write must not hide a valid network response.
export async function saveRankedCache(file: string, snapshot: object) {
  const temp = `${file}.${process.pid}.tmp`;
  try {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(temp, JSON.stringify(snapshot), 'utf8');
    await rename(temp, file);
  } catch {
    await unlink(temp).catch(() => {});
  }
}
