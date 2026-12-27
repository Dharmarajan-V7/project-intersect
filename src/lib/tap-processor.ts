import { validateVisitChecklistCompletion } from './checklists.ts';
import { verifySdmTap, type SdmServerKeys } from './ntag424.ts';
import type { ChecklistAnswerValue } from './types.ts';
import {
  classifyEndedVisit,
  DEFAULT_VISIT_THRESHOLDS,
  getUnansweredChecklistItems,
  haversineDistanceMeters,
  type GeoPoint,
  type VisitThresholds,
} from './visit-rules.ts';

export interface TagRecord {
  id: string;
  outlet_id: string;
  tag_code: string;
  uid_hex: string;
  is_active: boolean;
  installed_lat: number | null;
  installed_lng: number | null;
  last_read_counter: number;
}

export interface OutletRef {
  id: string;
  outlet_code: string;
  outlet_name: string | null;
  outlet_type: string | null;
  assigned_bdm_id: string;
  latitude: number | null;
  longitude: number | null;
}

export interface OpenVisitRef {
  id: string;
  bdm_id: string;
  outlet_id: string;
  nfc_tag_id: string | null;
  started_at: string;
  start_distance_m: number | null;
  saved_offline: boolean;
}

export interface TapRepository {
  getThresholds(): Promise<VisitThresholds>;
  findTagByUid(uidHex: string): Promise<TagRecord | null>;
  findOutletById(outletId: string): Promise<OutletRef | null>;
  advanceTagCounter(tagId: string, newCounter: number): Promise<TagRecord | null>;
  findOpenVisit(bdmId: string, outletId: string): Promise<OpenVisitRef | null>;
  createStartedVisit(input: {
    bdmId: string;
    outletId: string;
    tagId: string;
    readCounter: number;
    gps: GeoPoint | null;
    distanceM: number | null;
  }): Promise<{ id: string; started_at: string }>;
  getChecklistItemsForType(outletType: string): Promise<{ id: string; item_order: number; prompt: string }[]>;
  getAnsweredItemOrders(visitId: string): Promise<Set<number>>;
  getChecklistAnswersByOrder?(visitId: string): Promise<Record<number, ChecklistAnswerValue>>;
  closeVisit(input: {
    visitId: string;
    endTagId: string;
    endReadCounter: number;
    endGps: GeoPoint | null;
    endDistanceM: number | null;
    verificationState: 'valid' | 'needs_review' | 'rejected';
    reviewReasons: string[];
  }): Promise<{ ended_at: string; duration_seconds: number }>;
  logTapEvent(event: {
    bdmId: string | null;
    expectedOutletId: string | null;
    matchedTagId: string | null;
    matchedOutletId: string | null;
    visitId: string | null;
    uidHex: string | null;
    readCounter: number | null;
    outcome: 'started' | 'ended_valid' | 'ended_review' | 'rejected';
    rejectReason: string | null;
    gps: GeoPoint | null;
    distanceM: number | null;
    isSimulated: boolean;
  }): Promise<void>;
}

export interface ProcessTapInput {
  piccDataHex: string;
  cmacHex: string;
  keys: SdmServerKeys | null;
  bdmId: string;
  expectedOutletId?: string | null;
  gps: GeoPoint | null;
  isSimulated?: boolean;
  nowMs?: number;
  repo: TapRepository;
}

export type ProcessTapResult =
  | {
      status: 200;
      action: 'started';
      visitId: string;
      outletId: string;
      outletCode: string;
      uidHex: string;
      readCounter: number;
      distanceM: number | null;
      redirectTo: string;
    }
  | {
      status: 200;
      action: 'ended';
      visitId: string;
      outletId: string;
      outletCode: string;
      verificationState: 'valid' | 'needs_review' | 'rejected';
      reviewReasons: string[];
      durationSeconds: number;
      distanceM: number | null;
      redirectTo: string;
    }
  | {
      status: 422;
      action: 'checklist_incomplete';
      visitId: string;
      outletId: string;
      error: string;
      missingItems: { item_order: number; prompt: string }[];
    }
  | {
      status: 403 | 409 | 503;
      action: 'rejected';
      reason: string;
      error: string;
    };

