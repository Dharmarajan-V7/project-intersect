import { createSupabaseAdminClient } from './supabase/admin';
import type { ChecklistAnswerValue } from './types';
import { DEFAULT_VISIT_THRESHOLDS } from './visit-rules';
import type { OpenVisitRef, OutletRef, TagRecord, TapRepository } from './tap-processor';

export function createSupabaseTapRepository(
  admin: ReturnType<typeof createSupabaseAdminClient>
): TapRepository {
  return {
    async getThresholds() {
      const { data } = await admin
        .from('app_settings')
        .select('*')
        .eq('id', 1)
        .maybeSingle();
      if (!data) return DEFAULT_VISIT_THRESHOLDS;
      const row = data as { min_visit_seconds?: number | null; max_distance_meters?: number | null };
      return {
        minVisitSeconds:
          typeof row.min_visit_seconds === 'number'
            ? row.min_visit_seconds
            : DEFAULT_VISIT_THRESHOLDS.minVisitSeconds,
        maxDistanceMeters:
          typeof row.max_distance_meters === 'number'
            ? row.max_distance_meters
            : DEFAULT_VISIT_THRESHOLDS.maxDistanceMeters,
      };
    },

    async findTagByUid(uidHex: string) {
      const { data } = await admin
        .from('nfc_tags')
        .select('id, outlet_id, tag_code, uid_hex, is_active, installed_lat, installed_lng, last_read_counter')
        .ilike('uid_hex', uidHex)
        .maybeSingle();
      return (data as TagRecord | null) ?? null;
    },

    async findOutletById(outletId: string) {
      const { data } = await admin
        .from('outlets')
        .select('id, outlet_code, outlet_name, outlet_type, assigned_bdm_id, latitude, longitude')
        .eq('id', outletId)
        .maybeSingle();
      return (data as OutletRef | null) ?? null;
    },

    async advanceTagCounter(tagId: string, newCounter: number) {
      const { data, error } = await admin.rpc('advance_nfc_tag_counter', {
        p_tag_id: tagId,
        p_new_counter: newCounter,
      });
      if (error || !Array.isArray(data) || data.length === 0) return null;
      return data[0] as TagRecord;
    },

    async findOpenVisit(bdmId: string, outletId: string) {
      const { data } = await admin
        .from('visits')
        .select('id, bdm_id, outlet_id, nfc_tag_id, started_at, start_distance_m, saved_offline')
        .eq('bdm_id', bdmId)
        .eq('outlet_id', outletId)
        .eq('status', 'in_progress')
        .is('ended_at', null)
        .order('started_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      return (data as OpenVisitRef | null) ?? null;
    },

    async createStartedVisit(input) {
      const { data, error } = await admin
        .from('visits')
        .insert({
          bdm_id: input.bdmId,
          outlet_id: input.outletId,
          nfc_tag_id: input.tagId,
          checkin_method: 'nfc_url',
          start_read_counter: input.readCounter,
          checkin_lat: input.gps?.lat ?? null,
          checkin_lng: input.gps?.lng ?? null,
          start_distance_m: input.distanceM,
          verification_state: 'in_progress',
          visit_outcome: 'met',
        })
        .select('id, started_at')
        .single();
      if (error || !data) throw new Error(error?.message ?? 'Failed to start visit');
      return data as { id: string; started_at: string };
    },

    async getChecklistItemsForType(outletType: string) {
      const { data } = await admin
        .from('checklist_templates')
        .select('id, item_order, prompt')
        .eq('template_key', outletType)
        .eq('is_active', true)
        .order('item_order', { ascending: true })
        .limit(5);
      return (data ?? []) as { id: string; item_order: number; prompt: string }[];
    },

    async getAnsweredItemOrders(visitId: string) {
      const { data } = await admin
        .from('checklist_answers')
        .select('template_item_id, checklist_templates!inner(item_order)')
        .eq('visit_id', visitId);
      const set = new Set<number>();
      for (const row of data ?? []) {
        const joined = row.checklist_templates as { item_order?: number } | { item_order?: number }[] | null;
        const order = Array.isArray(joined) ? joined[0]?.item_order : joined?.item_order;
        if (typeof order === 'number') set.add(order);
      }
      return set;
    },

    async getChecklistAnswersByOrder(visitId: string) {
      const { data } = await admin
        .from('checklist_answers')
        .select('answer_json, checklist_templates!inner(item_order)')
        .eq('visit_id', visitId);
      const map: Record<number, ChecklistAnswerValue> = {};
      for (const row of data ?? []) {
        const joined = row.checklist_templates as { item_order?: number } | { item_order?: number }[] | null;
        const order = Array.isArray(joined) ? joined[0]?.item_order : joined?.item_order;
        if (typeof order === 'number' && row.answer_json && typeof row.answer_json === 'object') {
          map[order] = row.answer_json as ChecklistAnswerValue;
        }
      }
      return map;
    },

    async closeVisit(input) {
      const { data, error } = await admin
        .from('visits')
        .update({
          status: 'completed',
          end_nfc_tag_id: input.endTagId,
          end_read_counter: input.endReadCounter,
          end_lat: input.endGps?.lat ?? null,
          end_lng: input.endGps?.lng ?? null,
          end_distance_m: input.endDistanceM,
          verification_state: input.verificationState,
          review_reasons: input.reviewReasons,
        })
        .eq('id', input.visitId)
        .select('ended_at, duration_seconds')
        .single();
      if (error || !data) throw new Error(error?.message ?? 'Failed to close visit');
      return data as { ended_at: string; duration_seconds: number };
    },

    async logTapEvent(event) {
      await admin.from('tap_events').insert({
        bdm_id: event.bdmId,
        expected_outlet_id: event.expectedOutletId,
        matched_tag_id: event.matchedTagId,
        matched_outlet_id: event.matchedOutletId,
        visit_id: event.visitId,
        uid_hex: event.uidHex,
        read_counter: event.readCounter,
        outcome: event.outcome,
        reject_reason: event.rejectReason,
        tap_lat: event.gps?.lat ?? null,
        tap_lng: event.gps?.lng ?? null,
        distance_m: event.distanceM,
        is_simulated: event.isSimulated,
      });
    },
  };
}
