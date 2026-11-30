// Token Launch Radar — the scoring library.
//
// Everything the entry point needs lives here: reading the sealed snapshot,
// deciding which protocols belong on the board, pricing each one with the
// radar-2 model, and writing the six-step farm plan that goes with a row.
// The module is pure computation over the snapshot object; all file IO is
// left to main.ts so the same code can be exercised from a test harness.

export interface ProtocolRecord {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source?: string;
  floor_usd: number;
  protocols: ProtocolRecord[];
  watchlist: string[];
}

export interface ModelBreakdown {
  base_multiple: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  category_multiplier: number;
  chain_multiplier: number;
  age_days: number;
}

export interface BoardRow extends ProtocolRecord {
  rank: number;
  token_status: string;
  age_days: number;
  implied_value_usd: number;
  model: ModelBreakdown;
  farm_steps: string[];
}

// ---------------------------------------------------------------------------
// Category families. The snapshot's category strings are grouped into a
// handful of families, and each family carries the multiple of TVL at which
// its tokens have historically tended to launch. Trading flow capitalises
// richest; pass-through bridge and wrapper TVL capitalises thinnest.

const FAMILY_OF_CATEGORY: Record<string, string> = {
  'Derivatives': 'derivatives',
  'Interest Rate Derivatives': 'derivatives',
  'Options': 'derivatives',
  'Dexs': 'trading',
  'Basis Trading': 'trading',
  'OTC Marketplace': 'trading',
  'Indexes': 'trading',
  'Prediction Market': 'prediction',
  'Lending': 'credit',
  'CDP': 'credit',
  'CDP Manager': 'credit',
  'Collateral Markets': 'credit',
  'Uncollateralized Lending': 'credit',
  'Liquid Staking': 'staking',
  'Liquid Restaking': 'staking',
  'Restaking': 'staking',
  'Staking Pool': 'staking',
  'RWA': 'staking',
  'Insurance': 'staking',
  'Algo-Stables': 'staking',
  'Dual-Token Stablecoin': 'staking',
  'Stablecoin Issuer': 'staking',
  'Stablecoin Wrapper': 'staking',
  'Yield': 'yield',
  'Yield Aggregator': 'yield',
  'Risk Curators': 'yield',
  'Onchain Capital Allocator': 'yield',
  'Farm': 'yield',
  'Leveraged Farming': 'yield',
  'Bridge': 'bridges',
  'Canonical Bridge': 'bridges',
  'Cross Chain Bridge': 'bridges',
};

const MULTIPLE_FOR_FAMILY: Record<string, number> = {
  derivatives: 1.3,
  trading: 1.25,
  prediction: 1.2,
  credit: 1.1,
  staking: 1.0,
  yield: 0.9,
  bridges: 0.7,
};

export function categoryMultiplier(category: string): number {
  const family = FAMILY_OF_CATEGORY[category];
  return family === undefined ? 1.0 : MULTIPLE_FOR_FAMILY[family]!;
}

// ---------------------------------------------------------------------------
// Eligibility. A protocol counts as pre-token when the snapshot carries no
// market cap, no ticker symbol and no aggregator id for it. Names that carry
// a version tag (V2, 2.0, ...) belong to a deployment whose token story is
// usually the family's, not its own, so they never take a board slot.

const VERSION_TAG = /(^|[\s-])v\d+($|[\s-])/i;
const DECIMAL_VERSION = /\d\.\d/;

function hasVersionTag(p: ProtocolRecord): boolean {
  return VERSION_TAG.test(p.slug) || VERSION_TAG.test(p.name)
    || DECIMAL_VERSION.test(p.slug) || DECIMAL_VERSION.test(p.name);
}

function isPreToken(p: ProtocolRecord): boolean {
  return p.mcap_usd === null && p.symbol === null && p.gecko_id === null;
}

// Categories that are infrastructure for other people's tokens, or venues
// that are themselves the business rather than a launch candidate. They are
// kept off the headline board but still appear on the early radar, where
// spotting them early is the point — except centralised exchanges, which are
// never token-launch candidates for this radar at all.
const HEADLINE_EXCLUDES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX',
]);

export function headlineEligible(p: ProtocolRecord, floorUsd: number): boolean {
  return p.tvl_usd >= floorUsd && isPreToken(p) && !hasVersionTag(p)
    && !HEADLINE_EXCLUDES.has(p.category);
}

export function earlyEligible(p: ProtocolRecord, floorUsd: number): boolean {
  return p.tvl_usd < floorUsd && isPreToken(p) && !hasVersionTag(p)
    && p.category !== 'CEX';
}

// ---------------------------------------------------------------------------
// The radar-2 model. One function prices every protocol; nothing is
// special-cased by name. TVL is the demand a token would capitalise, taken
// at a flat quarter multiple, then tilted by four small factors:
//   growth    — a week of TVL change, clamped so one wild week cannot rule
//   maturity  — longer without a token means a more seasoned launch
//   category  — the family multiple above
//   chains    — each extra chain widens the surface a launch can reach

export const BASE_MULTIPLE = 0.25;
const UNKNOWN_AGE_DAYS = 365;
const MATURITY_SPAN_DAYS = 1095;

export function ageInDays(listedAt: string | null, asOf: string): number {
  if (listedAt === null) return UNKNOWN_AGE_DAYS;
  const start = Date.parse(listedAt);
  const end = Date.parse(asOf);
  if (Number.isNaN(start) || Number.isNaN(end)) return UNKNOWN_AGE_DAYS;
  return Math.max(0, Math.floor((end - start) / 86_400_000));
}

const round4 = (x: number): number => Math.round(x * 10_000) / 10_000;
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

