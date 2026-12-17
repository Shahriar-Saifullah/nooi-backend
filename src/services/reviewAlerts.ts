/**
 * Listings waiting too long for review — services/reviewAlerts.ts
 * ============================================================================
 * Vendors are told Nooi reviews a listing within REVIEW_WORKING_DAYS working
 * days (client round 2, D3). When one waits longer, admins are alerted once
 * per submission. Saudi working days: Sunday to Thursday.
 */

import { supabase } from './supabase';
import { notifyAdmins, links } from './notifications.service';

export const REVIEW_WORKING_DAYS = 2;

/** Whole working days (Sun–Thu) between two times. */
export function workingDaysBetween(from: Date, to: Date): number {
  let n = 0;
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  const end = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate()));
  while (d < end) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();            // 5 = Friday, 6 = Saturday
    if (wd !== 5 && wd !== 6) n++;
  }
  return n;
}

export function isOverdue(submittedAt: string | null, alertedAt: string | null, now = new Date()): boolean {
  if (!submittedAt) return false;
  if (alertedAt && alertedAt >= submittedAt) return false;   // already told for this submission
  return workingDaysBetween(new Date(submittedAt), now) > REVIEW_WORKING_DAYS;
}

export async function sweepOverdueReviews(now = new Date()) {
  const { data } = await supabase.from('products')
    .select('id, title, submitted_at, review_overdue_alerted_at, retailers ( name )')
    .eq('listing_status', 'pending').not('submitted_at', 'is', null).limit(500);
  const late = (data || []).filter((p: any) => isOverdue(p.submitted_at, p.review_overdue_alerted_at, now));
  if (!late.length) return 0;
  const names = late.slice(0, 5).map((p: any) => `${p.title} (${p.retailers?.name ?? 'vendor'})`).join(', ');
  await notifyAdmins({
    title: `${late.length} listing${late.length === 1 ? '' : 's'} waiting over ${REVIEW_WORKING_DAYS} working days`,
    message: `Vendors are told a review takes ${REVIEW_WORKING_DAYS} working days. Waiting: ${names}${late.length > 5 ? ` and ${late.length - 5} more` : ''}.`,
    type: 'admin', link: links.admin('listings'), essential: true,
  });
  await supabase.from('products').update({ review_overdue_alerted_at: now.toISOString() }).in('id', late.map((p: any) => p.id));
  return late.length;
}
