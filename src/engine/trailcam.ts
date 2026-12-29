// Trail-camera photo analysis: the result schema shared by the app and the server, a
// validator that never trusts model output blindly, and a cautious summary. Pure TS.
//
// LEFT/RIGHT CONVENTION (everywhere: trail-cam overview/detail, Analyze marks, harvest
// log, corrections, group entries): "left" and "right" always mean the DEER'S own left
// and right, never the viewer's. A buck facing the camera has his left antler/ear on
// the right side of the photo. Stored trail-cam results and labels were already saved
// under this convention (DEER_SCHEMA always asked for the deer's left), so no stored
// data changes meaning; Analyze marks were the odd one out (image left) and now match.
// Marks are not persisted, so nothing stored needs converting there either.
import type { TriState } from './types';
import { photoScore, scoreText } from './score.ts';

export const SPECIES = [
  'white-tailed deer', 'mule deer', 'axis deer', 'fallow deer', 'sika deer', 'elk', 'aoudad', 'blackbuck', 'nilgai',
  'feral hog', 'javelina', 'wild turkey', 'coyote', 'bobcat', 'raccoon', 'livestock', 'person', 'vehicle', 'other',
] as const;
export type Species = (typeof SPECIES)[number];

export const DEER_CLASSES = ['buck', 'doe', 'button buck', 'fawn', 'unknown'] as const;
export type DeerClass = (typeof DEER_CLASSES)[number];
export const ANTLER_STATES = ['hard', 'velvet', 'none', 'unclear'] as const;
export const SPREAD_VS_EARS = ['wider', 'about equal', 'narrower', 'unclear'] as const;
export type SpreadVsEars = (typeof SPREAD_VS_EARS)[number];

export interface DeerDetail {
  deerClass: DeerClass;
  antlers: (typeof ANTLER_STATES)[number];
  /** Points on each antler (1 inch or longer, beam tip counts); null if not countable.
      Left/right are the deer's own (see convention note at top of file). */
  pointsLeft: number | null;
  pointsRight: number | null;
  /** counted = every point seen; estimated = best guess (some tines hidden or blurry). */
  pointsConfidence: 'counted' | 'estimated' | 'unclear';
  unbranchedAntler: TriState;
  spreadVsEars: SpreadVsEars;
  /** How much to trust the spread estimate: angle/ears/quality downgrade it, never veto it. */
  spreadConfidence: 'high' | 'medium' | 'low';
  headOn: boolean;
  earsAlert: boolean;
}

export interface Animal { species: Species; count: number; deer?: DeerDetail }

/** Normalized box (0 to 1) around the main buck's head and antlers, for the close-up pass. */
export interface Box { x: number; y: number; width: number; height: number }

export interface TrailcamResult {
  imageQuality: 'good' | 'fair' | 'poor';
  empty: boolean;
  animals: Animal[];
  notes: string;
  focusBox?: Box | null;
  /** True when the antler fields came from a close-up of the head. */
  closeUp?: boolean;
}

/** Close-up pass result: antler details only. */
export interface DetailResult { found: boolean; imageQuality: 'good' | 'fair' | 'poor'; deer: DeerDetail | null }

/** A person's correction of one photo. These, with measured harvests, become training data. */
export interface TrailcamLabel {
  species?: Species;
  deerClass?: DeerClass;
  pointsLeft?: number | null;
  pointsRight?: number | null;
  unbranchedAntler?: TriState;
  spread13?: TriState;
}

// ---------------- JSON schema given to the model (tool input) ----------------

