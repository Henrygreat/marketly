import { Award, BadgeCheck, Building2, MailCheck, PhoneCall, ShieldCheck, Truck, Plane, Briefcase } from 'lucide-react';

export function VerificationBadges({
  phoneVerified,
  emailVerified,
  idVerified,
  businessVerified = false,
  verifiedSeller = false,
  verifiedProvider = false,
  verifiedLogisticsPartner = false,
  verifiedOverseasAgent = false,
  externalVerified = false,
  compact = false,
}: {
  phoneVerified: boolean;
  emailVerified: boolean;
  idVerified: boolean;
  businessVerified?: boolean;
  verifiedSeller?: boolean;
  verifiedProvider?: boolean;
  verifiedLogisticsPartner?: boolean;
  verifiedOverseasAgent?: boolean;
  externalVerified?: boolean;
  compact?: boolean;
}) {
  const hasAnyBadge =
    phoneVerified ||
    emailVerified ||
    idVerified ||
    businessVerified ||
    verifiedSeller ||
    verifiedProvider ||
    verifiedLogisticsPartner ||
    verifiedOverseasAgent ||
    externalVerified;

  if (!hasAnyBadge) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-medium text-ink-muted">
        Unverified contact
      </span>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {(verifiedSeller || externalVerified) && (
        <span
          title="Verified Seller badge awarded by Marketly verification team"
          className="inline-flex items-center gap-1 rounded-full bg-brand-600 px-2.5 py-0.5 text-xs font-bold text-white shadow-sm"
        >
          <Award className="h-3.5 w-3.5 text-accent-200" />
          {compact ? 'Verified' : 'Verified Seller'}
        </span>
      )}
      {verifiedProvider && (
        <span
          title="Verified Rundjob Service Provider"
          className="inline-flex items-center gap-1 rounded-full bg-emerald-700 px-2.5 py-0.5 text-xs font-bold text-white shadow-sm"
        >
          <Briefcase className="h-3 w-3 text-accent-200" />
          {compact ? 'Pro' : 'Verified Provider'}
        </span>
      )}
      {verifiedLogisticsPartner && (
        <span
          title="Verified Marketly Logistics Partner"
          className="inline-flex items-center gap-1 rounded-full bg-sky-700 px-2.5 py-0.5 text-xs font-bold text-white shadow-sm"
        >
          <Truck className="h-3 w-3 text-sky-200" />
          {compact ? 'Logistics' : 'Verified Logistics Partner'}
        </span>
      )}
      {verifiedOverseasAgent && (
        <span
          title="Verified Marketly Overseas Purchasing Agent"
          className="inline-flex items-center gap-1 rounded-full bg-indigo-700 px-2.5 py-0.5 text-xs font-bold text-white shadow-sm"
        >
          <Plane className="h-3 w-3 text-indigo-200" />
          {compact ? 'Agent' : 'Verified Overseas Agent'}
        </span>
      )}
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
          title="Email address verified via OTP"
          className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-700 ring-1 ring-inset ring-brand-200"
        >
          <MailCheck className="h-3 w-3" />
          Email
        </span>
      )}
      {idVerified && (
        <span
          title="Government identity verified"
          className="inline-flex items-center gap-1 rounded-full bg-accent-50 px-2.5 py-0.5 text-xs font-medium text-accent-700 ring-1 ring-inset ring-accent-200"
        >
          {compact ? <BadgeCheck className="h-3 w-3" /> : <ShieldCheck className="h-3 w-3" />}
          {compact ? 'ID' : 'ID Verified'}
        </span>
      )}
      {businessVerified && (
        <span
          title="CAC / Business registration verified"
          className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-200"
        >
          <Building2 className="h-3 w-3" />
          {compact ? 'CAC' : 'Business Verified'}
        </span>
      )}
    </div>
  );
}
