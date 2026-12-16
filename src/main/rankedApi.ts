import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { RotationResponse } from '../shared/mapRotation';
import type { MapService } from './mapService';

export const API_PORT = 17342;
const PATH = '/api/ranked';

export async function startRankedApi(service: MapService, port = API_PORT) {
  const server = createServer(async (request, response) => {
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    if (request.url !== PATH || request.method !== 'GET') {
      response.writeHead(404).end('{}');
      return;
    }
    try {
      const rotation = await service.getRotation();
      response.writeHead(rotation.data ? 200 : 503).end(JSON.stringify(rotation));
    } catch {
      const unavailable: RotationResponse = { data: null, error: 'ranked-sync-unavailable', isStale: false };
      response.writeHead(503).end(JSON.stringify(unavailable));
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${PATH}`;

  return {
    url,
    close: () => server.close(),
    async getRotation(force = false): Promise<RotationResponse> {
      // Only a user gesture in the desktop client can force an upstream request.
      if (force) return service.getRotation(true);
      const result = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      return result.json() as Promise<RotationResponse>;
    }
  };
}
