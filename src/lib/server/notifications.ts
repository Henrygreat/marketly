/**
 * Pluggable verification OTP delivery for Marketly Nigeria.
 * Supports Termii SMS (+234) and Resend Email when configured,
 * with explicit dev/sandbox preview fallback when keys are absent.
 */

export async function deliverVerificationCode(params: {
  channel: 'phone' | 'email' | 'id';
  target: string;
  code: string;
  fullName: string;
}): Promise<{ deliveredExternally: boolean; provider: string; devHintCode?: string }> {
  const { channel, target, code, fullName } = params;

  if (channel === 'phone' && process.env.TERMII_API_KEY) {
    try {
      const res = await fetch('https://api.ng.termii.com/api/sms/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: target.replace(/^\+/, ''),
          from: process.env.TERMII_SENDER_ID || 'Marketly',
          sms: `Your Marketly verification code is ${code}. Expires in 15 minutes.`,
          type: 'plain',
          channel: 'generic',
          api_key: process.env.TERMII_API_KEY,
        }),
      });
      if (res.ok) {
        return { deliveredExternally: true, provider: 'termii' };
      }
      console.warn('[Marketly SMS] Termii delivery failed:', res.status);
    } catch (err) {
      console.warn('[Marketly SMS] Termii error:', err);
    }
  }

  if (channel === 'email' && process.env.RESEND_API_KEY) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        },
        body: JSON.stringify({
          from: process.env.EMAIL_FROM || 'Marketly Nigeria <noreply@marketly.ng>',
          to: [target],
          subject: 'Your Marketly verification code',
          text: `Hello ${fullName},\n\nYour Marketly email verification code is: ${code}\nIt expires in 15 minutes.`,
        }),
      });
      if (res.ok) {
        return { deliveredExternally: true, provider: 'resend' };
      }
      console.warn('[Marketly Email] Resend delivery failed:', res.status);
    } catch (err) {
      console.warn('[Marketly Email] Resend error:', err);
    }
  }

  const exposeHint =
    process.env.NODE_ENV !== 'production' || process.env.MARKETLY_EXPOSE_DEV_OTP === 'true';

  return {
    deliveredExternally: false,
    provider: 'sandbox',
    devHintCode: exposeHint ? code : undefined,
  };
}

export async function deliverPasswordResetCode(params: {
  channel: 'email' | 'phone';
  target: string;
  code: string;
  fullName: string;
}): Promise<{ deliveredExternally: boolean; provider: string; devHintCode?: string }> {
  const { channel, target, code, fullName } = params;

  if (channel === 'phone' && process.env.TERMII_API_KEY) {
    try {
      const res = await fetch('https://api.ng.termii.com/api/sms/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: target.replace(/^\+/, ''),
          from: process.env.TERMII_SENDER_ID || 'Marketly',
          sms: `Your Marketly password reset code is ${code}. Expires in 15 minutes. If you did not request this, ignore this SMS.`,
          type: 'plain',
          channel: 'generic',
          api_key: process.env.TERMII_API_KEY,
        }),
      });
      if (res.ok) {
        return { deliveredExternally: true, provider: 'termii' };
      }
      console.warn('[Marketly Reset SMS] Termii delivery failed:', res.status);
    } catch (err) {
      console.warn('[Marketly Reset SMS] Termii error:', err);
    }
  }

  if (channel === 'email' && process.env.RESEND_API_KEY) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        },
        body: JSON.stringify({
          from: process.env.EMAIL_FROM || 'Marketly Nigeria <noreply@marketly.ng>',
          to: [target],
          subject: 'Reset your Marketly password',
          text: `Hello ${fullName},\n\nUse this 6-digit code to reset your Marketly password: ${code}\nThis code expires in 15 minutes. If you did not ask to reset your password, ignore this email.`,
        }),
      });
      if (res.ok) {
        return { deliveredExternally: true, provider: 'resend' };
      }
      console.warn('[Marketly Reset Email] Resend delivery failed:', res.status);
    } catch (err) {
      console.warn('[Marketly Reset Email] Resend error:', err);
    }
  }

  const exposeHint =
    process.env.NODE_ENV !== 'production' || process.env.MARKETLY_EXPOSE_DEV_OTP === 'true';

  return {
    deliveredExternally: false,
    provider: 'sandbox',
    devHintCode: exposeHint ? code : undefined,
  };
}
