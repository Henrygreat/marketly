'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { AbroadRequestForm } from '@/components/AbroadRequestForm';

export default function AbroadPostPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link
        href="/abroad"
        className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-700 hover:underline"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Request from Abroad Hub
      </Link>
      <AbroadRequestForm />
    </div>
  );
}
