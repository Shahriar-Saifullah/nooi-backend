/**
 * Returns, as a vendor sees them — services/vendorReturns.ts
 * ============================================================================
 * What a factory must do on a return, and the status of each claim (client
 * review, Dec 2026). Nooi decides every claim; the vendor can add its side
 * before the decision. A refunded claim is taken back from the vendor's
 * earnings (payments/earnings.service reverseEarnings).
 */

export const CLAIM_STATUS: Record<string, { label: string; note: string }> = {
  requested: { label: 'Waiting for Nooi', note: 'Nooi is reviewing the claim. Add your side below if you have not yet.' },
  refunding: { label: 'Refund in progress', note: 'Nooi approved the claim and is refunding the shopper.' },
  refunded: { label: 'Refunded', note: 'The shopper was refunded. The amount comes off your earnings for this item.' },
  declined: { label: 'Declined', note: 'Nooi declined the claim. Nothing changes for you.' },
};

export const DEFAULT_RETURN_SHIPPING_RULE =
  'Nooi decides who pays to send each item back, case by case, and tells you before anything is shipped. Nothing is sent back to you without your agreement.';

export function returnSteps(windowDays: number, saudi: boolean): string[] {
  return [
    `A shopper can open a claim up to ${windowDays} days after delivery, with photos. Made-to-order and custom-size pieces can only be claimed if they arrive faulty, damaged or not as ordered.`,
    'You see each claim here and get a notification. Within 3 working days, add your side: what you see in the photos and your own production or quality-check photos.',
    'Nooi decides: refund, replacement or repair, or declined. You are told the decision here.',
    saudi
      ? 'If the item comes back, Nooi arranges collection from the shopper and delivery to you.'
      : 'Items are not usually shipped back abroad. Nooi will agree with you whether to repair locally, send a replacement part or refund.',
    'If the shopper is refunded, that amount comes off your earnings for the item.',
  ];
}

export function cleanVendorResponse(body: any, userId: string, now = new Date()): { note: string; at: string; by: string } | { error: string } {
  const note = String(body?.note ?? '').trim().slice(0, 2000);
  if (note.length < 10) return { error: 'Add at least a sentence (10 characters) so Nooi understands your side.' };
  return { note, at: now.toISOString(), by: userId };
}