export async function verifyAndProcessTap(input: ProcessTapInput): Promise<ProcessTapResult> {
  const {
    piccDataHex,
    cmacHex,
    keys,
    bdmId,
    expectedOutletId = null,
    gps,
    isSimulated = false,
    nowMs = Date.now(),
    repo,
  } = input;

  // 1. Cryptographic AN12196 verification
  const verified = verifySdmTap({ piccDataHex, cmacHex, keys });
  if (!verified.ok) {
    if (verified.reason === 'missing_keys') {
      return {
        status: 503,
        action: 'rejected',
        reason: 'missing_keys',
        error: 'Server SDM keys are not configured in .env.local',
      };
    }
    await repo.logTapEvent({
      bdmId,
      expectedOutletId,
      matchedTagId: null,
      matchedOutletId: null,
      visitId: null,
      uidHex: null,
      readCounter: null,
      outcome: 'rejected',
      rejectReason: verified.reason,
      gps,
      distanceM: null,
      isSimulated,
    });
    return {
      status: 403,
      action: 'rejected',
      reason: verified.reason,
      error: 'Tag signature check failed. This link is invalid or tampered with.',
    };
  }

  // 2. Lookup registered tag by UID
  const tag = await repo.findTagByUid(verified.uidHex);
  if (!tag || !tag.is_active) {
    await repo.logTapEvent({
      bdmId,
      expectedOutletId,
      matchedTagId: tag?.id ?? null,
      matchedOutletId: tag?.outlet_id ?? null,
      visitId: null,
      uidHex: verified.uidHex,
      readCounter: verified.readCounter,
      outcome: 'rejected',
      rejectReason: tag ? 'inactive_tag' : 'unknown_tag',
      gps,
      distanceM: null,
      isSimulated,
    });
    return {
      status: 403,
      action: 'rejected',
      reason: tag ? 'inactive_tag' : 'unknown_tag',
      error: 'This tag is not active or not registered.',
    };
  }

  // 3. Reject if tapped against another outlet
  if (expectedOutletId && tag.outlet_id !== expectedOutletId) {
    await repo.logTapEvent({
      bdmId,
      expectedOutletId,
      matchedTagId: tag.id,
      matchedOutletId: tag.outlet_id,
      visitId: null,
      uidHex: verified.uidHex,
      readCounter: verified.readCounter,
      outcome: 'rejected',
      rejectReason: 'wrong_outlet_tag',
      gps,
      distanceM: null,
      isSimulated,
    });
    return {
      status: 403,
      action: 'rejected',
      reason: 'wrong_outlet_tag',
      error: 'This tag belongs to a different outlet.',
    };
  }

  const outlet = await repo.findOutletById(tag.outlet_id);
  if (!outlet || outlet.assigned_bdm_id !== bdmId) {
    await repo.logTapEvent({
      bdmId,
      expectedOutletId,
      matchedTagId: tag.id,
      matchedOutletId: tag.outlet_id,
      visitId: null,
      uidHex: verified.uidHex,
      readCounter: verified.readCounter,
      outcome: 'rejected',
      rejectReason: 'not_your_outlet',
      gps,
      distanceM: null,
      isSimulated,
    });
    return {
      status: 403,
      action: 'rejected',
      reason: 'not_your_outlet',
      error: 'This outlet is not assigned to your account.',
    };
  }

  // 4. Atomic read-counter replay protection (must strictly increase)
  const advanced = await repo.advanceTagCounter(tag.id, verified.readCounter);
  if (!advanced) {
    await repo.logTapEvent({
      bdmId,
      expectedOutletId,
      matchedTagId: tag.id,
      matchedOutletId: tag.outlet_id,
      visitId: null,
      uidHex: verified.uidHex,
      readCounter: verified.readCounter,
      outcome: 'rejected',
      rejectReason: 'reused_link',
      gps,
      distanceM: null,
      isSimulated,
    });
    return {
      status: 409,
      action: 'rejected',
      reason: 'reused_link',
      error: 'This tag link was already used. Tap the physical tag again for a fresh link.',
    };
  }

  // 5. Compute GPS distance from tag install coordinates (fallback to outlet lat/lng)
  const refLat = advanced.installed_lat ?? outlet.latitude;
  const refLng = advanced.installed_lng ?? outlet.longitude;
  const distanceM =
    gps && refLat !== null && refLng !== null
      ? haversineDistanceMeters(gps, { lat: Number(refLat), lng: Number(refLng) })
      : null;

  // 6. First tap vs second tap
  const openVisit = await repo.findOpenVisit(bdmId, outlet.id);

  if (!openVisit) {
    const created = await repo.createStartedVisit({
      bdmId,
      outletId: outlet.id,
      tagId: advanced.id,
      readCounter: verified.readCounter,
      gps,
      distanceM,
    });

    await repo.logTapEvent({
      bdmId,
      expectedOutletId,
      matchedTagId: advanced.id,
      matchedOutletId: outlet.id,
      visitId: created.id,
      uidHex: verified.uidHex,
      readCounter: verified.readCounter,
      outcome: 'started',
      rejectReason: null,
      gps,
      distanceM,
      isSimulated,
    });

    return {
      status: 200,
      action: 'started',
      visitId: created.id,
      outletId: outlet.id,
      outletCode: outlet.outlet_code,
      uidHex: verified.uidHex,
      readCounter: verified.readCounter,
      distanceM,
      redirectTo: `/bdm/outlets/${outlet.id}?visit=${created.id}`,
    };
  }

  // Ensure second tap is on the SAME tag as the first tap
  const sameTag = openVisit.nfc_tag_id === advanced.id;
  if (!sameTag) {
    await repo.logTapEvent({
      bdmId,
      expectedOutletId,
      matchedTagId: advanced.id,
      matchedOutletId: outlet.id,
      visitId: openVisit.id,
      uidHex: verified.uidHex,
      readCounter: verified.readCounter,
      outcome: 'rejected',
      rejectReason: 'different_tag_on_end',
      gps,
      distanceM,
      isSimulated,
    });
    return {
      status: 403,
      action: 'rejected',
      reason: 'different_tag_on_end',
      error: 'Please tap the same tag you used to start this visit.',
    };
  }

  // Check all 5 required checklist items are answered before closing visit (follow-ups are optional)
  const checklistItems = await repo.getChecklistItemsForType(outlet.outlet_type ?? 'General Trade');
  let missingItems: { item_order: number; prompt: string }[];

  if (repo.getChecklistAnswersByOrder) {
    const answersByOrder = await repo.getChecklistAnswersByOrder(openVisit.id);
    const completion = validateVisitChecklistCompletion(checklistItems, answersByOrder);
    missingItems = completion.missingItems;
  } else {
    const answeredOrders = await repo.getAnsweredItemOrders(openVisit.id);
    missingItems = getUnansweredChecklistItems(checklistItems, answeredOrders);
  }

  if (missingItems.length > 0) {
    const labels = missingItems.map((m) => `Item ${m.item_order} (${m.prompt})`).join(', ');
    await repo.logTapEvent({
      bdmId,
      expectedOutletId,
      matchedTagId: advanced.id,
      matchedOutletId: outlet.id,
      visitId: openVisit.id,
      uidHex: verified.uidHex,
      readCounter: verified.readCounter,
      outcome: 'rejected',
      rejectReason: `checklist_incomplete:${missingItems.map((m) => m.item_order).join(',')}`,
      gps,
      distanceM,
      isSimulated,
    });
    return {
      status: 422,
      action: 'checklist_incomplete',
      visitId: openVisit.id,
      outletId: outlet.id,
      error: `Cannot end visit yet. Answer: ${labels}. Then tap the tag again.`,
      missingItems,
    };
  }

  const thresholds = (await repo.getThresholds()) ?? DEFAULT_VISIT_THRESHOLDS;
  const elapsedSeconds = Math.max(
    0,
    Math.floor((nowMs - new Date(openVisit.started_at).getTime()) / 1000)
  );
  const classification = classifyEndedVisit({
    twoGenuineSameTagTaps: true,
    durationSeconds: elapsedSeconds,
    startDistanceMeters: openVisit.start_distance_m,
    endDistanceMeters: distanceM,
    checklistComplete: true,
    savedOffline: openVisit.saved_offline,
    visitOutcome: 'met',
    thresholds,
  });

  const closed = await repo.closeVisit({
    visitId: openVisit.id,
    endTagId: advanced.id,
    endReadCounter: verified.readCounter,
    endGps: gps,
    endDistanceM: distanceM,
    verificationState: classification.verificationState,
    reviewReasons: classification.reviewReasons,
  });

  await repo.logTapEvent({
    bdmId,
    expectedOutletId,
    matchedTagId: advanced.id,
    matchedOutletId: outlet.id,
    visitId: openVisit.id,
    uidHex: verified.uidHex,
    readCounter: verified.readCounter,
    outcome: classification.verificationState === 'valid' ? 'ended_valid' : 'ended_review',
    rejectReason: null,
    gps,
    distanceM,
    isSimulated,
  });

  return {
    status: 200,
    action: 'ended',
    visitId: openVisit.id,
    outletId: outlet.id,
    outletCode: outlet.outlet_code,
    verificationState: classification.verificationState,
    reviewReasons: classification.reviewReasons,
    durationSeconds: closed.duration_seconds,
    distanceM,
    redirectTo: `/bdm/outlets/${outlet.id}?ended=${classification.verificationState}`,
  };
}
