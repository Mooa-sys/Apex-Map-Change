import type { GitCodeFile } from './gitcode';

// Public data repository. APEX_CNB_REPO=off disables this mirror locally.
export const DEFAULT_CNB_REPO = 'apex-map-data/apex-map-data';

export function parseCnbRepo(value: string): string | undefined {
  const repo = value.trim().replace(/^https:\/\/cnb\.cool\//i, '').replace(/\/$/, '').replace(/\.git$/i, '');
  const parts = repo.split('/');
  // CNB repositories may be nested inside subgroups. Reject file-view URLs and credentials.
  if (parts.length < 2 || parts.some(part => !/^[\w-][\w.-]*$/.test(part) || part === '-')) return;
  return repo;
}

export function cnbRawUrl(file: GitCodeFile, value = DEFAULT_CNB_REPO): string | undefined {
  const repo = parseCnbRepo(value);
  if (!repo) return;
  return `https://cnb.cool/${repo}/-/git/raw/main/${file}`;
}
