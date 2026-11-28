// On-device / cloud extraction pipeline.
import { localExtract, mergeExtractions, isEmptyExtraction } from './local';
import { route, type RouteCtx } from './routing';
import type { Generator, GenPart } from './ai';
import { EXTRACTION_PROMPT, EXTRACTION_JSON_SCHEMA, EXTRACTION_JSON_SCHEMA_TEXT, validateExtraction, parseModelJson, type Extraction } from './schema';
export * from './schema';

// ---------- pipeline ----------
export interface ExtractInput { text?: string; image?: { base64: string; mimeType: 'image/jpeg' | 'image/png' } }
export interface ExtractResult {
  extraction: Extraction;
  source: 'on_device' | 'in_cloud' | 'local';
  /** True when the user may tap "Read with cloud" (never for sextortion). */
  offerCloud: boolean;
  sextortion: boolean;
  reason: string;
  modelErrors: string[];
}

export async function runExtraction(
  input: ExtractInput,
  ctx: Omit<RouteCtx, 'sextortion'>,
  gen: Generator | null,
  useCloud = false,
): Promise<ExtractResult> {
  const typed = (input.text ?? '').slice(0, 8000);
  const local = localExtract(typed);
  let sextortion = local.sextortionSuspected;
  const task = useCloud ? 'extractCloud' : 'extract';
  const r = route(task, { ...ctx, sextortion });

  if (!r.allowed || !r.mode || !gen) {
    return {
      extraction: local.extraction, source: 'local', sextortion, reason: r.reason, modelErrors: [],
      offerCloud: !sextortion && ctx.cloudFallbackEnabled && !useCloud && (!!input.image || isEmptyExtraction(local.extraction)),
    };
  }

  const parts: GenPart[] = [{ text: EXTRACTION_PROMPT + (typed ? `\n\nMessage:\n"""${typed}"""` : '') }];
  if (input.image) parts.push({ inlineData: { data: input.image.base64, mimeType: input.image.mimeType } });

  const schema = input.image ? EXTRACTION_JSON_SCHEMA : EXTRACTION_JSON_SCHEMA_TEXT;
  let modelErrors: string[] = [];
  let ai: Extraction | null = null;
  let source: ExtractResult['source'] = 'local';
  try {
    let res = await gen(r.mode, parts, { jsonSchema: schema });
    let v = validateExtraction(parseModelJson(res.text));
    if (!v.ok) {
      // Re-ask once with the errors, then accept the repaired value.
      const retry: GenPart[] = [...parts, { text: `Your last answer was not valid (${v.errors.slice(0, 5).join(', ')}). Return only JSON that matches the schema.` }];
      res = await gen(r.mode, retry, { jsonSchema: schema });
      const v2 = validateExtraction(parseModelJson(res.text));
      if (v2.ok || v2.errors.length < v.errors.length) v = v2;
    }
    modelErrors = v.errors;
    ai = v.value;
    source = res.source;
  } catch (e) {
    modelErrors = [e instanceof Error ? e.message : String(e)];
  }

  if (!ai) {
    return { extraction: local.extraction, source: 'local', sextortion, reason: 'Model call failed; showing rules-only result.', modelErrors, offerCloud: !sextortion && ctx.cloudFallbackEnabled && !useCloud };
  }

  // Run the deterministic extractor over what the model read, so regex-detectable IDs are never missed.
  const fromModelText = localExtract(`${ai.visibleText}\n${typed}`);
  const merged = mergeExtractions(ai, mergeExtractions(local.extraction, fromModelText.extraction));
  sextortion = sextortion || fromModelText.sextortionSuspected || merged.scamTypeGuess === 'sextortion' || merged.signals.intimateImageThreat;
  if (sextortion) merged.scamTypeGuess = 'sextortion';

  const weak = merged.language !== 'en' || isEmptyExtraction(merged) || modelErrors.length > 0;
  return {
    extraction: merged, source, sextortion, reason: r.reason, modelErrors,
    offerCloud: source === 'on_device' && weak && !sextortion && ctx.cloudFallbackEnabled,
  };
}
