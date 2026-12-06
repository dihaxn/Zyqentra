import { createReadStream, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { isSignedIn } from '../../../../../lib/auth.mjs';
import { MEDIA_FILE, MEDIA_TYPES, contentDir, mediaPath } from '../../../../../lib/content.mjs';

export const dynamic = 'force-dynamic';

/** Preview a queued post's media. Signed-in only; supports Range so videos can seek. */
export async function GET(request, { params }) {
  if (!(await isSignedIn())) return new Response('Sign in first.', { status: 401 });
  const { file } = await params;
  const match = MEDIA_FILE.exec(file ?? '');
  if (!match) return new Response('Not found.', { status: 404 });
  const target = mediaPath(contentDir(), file);
  let size;
  try {
    size = statSync(target).size;
  } catch {
    return new Response('Not found.', { status: 404 });
  }
  const headers = {
    'Content-Type': MEDIA_TYPES[match[3]],
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '');
  if (range && (range[1] !== '' || range[2] !== '')) {
    let start = range[1] === '' ? size - Number(range[2]) : Number(range[1]);
    let end = range[1] === '' || range[2] === '' ? size - 1 : Number(range[2]);
    start = Math.max(0, start);
    end = Math.min(size - 1, end);
    if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    const stream = Readable.toWeb(createReadStream(target, { start, end }));
    return new Response(stream, {
      status: 206,
      headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) },
    });
  }
  return new Response(Readable.toWeb(createReadStream(target)), { headers: { ...headers, 'Content-Length': String(size) } });
}
