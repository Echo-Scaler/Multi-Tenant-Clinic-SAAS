import type { NextRequest } from 'next/server';

const INTERNAL_API_URL = (process.env.INTERNAL_API_URL || 'http://127.0.0.1:4000').replace(
  /\/$/,
  '',
);

async function proxyRequest(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const { path } = await context.params;
  const search = request.nextUrl.search;
  const targetUrl = `${INTERNAL_API_URL}/api/v1/${path.join('/')}${search}`;

  const forwardHeaders = new Headers();
  const forwardKeys = [
    'content-type',
    'cookie',
    'x-tenant-id',
    'x-requested-with',
    'stripe-signature',
    'accept',
  ];
  for (const key of forwardKeys) {
    const val = request.headers.get(key);
    if (val) forwardHeaders.set(key, val);
  }

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const body = hasBody ? await request.arrayBuffer() : undefined;

  const upstreamRes = await fetch(targetUrl, {
    method: request.method,
    headers: forwardHeaders,
    body,
    redirect: 'manual',
    cache: 'no-store',
  });

  const resHeaders = new Headers();
  upstreamRes.headers.forEach((value, key) => {
    if (key.toLowerCase() !== 'transfer-encoding' && key.toLowerCase() !== 'content-encoding') {
      resHeaders.append(key, value);
    }
  });

  const resBody = await upstreamRes.arrayBuffer();
  return new Response(resBody, {
    status: upstreamRes.status,
    headers: resHeaders,
  });
}

export const dynamic = 'force-dynamic';

export {
  proxyRequest as GET,
  proxyRequest as POST,
  proxyRequest as PATCH,
  proxyRequest as PUT,
  proxyRequest as DELETE,
  proxyRequest as OPTIONS,
};
