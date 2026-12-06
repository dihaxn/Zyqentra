// Publishing to Facebook Pages, Instagram (Business/Creator) and TikTok. Runs only in the
// console's server after a signed-in human approves a post. The publishing tokens live in the
// console's environment; the Gateway and its agents never see them.
//
// Environment:
//   META_PAGE_ID, META_PAGE_ACCESS_TOKEN, META_IG_USER_ID, META_GRAPH_VERSION (default v25.0)
//   TIKTOK_ACCESS_TOKEN (scope video.publish), TIKTOK_PRIVACY_LEVEL (default SELF_ONLY)
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ZYQENTRA_MEDIA_BUCKET (public bucket, default zyqentra-media)
//     Instagram fetches media from a public URL, so media is uploaded there first.

import { postFormat } from './content.mjs';

const GRAPH = 'https://graph.facebook.com';
const TIKTOK = 'https://open.tiktokapis.com/v2';
const MB = 1024 * 1024;

export function publishSettings(env = process.env) {
  const version = /^v\d+\.\d+$/.test(env.META_GRAPH_VERSION ?? '') ? env.META_GRAPH_VERSION : 'v25.0';
  return {
    meta: env.META_PAGE_ACCESS_TOKEN ? { token: env.META_PAGE_ACCESS_TOKEN, pageId: env.META_PAGE_ID, igUserId: env.META_IG_USER_ID, version } : null,
    tiktok: env.TIKTOK_ACCESS_TOKEN ? { token: env.TIKTOK_ACCESS_TOKEN, privacy: env.TIKTOK_PRIVACY_LEVEL || 'SELF_ONLY' } : null,
    storage:
      env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY
        ? { url: env.SUPABASE_URL.replace(/\/+$/, ''), key: env.SUPABASE_SERVICE_ROLE_KEY, bucket: env.ZYQENTRA_MEDIA_BUCKET || 'zyqentra-media' }
        : null,
  };
}

/** What is configured, for the Content page (no secrets). */
export function publishReadiness(settings) {
  return {
    facebook: Boolean(settings.meta?.pageId) ? null : 'Set META_PAGE_ID and META_PAGE_ACCESS_TOKEN for the console.',
    instagram: !settings.meta?.igUserId
      ? 'Set META_IG_USER_ID and META_PAGE_ACCESS_TOKEN for the console.'
      : !settings.storage
        ? 'Instagram needs public media hosting: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.'
        : null,
    tiktok: settings.tiktok ? null : 'Set TIKTOK_ACCESS_TOKEN for the console.',
  };
}

function numericId(value, name) {
  if (!/^\d{3,30}$/.test(String(value ?? ''))) throw new Error(`${name} must be set to a numeric id.`);
  return String(value);
}

/** TikTok chunk plan: whole file up to 64 MB, else 10 MB chunks with the remainder in the last. */
export function tiktokChunks(size) {
  if (size <= 64 * MB) return { chunkSize: size, count: 1, ranges: [[0, size - 1]] };
  const chunkSize = 10 * MB;
  const count = Math.floor(size / chunkSize);
  const ranges = Array.from({ length: count }, (_, index) => [index * chunkSize, index === count - 1 ? size - 1 : (index + 1) * chunkSize - 1]);
  return { chunkSize, count, ranges };
}

