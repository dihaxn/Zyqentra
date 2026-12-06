'use server';

import { revalidatePath } from 'next/cache';
import { requireSession } from '../../../lib/auth.mjs';
import { adLimits } from '../../../lib/ads.mjs';
import { adsSettings, createAdsApi } from '../../../lib/ads-api.mjs';
import { approveProposal, pauseCampaign, refreshCampaigns, rejectProposal } from '../../../lib/ads-run.mjs';
import { contentDir } from '../../../lib/content.mjs';

function failure(error) {
  return { ok: false, message: error instanceof Error ? error.message : 'Something went wrong.' };
}

async function toJpeg(bytes) {
  const { default: sharp } = await import('sharp');
  return sharp(bytes).flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer();
}

function api() {
  const settings = adsSettings();
  return settings ? createAdsApi({ settings, toJpeg }) : null;
}

export async function approveAd(_previous, form) {
  try {
    await requireSession();
    const result = await approveProposal({ dir: contentDir(), id: String(form.get('id') ?? ''), form, limits: adLimits(), api: api() });
    revalidatePath('/ads');
    return result;
  } catch (error) {
    return failure(error);
  }
}

export async function rejectAd(_previous, form) {
  try {
    await requireSession();
    const result = rejectProposal({ dir: contentDir(), id: String(form.get('id') ?? ''), note: form.get('note') });
    revalidatePath('/ads');
    return result;
  } catch (error) {
    return failure(error);
  }
}

export async function pauseAd(_previous, form) {
  try {
    await requireSession();
    const result = await pauseCampaign({ dir: contentDir(), id: String(form.get('id') ?? ''), api: api() });
    revalidatePath('/ads');
    return result;
  } catch (error) {
    return failure(error);
  }
}

export async function refreshAds() {
  try {
    await requireSession();
    await refreshCampaigns({ dir: contentDir(), api: api() });
    revalidatePath('/ads');
    return { ok: true, message: 'Results updated.' };
  } catch (error) {
    return failure(error);
  }
}
