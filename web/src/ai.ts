// Thin wrapper over Firebase AI Logic hybrid inference. Every call goes through a routed Mode.
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceSource, ThinkingLevel, type GenerativeModel, type GenerationConfig, type Part } from 'firebase/ai';
import type { FirebaseApp } from 'firebase/app';
import { Mode, CLOUD_CAPABLE } from './routing';

export type GenPart = { text: string } | { inlineData: { data: string; mimeType: string } };
export interface GenResult { text: string; source: 'on_device' | 'in_cloud' }
export type Generator = (mode: Mode, parts: GenPart[], opts?: { jsonSchema?: object; maxOutputTokens?: number }) => Promise<GenResult>;

// Overridable from Remote Config (`cloudModel`) so a retired model never needs an app update.
// (gemini-2.5-flash was retired for new projects in 2026; config/defaults.json holds the current default.)
let cloudModel = 'gemini-flash-lite-latest'; // ~3 s per call in testing; gemini-3.8-flash took 35-100 s
const CLOUD_TIMEOUT_MS = 45_000; // a slow cloud call must never hang the UI; callers fall back to rules-only
export function setCloudModel(name: string) { if (/^[a-z0-9.-]{3,60}$/.test(name) && name !== cloudModel) { cloudModel = name; models.clear(); } }

let app: FirebaseApp | null = null;
const models = new Map<string, GenerativeModel>();

export function initAI(firebaseApp: FirebaseApp) { app = firebaseApp; }

// Each distinct schema object gets its own cached model (the schema is baked into the model's config).
const schemaIds = new WeakMap<object, string>();
let schemaCount = 0;
function schemaId(s: object): string {
  let id = schemaIds.get(s);
  if (!id) { id = `json${++schemaCount}`; schemaIds.set(s, id); }
  return id;
}

function model(mode: Mode, jsonSchema?: object, maxOutputTokens = 1024): GenerativeModel {
  if (!app) throw new Error('AI not initialised');
  const key = `${mode}|${jsonSchema ? schemaId(jsonSchema) : 'text'}|${maxOutputTokens}`;
  let m = models.get(key);
  if (!m) {
    // Limited-use App Check tokens: each AI request carries a fresh attestation that cannot be replayed.
    const ai = getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: true });
    // Gemini 3 models "think" before answering and thinking tokens count against maxOutputTokens,
    // so keep thinking LOW (fast, cheap) and give the cloud model headroom; 2.5 models reject thinkingLevel.
    const gemini3 = /^gemini-3/.test(cloudModel);
    const base: GenerationConfig = gemini3
      ? { maxOutputTokens: maxOutputTokens + 1024, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
      : { maxOutputTokens };
    m = getGenerativeModel(ai, {
      mode,
      inCloudParams: {
        model: cloudModel,
        generationConfig: jsonSchema
          ? { ...base, responseMimeType: 'application/json', responseJsonSchema: jsonSchema as Record<string, unknown>, temperature: 0 }
          : { ...base, temperature: 0.2 },
      },
      onDeviceParams: {
        createOptions: {
          expectedInputs: [{ type: 'text', languages: ['en'] }, { type: 'image' }],
          expectedOutputs: [{ type: 'text', languages: ['en'] }],
        },
        promptOptions: jsonSchema ? { responseConstraint: jsonSchema } : undefined,
      },
    }, { timeout: CLOUD_TIMEOUT_MS });
    models.set(key, m);
  }
  return m;
}

/** Real generator. Refuses cloud-capable modes for anything flagged sensitive by the caller's routing. */
export const generate: Generator = async (mode, parts, opts) => {
  const res = await model(mode, opts?.jsonSchema, opts?.maxOutputTokens).generateContent(parts as Part[]);
  const source = res.response.inferenceSource === InferenceSource.ON_DEVICE ? 'on_device' : 'in_cloud';
  if (mode === Mode.ONLY_ON_DEVICE && source !== 'on_device') throw new Error('Expected on-device inference');
  return { text: res.response.text(), source };
};

export const isCloudCapable = (m: Mode) => CLOUD_CAPABLE.includes(m);

// ---------- on-device model lifecycle (Chrome Prompt API via Firebase) ----------
type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available' | 'unsupported';

export async function deviceAvailability(): Promise<Availability> {
  const LM = (globalThis as { LanguageModel?: { availability(o?: object): Promise<string> } }).LanguageModel;
  if (!LM) return 'unsupported';
  try {
    return (await LM.availability({
      expectedInputs: [{ type: 'text', languages: ['en'] }, { type: 'image' }],
      expectedOutputs: [{ type: 'text', languages: ['en'] }],
    })) as Availability;
  } catch {
    return 'unavailable';
  }
}

/** Must be called from a user gesture (click). Reports 0..1 progress. */
export async function prepareDeviceModel(onProgress: (p: number) => void): Promise<void> {
  const m = model(Mode.PREFER_ON_DEVICE);
  await m.initializeDeviceModel(onProgress);
  // initializeDeviceModel starts the download; wait until Chrome reports the model is ready.
  for (let i = 0; i < 1200; i++) {
    const a = await deviceAvailability();
    if (a === 'available') { onProgress(1); return; }
    if (a === 'unavailable' || a === 'unsupported') throw new Error('On-device model is not supported on this device.');
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Model download timed out.');
}