export function createPublisher({ settings, fetchImpl = fetch, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), toJpeg }) {
  async function graph(method, pathAndQuery, body) {
    const { token, version } = settings.meta;
    const response = await fetchImpl(`${GRAPH}/${version}/${pathAndQuery}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body instanceof URLSearchParams ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
      ...(body ? { body } : {}),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.error) throw new Error(data?.error?.message ?? `Facebook API HTTP ${response.status}`);
    return data;
  }

  async function tiktok(pathName, body) {
    const response = await fetchImpl(`${TIKTOK}/${pathName}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${settings.tiktok.token}`, 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(body ?? {}),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || (data?.error?.code && data.error.code !== 'ok')) {
      throw new Error(`TikTok: ${data?.error?.message || data?.error?.code || `HTTP ${response.status}`}`);
    }
    return data.data ?? {};
  }

  /** Upload media to the public bucket once per variant and return its public URL. */
  const uploaded = new Map();
  async function publicUrl(name, bytes, mimeType) {
    if (uploaded.has(name)) return uploaded.get(name);
    if (!settings.storage) throw new Error('Public media hosting is not set up (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY).');
    const { url, key, bucket } = settings.storage;
    const object = `${encodeURIComponent(bucket)}/${encodeURIComponent(name)}`;
    const response = await fetchImpl(`${url}/storage/v1/object/${object}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, apikey: key, 'Content-Type': mimeType, 'x-upsert': 'true' },
      body: bytes,
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(`Media upload failed: ${data?.message ?? data?.error ?? `HTTP ${response.status}`}`);
    }
    const link = `${url}/storage/v1/object/public/${object}`;
    uploaded.set(name, link);
    return link;
  }

  /** Facebook's resumable upload for Reels and video stories: start, send the file, finish. */
  async function facebookVideoUpload(page, edge, media, finish) {
    const started = await graph('POST', `${page}/${edge}`, new URLSearchParams({ upload_phase: 'start' }));
    const videoId = numericId(started.video_id, 'Facebook video id');
    if (!/^https:\/\/rupload\.facebook\.com\//.test(started.upload_url ?? '')) throw new Error('Facebook returned an unexpected upload host.');
    const hosted = settings.storage ? await publicUrl(media.file, media.bytes, media.mimeType) : null;
    const upload = await fetchImpl(started.upload_url, {
      method: 'POST',
      headers: hosted
        ? { Authorization: `OAuth ${settings.meta.token}`, file_url: hosted }
        : { Authorization: `OAuth ${settings.meta.token}`, offset: '0', file_size: String(media.bytes.length), 'Content-Type': 'application/octet-stream' },
      ...(hosted ? {} : { body: media.bytes }),
    });
    const uploaded = await upload.json().catch(() => ({}));
    if (!upload.ok || uploaded?.success === false) throw new Error(`Facebook video upload failed: ${uploaded?.error?.message ?? `HTTP ${upload.status}`}`);
    const done = await graph('POST', `${page}/${edge}`, new URLSearchParams({ upload_phase: 'finish', video_id: videoId, ...finish }));
    return { videoId, done };
  }

  /** Upload a photo without publishing it, to attach to a story or a multi-photo post. */
  async function facebookUnpublishedPhoto(page, media) {
    const hosted = settings.storage ? await publicUrl(media.file, media.bytes, media.mimeType) : null;
    let body;
    if (hosted) body = new URLSearchParams({ url: hosted, published: 'false' });
    else {
      body = new FormData();
      body.set('source', new Blob([media.bytes], { type: media.mimeType }), media.file);
      body.set('published', 'false');
    }
    return numericId((await graph('POST', `${page}/photos`, body)).id, 'Facebook photo id');
  }

  async function facebook(post, caption, media, files) {
    if (!settings.meta) throw new Error('Set META_PAGE_ACCESS_TOKEN for the console.');
    const page = numericId(settings.meta.pageId, 'META_PAGE_ID');
    const format = postFormat(post);
    if (format === 'story') {
      if (!media) throw new Error('A story needs an image or video.');
      if (media.kind === 'video') {
        const { videoId, done } = await facebookVideoUpload(page, 'video_stories', media, {});
        return { id: done.post_id ?? videoId, url: null, note: 'Story: visible for 24 hours.' };
      }
      const story = await graph('POST', `${page}/photo_stories`, new URLSearchParams({ photo_id: await facebookUnpublishedPhoto(page, media) }));
      return { id: story.post_id ?? null, url: null, note: 'Story: visible for 24 hours.' };
    }
    if (format === 'reel') {
      if (media?.kind !== 'video') throw new Error('A reel needs a video.');
      const { videoId } = await facebookVideoUpload(page, 'video_reels', media, { video_state: 'PUBLISHED', description: caption });
      return { id: videoId, url: `https://www.facebook.com/reel/${videoId}` };
    }
    if (format === 'carousel') {
      const body = new URLSearchParams({ message: caption });
      for (const [index, file] of files.entries()) body.set(`attached_media[${index}]`, JSON.stringify({ media_fbid: await facebookUnpublishedPhoto(page, file) }));
      const data = await graph('POST', `${page}/feed`, body);
      return { id: data.id, url: `https://www.facebook.com/${data.id}` };
    }
    if (!media) {
      const data = await graph('POST', `${page}/feed`, new URLSearchParams({ message: caption }));
      return { id: data.id, url: `https://www.facebook.com/${data.id}` };
    }
    const hosted = settings.storage ? await publicUrl(media.file, media.bytes, media.mimeType) : null;
    if (media.kind === 'image') {
      let body;
      if (hosted) body = new URLSearchParams({ url: hosted, caption, published: 'true' });
      else {
        body = new FormData();
        body.set('source', new Blob([media.bytes], { type: media.mimeType }), media.file);
        body.set('caption', caption);
        body.set('published', 'true');
      }
      const data = await graph('POST', `${page}/photos`, body);
      return { id: data.post_id ?? data.id, url: `https://www.facebook.com/${data.post_id ?? data.id}` };
    }
    let body;
    if (hosted) body = new URLSearchParams({ file_url: hosted, description: caption });
    else {
      body = new FormData();
      body.set('source', new Blob([media.bytes], { type: media.mimeType }), media.file);
      body.set('description', caption);
    }
    const data = await graph('POST', `${page}/videos`, body);
    return { id: data.id, url: `https://www.facebook.com/${page}/videos/${data.id}` };
  }

  /** Instagram's API only accepts JPEG images: convert and host anything else. */
  async function instagramImageUrl(post, media) {
    let jpeg = media;
    if (media.mimeType !== 'image/jpeg') {
      if (!toJpeg) throw new Error('Instagram needs a JPEG image and no converter is available.');
      jpeg = { ...media, file: media.file.replace(/\.[a-z0-9]+$/, '.jpg'), bytes: await toJpeg(media.bytes), mimeType: 'image/jpeg' };
    }
    return publicUrl(jpeg.file, jpeg.bytes, jpeg.mimeType);
  }

  async function instagram(post, caption, media, files) {
    if (!settings.meta) throw new Error('Set META_PAGE_ACCESS_TOKEN for the console.');
    const user = numericId(settings.meta.igUserId, 'META_IG_USER_ID');
    if (!media) throw new Error('Instagram posts need an image or video.');
    const format = postFormat(post);
    let params;
    let wait = 12; // up to a minute
    if (format === 'carousel') {
      const children = [];
      for (const file of files) {
        const child = await graph('POST', `${user}/media`, new URLSearchParams({ image_url: await instagramImageUrl(post, file), is_carousel_item: 'true' }));
        children.push(numericId(child.id, 'Instagram container id'));
      }
      params = new URLSearchParams({ media_type: 'CAROUSEL', children: children.join(','), caption });
    } else if (format === 'story') {
      // Stories carry no caption.
      params =
        media.kind === 'image'
          ? new URLSearchParams({ media_type: 'STORIES', image_url: await instagramImageUrl(post, media) })
          : new URLSearchParams({ media_type: 'STORIES', video_url: await publicUrl(media.file, media.bytes, media.mimeType) });
      if (media.kind === 'video') wait = 60;
    } else if (media.kind === 'image') {
      params = new URLSearchParams({ image_url: await instagramImageUrl(post, media), caption });
    } else {
      params = new URLSearchParams({ media_type: 'REELS', video_url: await publicUrl(media.file, media.bytes, media.mimeType), caption, share_to_feed: 'true' });
      wait = 60; // up to five minutes
    }
    const container = await graph('POST', `${user}/media`, params);
    const containerId = numericId(container.id, 'Instagram container id');
    for (let attempt = 0; ; attempt += 1) {
      const state = await graph('GET', `${containerId}?fields=status_code,status`);
      if (state.status_code === 'FINISHED') break;
      if (state.status_code === 'ERROR' || state.status_code === 'EXPIRED') throw new Error(`Instagram could not process the media: ${state.status ?? state.status_code}`);
      if (attempt >= wait) throw new Error('Instagram is still processing the media; try again in a few minutes.');
      await sleep(5000);
    }
    const published = await graph('POST', `${user}/media_publish`, new URLSearchParams({ creation_id: containerId }));
    const id = numericId(published.id, 'Instagram media id');
    const details = await graph('GET', `${id}?fields=permalink`).catch(() => ({}));
    return { id, url: details.permalink ?? null, ...(format === 'story' ? { note: 'Story: visible for 24 hours.' } : {}) };
  }

  async function tiktokVideo(post, caption, media) {
    if (!settings.tiktok) throw new Error('Set TIKTOK_ACCESS_TOKEN for the console.');
    if (media?.kind !== 'video') throw new Error('TikTok posts need a video.');
    const creator = await tiktok('post/publish/creator_info/query/', {});
    const options = creator.privacy_level_options ?? [];
    const privacy = options.includes(settings.tiktok.privacy) ? settings.tiktok.privacy : options.includes('SELF_ONLY') ? 'SELF_ONLY' : options[0];
    if (!privacy) throw new Error('TikTok returned no privacy options for this account.');
    const size = media.bytes.length;
    const plan = tiktokChunks(size);
    const init = await tiktok('post/publish/video/init/', {
      post_info: { title: caption, privacy_level: privacy, disable_duet: false, disable_comment: false, disable_stitch: false },
      source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: plan.chunkSize, total_chunk_count: plan.count },
    });
    if (!init.upload_url || !init.publish_id) throw new Error('TikTok did not return an upload URL.');
    if (!/^https:\/\/[^/]*tiktokapis\.com\//.test(init.upload_url) && !/^https:\/\/[^/]*\.tiktok\.com\//.test(init.upload_url)) {
      throw new Error('TikTok returned an unexpected upload host.');
    }
    for (const [first, last] of plan.ranges) {
      const chunk = media.bytes.subarray(first, last + 1);
      const response = await fetchImpl(init.upload_url, {
        method: 'PUT',
        headers: { 'Content-Type': media.mimeType, 'Content-Length': String(chunk.length), 'Content-Range': `bytes ${first}-${last}/${size}` },
        body: chunk,
      });
      if (!response.ok) throw new Error(`TikTok upload failed at bytes ${first}-${last} (HTTP ${response.status}).`);
    }
    for (let attempt = 0; attempt < 36; attempt += 1) {
      const status = await tiktok('post/publish/status/fetch/', { publish_id: init.publish_id });
      if (status.status === 'PUBLISH_COMPLETE') {
        const postId = status.publicaly_available_post_id?.[0];
        return { id: postId ? String(postId) : init.publish_id, url: null, note: privacy === 'SELF_ONLY' ? 'Posted as private (SELF_ONLY).' : undefined };
      }
      if (status.status === 'FAILED') throw new Error(`TikTok rejected the video: ${status.fail_reason ?? 'unknown reason'}`);
      await sleep(5000);
    }
    return { id: init.publish_id, url: null, note: 'TikTok accepted the video and is still processing it. Check the TikTok app.' };
  }

  const handlers = { facebook, instagram, tiktok: tiktokVideo };

  return {
    /** Publish one post to the chosen platforms, one after another; never throws. */
    async publish(post, platforms, media, now = () => Date.now(), more = []) {
      const results = {};
      const files = media ? [media, ...more] : [];
      for (const platform of platforms) {
        const caption = (post.captions?.[platform] ?? post.caption ?? '').trim();
        try {
          const outcome = await handlers[platform](post, caption, media, files);
          results[platform] = { status: 'published', ...outcome, at: now() };
        } catch (error) {
          results[platform] = { status: 'failed', error: error instanceof Error ? error.message : String(error), at: now() };
        }
      }
      return results;
    },
  };
}
