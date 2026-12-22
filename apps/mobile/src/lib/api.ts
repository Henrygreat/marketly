import type {
  BootstrapPayload,
  ConversationDetail,
  ListingCondition,
  ListingItem,
  ListingPhoto,
  ListingStatus,
  UserProfile,
} from '../types/marketly';

export interface TokenStorageAdapter {
  getToken: () => Promise<string | null>;
  setToken: (token: string) => Promise<void>;
  clearToken: () => Promise<void>;
}

export class MarketlyApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'MarketlyApiError';
    this.status = status;
  }
}

export interface SearchListingsParams {
  q?: string;
  category?: string;
  state?: string;
  city?: string;
  condition?: ListingCondition | '';
  postedWithin?: '24h' | '7d' | '30d' | 'any';
  minPrice?: number | null;
  maxPrice?: number | null;
  sort?: 'newest' | 'price_asc' | 'price_desc';
  mine?: boolean;
}

export function createMarketlyClient(options: {
  baseUrl: string;
  appVersion?: string;
  tokenStore: TokenStorageAdapter;
  fetchImpl?: typeof fetch;
}) {
  const normalizedBaseUrl = options.baseUrl.replace(/\/+$/, '');
  const resolveUrl = (path: string) =>
    path.startsWith('/') ? `${normalizedBaseUrl}${path}` : `${normalizedBaseUrl}/${path}`;

  const doFetch = options.fetchImpl ?? fetch;
  const appVersion = options.appVersion || '1.0.0';

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = await options.tokenStore.getToken();
    const headers = new Headers(init.headers);
    headers.set('Accept', 'application/json');
    headers.set('X-Marketly-Client', 'mobile');
    headers.set('X-Marketly-App-Version', appVersion);
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await doFetch(resolveUrl(path), {
      ...init,
      headers,
    });
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      json = {};
    }

    if (!res.ok) {
      if (res.status === 401) {
        await options.tokenStore.clearToken();
      }
      const message =
        typeof json.error === 'string' && json.error
          ? json.error
          : `Request failed with status ${res.status}`;
      throw new MarketlyApiError(message, res.status);
    }

    return json as T;
  }

  return {
    getBaseUrl: () => normalizedBaseUrl,

    async bootstrap(): Promise<BootstrapPayload> {
      return request<BootstrapPayload>('/api/mobile/v1/bootstrap');
    },

    async getSession(): Promise<{
      user: UserProfile | null;
      backend: string;
      unreadAlerts: number;
      conversationCount: number;
      demoAccounts: Array<{ id: string; fullName: string; email: string }>;
    }> {
      return request('/api/auth/session');
    },

    async login(emailOrPhone: string, password: string): Promise<{
      user: UserProfile;
      accessToken?: string;
      expiresAt?: string;
    }> {
      const data = await request<{
        user: UserProfile;
        accessToken?: string;
        expiresAt?: string;
      }>('/api/auth/session', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'login',
          emailOrPhone: emailOrPhone.trim(),
          password,
          issueToken: true,
        }),
      });
      if (data.accessToken) {
        await options.tokenStore.setToken(data.accessToken);
      }
      return data;
    },

    async register(input: {
      fullName: string;
      email: string;
      phone?: string;
      password: string;
      state: string;
      city: string;
      area?: string;
    }): Promise<{ user: UserProfile; accessToken?: string }> {
      const data = await request<{ user: UserProfile; accessToken?: string }>('/api/auth/session', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'register',
          ...input,
          issueToken: true,
        }),
      });
      if (data.accessToken) {
        await options.tokenStore.setToken(data.accessToken);
      }
      return data;
    },

    async logout(): Promise<void> {
      try {
        await request('/api/auth/session', { method: 'DELETE' });
      } finally {
        await options.tokenStore.clearToken();
      }
    },

    async searchListings(params: SearchListingsParams = {}): Promise<ListingItem[]> {
      const qs = new URLSearchParams();
      if (params.q?.trim()) qs.set('q', params.q.trim());
      if (params.category) qs.set('category', params.category);
      if (params.state) qs.set('state', params.state);
      if (params.city) qs.set('city', params.city);
      if (params.condition) qs.set('condition', params.condition);
      if (params.postedWithin && params.postedWithin !== 'any') qs.set('postedWithin', params.postedWithin);
      if (params.minPrice != null) qs.set('minPrice', String(params.minPrice));
      if (params.maxPrice != null) qs.set('maxPrice', String(params.maxPrice));
      if (params.sort) qs.set('sort', params.sort);
      if (params.mine) qs.set('mine', '1');
      const queryStr = qs.toString();
      const data = await request<{ listings: ListingItem[] }>(
        queryStr ? `/api/listings?${queryStr}` : '/api/listings'
      );
      return data.listings ?? [];
    },

    async getListing(id: string, incrementView = false): Promise<{
      listing: ListingItem;
      related: ListingItem[];
    }> {
      const suffix = incrementView ? '?view=1' : '';
      return request(`/api/listings/${encodeURIComponent(id)}${suffix}`);
    },

    async uploadListingPhoto(file: {
      uri: string;
      name: string;
      type: string;
    }): Promise<ListingPhoto> {
      const formData = new FormData();
      formData.append('file', {
        uri: file.uri,
        name: file.name || 'listing-photo.jpg',
        type: file.type || 'image/jpeg',
      } as unknown as Blob);

      const uploaded = await request<{ id: string; url: string; name?: string }>('/api/uploads', {
        method: 'POST',
        body: formData,
      });
      return {
        id: uploaded.id,
        url: uploaded.url,
        caption: uploaded.name,
        order: 0,
      };
    },

    async createListing(payload: {
      title: string;
      description: string;
      category: string;
      condition: ListingCondition;
      priceNgn: number;
      minOfferNgn?: number | null;
      isNegotiable?: boolean;
      state: string;
      city: string;
      area: string;
      attributes?: Record<string, string | number | boolean | null>;
      photos: ListingPhoto[];
      status?: 'draft' | 'active';
    }): Promise<ListingItem> {
      const data = await request<{ listing: ListingItem }>('/api/listings', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      return data.listing;
    },

    async updateListing(
      id: string,
      updates: Partial<{
        title: string;
        description: string;
        priceNgn: number;
        isNegotiable: boolean;
        status: Exclude<ListingStatus, 'pending_review' | 'removed'>;
        renew: boolean;
      }>
    ): Promise<ListingItem> {
      const data = await request<{ listing: ListingItem }>(`/api/listings/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(updates),
      });
      return data.listing;
    },

    async toggleSaveListing(id: string): Promise<{ saved: boolean; savesCount: number }> {
      return request(`/api/listings/${encodeURIComponent(id)}/save`, { method: 'POST' });
    },

    async getSaved(): Promise<{ savedListings: ListingItem[] }> {
      return request('/api/saved');
    },

    async listConversations(): Promise<ConversationDetail[]> {
      const data = await request<{ conversations: ConversationDetail[] }>('/api/conversations');
      return data.conversations ?? [];
    },

    async startConversation(input: {
      listingId: string;
      initialMessage?: string;
      offerAmountNgn?: number;
      offerNote?: string;
    }): Promise<ConversationDetail> {
      const data = await request<{ conversation: ConversationDetail }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      return data.conversation;
    },

    async getConversation(id: string): Promise<ConversationDetail> {
      const data = await request<{ detail: ConversationDetail }>(
        `/api/conversations/${encodeURIComponent(id)}`
      );
      return data.detail;
    },

    async sendMessage(
      conversationId: string,
      body: string,
      kind: 'text' | 'collection_details' = 'text'
    ): Promise<ConversationDetail> {
      const data = await request<{ detail: ConversationDetail }>(
        `/api/conversations/${encodeURIComponent(conversationId)}`,
        {
          method: 'POST',
          body: JSON.stringify({ action: 'send_message', body, kind }),
        }
      );
      return data.detail;
    },

    async createOffer(conversationId: string, amountNgn: number, note?: string): Promise<ConversationDetail> {
      const data = await request<{ detail: ConversationDetail }>(
        `/api/conversations/${encodeURIComponent(conversationId)}/offers`,
        {
          method: 'POST',
          body: JSON.stringify({ amountNgn, note }),
        }
      );
      return data.detail;
    },

    async respondOffer(
      offerId: string,
      action: 'accept' | 'decline' | 'counter' | 'withdraw',
      counterAmountNgn?: number,
      note?: string
    ): Promise<ConversationDetail> {
      const data = await request<{ detail: ConversationDetail }>(
        `/api/offers/${encodeURIComponent(offerId)}`,
        {
          method: 'POST',
          body: JSON.stringify({ action, counterAmountNgn, note }),
        }
      );
      return data.detail;
    },
  };
}
