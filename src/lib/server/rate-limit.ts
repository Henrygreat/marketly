export interface RateLimitRule {
  action:
    | 'create_listing'
    | 'send_message'
    | 'create_report'
    | 'create_offer'
    | 'request_verification'
    | 'password_reset';
  windowMs: number;
  maxRequests: number;
}

export const RATE_LIMIT_RULES: Record<RateLimitRule['action'], RateLimitRule> = {
  create_listing: {
    action: 'create_listing',
    windowMs: 60 * 60 * 1000, // 1 hour
    maxRequests: 15,
  },
  send_message: {
    action: 'send_message',
    windowMs: 60 * 1000, // 1 minute
    maxRequests: 25,
  },
  create_offer: {
    action: 'create_offer',
    windowMs: 10 * 60 * 1000, // 10 minutes
    maxRequests: 20,
  },
  create_report: {
    action: 'create_report',
    windowMs: 60 * 60 * 1000, // 1 hour
    maxRequests: 8,
  },
  request_verification: {
    action: 'request_verification',
    windowMs: 15 * 60 * 1000, // 15 minutes
    maxRequests: 6,
  },
  password_reset: {
    action: 'password_reset',
    windowMs: 60 * 60 * 1000, // 1 hour
    maxRequests: 5,
  },
};

export class RateLimitError extends Error {
  status = 429;
  retryAfterSeconds: number;

  constructor(message: string, retryAfterSeconds: number) {
    super(message);
    this.name = 'RateLimitError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
