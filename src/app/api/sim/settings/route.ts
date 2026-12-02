import { getHub } from '@/lib/hub';
import { IP_BLOCK_CLOSE_CODE } from '@/lib/pusher-auth';
import { simResult } from '@/lib/sim-response';
import { commit, getState } from '@/lib/store';
import type { Settings, VendorAssumptions } from '@/lib/types';

type SettingsPatch = Partial<Omit<Settings, 'vendor'>> & { vendor?: Partial<VendorAssumptions> };

export async function POST(req: Request) {
  const patch = (await req.json()) as SettingsPatch;
  const state = getState();
  const wasBlocked = state.settings.ipBlocked;
  state.settings = {
    ...state.settings,
    ...patch,
    vendor: { ...state.settings.vendor, ...(patch.vendor ?? {}) },
  };
  commit();
  if (!wasBlocked && state.settings.ipBlocked) {
    getHub()?.closeAll(IP_BLOCK_CLOSE_CODE, 'IP blocked (simulated)');
  }
  return simResult();
}