// Structured-output schemas (Claude API output_config.format). Rules for that feature: every
// object sets additionalProperties: false, and numeric/length limits are not allowed, so
// ranges are stated in descriptions and enforced by the validators below.
const DEER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    deerClass: { type: 'string', enum: [...DEER_CLASSES] },
    antlers: { type: 'string', enum: [...ANTLER_STATES] },
    pointsLeft: { type: ['integer', 'null'], description: "Points on the deer's left antler (viewer's right when it faces you), 0 to 20. Best estimate; null only if that antler is not visible at all." },
    pointsRight: { type: ['integer', 'null'], description: "Points on the deer's right antler (viewer's left when it faces you), 0 to 20. Best estimate; null only if that antler is not visible at all." },
    pointsConfidence: { type: 'string', enum: ['counted', 'estimated', 'unclear'], description: 'counted = you can see every point clearly; estimated = best guess with some tines hidden or blurry; unclear = antlers not visible.' },
    unbranchedAntler: { type: 'string', enum: ['yes', 'no', 'unsure'] },
    spreadVsEars: { type: 'string', enum: [...SPREAD_VS_EARS], description: 'Best estimate whenever both antlers and both ears are visible, even if the head is angled or ears are not fully alert; unclear only if antlers or ears cannot be seen.' },
    spreadConfidence: { type: 'string', enum: ['high', 'medium', 'low'], description: 'high = head-on, ears alert, clear photo; medium = slight angle or imperfect ears/light; low = strong angle, ears down, or poor photo. Still give the spreadVsEars estimate at low confidence.' },
    headOn: { type: 'boolean' },
    earsAlert: { type: 'boolean' },
  },
  required: ['deerClass', 'antlers', 'pointsLeft', 'pointsRight', 'pointsConfidence', 'unbranchedAntler', 'spreadVsEars', 'spreadConfidence', 'headOn', 'earsAlert'],
} as const;

const BOX_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  description: 'Box around the head and full antlers of the most visible buck, as fractions of image width and height (0 to 1): x,y = top-left corner. Include all of both antlers and both ears.',
  properties: { x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' } },
  required: ['x', 'y', 'width', 'height'],
} as const;

export const RESULT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    imageQuality: { type: 'string', enum: ['good', 'fair', 'poor'], description: 'poor = too dark, blurry, distant or blocked to judge antlers' },
    empty: { type: 'boolean', description: 'true if no animal, person or vehicle is visible' },
    animals: {
      type: 'array',
      description: 'Up to 8 entries, one per species seen.',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          species: { type: 'string', enum: [...SPECIES] },
          count: { type: 'integer', description: 'How many of this species are visible, 1 to 50.' },
          deer: { ...DEER_SCHEMA, description: 'Only for deer species: the single most visible deer of this species (the biggest buck if there is one). Omit for non-deer.' },
        },
        required: ['species', 'count'],
      },
    },
    notes: { type: 'string', description: 'One short sentence, under 300 characters.' },
    focusBox: BOX_SCHEMA,
  },
  required: ['imageQuality', 'empty', 'animals', 'notes'],
} as const;

export const DETAIL_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    found: { type: 'boolean', description: 'true if a deer head with antlers (or pedicles) is visible in this close-up' },
    imageQuality: { type: 'string', enum: ['good', 'fair', 'poor'] },
    deer: DEER_SCHEMA,
  },
  required: ['found', 'imageQuality', 'deer'],
} as const;

const DEER_RULES = `Deer rules:
- A point is a projection at least 1 inch long from a main beam or tine. The main beam tip counts as a point. Brow tines count.
- Left and right always mean the deer's own left and right, not the viewer's: pointsLeft is the deer's left antler, which sits on the right side of the photo when the deer faces the camera.
- Count each antler separately. Give your best count even when some tines are partly hidden, and set pointsConfidence to "estimated"; use "counted" only when you can see every point clearly. Use null for an antler only when it is not visible at all.
- unbranchedAntler: give your best estimate. "yes" if at least one antler appears to have no more than one point (a spike side), "no" if both antlers appear branched. Use "unsure" only when an antler cannot be seen at all. The app labels confidence separately; do not withhold the estimate.
- spreadVsEars compares the widest inside spread of the antlers with the distance between the ear tips. Always give your best estimate when both antlers and both ears are visible, even if the head is angled or the ears are not fully alert; use "unclear" only when antlers or ears cannot be seen. Set spreadConfidence to reflect angle, ear position, and photo quality instead of withholding the estimate.
- deerClass "button buck" is a young male with small bumps and no visible antlers; if you cannot tell a doe from a button buck, use "unknown".`;

export const ANALYSIS_PROMPT = `You are checking a trail-camera or field photo for hunters in Texas.
Reply with the report as JSON in the required format. Be conservative about what you cannot see, but give best estimates where the format asks for them.

${DEER_RULES}
- Exotic deer are common in Texas: axis (spotted, long lyre antlers), fallow (palmate antlers), sika. Do not call them white-tailed deer.
- If there is an antlered buck, give focusBox around its head and both full antlers. Omit focusBox if there is no antlered buck.
Night infrared photos are often grainy: lower imageQuality accordingly.`;

