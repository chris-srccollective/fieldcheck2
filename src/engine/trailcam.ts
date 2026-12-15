// Trail-camera photo analysis: the result schema shared by the app and the server, a
// validator that never trusts model output blindly, and a cautious summary. Pure TS.
import type { TriState } from './types';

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
  /** Points on each antler (1 inch or longer, beam tip counts); null if not countable. */
  pointsLeft: number | null;
  pointsRight: number | null;
  unbranchedAntler: TriState;
  spreadVsEars: SpreadVsEars;
  headOn: boolean;
  earsAlert: boolean;
}

export interface Animal { species: Species; count: number; deer?: DeerDetail }

export interface TrailcamResult {
  imageQuality: 'good' | 'fair' | 'poor';
  empty: boolean;
  animals: Animal[];
  notes: string;
}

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

// Structured-output schema (Claude API output_config.format). Rules for that feature: every
// object sets additionalProperties: false, and numeric/length limits are not allowed, so
// ranges are stated in descriptions and enforced by validateResult below.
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
          deer: {
            type: 'object',
            additionalProperties: false,
            description: 'Only for deer species: the single most visible deer of this species. Omit for non-deer.',
            properties: {
              deerClass: { type: 'string', enum: [...DEER_CLASSES] },
              antlers: { type: 'string', enum: [...ANTLER_STATES] },
              pointsLeft: { type: ['integer', 'null'], description: 'Points on the left antler, 0 to 20, or null if not countable.' },
              pointsRight: { type: ['integer', 'null'], description: 'Points on the right antler, 0 to 20, or null if not countable.' },
              unbranchedAntler: { type: 'string', enum: ['yes', 'no', 'unsure'] },
              spreadVsEars: { type: 'string', enum: [...SPREAD_VS_EARS] },
              headOn: { type: 'boolean' },
              earsAlert: { type: 'boolean' },
            },
            required: ['deerClass', 'antlers', 'pointsLeft', 'pointsRight', 'unbranchedAntler', 'spreadVsEars', 'headOn', 'earsAlert'],
          },
        },
        required: ['species', 'count'],
      },
    },
    notes: { type: 'string', description: 'One short sentence, under 300 characters.' },
  },
  required: ['imageQuality', 'empty', 'animals', 'notes'],
} as const;

export const ANALYSIS_PROMPT = `You are checking a trail-camera or field photo for hunters in Texas.
Reply with the report as JSON in the required format. Be conservative: when you cannot see something clearly, choose "unsure", "unclear", "unknown" or null rather than guessing.

Deer rules:
- A point is a projection at least 1 inch long from a main beam or tine. The main beam tip counts as a point. Brow tines count.
- unbranchedAntler is "yes" only if at least one antler clearly has no more than one point (a spike side). "no" only if both antlers are clearly branched.
- spreadVsEars compares the widest inside spread of the antlers with the distance between the ear tips. Judge it only when the head faces the camera and the ears are up and out (alert); otherwise "unclear".
- deerClass "button buck" is a young male with small bumps and no visible antlers; if you cannot tell a doe from a button buck, use "unknown".
- Exotic deer are common in Texas: axis (spotted, long lyre antlers), fallow (palmate antlers), sika. Do not call them white-tailed deer.
Night infrared photos are often grainy: lower imageQuality accordingly.`;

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
        unbranchedAntler: pick(d.unbranchedAntler, ['yes', 'no', 'unsure'] as const, 'unsure'),
        spreadVsEars: pick(d.spreadVsEars, SPREAD_VS_EARS, 'unclear'),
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
  };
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
    unbranchedAntler: label?.unbranchedAntler ?? base?.unbranchedAntler ?? 'unsure',
    spreadVsEars: base?.spreadVsEars ?? 'unclear',
    headOn: base?.headOn ?? false,
    earsAlert: base?.earsAlert ?? false,
  } : undefined;
  return { species, deer: d };
}

export function spreadCallOf(d: DeerDetail, quality: TrailcamResult['imageQuality']): SpreadCall {
  if (quality === 'poor' || !d.headOn || !d.earsAlert) return 'cant_judge';
  return d.spreadVsEars === 'wider' ? 'likely_13_plus' : d.spreadVsEars === 'narrower' ? 'likely_under_13' : d.spreadVsEars === 'about equal' ? 'too_close' : 'cant_judge';
}

export function summarize(r: TrailcamResult, label?: TrailcamLabel): PhotoSummary {
  if (r.empty && !label?.species) return { headline: 'Nothing detected', isBuck: false, spreadCall: 'cant_judge', unbranched: 'unsure', lines: [] };
  const m = mainDeer(r, label);
  if (!m) return { headline: 'Nothing detected', isBuck: false, spreadCall: 'cant_judge', unbranched: 'unsure', lines: [] };
  const others = r.animals.filter((a) => a.species !== m.species).map((a) => (a.count > 1 ? `${a.count} ${a.species}` : a.species));
  const lines: string[] = [];
  if (others.length) lines.push(`Also: ${others.join(', ')}`);
  if (r.imageQuality === 'poor') lines.push('Photo too poor to judge antlers.');

  const d = m.deer;
  const isBuck = !!d && d.deerClass === 'buck';
  if (!d || !isBuck) {
    const what = d ? `${m.species === 'white-tailed deer' ? 'Whitetail' : cap(m.species)} ${d.deerClass === 'unknown' ? '(sex unclear)' : d.deerClass}` : cap(m.species);
    return { headline: what, isBuck: false, spreadCall: 'cant_judge', unbranched: 'unsure', lines };
  }

  const ptsText = d.pointsLeft != null && d.pointsRight != null ? `${d.pointsLeft + d.pointsRight} pts (${d.pointsLeft}+${d.pointsRight})` : 'points unclear';
  let spreadCall = spreadCallOf(d, r.imageQuality);
  if (label?.spread13 === 'yes') spreadCall = 'likely_13_plus';
  if (label?.spread13 === 'no') spreadCall = 'likely_under_13';
  const unbranched: TriState = r.imageQuality === 'poor' && !label?.unbranchedAntler ? 'unsure' : d.unbranchedAntler;

  const spreadText = { likely_13_plus: 'spread likely 13"+', too_close: 'spread too close to call', likely_under_13: 'spread likely under 13"', cant_judge: "spread can't be judged from this angle" }[spreadCall];
  lines.unshift(`${ptsText} · ${spreadText}`);
  if (unbranched === 'yes') lines.push('At least one antler looks unbranched.');

  let antlerRestriction: PhotoSummary['antlerRestriction'] = 'unclear';
  if (unbranched === 'yes' || spreadCall === 'likely_13_plus') antlerRestriction = 'may_meet';
  else if (unbranched === 'no' && spreadCall === 'likely_under_13') antlerRestriction = 'likely_not';
  lines.push({
    may_meet: 'Antler-restricted counties: may meet the restriction. Confirm in the field.',
    likely_not: 'Antler-restricted counties: likely NOT a legal buck.',
    unclear: "Antler-restricted counties: can't tell from this photo.",
  }[antlerRestriction]);

  return { headline: `${m.species === 'white-tailed deer' ? 'Whitetail' : cap(m.species)} buck${d.antlers === 'velvet' ? ' (velvet)' : ''}`, isBuck: true, spreadCall, unbranched, antlerRestriction, lines };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
