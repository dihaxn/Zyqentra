// Creating and pausing Meta campaigns. Runs only in the console's server after a signed-in
// human approves a proposal. The ads token lives in the console's environment; the Gateway and
// its agents never see it.
//
// Environment:
//   META_ADS_ACCESS_TOKEN  system-user token with ads_management, pages_manage_ads, pages_read_engagement
//   META_AD_ACCOUNT_ID     numeric ad account id (with or without act_)
//   META_PAGE_ID, META_IG_USER_ID, META_GRAPH_VERSION (default v25.0)
//   META_WHATSAPP_NUMBER   optional: the Page's WhatsApp number for chat ads, digits only
//
// Every campaign is created PAUSED with a lifetime budget and an end date on its ad set, and
// switched on only after all its parts exist. Meta enforces the lifetime budget itself, so the
// approved total is a hard ceiling even if this process dies.
import { minorUnits } from './ads.mjs';

const GRAPH = 'https://graph.facebook.com';
const DAY = 86_400_000;

export function adsSettings(env = process.env) {
  const account = String(env.META_AD_ACCOUNT_ID ?? '').trim().replace(/^act_/, '');
  const version = /^v\d+\.\d+$/.test(env.META_GRAPH_VERSION ?? '') ? env.META_GRAPH_VERSION : 'v25.0';
  if (!env.META_ADS_ACCESS_TOKEN || !account) return null;
  return {
    token: env.META_ADS_ACCESS_TOKEN,
    account,
    pageId: env.META_PAGE_ID,
    igUserId: env.META_IG_USER_ID,
    whatsappNumber: String(env.META_WHATSAPP_NUMBER ?? '').replace(/\D/g, '') || null,
    version,
  };
}

/** What is missing, for the Ads page (no secrets). */
export function adsReadiness(env = process.env) {
  if (!env.META_ADS_ACCESS_TOKEN) return 'Set META_ADS_ACCESS_TOKEN for the console (a token with ads_management).';
  if (!env.META_AD_ACCOUNT_ID) return 'Set META_AD_ACCOUNT_ID for the console.';
  if (!env.META_PAGE_ID) return 'Set META_PAGE_ID for the console.';
  return null;
}

function numericId(value, name) {
  if (!/^\d{3,30}$/.test(String(value ?? ''))) throw new Error(`${name} must be set to a numeric id.`);
  return String(value);
}

const KINDS = {
  boost: { objective: 'OUTCOME_ENGAGEMENT', goal: 'POST_ENGAGEMENT', destination: 'ON_POST' },
  messages: { objective: 'OUTCOME_ENGAGEMENT', goal: 'CONVERSATIONS' },
  traffic: { objective: 'OUTCOME_TRAFFIC', goal: 'LINK_CLICKS', destination: 'WEBSITE' },
};
const CHAT = {
  whatsapp: { destination: 'WHATSAPP', cta: 'WHATSAPP_MESSAGE', app: 'WHATSAPP', link: () => 'https://api.whatsapp.com/send' },
  messenger: { destination: 'MESSENGER', cta: 'MESSAGE_PAGE', app: 'MESSENGER', link: (page) => `https://m.me/${page}` },
  instagram: { destination: 'INSTAGRAM_DIRECT', cta: 'INSTAGRAM_MESSAGE', app: 'INSTAGRAM_DIRECT', link: () => 'https://www.instagram.com/' },
};

export function targetingFor(audience) {
  const genders = audience.genders === 'men' ? [1] : audience.genders === 'women' ? [2] : null;
  return {
    geo_locations: { countries: audience.countries },
    age_min: audience.ageMin,
    age_max: audience.ageMax,
    ...(genders ? { genders } : {}),
    // Keep to the approved audience instead of letting Meta widen it.
    targeting_automation: { advantage_audience: 0 },
  };
}