export const DETAIL_PROMPT = `This is a close-up crop of a buck's head from a trail-camera or field photo, for hunters in Texas.
Look carefully at each antler: follow each main beam from the base to the tip and count every tine at least 1 inch long, including brow tines and the beam tip.
Reply with the report as JSON in the required format.

${DEER_RULES}`;

// ---------------- validation ----------------

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => {
  if (typeof v !== 'string') return fallback;
  const hit = allowed.find((a) => a.toLowerCase() === v.trim().toLowerCase());
  return hit ?? fallback;
};
const pts = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 20 ? v : null);

/** Turns untrusted model output into a TrailcamResult, or null if it is unusable. */
export function validateResult(raw: unknown): TrailcamResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.animals)) return null;
  const animals: Animal[] = [];
  for (const a of r.animals.slice(0, 8)) {
    if (!a || typeof a !== 'object') continue;
    const o = a as Record<string, unknown>;
    const species = pick(o.species, SPECIES, 'other');
    const count = typeof o.count === 'number' && o.count >= 1 ? Math.min(50, Math.round(o.count)) : 1;
    const animal: Animal = { species, count };
    if (o.deer && typeof o.deer === 'object') {
      const d = o.deer as Record<string, unknown>;
      animal.deer = {
        deerClass: pick(d.deerClass, DEER_CLASSES, 'unknown'),
        antlers: pick(d.antlers, ANTLER_STATES, 'unclear'),
        pointsLeft: pts(d.pointsLeft),
        pointsRight: pts(d.pointsRight),
        pointsConfidence: pick(d.pointsConfidence, ['counted', 'estimated', 'unclear'] as const, pts(d.pointsLeft) !== null && pts(d.pointsRight) !== null ? 'estimated' : 'unclear'),
        unbranchedAntler: pick(d.unbranchedAntler, ['yes', 'no', 'unsure'] as const, 'unsure'),
        spreadVsEars: pick(d.spreadVsEars, SPREAD_VS_EARS, 'unclear'),
        spreadConfidence: pick(d.spreadConfidence, ['high', 'medium', 'low'] as const, d.headOn === true && d.earsAlert === true ? 'high' : d.headOn === true || d.earsAlert === true ? 'medium' : 'low'),
        headOn: d.headOn === true,
        earsAlert: d.earsAlert === true,
      };
    }
    animals.push(animal);
  }
  return {
    imageQuality: pick(r.imageQuality, ['good', 'fair', 'poor'] as const, 'poor'),
    empty: r.empty === true && animals.length === 0,
    animals,
    notes: typeof r.notes === 'string' ? r.notes.slice(0, 300) : '',
    focusBox: validateBox(r.focusBox),
    closeUp: r.closeUp === true,
  };
}

function validateDeer(raw: unknown): DeerDetail | null {
  const r = validateResult({ animals: [{ species: 'white-tailed deer', count: 1, deer: raw }] });
  return r?.animals[0].deer ?? null;
}

export function validateBox(raw: unknown): Box | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  let [x, y, w, h] = [n(b.x), n(b.y), n(b.width), n(b.height)];
  // Some replies use 0-100 or 0-1000 instead of 0-1.
  const big = Math.max(x, y, w, h);
  if (big > 1.5) { const k = big > 100 ? 1000 : 100; [x, y, w, h] = [x / k, y / k, w / k, h / k]; }
  if ([x, y, w, h].some((v) => !(v >= 0)) || w < 0.01 || h < 0.01 || x >= 1 || y >= 1) return null;
  return { x, y, width: Math.min(w, 1 - x), height: Math.min(h, 1 - y) };
}

export function validateDetail(raw: unknown): DetailResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  return {
    found: r.found === true,
    imageQuality: pick(r.imageQuality, ['good', 'fair', 'poor'] as const, 'poor'),
    deer: validateDeer(r.deer),
  };
}

/**
 * Folds a close-up result into the overview. The close-up wins on antler details, but the
 * overview keeps its say on head angle and ear position (judged on the whole deer).
 */
