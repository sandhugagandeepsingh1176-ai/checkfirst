// Hybrid routing policy. Pure and deterministic so it can be unit-tested and shown to judges.
// Mode strings match the Firebase AI Logic `InferenceMode` constants.
export const Mode = {
  PREFER_ON_DEVICE: 'prefer_on_device',
  ONLY_ON_DEVICE: 'only_on_device',
  PREFER_IN_CLOUD: 'prefer_in_cloud',
  ONLY_IN_CLOUD: 'only_in_cloud',
} as const;
export type Mode = (typeof Mode)[keyof typeof Mode];
export const CLOUD_CAPABLE: readonly Mode[] = [Mode.PREFER_ON_DEVICE, Mode.PREFER_IN_CLOUD, Mode.ONLY_IN_CLOUD];

export type Task =
  | 'extract'        // classify + extract identifiers from the user's screenshot / chat
  | 'extractCloud'   // same task, only after the user taps "Read with cloud"
  | 'explain'        // plain-language explanation of the verdict (input: rule messages only)
  | 'unknownOpinion' // general judgement when no rule pack matched (input: redacted text only)
  | 'weeklySummary'; // analyst dashboard summary (input: anonymous counts only)

export interface RouteCtx {
  sextortion: boolean;
  deviceAvailable: boolean;
  cloudFallbackEnabled: boolean;
  userConsentedCloud?: boolean;
  inputIsRedacted?: boolean;
}

export interface Route { task: Task; mode: Mode | null; allowed: boolean; reason: string }

export function route(task: Task, c: RouteCtx): Route {
  const no = (reason: string): Route => ({ task, mode: null, allowed: false, reason });
  const go = (mode: Mode, reason: string): Route => ({ task, mode, allowed: true, reason });

  switch (task) {
    case 'extract':
      // Private chats stay on the phone. ONLY_ON_DEVICE (not PREFER_ON_DEVICE) so the SDK can never
      // silently fall back to the cloud with a screenshot; the cloud path is the separate, consented task below.
      if (!c.deviceAvailable) return no('On-device model not ready; using rules-only check. You can choose "Read with cloud".');
      return go(Mode.ONLY_ON_DEVICE, 'Private chats stay on the phone.');
    case 'extractCloud':
      if (c.sextortion) return no('Sextortion content is never sent to the cloud.');
      if (!c.cloudFallbackEnabled) return no('Cloud reading is switched off.');
      if (!c.userConsentedCloud) return no('Cloud reading needs your permission first.');
      return go(Mode.ONLY_IN_CLOUD, 'You chose "Read with cloud": on-device is validated for English only.');
    case 'explain':
      if (c.sextortion) return c.deviceAvailable ? go(Mode.ONLY_ON_DEVICE, 'Sensitive: on-device only.') : no('Sensitive: showing fixed guidance instead.');
      return go(Mode.PREFER_ON_DEVICE, 'Short and private; works offline. Input holds rule messages only, no identifiers.');
    case 'unknownOpinion':
      if (c.sextortion) return no('Sextortion content is never sent to the cloud.');
      if (!c.inputIsRedacted) return no('Text must be redacted before any cloud call.');
      return go(Mode.PREFER_IN_CLOUD, 'No rule pack matched: general judgement on redacted text. AI opinion, not an official check.');
    case 'weeklySummary':
      return go(Mode.ONLY_IN_CLOUD, 'Anonymous counts only; no personal data involved.');
  }
}
