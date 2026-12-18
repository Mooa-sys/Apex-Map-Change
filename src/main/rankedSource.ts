import { gitCodeRawUrl, type GitCodeFile } from '../shared/gitcode';
import { cnbRawUrl } from '../shared/cnb';

// Keep all attempts inside the original request budget (the loopback API times out at 15s).
const PRIMARY_TIMEOUT_MS = 3_000;

export async function readRankedSource<T>(
  primary: string,
  mirrorFile: GitCodeFile | undefined,
  timeoutMs: number,
  read: (url: string, timeoutMs: number) => Promise<T>,
  isFresh: (result: T) => boolean
): Promise<T> {
  if (!mirrorFile) return read(primary, timeoutMs);
  const mirrors = [
    cnbRawUrl(mirrorFile, process.env.APEX_CNB_REPO),
    gitCodeRawUrl(mirrorFile, process.env.APEX_GITCODE_REPO)
  ].filter((url): url is string => !!url);
  if (!mirrors.length) return read(primary, timeoutMs);
  try {
    // The caller validates the payload before accepting a successful HTTP response.
    return await read(primary, PRIMARY_TIMEOUT_MS);
  } catch {
    // Retry with the public mirrors below.
  }
  const remaining = timeoutMs - PRIMARY_TIMEOUT_MS;
  if (mirrors.length === 1) return read(mirrors[0], remaining);
  const first = Math.floor(remaining / 2);
  let cnb: T;
  try {
    cnb = await read(mirrors[0], first);
  } catch {
    return read(mirrors[1], remaining - first);
  }
  // CNB polls several minutes after publication. Preserve usable data if GitCode is also behind.
  if (isFresh(cnb)) return cnb;
  const gitCode = await read(mirrors[1], remaining - first).catch(() => cnb);
  return isFresh(gitCode) ? gitCode : cnb;
}