export function mergeDetail(r: TrailcamResult, d: DetailResult | null): TrailcamResult {
  if (!d || !d.found || !d.deer) return r;
  const idx = r.animals.findIndex((a) => a.deer?.deerClass === 'buck');
  if (idx < 0) return r;
  const base = r.animals[idx].deer!;
  const det = d.deer;
  const merged: DeerDetail = {
    ...base,
    antlers: det.antlers === 'unclear' ? base.antlers : det.antlers,
    pointsLeft: det.pointsLeft ?? base.pointsLeft,
    pointsRight: det.pointsRight ?? base.pointsRight,
    pointsConfidence: det.pointsLeft !== null || det.pointsRight !== null ? det.pointsConfidence : base.pointsConfidence,
    unbranchedAntler: det.unbranchedAntler === 'unsure' ? base.unbranchedAntler : det.unbranchedAntler,
    // The close-up sees the rack and ears bigger, so a clear close-up spread estimate wins;
    // an unclear close-up keeps the overview estimate. Confidence follows the winning view,
    // downgraded when the close-up itself was poor.
    spreadVsEars: det.spreadVsEars === 'unclear' ? base.spreadVsEars : det.spreadVsEars,
    spreadConfidence: det.spreadVsEars === 'unclear' ? base.spreadConfidence : d.imageQuality === 'poor' ? 'low' : det.spreadConfidence,
    // Head angle and ear position are judged on the whole deer in the overview; the
    // close-up crop must not inflate them (an OR here turned angled/ears-down bucks
    // head-on/alert whenever either pass guessed so).
    headOn: base.headOn,
    earsAlert: base.earsAlert,
  };
  const animals = r.animals.map((a, i) => (i === idx ? { ...a, deer: merged } : a));
  return { ...r, animals, closeUp: true };
}

/**
 * Pixel crop around a normalized box, padded so the whole rack and both ears fit even when
 * the box is a little off. Never smaller than minSide pixels (or the image).
 */
export function cropRect(box: Box, imgW: number, imgH: number, pad = 0.6, minSide = 320) {
  let w = box.width * imgW * (1 + 2 * pad);
  let h = box.height * imgH * (1 + 2 * pad);
  w = Math.min(imgW, Math.max(w, minSide));
  h = Math.min(imgH, Math.max(h, minSide));
  const cx = (box.x + box.width / 2) * imgW;
  const cy = (box.y + box.height / 2) * imgH;
  const originX = Math.round(Math.min(Math.max(0, cx - w / 2), imgW - w));
  const originY = Math.round(Math.min(Math.max(0, cy - h / 2), imgH - h));
  return { originX, originY, width: Math.round(w), height: Math.round(h) };
}

// ---------------- cautious summary ----------------

export type SpreadCall = 'likely_13_plus' | 'too_close' | 'likely_under_13' | 'cant_judge';

export interface PhotoSummary {
  headline: string;
  isBuck: boolean;
  spreadCall: SpreadCall;
  unbranched: TriState;
  /** In an antler-restricted county: 'may_meet' | 'likely_not' | 'unclear'; undefined if not a buck. */
  antlerRestriction?: 'may_meet' | 'likely_not' | 'unclear';
  lines: string[];
}

/** The whitetail (or most relevant deer) in the photo, with a person's corrections applied. */
export function mainDeer(r: TrailcamResult, label?: TrailcamLabel): { species: Species; deer?: DeerDetail } | null {
  const deer = r.animals.find((a) => a.species === 'white-tailed deer' && a.deer) ?? r.animals.find((a) => a.deer) ?? r.animals[0];
  if (!deer && !label?.species) return null;
  const species = label?.species ?? deer!.species;
  const base = deer?.deer;
  const d: DeerDetail | undefined = base || label?.deerClass ? {
    deerClass: label?.deerClass ?? base?.deerClass ?? 'unknown',
    antlers: base?.antlers ?? 'unclear',
    pointsLeft: label && 'pointsLeft' in label ? label.pointsLeft ?? null : base?.pointsLeft ?? null,
    pointsRight: label && 'pointsRight' in label ? label.pointsRight ?? null : base?.pointsRight ?? null,
    pointsConfidence: label && ('pointsLeft' in label || 'pointsRight' in label) ? 'counted' : base?.pointsConfidence ?? 'unclear',
    unbranchedAntler: label?.unbranchedAntler ?? base?.unbranchedAntler ?? 'unsure',
    // A person's spread13 correction is a direct 13-inch call, so it replaces the
    // model's spread-vs-ears estimate at high confidence. This is what the
    // scoreboard and share-to-group read, so they reflect the correction too.
    // (Photo quality can still cap the effective confidence downstream.)
    spreadVsEars: label?.spread13 === 'yes' ? 'wider' : label?.spread13 === 'no' ? 'narrower' : base?.spreadVsEars ?? 'unclear',
    spreadConfidence: label?.spread13 === 'yes' || label?.spread13 === 'no' ? 'high'
      : base?.spreadConfidence ?? (base?.headOn && base?.earsAlert ? 'high' : base?.headOn || base?.earsAlert ? 'medium' : 'low'),
    headOn: base?.headOn ?? false,
    earsAlert: base?.earsAlert ?? false,
  } : undefined;
  return { species, deer: d };
}

