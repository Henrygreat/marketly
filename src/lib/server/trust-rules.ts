import { CATEGORY_MAP } from '@/lib/categories';
import type {
  CategorySlug,
  ChatMessage,
  Conversation,
  ListingStatus,
  SellerReview,
} from '@/lib/types';
import { AppError } from './errors';

export function computeSellerMetrics(
  sellerId: string,
  reviews: Array<Pick<SellerReview, 'sellerId' | 'rating'>>,
  conversations: Array<Pick<Conversation, 'id' | 'sellerId' | 'buyerId' | 'createdAt'>>,
  messages: Array<Pick<ChatMessage, 'conversationId' | 'senderId' | 'createdAt'>>
): {
  avgRating: number | null;
  reviewCount: number;
  responseRatePct: number | null;
  avgResponseMinutes: number | null;
} {
  const sellerReviews = reviews.filter((r) => r.sellerId === sellerId);
  const reviewCount = sellerReviews.length;
  const avgRating =
    reviewCount > 0
      ? Number(
          (sellerReviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount).toFixed(1)
        )
      : null;

  const sellerConvs = conversations.filter((c) => c.sellerId === sellerId);
  if (sellerConvs.length === 0) {
    return { avgRating, reviewCount, responseRatePct: null, avgResponseMinutes: null };
  }

  let repliedCount = 0;
  const responseDeltasMin: number[] = [];

  for (const conv of sellerConvs) {
    const convMsgs = messages
      .filter((m) => m.conversationId === conv.id)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    const firstBuyerMsg = convMsgs.find((m) => m.senderId === conv.buyerId);
    const firstSellerReply = convMsgs.find(
      (m) =>
        m.senderId === sellerId &&
        (!firstBuyerMsg || new Date(m.createdAt).getTime() >= new Date(firstBuyerMsg.createdAt).getTime())
    );
    if (firstSellerReply) {
      repliedCount += 1;
      const baseTime = firstBuyerMsg
        ? new Date(firstBuyerMsg.createdAt).getTime()
        : new Date(conv.createdAt).getTime();
      const diffMin = Math.max(
        1,
        Math.round((new Date(firstSellerReply.createdAt).getTime() - baseTime) / 60_000)
      );
      responseDeltasMin.push(diffMin);
    }
  }

  const responseRatePct = Math.round((repliedCount / sellerConvs.length) * 100);
  const avgResponseMinutes =
    responseDeltasMin.length > 0
      ? Math.round(responseDeltasMin.reduce((a, b) => a + b, 0) / responseDeltasMin.length)
      : null;

  return { avgRating, reviewCount, responseRatePct, avgResponseMinutes };
}

/**
 * Caps active Sponsored placements at the top of search results (max 2 slots),
 * keeping organic free listings visible instead of burying them under promoted ads.
 */
export function applySponsoredSlotCap<
  T extends { isPromoted: boolean; promotedUntil: string | null }
>(items: T[], maxSponsoredTopSlots = 2): T[] {
  const now = Date.now();
  const isActivePromo = (item: T) =>
    item.isPromoted && (!item.promotedUntil || new Date(item.promotedUntil).getTime() > now);

  const promotedTop: T[] = [];
  const rest: T[] = [];
  for (const item of items) {
    if (isActivePromo(item) && promotedTop.length < maxSponsoredTopSlots) {
      promotedTop.push(item);
    } else {
      rest.push(item);
    }
  }
  return [...promotedTop, ...rest];
}

export function evaluateListingPublishGuard(params: {
  category: CategorySlug;
  priceNgn: number;
  title: string;
  sellerPhoneVerified: boolean;
  sellerExternalVerified: boolean;
  sellerIsAdmin: boolean;
  recentSameCityTitles: string[];
  requestedStatus: 'draft' | 'active';
}): { resolvedStatus: ListingStatus; moderationNote: string | null } {
  if (params.requestedStatus === 'draft') {
    return { resolvedStatus: 'draft', moderationNote: null };
  }

  const catDef = CATEGORY_MAP[params.category];
  if (
    catDef?.highRiskVerificationRequired &&
    !params.sellerPhoneVerified &&
    !params.sellerExternalVerified &&
    !params.sellerIsAdmin
  ) {
    throw new AppError(
      `Verify your +234 phone number (or complete partner verification) in Account before publishing in ${catDef.label}.`,
      403
    );
  }

  const normTitle = params.title.trim().toLowerCase();
  if (params.recentSameCityTitles.some((t) => t.trim().toLowerCase() === normTitle)) {
    throw new AppError(
      'A matching listing with this title was already posted in the same city within the last 24 hours.',
      409
    );
  }

  if (
    catDef?.minExpectedPriceNgn &&
    params.priceNgn < catDef.minExpectedPriceNgn &&
    !params.sellerIsAdmin &&
    !params.sellerExternalVerified
  ) {
    return {
      resolvedStatus: 'pending_review',
      moderationNote: `Held for moderator review: price is unusually low for ${catDef.shortLabel}.`,
    };
  }

  return { resolvedStatus: 'active', moderationNote: null };
}
