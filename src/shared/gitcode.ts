// Public project path only. Leave empty to build without a backup source.
export const DEFAULT_GITCODE_REPO = 'MooAisme/apex-map-data';

export type GitCodeFile = 'ranked.json' | 'stats.json';

export function parseGitCodeRepo(value: string | undefined): string | undefined {
  const path = value?.trim()
    .replace(/^https:\/\/(?:gitcode|atomgit)\.com\//i, '')
    .replace(/\/$/, '').replace(/\.git$/i, '');
  if (!path || !/^[\w-][\w.-]*\/[\w-][\w.-]*$/.test(path)) return undefined;
  return path;
}

export function gitCodeRawUrl(file: GitCodeFile, value = DEFAULT_GITCODE_REPO): string | undefined {
  const repo = parseGitCodeRepo(value);
  // The preview host may refuse public JSON. The Raw API reads the default branch.
  return repo ? `https://api.gitcode.com/api/v5/repos/${repo}/raw/${file}` : undefined;
}
