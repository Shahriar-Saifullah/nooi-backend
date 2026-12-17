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

/** The same steps in Simplified Chinese, for factories using 中文 (client round 2, D2). */
export function returnStepsZh(windowDays: number, saudi: boolean): string[] {
  return [
    `买家可在收货后 ${windowDays} 天内提出退货申请，并附上照片。按单生产和定制尺寸的商品，只有在到货时有质量问题、损坏或与订单不符时才可申请。`,
    '每个申请都会显示在这里，并通知您。请在 3 个工作日内提交您的意见：您对照片的看法，以及您自己的生产或质检照片。',
    'Nooi 会作出决定：退款、更换或维修，或驳回申请。结果会在这里通知您。',
    saudi
      ? '如需退回商品，由 Nooi 安排从买家处取件并送回给您。'
      : '商品通常不会退回国外。Nooi 会与您商定在当地维修、寄送替换配件或退款。',
    '如果买家获得退款，该金额将从您该商品的收入中扣除。',
  ];
}

export const DEFAULT_RETURN_SHIPPING_RULE_ZH =
  '退货运费由谁承担，Nooi 会逐个申请决定，并在寄回任何商品之前通知您。未经您同意，不会把任何商品退回给您。';

export function cleanVendorResponse(body: any, userId: string, now = new Date()): { note: string; at: string; by: string } | { error: string } {
  const note = String(body?.note ?? '').trim().slice(0, 2000);
  if (note.length < 10) return { error: 'Add at least a sentence (10 characters) so Nooi understands your side.' };
  return { note, at: now.toISOString(), by: userId };
}
