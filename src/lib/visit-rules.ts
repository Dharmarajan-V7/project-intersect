export interface VisitThresholds {
  minVisitSeconds: number;
  maxDistanceMeters: number;
}

export const DEFAULT_VISIT_THRESHOLDS: VisitThresholds = {
  minVisitSeconds: 30,
  maxDistanceMeters: 200,
};

export interface GeoPoint {
  lat: number;
  lng: number;
}

/**
 * Great-circle Haversine distance in rounded meters.
 */
export function haversineDistanceMeters(a: GeoPoint, b: GeoPoint): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return Math.round(R * c);
}

export interface ClassifyVisitInput {
  twoGenuineSameTagTaps: boolean;
  durationSeconds: number;
  startDistanceMeters: number | null;
  endDistanceMeters: number | null;
  checklistComplete: boolean;
  savedOffline: boolean;
  visitOutcome: 'met' | 'could_not_meet';
  thresholds: VisitThresholds;
  skipGpsCheck?: boolean; // True ONLY for SIMULATED visits; real visits always check GPS
}

export interface ClassifyVisitOutput {
  verificationState: 'valid' | 'needs_review' | 'rejected';
  reviewReasons: string[];
}

/**
 * Exact Stage 3 classification:
 * - Valid: two genuine taps on the outlet's own tag, >= minVisitSeconds (currently 30 s for testing),
 *          GPS available and <= maxDistanceMeters (200 m), checklist complete, online, met.
 * - Needs review: too short, GPS > maxDistanceMeters or unavailable, saved offline, or couldn't meet.
 * - Rejected: did not have two genuine same-tag taps.
 */
export function classifyEndedVisit(input: ClassifyVisitInput): ClassifyVisitOutput {
  if (!input.twoGenuineSameTagTaps) {
    return { verificationState: 'rejected', reviewReasons: ['invalid_tag_taps'] };
  }

  const reasons: string[] = [];

  if (input.visitOutcome === 'could_not_meet') {
    reasons.push('could_not_meet');
  }
  if (input.savedOffline) {
    reasons.push('saved_offline');
  }
  if (input.durationSeconds < input.thresholds.minVisitSeconds) {
    reasons.push(
      `too_short (${input.durationSeconds}s < ${input.thresholds.minVisitSeconds}s)`
    );
  }
  if (!input.skipGpsCheck) {
    if (input.startDistanceMeters === null || input.endDistanceMeters === null) {
      reasons.push('gps_unavailable');
    } else {
      if (input.startDistanceMeters > input.thresholds.maxDistanceMeters) {
        reasons.push(`start_gps_far (${input.startDistanceMeters}m > ${input.thresholds.maxDistanceMeters}m)`);
      }
      if (input.endDistanceMeters > input.thresholds.maxDistanceMeters) {
        reasons.push(`end_gps_far (${input.endDistanceMeters}m > ${input.thresholds.maxDistanceMeters}m)`);
      }
    }
  }
  if (!input.checklistComplete && input.visitOutcome === 'met') {
    reasons.push('checklist_incomplete');
  }

  return {
    verificationState: reasons.length === 0 ? 'valid' : 'needs_review',
    reviewReasons: reasons,
  };
}

export function getUnansweredChecklistItems(
  requiredItems: { item_order: number; prompt: string }[],
  answeredOrders: Set<number>
): { item_order: number; prompt: string }[] {
  return requiredItems
    .filter((item) => !answeredOrders.has(item.item_order))
    .sort((a, b) => a.item_order - b.item_order);
}
