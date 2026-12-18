import { parseCnbRepo } from '../../../src/shared/cnb';
import type { GitCodeFile } from '../../../src/shared/gitcode';
import { encodeSnapshot } from './snapshot';

export class CnbError extends Error {}

// StartBuild accepts public data as strings. Only the CNB runner receives Git credentials.
export async function queueCnbFile(
  repo: string, token: string, file: GitCodeFile, payload: unknown, request: typeof fetch = fetch
): Promise<string> {
  const target = parseCnbRepo(repo);
  if (!target || !token.trim() || !payload) throw new CnbError('Missing CNB configuration or snapshot');
  const content = encodeSnapshot(payload);
  // Leave space for the variable name and terminator in a Linux process environment.
  if (content.length > 120 * 1024) throw new CnbError('CNB snapshot too large');
  let response: Response;
  try {
    response = await request(`https://api.cnb.cool/${target}/-/build/start`, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15_000),
      headers: {
        authorization: `Bearer ${token.trim()}`,
        accept: 'application/vnd.cnb.api+json', 'content-type': 'application/json'
      },
      body: JSON.stringify({
        branch: 'main', event: 'api_trigger_apex', sync: 'false',
        env: { APEX_FILE: file, APEX_CONTENT_B64: content }
      })
    });
  } catch {
    throw new CnbError('CNB trigger request failed');
  }
  if (!response.ok) throw new CnbError(`CNB trigger HTTP ${response.status}`);
  const result = await response.json().catch(() => null) as { success?: boolean; sn?: string } | null;
  if (result?.success !== true || typeof result.sn !== 'string' ||
      !/^[\w-]{1,100}$/.test(result.sn) || result.sn.includes(token.trim())) {
    throw new CnbError('CNB did not confirm the build');
  }
  return result.sn;
}