export function spreadCallOf(d: DeerDetail, _quality?: TrailcamResult['imageQuality']): SpreadCall {
  // Angle, ears, and photo quality set spreadConfidence; they no longer veto the estimate.
  // Only a genuinely unseen spread is can't-judge.
  return d.spreadVsEars === 'wider' ? 'likely_13_plus' : d.spreadVsEars === 'narrower' ? 'likely_under_13' : d.spreadVsEars === 'about equal' ? 'too_close' : 'cant_judge';
}

/** Effective confidence after photo quality: a poor photo caps confidence at low. */
export function spreadConfidenceOf(d: DeerDetail, quality: TrailcamResult['imageQuality']): 'high' | 'medium' | 'low' {
  if (quality === 'poor') return 'low';
  if (quality === 'fair' && d.spreadConfidence === 'high') return 'medium';
  return d.spreadConfidence;
}

export function summarize(r: TrailcamResult, label?: TrailcamLabel): PhotoSummary {
  if (r.empty && !label?.species) return { headline: 'Nothing detected', isBuck: false, spreadCall: 'cant_judge', unbranched: 'unsure', lines: [] };
  const m = mainDeer(r, label);
  if (!m) return { headline: 'Nothing detected', isBuck: false, spreadCall: 'cant_judge', unbranched: 'unsure', lines: [] };
  const others = r.animals.filter((a) => a.species !== m.species).map((a) => (a.count > 1 ? `${a.count} ${a.species}` : a.species));
  const lines: string[] = [];
  if (others.length) lines.push(`Also: ${others.join(', ')}`);
  if (r.imageQuality === 'poor') lines.push('Poor photo: antler estimates are low confidence.');

  const d = m.deer;
  const isBuck = !!d && d.deerClass === 'buck';
  if (!d || !isBuck) {
    const what = d ? `${m.species === 'white-tailed deer' ? 'Whitetail' : cap(m.species)} ${d.deerClass === 'unknown' ? '(sex unclear)' : d.deerClass}` : cap(m.species);
    return { headline: what, isBuck: false, spreadCall: 'cant_judge', unbranched: 'unsure', lines };
  }

  const ptsText = pointsText(d);
  let spreadCall = spreadCallOf(d, r.imageQuality);
  if (label?.spread13 === 'yes') spreadCall = 'likely_13_plus';
  if (label?.spread13 === 'no') spreadCall = 'likely_under_13';
  const unbranched: TriState = d.unbranchedAntler;

  const spreadText = { likely_13_plus: 'spread likely 13"+', too_close: 'spread too close to call', likely_under_13: 'spread likely under 13"', cant_judge: "spread can't be judged from this angle" }[spreadCall];
  const conf = spreadConfidenceOf(d, r.imageQuality);
  const spreadCorrected = label?.spread13 === 'yes' || label?.spread13 === 'no';
  lines.unshift(`${ptsText} · ${spreadText}${spreadCall !== 'cant_judge' && conf !== 'high' && !spreadCorrected ? ` (${conf} confidence estimate)` : ''}`);
  const bs = photoScore(d, r.imageQuality);
  if (bs) lines.splice(1, 0, scoreText(bs));
  if (unbranched === 'yes') lines.push('At least one antler looks unbranched.');

  // The estimate is always shown, but the legal line only moves on a trusted field:
  // a medium/high-confidence model estimate, or a person's correction OF THAT FIELD.
  // Correcting one field must not promote the other field's low-confidence guess
  // (the old shared boolean let an unbranched correction bless a low-confidence
  // spread call, and vice versa). Trust is judged on the model's confidence before
  // any spread13 correction, since that correction raises spreadConfidence to high
  // in mainDeer and would otherwise re-bless the unbranched guess. An "unsure"
  // correction trusts nothing.
  let antlerRestriction: PhotoSummary['antlerRestriction'] = 'unclear';
  const modelDeer = mainDeer(r)?.deer;
  const trustConf = modelDeer ? spreadConfidenceOf(modelDeer, r.imageQuality) : conf;
  const unbranchedTrusted = label?.unbranchedAntler === 'yes' || label?.unbranchedAntler === 'no' || trustConf !== 'low';
  const spreadTrusted = label?.spread13 === 'yes' || label?.spread13 === 'no' || trustConf !== 'low';
  if ((unbranchedTrusted && unbranched === 'yes') || (spreadTrusted && spreadCall === 'likely_13_plus')) antlerRestriction = 'may_meet';
  else if (unbranchedTrusted && spreadTrusted && unbranched === 'no' && spreadCall === 'likely_under_13') antlerRestriction = 'likely_not';
  lines.push({
    may_meet: 'Antler-restricted counties: may meet the restriction. Confirm in the field.',
    likely_not: 'Antler-restricted counties: likely NOT a legal buck.',
    unclear: "Antler-restricted counties: can't tell from this photo.",
  }[antlerRestriction]);

  return { headline: `${m.species === 'white-tailed deer' ? 'Whitetail' : cap(m.species)} buck${d.antlers === 'velvet' ? ' (velvet)' : ''}`, isBuck: true, spreadCall, unbranched, antlerRestriction, lines };
}

