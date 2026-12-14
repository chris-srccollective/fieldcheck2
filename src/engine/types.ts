// Shared types for the rule pack and the rule engine.

export type SeasonType = 'archery' | 'youth' | 'general' | 'muzzleloader' | 'specialLate';
export type Weapon = 'rifle' | 'shotgun' | 'handgun' | 'muzzleloader' | 'archery' | 'crossbow';
export type TriState = 'yes' | 'no' | 'unsure';

export interface DateRange { start: string; end: string } // ISO dates, inclusive

export interface Season extends DateRange { type: SeasonType }

export interface AntlerlessRule {
  mode: 'anyOpenSeason' | 'windows' | 'mldpOnly' | 'unknown';
  alsoDuring?: SeasonType[];
  generalWindows?: DateRange[];
  /** What the pack knows outside the listed windows: 'blocked' (default) or 'unknown' (not stated by the source). */
  outsideWindows?: 'blocked' | 'unknown';
}

export interface RuleUnit {
  id: string;
  label: string;
  zone: 'North' | 'South';
  bag: { total: number; bucks: number; antlerless?: number };
  antlerRestricted: boolean;
  seasons: Season[];
  antlerless: AntlerlessRule;
  reporting: 'none' | 'antlerless' | 'all';
  means?: { archeryOnlyOutsideArcherySeason?: boolean; crossbowInArcherySeason?: boolean };
  notes?: string[];
}

export interface CountyRules { name: string; slug: string; retrieved: string; units: RuleUnit[] }

export interface RulePack {
  packId: string;
  state: string;
  stateName: string;
  species: string;
  seasonYear: string;
  licenseYear: DateRange;
  builtAt: string;
  reviewStatus: 'draft' | 'reviewed';
  reviewNote: string;
  agency: string;
  officialHome: string;
  countyPageBase: string;
  statewide: {
    annualLimit: number;
    annualBuckLimit: number;
    youthMaxAge: number;
    seasons: Record<string, DateRange & { label: string }>;
    definitions: Record<string, string>;
    sources: { title: string; url: string; retrieved: string }[];
  };
  counties: Record<string, CountyRules>;
  /** Counties whose TPWD page lists no white-tailed deer season. */
  noWhitetailSeason?: string[];
  schema?: number;
  contentHash?: string;
  reviewedBy?: string;
  reviewedAt?: string;
}

/** What the hunter is looking at. */
export interface DeerSubject {
  kind: 'buck' | 'antlerless';
  /** At least one antler has no more than one point. */
  unbranched?: TriState;
  /** Inside spread is 13 inches or more. */
  spread13?: TriState;
}

/** The hunter's own context. */
export interface HunterContext {
  date: string; // ISO yyyy-mm-dd, local
  weapon: Weapon;
  isYouth: boolean;
  onMldpProperty: boolean;
  hasArcheryEndorsement: boolean;
}

/** Counts from the harvest log for the current license year. */
export interface BagStatus {
  totalStatewide: number;
  bucksStatewide: number;
  totalInUnit: number;
  bucksInUnit: number;
  antlerlessInUnit: number;
  /** Bucks in this unit that did NOT have an unbranched antler (the "13-inch class"). */
  branchedBucksInUnit: number;
}

export type Verdict = 'no_conflict' | 'conflict' | 'uncertain' | 'no_data';

export interface Finding {
  level: 'ok' | 'block' | 'warn' | 'info';
  text: string;
  cite?: string;
}

export interface Evaluation {
  verdict: Verdict;
  headline: string;
  activeSeasons: Season[];
  findings: Finding[];
  sourceUrl: string;
  packId: string;
}
