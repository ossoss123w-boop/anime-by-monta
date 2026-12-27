import { handleApiRequest } from './src/shared/streamEngine';

export interface Env {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-api-key, Range, Accept',
        },
      });
    }
    if (url.pathname.startsWith('/api/')) {
      return await handleApiRequest(request, url);
    }
    return await env.ASSETS.fetch(request);
  },
};