/** "Can't judge" tab: bucks whose spread can't be judged OR whose antler-restriction
    call is unclear (e.g. a wider-than-ears estimate at low confidence). */
export function isCantJudge(s: PhotoSummary): boolean {
  return s.isBuck && (s.spreadCall === 'cant_judge' || s.antlerRestriction === 'unclear');
}

export const DEER_SPECIES: readonly Species[] = ['white-tailed deer', 'mule deer', 'axis deer', 'fallow deer', 'sika deer', 'elk'];

/** Default class for the correction form: non-deer (hog, person, empty, "other")
    defaults to 'none', never 'buck'. */
export function correctionClassOf(r: TrailcamResult, label?: TrailcamLabel): DeerClass | 'none' {
  const m = mainDeer(r, label);
  if (!m?.deer || !DEER_SPECIES.includes(m.species)) return 'none';
  return m.deer.deerClass;
}

/** Builds a correction label, preserving the existing deer species (a corrected axis
    or mule deer must not silently become a white-tailed deer). Only a photo with no
    deer species on it falls back to white-tailed when the hunter says it is a deer. */
export function correctionLabel(
  cls: DeerClass | 'none',
  existingSpecies: Species | undefined,
  buck?: { unbranchedAntler: TriState; spread13: TriState; pointsLeft: number | null; pointsRight: number | null },
): TrailcamLabel {
  if (cls === 'none') return { species: 'other' };
  const species = existingSpecies && DEER_SPECIES.includes(existingSpecies) ? existingSpecies : 'white-tailed deer';
  return { species, deerClass: cls, ...(cls === 'buck' && buck ? buck : {}) };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function pointsText(d: Pick<DeerDetail, 'pointsLeft' | 'pointsRight' | 'pointsConfidence'>): string {
  const { pointsLeft: l, pointsRight: r } = d;
  if (l != null && r != null) return d.pointsConfidence === 'counted' ? `${l + r} pts (${l}+${r})` : `about ${l + r} pts (${l}+${r}, estimate)`;
  if (l != null || r != null) return `one side ${l ?? r} pts, other side hidden`;
  return 'points unclear';
}


// ---------------- spread-aid marks (auto-placed dots) ----------------

export interface Mark { x: number; y: number; visible: boolean }
/** Analyze marks. Left/right are the deer's own (see convention note at top):
    earTipLeft/antlerLeft sit on the right side of the photo when the buck faces
    the camera. Marks are shown live and never persisted. */
export interface MarksResult {
  found: boolean;
  headOn: boolean;
  earsAlert: boolean;
  earTipLeft: Mark;
  earTipRight: Mark;
  antlerLeft: Mark;
  antlerRight: Mark;
  pointsLeft: number | null;
  pointsRight: number | null;
  pointsConfidence: 'counted' | 'estimated' | 'unclear';
}

const MARK_SCHEMA = (what: string) => ({
  type: 'object',
  additionalProperties: false,
  description: `${what}. x and y are on a 0 to 1000 grid over the image (x: 0=left edge, 1000=right edge; y: 0=top, 1000=bottom). visible=false if you cannot see it.`,
  properties: { x: { type: 'number' }, y: { type: 'number' }, visible: { type: 'boolean' } },
  required: ['x', 'y', 'visible'],
});

export const MARKS_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    found: { type: 'boolean', description: 'true if a deer head with antlers is visible' },
    headOn: { type: 'boolean', description: 'the face points at the camera' },
    earsAlert: { type: 'boolean', description: 'both ears are up and out to the sides' },
    earTipLeft: MARK_SCHEMA("Tip of the deer's left ear (on the right side of the image when the deer faces the camera)"),
    earTipRight: MARK_SCHEMA("Tip of the deer's right ear (on the left side of the image when the deer faces the camera)"),
    antlerLeft: MARK_SCHEMA("Inside edge of the deer's left main beam, at the widest point of the inside spread (right side of the image when facing the camera)"),
    antlerRight: MARK_SCHEMA("Inside edge of the deer's right main beam, at the widest point of the inside spread (left side of the image when facing the camera)"),
    pointsLeft: { type: ['integer', 'null'], description: "Points on the deer's left antler, 0 to 20, best estimate; null if not visible." },
    pointsRight: { type: ['integer', 'null'], description: "Points on the deer's right antler, 0 to 20, best estimate; null if not visible." },
    pointsConfidence: { type: 'string', enum: ['counted', 'estimated', 'unclear'] },
  },
  required: ['found', 'headOn', 'earsAlert', 'earTipLeft', 'earTipRight', 'antlerLeft', 'antlerRight', 'pointsLeft', 'pointsRight', 'pointsConfidence'],
} as const;