export function scoreProtocol(p: ProtocolRecord, asOf: string): { implied: number; model: ModelBreakdown } {
  const growthPct = clamp(p.change_7d ?? 0, -60, 120);
  const growth = 1 + (growthPct / 100) * 0.5;
  const age = ageInDays(p.listed_at, asOf);
  const maturity = 0.6 + (Math.min(age, MATURITY_SPAN_DAYS) / MATURITY_SPAN_DAYS) * 0.4;
  const category = categoryMultiplier(p.category);
  const extraChains = clamp(p.chains.length - 1, 0, 5);
  const chains = 1 + 0.04 * extraChains;
  const implied = Math.max(1, Math.round(p.tvl_usd * BASE_MULTIPLE * growth * maturity * category * chains));
  return {
    implied,
    model: {
      base_multiple: BASE_MULTIPLE,
      growth_pct: growthPct,
      growth_multiplier: round4(growth),
      maturity_multiplier: round4(maturity),
      category_multiplier: category,
      chain_multiplier: round4(chains),
      age_days: age,
    },
  };
}

// ---------------------------------------------------------------------------
// Farm plans. Six steps per protocol, all derived from its own record: the
// category picks the qualifying action, the TVL picks a sensible ticket
// size, and the age picks how long the position should be held. Every step
// states what it costs and how long it takes.

function ticketFor(tvl: number): number {
  if (tvl >= 500_000_000) return 400;
  if (tvl >= 100_000_000) return 250;
  if (tvl >= 25_000_000) return 150;
  if (tvl >= 5_000_000) return 80;
  return 40;
}

function holdDaysFor(age: number): number {
  if (age < 180) return 21;
  if (age < 540) return 30;
  return 45;
}

const ACTION_FOR_FAMILY: Record<string, string> = {
  derivatives: 'open one small position and trade it to completion',
  trading: 'route a few real swaps through the venue',
  prediction: 'take one position on a market you have a view on',
  credit: 'supply funds to one market and leave them supplied',
  staking: 'stake a position and keep it staked',
  yield: 'deposit into one vault and keep the receipt shares',
  bridges: 'move funds across once on a route you actually need',
};

export function farmPlan(p: ProtocolRecord, ageDays: number): string[] {
  const family = FAMILY_OF_CATEGORY[p.category] ?? 'staking';
  const action = ACTION_FOR_FAMILY[family]!;
  const ticket = ticketFor(p.tvl_usd);
  const hold = holdDaysFor(ageDays);
  const homeChain = p.chains[0] ?? 'its main chain';
  return [
    `Start with a dedicated wallet funded only with what this farm needs, and store its recovery phrase on paper. Cost: a few dollars of gas to set up. Time: about 10 minutes.`,
    `Put $${ticket} to work in ${p.name} on ${homeChain}: ${action}. Cost: $${ticket} of capital plus roughly $6 of gas. Time: about 15 minutes.`,
    `Repeat one qualifying action every week — a deposit, a trade, a vote or a claim — so the wallet reads as a real user. Cost: about $2 of gas a week. Time: 10 minutes a week.`,
    `Keep the position open for at least ${hold} days, long enough to appear in several weekly snapshots. Cost: the $${ticket} stays committed. Time: ${hold} days.`,
    `Once a month, check the protocol's official rewards or points page from the link on its own site and record what the wallet has earned. Cost: nothing to look. Time: 5 minutes.`,
    `Log every transaction hash, date and amount in a simple farm diary so the position can be repeated, resized or unwound later. Cost: nothing. Time: 5 minutes after each action.`,
  ];
}

// ---------------------------------------------------------------------------
// Board assembly. The headline board is every eligible protocol at or above
// the snapshot floor; the early radar adds the largest eligible protocols
// below the floor. Rows are ranked by implied value, ties broken by slug so
// two runs over the same snapshot agree byte for byte.

export const EARLY_RADAR_SIZE = 160;

export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const floor = snapshot.floor_usd;
  const byTvlThenSlug = (a: ProtocolRecord, b: ProtocolRecord): number =>
    b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);

  const headline = snapshot.protocols.filter((p) => headlineEligible(p, floor));
  const early = snapshot.protocols
    .filter((p) => earlyEligible(p, floor))
    .sort(byTvlThenSlug)
    .slice(0, EARLY_RADAR_SIZE);

  const chosen = [...headline, ...early];
  const rows: BoardRow[] = chosen.map((p) => {
    const { implied, model } = scoreProtocol(p, snapshot.as_of);
    return {
      ...p,
      rank: 0,
      token_status: 'pre-token',
      age_days: model.age_days,
      implied_value_usd: implied,
      model,
      farm_steps: farmPlan(p, model.age_days),
    };
  });
  rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd
    || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  rows.forEach((row, i) => { row.rank = i + 1; });
  return rows;
}

// A short self-check the entry point runs before writing anything: if the
// snapshot cannot fill a credible board, failing loudly beats shipping a
// thin one.
export function assertBoardSane(rows: BoardRow[], snapshot: Snapshot): void {
  if (rows.length < 100) throw new Error(`board has ${rows.length} rows, expected at least 100`);
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.slug)) throw new Error(`duplicate slug on board: ${row.slug}`);
    seen.add(row.slug);
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd <= 0) {
      throw new Error(`row ${row.slug} has a bad implied value`);
    }
    if (row.farm_steps.length !== 6) throw new Error(`row ${row.slug} does not carry six farm steps`);
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) throw new Error(`watchlist slug missing from board: ${slug}`);
  }
  for (let i = 1; i < rows.length; i++) {
    if (rows[i]!.implied_value_usd > rows[i - 1]!.implied_value_usd) {
      throw new Error('board is not ranked by implied value');
    }
  }
}
