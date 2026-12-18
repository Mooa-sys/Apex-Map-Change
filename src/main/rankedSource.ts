import { gitCodeRawUrl, type GitCodeFile } from '../shared/gitcode';

// Keep both attempts inside the original request budget (the loopback API times out at 15s).
const PRIMARY_TIMEOUT_MS = 3_000;

export async function readRankedSource<T>(
  primary: string,
  mirrorFile: GitCodeFile | undefined,
  timeoutMs: number,
  read: (url: string, timeoutMs: number) => Promise<T>
): Promise<T> {
  const mirror = mirrorFile && gitCodeRawUrl(mirrorFile, process.env.APEX_GITCODE_REPO);
  if (!mirror) return read(primary, timeoutMs);
  try {
    // The caller validates the payload before accepting a successful HTTP response.
    return await read(primary, PRIMARY_TIMEOUT_MS);
  } catch {
    return read(mirror, timeoutMs - PRIMARY_TIMEOUT_MS);
  }
}