export const MARKS_PROMPT = `This is a close-up of a buck's head from a hunter's photo in Texas.
Place four marks on the image for a spread check:
- the outermost tip of each ear (the farthest point of the ear from the head, not the ear base),
- the inside edge of each main beam where the inside spread between the antlers is widest.
Coordinates are on a 0 to 1000 grid over the image: x runs 0 at the left edge to 1000 at the right edge, y runs 0 at the top to 1000 at the bottom. Locate each feature first, then read its grid position. The two ear tips sit at roughly the same height on a head-on deer; if yours differ a lot, recheck them. Be as precise as you can: the hunter will compare the two widths.
Left and right always mean the deer's own left and right, not the viewer's: when the buck faces the camera, his left ear and left antler are on the right side of the image, and earTipLeft/antlerLeft/pointsLeft refer to that side.
Also count the points on each antler (a point is at least 1 inch long; the beam tip and brow tines count). Give best estimates and set pointsConfidence.
Reply with JSON in the required format.`;

function validateMark(raw: unknown): Mark {
  const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  let x = typeof m.x === 'number' && Number.isFinite(m.x) ? m.x : NaN;
  let y = typeof m.y === 'number' && Number.isFinite(m.y) ? m.y : NaN;
  if (Math.max(x, y) > 1.5) { const k = Math.max(x, y) > 100 ? 1000 : 100; x /= k; y /= k; }
  const ok = x >= 0 && x <= 1 && y >= 0 && y <= 1;
  return { x: ok ? x : 0.5, y: ok ? y : 0.5, visible: ok && m.visible !== false };
}

export function validateMarks(raw: unknown): MarksResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const d = validateResult({ animals: [{ species: 'white-tailed deer', count: 1, deer: { pointsLeft: r.pointsLeft, pointsRight: r.pointsRight, pointsConfidence: r.pointsConfidence } }] })!.animals[0].deer!;
  return {
    found: r.found === true,
    headOn: r.headOn === true,
    earsAlert: r.earsAlert === true,
    earTipLeft: validateMark(r.earTipLeft),
    earTipRight: validateMark(r.earTipRight),
    antlerLeft: validateMark(r.antlerLeft),
    antlerRight: validateMark(r.antlerRight),
    pointsLeft: d.pointsLeft,
    pointsRight: d.pointsRight,
    pointsConfidence: d.pointsConfidence,
  };
}
