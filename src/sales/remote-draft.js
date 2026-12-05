import { listingIdentity } from '../platforms/listing-evidence.js';
import { browserSessionDigest } from '../platforms/marketplace-permission-records.js';
import { availabilityIntent, isPublicationHeld, requestAvailability } from './inventory-runtime.js';

const marker = listingId => 'sales.remote-draft.' + listingId;
export const REMOTE_DRAFT_ACTIVATION = 'verified-remote-draft';

export function isRemoteDraftScopeCurrent(store, config, listing) {
  if (!listing) return false;
  const saved = store.getSetting(marker(listing.id), null);
  const account = store.getAccount(listing.platform);
  return Boolean(saved && account?.status === 'connected' && account.hasSession && account.id === saved.accountId &&
    listing.externalUrl === saved.url && saved.sessionDigest === browserSessionDigest(config.dataDir, listing.platform));
}

export function observeRemoteDraft({ store, config, job, result, authorize }) {
  if (job.kind !== 'publish-listing' || result?.blocked || result?.evidence?.newDraftVerified !== true ||
    result.evidence.listingStatus !== 'draft') return null;
  const identity = listingIdentity(job.platform, result.evidence.listingUrl);
  const started = store.getJobCommit(job)?.details;
  if (!identity || result.evidence.listingId !== identity.id || !started?.sessionDigest || !started.accountId) return null;
  const listing = store.getListing(started.listingId);
  if (!listing || listing.productId !== job.productId || listing.platform !== job.platform || listing.externalUrl ||
    !['draft','prepared'].includes(listing.status) || listing.data.title !== started.title ||
    listing.data.priceCents !== started.priceCents || isPublicationHeld(store, job.productId) ||
    store.getSetting('sales.confirmed-sold.' + job.productId, false)) return null;
  const account = store.getAccount(job.platform);
  if (account?.id !== started.accountId || account.status !== 'connected' || !account.hasSession ||
    browserSessionDigest(config.dataDir, job.platform) !== started.sessionDigest) return null;
  if (store.listListings({ platform:job.platform }).some(l => listingIdentity(job.platform,l.externalUrl)?.id === identity.id)) return null;

  store.updateListingStatus(listing.id, 'draft', identity.url);
  store.setSetting(marker(listing.id), { accountId:account.id, sessionDigest:started.sessionDigest, url:identity.url });
  if (availabilityIntent(store, listing.id) || !['publish','uploadPhotos','updateAvailability'].every(op => authorize(job.platform, op))) {
    return { activationQueued:false };
  }
  const activation = requestAvailability(store, listing.id, 'active', { reason:REMOTE_DRAFT_ACTIVATION });
  return { activationQueued:Boolean(activation.jobId) };
}
