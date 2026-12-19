import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { AppError } from './errors';
import { RateLimitError } from './rate-limit';

export function handleApiError(err: unknown) {
  if (err instanceof RateLimitError) {
    return NextResponse.json(
      { error: err.message, retryAfterSeconds: err.retryAfterSeconds },
      {
        status: 429,
        headers: { 'Retry-After': String(err.retryAfterSeconds) },
      }
    );
  }
  if (err instanceof AppError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  if (err instanceof ZodError) {
    const first = err.errors[0];
    return NextResponse.json(
      { error: first?.message || 'Invalid request data.' },
      { status: 400 }
    );
  }
  console.error('[Marketly API Error]', err);
  return NextResponse.json(
    { error: 'Something went wrong on the server. Please try again.' },
    { status: 500 }
  );
}
