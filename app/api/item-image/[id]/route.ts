import { engine } from '@/lib/server/backend';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Artwork uploaded for a marketplace item in Admin (catalogAssets/{id}). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-z0-9_]{1,48}$/.test(id)) return new Response('not found', { status: 404 });
  try {
    const a = await engine().store.get<{ type: string; data: string }>(`catalogAssets/${id}`);
    if (!a || !/^image\/(png|jpeg|webp)$/.test(a.type)) return new Response('not found', { status: 404 });
    return new Response(Buffer.from(a.data, 'base64'), {
      headers: {
        'content-type': a.type,
        // URLs carry ?v=<upload time>, so a new upload is a new URL.
        'cache-control': 'public, max-age=31536000, immutable',
        'x-content-type-options': 'nosniff',
      },
    });
  } catch {
    return new Response('unavailable', { status: 503 });
  }
}
