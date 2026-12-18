import { describe, expect, it } from 'vitest';
import { gitCodeRawUrl, parseGitCodeRepo } from '../src/shared/gitcode';

describe('GitCode project configuration', () => {
  it('uses the same default branch for web links, HTTPS clone URLs and paths', () => {
    const path = 'account_123/apex-map.data';
    for (const value of [path, ` https://gitcode.com/${path}/ `, `https://atomgit.com/${path}.git`]) {
      expect(parseGitCodeRepo(value)).toBe(path);
      expect(gitCodeRawUrl('ranked.json', value)).toBe(`https://api.gitcode.com/api/v5/repos/${path}/raw/ranked.json`);
    }
  });

  it('rejects other origins, embedded credentials and anything except a project path', () => {
    for (const value of [
      '', 'off', 'user', 'https://gitcode.com.example.org/u/r', 'https://token@gitcode.com/u/r',
      'u/../r', '../r', 'u/..', 'u/r?token=secret', 'u/r#main', 'u/r/blob/main/file', 'u/r%2fother'
    ]) {
      expect(gitCodeRawUrl('stats.json', value)).toBeUndefined();
    }
  });
});