export function createAdsApi({ settings, fetchImpl = fetch, toJpeg }) {
  const account = numericId(settings.account, 'META_AD_ACCOUNT_ID');

  async function graph(method, pathAndQuery, body) {
    const response = await fetchImpl(`${GRAPH}/${settings.version}/${pathAndQuery}`, {
      method,
      headers: { Authorization: `Bearer ${settings.token}`, ...(body instanceof URLSearchParams ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
      ...(body ? { body } : {}),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.error) {
      const detail = data?.error?.error_user_msg ?? data?.error?.message ?? `HTTP ${response.status}`;
      throw new Error(`Meta: ${detail}`);
    }
    return data;
  }

  const form = (values) =>
    new URLSearchParams(Object.fromEntries(Object.entries(values).map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)])));

  async function uploadImage(media) {
    let image = media;
    if (media.mimeType === 'image/webp') {
      if (!toJpeg) throw new Error('This image is WebP and no converter is available.');
      image = { ...media, file: media.file.replace(/\.webp$/, '.jpg'), bytes: await toJpeg(media.bytes), mimeType: 'image/jpeg' };
    }
    const body = new FormData();
    body.set('filename', new Blob([image.bytes], { type: image.mimeType }), image.file);
    const data = await graph('POST', `act_${account}/adimages`, body);
    const hash = Object.values(data.images ?? {})[0]?.hash;
    if (!hash) throw new Error('Meta did not return an image hash.');
    return hash;
  }

  /** The existing post or Instagram media a boost promotes. */
  async function boostCreative(proposal, post) {
    const page = numericId(settings.pageId, 'META_PAGE_ID');
    const published = post.results?.[proposal.platform];
    if (published?.status !== 'published' || !published.id) throw new Error(`The post is not published on ${proposal.platform}.`);
    if (proposal.platform === 'instagram') {
      return { object_id: page, instagram_user_id: numericId(settings.igUserId, 'META_IG_USER_ID'), source_instagram_media_id: numericId(published.id, 'Instagram media id') };
    }
    let storyId = String(published.id);
    if (!storyId.includes('_')) {
      // A video upload returns the video's id; the ad needs the post that carries it.
      const video = post.media?.kind === 'video' ? await graph('GET', `${numericId(storyId, 'Facebook post id')}?fields=post_id`).catch(() => ({})) : {};
      storyId = `${page}_${video.post_id ?? storyId}`;
    }
    if (!/^\d+_\d+$/.test(storyId)) throw new Error('The Facebook post id is not usable for an ad.');
    return { object_story_id: storyId };
  }

  async function newCreative(proposal, post, media) {
    const page = numericId(settings.pageId, 'META_PAGE_ID');
    if (media?.kind !== 'image') throw new Error('This ad needs a post with an image.');
    const message = (proposal.primaryText ?? post.caption ?? '').trim();
    const chat = proposal.kind === 'messages' ? CHAT[proposal.destination] : null;
    if (proposal.kind === 'messages' && !chat) throw new Error('Unknown chat destination.');
    const link = chat ? chat.link(page) : proposal.link;
    const linkData = {
      image_hash: await uploadImage(media),
      link,
      message,
      ...(proposal.headline ? { name: proposal.headline } : {}),
      call_to_action: chat ? { type: chat.cta, value: { app_destination: chat.app } } : { type: 'LEARN_MORE', value: { link } },
    };
    return {
      object_story_spec: {
        page_id: page,
        ...(proposal.destination === 'instagram' ? { instagram_user_id: numericId(settings.igUserId, 'META_IG_USER_ID') } : {}),
        link_data: linkData,
      },
    };
  }

  return {
    /** The ad account's currency and whether it can run ads. */
    async account() {
      const data = await graph('GET', `act_${account}?fields=name,currency,account_status`);
      return { name: data.name ?? '', currency: data.currency ?? null, active: data.account_status === 1 };
    },

    /**
     * Create campaign, ad set, creative and ad for an approved proposal, then switch it on.
     * If any step fails the half-made campaign is deleted (it was never active).
     */
    async launch(proposal, post, media, now = Date.now()) {
      const kind = KINDS[proposal.kind];
      if (!kind) throw new Error(`A ${proposal.kind} proposal cannot be launched.`);
      const page = numericId(settings.pageId, 'META_PAGE_ID');
      const info = await this.account();
      if (info.currency !== proposal.budget.currency) {
        throw new Error(`The ad account bills in ${info.currency}, but this budget is in ${proposal.budget.currency}. Set ZYQENTRA_ADS_CURRENCY to ${info.currency} and ask for a new proposal.`);
      }
      // A lifetime budget needs an end time more than 24 hours away.
      const endsAt = new Date(now + proposal.budget.days * DAY + 10 * 60_000).toISOString();
      const chat = proposal.kind === 'messages' ? CHAT[proposal.destination] : null;
      const name = `ZQ ${proposal.id.slice(3)} ${proposal.name}`.slice(0, 120);

      const campaign = await graph(
        'POST',
        `act_${account}/campaigns`,
        form({ name, objective: kind.objective, status: 'PAUSED', buying_type: 'AUCTION', special_ad_categories: [], is_adset_budget_sharing_enabled: 'false' }),
      );
      const campaignId = numericId(campaign.id, 'campaign id');
      try {
        const adset = await graph(
          'POST',
          `act_${account}/adsets`,
          form({
            name,
            campaign_id: campaignId,
            billing_event: 'IMPRESSIONS',
            optimization_goal: kind.goal,
            bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
            lifetime_budget: String(minorUnits(proposal.budget.total)),
            end_time: endsAt,
            destination_type: chat ? chat.destination : kind.destination,
            targeting: targetingFor(proposal.audience),
            ...(proposal.kind === 'boost'
              ? {}
              : { promoted_object: { page_id: page, ...(proposal.destination === 'whatsapp' && settings.whatsappNumber ? { whatsapp_phone_number: settings.whatsappNumber } : {}) } }),
            status: 'ACTIVE',
          }),
        );
        const spec = proposal.kind === 'boost' ? await boostCreative(proposal, post) : await newCreative(proposal, post, media);
        const creative = await graph('POST', `act_${account}/adcreatives`, form({ name, ...spec }));
        const ad = await graph('POST', `act_${account}/ads`, form({ name, adset_id: adset.id, creative: { creative_id: creative.id }, status: 'ACTIVE' }));
        await graph('POST', campaignId, form({ status: 'ACTIVE' }));
        return { campaignId, adsetId: String(adset.id), creativeId: String(creative.id), adId: String(ad.id), endsAt };
      } catch (error) {
        await graph('DELETE', campaignId).catch(() => undefined);
        throw error;
      }
    },

    async pause(campaignId) {
      await graph('POST', numericId(campaignId, 'campaign id'), form({ status: 'PAUSED' }));
    },

    /** Lifetime results of one campaign we created. */
    async results(campaignId, now = Date.now()) {
      const data = await graph('GET', `${numericId(campaignId, 'campaign id')}/insights?fields=spend,reach,impressions,clicks&date_preset=maximum`);
      const row = data.data?.[0] ?? {};
      const number = (value) => Number(value) || 0;
      return { spend: number(row.spend), reach: number(row.reach), impressions: number(row.impressions), clicks: number(row.clicks), at: now };
    },
  };
}
