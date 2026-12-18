import { parseGitCodeRepo, type GitCodeFile } from '../../../src/shared/gitcode';

// Only report local diagnostics. Server messages and transport errors can echo credentials.
export class GitCodeError extends Error {}

function encodeSnapshot(payload: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload, null, 2) + '\n');
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export async function publishGitCodeFile(
  repo: string, token: string, file: GitCodeFile, payload: unknown, request: typeof fetch = fetch
): Promise<void> {
  const target = parseGitCodeRepo(repo);
  if (!target || !token.trim() || !payload) throw new GitCodeError('Missing GitCode configuration or snapshot');
  const url = `https://api.gitcode.com/api/v5/repos/${target}/contents/${file}`;
  const headers = {
    authorization: `Bearer ${token.trim()}`, accept: 'application/json', 'content-type': 'application/json'
  };

  async function send(method: 'GET' | 'POST' | 'PUT', body?: string) {
    let response: Response;
    try {
      response = await request(url, {
        // This Worker's compatibility date predates redirect: 'error'. Never forward
        // the Authorization header. The response.ok check below rejects every 3xx.
        method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(10_000)
      });
    } catch {
      throw new GitCodeError(`GitCode ${method} ${file} request failed`);
    }
    if (method === 'GET' && response.status === 404) return null;
    if (!response.ok) throw new GitCodeError(`GitCode ${method} ${file} HTTP ${response.status}`);
    const data = await response.json().catch(() => null);
    if (!data || typeof data !== 'object') throw new GitCodeError(`Invalid GitCode ${method} response`);
    return data;
  }

  const current = await send('GET') as { sha?: string; type?: string; content?: string } | null;
  if (current && (current.type !== 'file' || !/^[0-9a-f]{40}$/i.test(current.sha ?? ''))) {
    throw new GitCodeError(`Invalid GitCode file metadata for ${file}`);
  }
  const content = encodeSnapshot(payload);
  if (typeof current?.content === 'string' && current.content.replace(/\s/g, '') === content) return;

  // Submit the observed blob SHA and let a concurrent update win instead of blindly retrying.
  const result = await send(current ? 'PUT' : 'POST', JSON.stringify({
    content, sha: current?.sha, message: `Sync Apex ${file}`
  })) as { commit?: { sha?: string }; content?: { path?: string } };
  if (!/^[0-9a-f]{40}$/i.test(result.commit?.sha ?? '') && result.content?.path !== file) {
    throw new GitCodeError(`GitCode did not confirm the update to ${file}`);
  }
}
