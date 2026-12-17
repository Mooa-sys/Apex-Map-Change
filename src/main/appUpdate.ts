import { createHash } from 'node:crypto';
import { mkdtemp, open, rename, rmdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { UpdateCheck } from '../shared/appUpdate';

const REPO = 'Mooa-sys/apex-map-rotation-desktop-widget';
const RELEASES = `https://github.com/${REPO}/releases`;
const API = `https://api.github.com/repos/${REPO}/releases/latest`;
const VERSION = /^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/;
const MAX_SIZE = 300 * 1024 * 1024;
const SUMS = 'SHA256SUMS.txt';

type Request = (url: string, init: RequestInit) => Promise<Response>;
type Installer = { version: string; hash: string; size?: number };
type Progress = (percent: number) => void;

function setupName(version: string) {
  return `Apex-Map-Change-Setup-${version}-x64.exe`;
}

function assetUrl(version: string, name: string) {
  return `${RELEASES}/download/v${version}/${name}`;
}

function newer(version: string, current: string) {
  const local = current.split('.').map(Number);
  const remote = version.split('.').map(Number);
  const index = remote.findIndex((value, i) => value !== local[i]);
  return index !== -1 && remote[index] > local[index];
}

async function readBody(response: Response, limit: number, consume: (chunk: Uint8Array, count: number) => Promise<void>) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Empty download');
  let count = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return count;
      count += value.byteLength;
      if (count > limit) throw new Error('Download exceeds expected size');
      await consume(value, count);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function text(response: Response, limit: number) {
  const chunks: Uint8Array[] = [];
  await readBody(response, limit, async chunk => { chunks.push(chunk); });
  return Buffer.concat(chunks).toString('utf8');
}

function fromChecksums(contents: string): Installer | undefined {
  const rows = [...contents.matchAll(/^([0-9a-fA-F]{64})[ \t]+\*?Apex-Map-Change-Setup-([\d.]+)-x64\.exe[ \t]*$/gm)];
  if (rows.length !== 1 || !VERSION.test(rows[0][2])) return;
  return { version: rows[0][2], hash: rows[0][1].toLowerCase() };
}

export function createAppUpdateService(currentVersion: string, tempDir: string, request: Request) {
  let offered: Installer | undefined;
  let checking: Promise<UpdateCheck> | undefined;
  let downloading: Promise<string> | undefined;

  async function get(url: string, signal: AbortSignal, method = 'GET') {
    const api = url === API;
    const response = await request(url, {
      method, signal, cache: 'no-store', credentials: 'omit', redirect: api ? 'error' : 'follow',
      headers: { Accept: api ? 'application/vnd.github+json' : 'application/octet-stream', 'User-Agent': 'Apex-Map-Change' }
    });
    // Electron 33 leaves Response.url empty. All initial URLs are constructed here,
    // never taken from the renderer, an arbitrary release link or a redirect header.
    if (response.url && response.url !== url && (api || new URL(response.url).origin !== 'https://release-assets.githubusercontent.com')) {
      await response.body?.cancel();
      throw new Error('Unexpected release host');
    }
    if (response.status !== 200) {
      await response.body?.cancel();
      if (response.status === 404) return;
      throw new Error('Release request failed');
    }
    return response;
  }

  async function checksums(url: string, signal: AbortSignal) {
    const response = await get(url, signal);
    return response && fromChecksums(await text(response, 64 * 1024));
  }

  async function latest(): Promise<UpdateCheck> {
    if (!VERSION.test(currentVersion)) return { status: 'error' };
    const unavailable = { status: 'unavailable' } as const;
    const api = await get(API, AbortSignal.timeout(8_000)).catch(() => undefined);
    const signal = AbortSignal.timeout(15_000);
    if (api) {
      const release = JSON.parse(await text(api, 1024 * 1024));
      const tag = release?.tag_name;
      if (release?.draft !== false || release.prerelease !== false || typeof tag !== 'string'
        || !tag.startsWith('v') || !VERSION.test(tag.slice(1))) return unavailable;
      const version = tag.slice(1);
      if (!newer(version, currentVersion)) return { status: 'current', version };
      const name = setupName(version);
      if (!Array.isArray(release.assets)) return unavailable;
      const matches = release.assets.filter((asset: { name?: string }) => asset?.name === name);
      const asset = matches[0];
      if (matches.length !== 1 || asset.state !== 'uploaded' || asset.browser_download_url !== assetUrl(version, name)
        || !Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > MAX_SIZE) return unavailable;
      let hash: string;
      if (asset.digest == null) {
        const sums = await checksums(assetUrl(version, SUMS), signal);
        if (sums?.version !== version) return unavailable;
        hash = sums.hash;
      } else {
        if (typeof asset.digest !== 'string' || !/^sha256:[a-f0-9]{64}$/i.test(asset.digest)) return unavailable;
        hash = asset.digest.slice(7).toLowerCase();
      }
      offered = { version, hash, size: asset.size };
    } else {
      // Public GitHub API requests can be rate limited for an entire shared IP.
      // The repository's latest release also publishes a versioned checksum list.
      const sums = await checksums(`${RELEASES}/latest/download/${SUMS}`, signal);
      if (!sums) return unavailable;
      const { version } = sums;
      if (!newer(version, currentVersion)) return { status: 'current', version };
      const info = await get(assetUrl(version, setupName(version)), signal, 'HEAD');
      if (!info) return unavailable;
      offered = sums;
    }
    return { status: 'available', version: offered.version };
  }

  function check(): Promise<UpdateCheck> {
    if (checking) return checking;
    if (downloading && offered) return Promise.resolve({ status: 'available', version: offered.version });
    offered = undefined;
    checking = latest().catch(() => ({ status: 'error' } as const)).finally(() => { checking = undefined; });
    return checking;
  }

  async function save({ version, hash, size }: Installer, onProgress?: Progress) {
    const name = setupName(version);
    const folder = await mkdtemp(join(tempDir, 'ApexMapChange-'));
    const path = join(folder, name);
    const part = path + '.part';
    const controller = new AbortController();
    const idle = setTimeout(() => controller.abort(), 45_000);
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60 * 60_000)]);
      onProgress?.(0);
      const response = await get(assetUrl(version, name), signal);
      if (!response) throw new Error('Installer not found');
      const declared = response.headers.get('content-length');
      const expected = declared == null ? size : Number(declared);
      if (expected != null && (!Number.isSafeInteger(expected) || expected <= 0 || expected > MAX_SIZE
        || (size != null && size !== expected))) throw new Error('Invalid installer size');
      const digest = createHash('sha256');
      const file = await open(part, 'wx');
      let progress = 0;
      let count: number;
      try {
        count = await readBody(response, expected ?? MAX_SIZE, async (chunk, total) => {
          idle.refresh();
          digest.update(chunk);
          await file.writeFile(chunk);
          const percent = expected ? Math.min(99, Math.floor(total * 100 / expected)) : 0;
          if (percent > progress) {
            progress = percent;
            onProgress?.(percent);
          }
        });
      } finally {
        await file.close();
      }
      if (!count || (expected != null && expected !== count) || digest.digest('hex') !== hash) {
        throw new Error('Installer verification failed');
      }
      await rename(part, path);
      onProgress?.(100);
      return path;
    } catch (error) {
      controller.abort();
      await unlink(part).catch(() => {});
      await unlink(path).catch(() => {});
      await rmdir(folder).catch(() => {});
      throw error;
    } finally {
      clearTimeout(idle);
    }
  }

  function download(version: string, onProgress?: Progress): Promise<string> {
    if (!offered || offered.version !== version) return Promise.reject(new Error('No matching update'));
    downloading ??= save(offered, onProgress).finally(() => { downloading = undefined; });
    return downloading;
  }

  return { check, download };
}
