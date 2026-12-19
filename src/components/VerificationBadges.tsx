import { BadgeCheck, MailCheck, PhoneCall, ShieldCheck } from 'lucide-react';

export function VerificationBadges({
  phoneVerified,
  emailVerified,
  idVerified,
  compact = false,
}: {
  phoneVerified: boolean;
  emailVerified: boolean;
  idVerified: boolean;
  compact?: boolean;
}) {
  if (!phoneVerified && !emailVerified && !idVerified) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-medium text-ink-muted">
        Unverified contact
      </span>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {phoneVerified && (
        <span
          title="+234 Phone verified via OTP"
          className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-700 ring-1 ring-inset ring-brand-200"
        >
          <PhoneCall className="h-3 w-3" />
          {compact ? '+234' : '+234 Phone'}
        </span>
      )}
      {emailVerified && (
        <span
          title="Email address verified"
          className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-700 ring-1 ring-inset ring-brand-200"
        >
          <MailCheck className="h-3 w-3" />
          Email
        </span>
      )}
      {idVerified && (
        <span
          title="Identity or Business registration verified"
          className="inline-flex items-center gap-1 rounded-full bg-accent-50 px-2.5 py-0.5 text-xs font-medium text-accent-700 ring-1 ring-inset ring-accent-200"
        >
          {compact ? <BadgeCheck className="h-3 w-3" /> : <ShieldCheck className="h-3 w-3" />}
          {compact ? 'ID' : 'ID / Business'}
        </span>
      )}
    </div>
  );
}
