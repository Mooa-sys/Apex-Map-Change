import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppUpdateService } from '../src/main/appUpdate';

const releases = 'https://github.com/Mooa-sys/apex-map-rotation-desktop-widget/releases';
const version = '3.10.0';
const name = 'Apex-Map-Change-Setup-3.10.0-x64.exe';
const url = `${releases}/download/v${version}/${name}`;
const bytes = 'MZ tiny update fixture';
const hash = createHash('sha256').update(bytes).digest('hex');
const asset = { name, browser_download_url: url, digest: 'sha256:' + hash, size: bytes.length, state: 'uploaded' };
const release = { tag_name: 'v' + version, draft: false, prerelease: false, assets: [asset] };
const sums = `${'0'.repeat(64)}  Apex-Map-Change-${version}-Windows-x64.zip\r\n${hash}  ${name}\r\n`;

describe('on-demand GitHub updates', () => {
  let temp: string;
  beforeEach(async () => { temp = await mkdtemp(join(tmpdir(), 'apex-update-test-')); });
  afterEach(async () => { await rm(temp, { recursive: true, force: true }); });

  it.each(['3.10.0', '3.10.1', '4.0.0'])('never offers to reinstall or downgrade %s', async installed => {
    const request = vi.fn(async () => Response.json(release));
    const service = createAppUpdateService(installed, temp, request);
    expect(request).not.toHaveBeenCalled();
    expect(await service.check()).toEqual({ status: 'current', version });
    await expect(service.download(version)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('pins the confirmed version, coalesces requests and only finishes progress after verification', async () => {
    const request = vi.fn(async () => new Response(bytes)).mockResolvedValueOnce(Response.json(release));
    const service = createAppUpdateService('3.9.9', temp, request);
    await expect(service.download(version)).rejects.toThrow();
    const checking = service.check();
    expect(service.check()).toBe(checking);
    expect(await checking).toEqual({ status: 'available', version });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      'https://api.github.com/repos/Mooa-sys/apex-map-rotation-desktop-widget/releases/latest',
      expect.objectContaining({ redirect: 'error', credentials: 'omit', signal: expect.any(AbortSignal) })
    );
    await expect(service.download('../other.exe')).rejects.toThrow();
    await expect(service.download('3.10.1')).rejects.toThrow();
    const updates: number[] = [];
    const downloading = service.download(version, value => updates.push(value));
    expect(service.download(version)).toBe(downloading);
    expect(await service.check()).toEqual({ status: 'available', version });
    const output = await downloading;
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith(url, expect.objectContaining({ credentials: 'omit' }));
    expect(dirname(dirname(output))).toBe(temp);
    expect(basename(output)).toBe(name);
    expect(await readFile(output, 'utf8')).toBe(bytes);
    expect(updates).toEqual([0, 99, 100]);
  });

  it('rejects ambiguous, unpublished, untrusted and incompatible releases', async () => {
    for (const change of [
      { draft: true }, { prerelease: true }, { tag_name: 'v3.10.0-rc.1' }, { tag_name: 'v3.10.0/../bad' },
      { assets: [] }, { assets: [asset, asset] }, { assets: [{ ...asset, name: 'other.exe' }] },
      { assets: [{ ...asset, browser_download_url: 'https://other.example/setup.exe' }] },
      { assets: [{ ...asset, size: 2 ** 32 }] }, { assets: [{ ...asset, digest: 'sha256:incorrect' }] }
    ]) {
      const request = vi.fn(async () => Response.json({ ...release, ...change }));
      const service = createAppUpdateService('3.0.0', temp, request);
      expect(await service.check()).toEqual({ status: 'unavailable' });
      await expect(service.download(version)).rejects.toThrow();
      expect(request).toHaveBeenCalledTimes(1);
    }
  });

  it('uses the exact release checksum when the API omits the digest', async () => {
    const request = vi.fn(async () => new Response(bytes))
      .mockResolvedValueOnce(Response.json({ ...release, assets: [{ ...asset, digest: null }] }))
      .mockResolvedValueOnce(new Response(sums));
    const service = createAppUpdateService('3.0.0', temp, request);
    expect(await service.check()).toEqual({ status: 'available', version });
    expect(request).toHaveBeenLastCalledWith(`${releases}/download/v${version}/SHA256SUMS.txt`, expect.anything());
    expect(await readFile(await service.download(version), 'utf8')).toBe(bytes);
  });

  it('resolves the repository’s latest checksum list and confirms availability when rate limited', async () => {
    const request = vi.fn(async () => new Response(bytes))
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(new Response(sums))
      .mockResolvedValueOnce(new Response(null));
    const service = createAppUpdateService('3.0.0', temp, request);
    expect(await service.check()).toEqual({ status: 'available', version });
    expect(request).toHaveBeenNthCalledWith(2, `${releases}/latest/download/SHA256SUMS.txt`, expect.anything());
    expect(request).toHaveBeenNthCalledWith(3, url, expect.objectContaining({ method: 'HEAD' }));
    expect(await readFile(await service.download(version), 'utf8')).toBe(bytes);
    expect(request).toHaveBeenLastCalledWith(url, expect.objectContaining({ method: 'GET' }));
  });

  it('fails closed on invalid manifests, missing installers and failed checks', async () => {
    for (const contents of [sums + sums, sums.replace(name, '../' + name), sums.replace(hash, 'abc'), sums]) {
      const request = vi.fn(async () => new Response(null, { status: 404 }))
        .mockResolvedValueOnce(new Response(null, { status: 429 }))
        .mockResolvedValueOnce(new Response(contents));
      const service = createAppUpdateService('3.0.0', temp, request);
      expect(await service.check()).toEqual({ status: 'unavailable' });
      await expect(service.download(version)).rejects.toThrow();
    }
    const offline = vi.fn(async (): Promise<Response> => { throw new Error('offline'); })
      .mockResolvedValueOnce(Response.json(release));
    const service = createAppUpdateService('3.0.0', temp, offline);
    expect(await service.check()).toEqual({ status: 'available', version });
    expect(await service.check()).toEqual({ status: 'error' });
    await expect(service.download(version)).rejects.toThrow();
  });

  it('removes incomplete downloads after a size or hash mismatch and allows retries', async () => {
    const request = vi.fn(async () => new Response(bytes))
      .mockResolvedValueOnce(Response.json(release))
      .mockResolvedValueOnce(new Response(bytes.replace('MZ', 'XX')))
      .mockResolvedValueOnce(new Response(bytes.slice(1)))
      .mockResolvedValueOnce(new Response(bytes + 'extra'));
    const service = createAppUpdateService('3.0.0', temp, request);
    await service.check();
    const progress = vi.fn();
    for (let n = 0; n < 3; n++) {
      await expect(service.download(version, progress)).rejects.toThrow();
      expect(progress).not.toHaveBeenCalledWith(100);
      expect(await readdir(temp)).toEqual([]);
    }
    expect(await readFile(await service.download(version), 'utf8')).toBe(bytes);
  });
});
