import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createMapService } from '../main/mapService';
import { createRankedStatsService } from '../main/rankedStats';

// Standalone preview uses the same parser and cache rules as Electron.
export default defineConfig({
  plugins: [react(), {
    name: 'ranked-preview',
    configureServer(server) {
      const service = createMapService(resolve('.vite', 'preview', 'ranked.json'));
      const getStats = createRankedStatsService(fetch);
      server.middlewares.use('/api/ranked-stats', async (request, response) => {
        const params = new URL(request.url ?? '/', 'http://localhost').searchParams;
        const result = await getStats(params.get('force') === 'true');
        response.writeHead(result.data ? 200 : 503, {
          'Content-Type': 'application/json', 'Cache-Control': 'no-store'
        }).end(JSON.stringify(result));
      });
      server.middlewares.use('/api/ranked', async (request, response) => {
        const params = new URL(request.url ?? '/', 'http://localhost').searchParams;
        const result = await service.getRotation(params.get('force') === 'true');
        response.writeHead(result.data ? 200 : 503, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store'
        }).end(JSON.stringify(result));
      });
    }
  }]
});
