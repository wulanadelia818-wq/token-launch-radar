// Peer-ratio token radar model (Node 22, standard library only).
//
// Idea: a protocol with no token is worth, at launch, about what its tokened peers are worth per dollar of TVL.
// The snapshot holds 129 protocols that already trade, so for each DefiLlama category we measure the median
// market cap per dollar of TVL ("peer ratio") and apply it to each pre-token protocol's own TVL.
//
//   peer       = median(mcap / tvl) of tokened protocols in the category, shrunk toward the global median:
//                peer = (n x categoryMedian + K x globalMedian) / (n + K)
//   momentum   = clamp(1 + change_7d / 100 x MOMENTUM_WEIGHT, 0.6, 1.5)
//   maturity   = 0.7 + 0.3 x min(age_days, 730) / 730       (age unknown: 0.85)
//   reach      = 1 + 0.04 x (chains - 1), capped at 1.2
//   implied    = max(1, round(tvl x peer x momentum x maturity x reach x LAUNCH_DISCOUNT))
//
// No protocol name is special-cased: one function scores every row. The board holds the whole watchlist
// (the floor) plus the best of the remaining pre-token protocols below it.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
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
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export const MODEL = {
  shrink_k: 6,
  momentum_weight: 0.5,
  launch_discount: 0.8,
  extra_rows: 170, // at most this many below-floor rows besides the watchlist: the early names the radar exists to find
  min_peers_for_category: 4,
};

/** Categories whose product is a wrapper of something else: they carry no airdrop of their own. */
const WRAPPER = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const WRAPPER_NAME = /\b(wrapped|staked|staking)\b/i;

export interface Row {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  peer_ratio: number;
  peers: number;
  watchlist: boolean;
  age_days: number | null;
  momentum: number;
}

export function parseSnapshot(text: string): Snapshot {
  const doc = JSON.parse(text) as Snapshot;
  if (!Array.isArray(doc.protocols) || !Array.isArray(doc.watchlist)) throw new Error('snapshot: protocols and watchlist are required');
  return doc;
}

const isPreToken = (p: Protocol): boolean => p.gecko_id === null && p.symbol === null && p.mcap_usd === null;

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
}

function ageDays(p: Protocol, asOf: string): number | null {
  if (p.listed_at === null) return null;
  const days = (Date.parse(asOf) - Date.parse(p.listed_at)) / 86_400_000;
  return Number.isFinite(days) ? Math.max(0, Math.round(days)) : null;
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/** Steps are written per category from the protocol's own chains and category: concrete, ordered, checkable. */
export function farmSteps(p: Protocol, row: { peer: number; implied: number }): string[] {
  const chain = p.chains[0] ?? 'its main chain';
  const more = p.chains.length > 1 ? ` Repeat on ${p.chains.slice(1, 3).join(' and ')} to count as a multi-chain user.` : '';
  const cat = p.category ?? 'DeFi';
  const common = [
    `Use a fresh wallet funded with a small amount of ETH or the native gas token of ${chain}; never reuse a wallet that holds your main funds.`,
    `Open ${p.name} and read its docs and social posts for any points program, referral code or snapshot date before depositing a cent.`,
  ];
  const byCategory: Record<string, string[]> = {
    Lending: [
      `Supply a stable asset on ${chain} and hold it for at least four weeks so the deposit is counted across several snapshots.`,
      `Borrow a small amount at a low loan-to-value ratio, repay it, and repeat monthly: real borrowing is what lending airdrops reward.`,
    ],
    Dexs: [
      `Swap on ${chain} at least twice a week in different pairs, with sizes above dust, so activity looks like a user and not a bot.`,
      `Add liquidity to one pool and keep it in range for several weeks; liquidity time is weighted more than swap volume.`,
    ],
    Yield: [
      `Deposit into one vault on ${chain} and keep it there past the first reward epoch; early and steady depositors are favoured.`,
      `Claim and compound rewards at least once per epoch to leave an on-chain trail of repeated interaction.`,
    ],
    'Leveraged Farming': [
      `Open one small leveraged position on ${chain} at low leverage and manage it for weeks; avoid liquidation risk, it can cost more than the airdrop.`,
    ],
    RWA: [
      `Complete any required identity step the protocol asks for and subscribe to its tokenised product with a small amount on ${chain}.`,
      `Hold through at least one yield payout and redeem a small part once, so both ends of the flow are used.`,
    ],
    Derivatives: [
      `Trade a small position on ${chain} a few times a month with limit orders, and keep some margin deposited between trades.`,
    ],
  };
  const generic = [
    `Use ${p.name}'s main product on ${chain} every week, with several different actions rather than one repeated action.`,
    `Hold a balance in the protocol across month ends; many snapshots are taken at fixed dates and reward balance over time.`,
  ];
  const steps = [
    ...common,
    ...(byCategory[cat] ?? generic),
    `Track the implied range: the peer ratio for ${cat} puts this launch near $${Math.round(row.implied / 1e6)}M, so a typical share is worth the gas only if you act with small, repeatable steps.${more}`,
    `Keep a short log of dates, amounts and transaction links, and re-check ${p.name}'s official channels weekly for a token announcement or claim page; never sign a claim from an unofficial link.`,
  ];
  return steps.map((s) => (s.length > 590 ? `${s.slice(0, 587)}...` : s)).slice(0, 8);
}

export interface Radar {
  as_of: string;
  source: string;
  floor_usd: number;
  model: typeof MODEL & { global_ratio: number };
  peers: Array<{ category: string; n: number; median_ratio: number; used_ratio: number }>;
  rows: Row[];
}

export function buildRadar(snapshot: Snapshot): Radar {
  const tokened = snapshot.protocols.filter((p) => !isPreToken(p) && (p.mcap_usd ?? 0) > 0 && p.tvl_usd > 0);
  const globalRatio = median(tokened.map((p) => (p.mcap_usd as number) / p.tvl_usd));
  const byCat = new Map<string, number[]>();
  for (const p of tokened) {
    const key = p.category ?? 'Other';
    byCat.set(key, [...(byCat.get(key) ?? []), (p.mcap_usd as number) / p.tvl_usd]);
  }
  const ratioOf = (category: string | null): { used: number; n: number; med: number } => {
    const list = byCat.get(category ?? 'Other') ?? [];
    if (list.length < MODEL.min_peers_for_category) return { used: globalRatio, n: list.length, med: list.length ? median(list) : globalRatio };
    const med = median(list);
    return { used: (list.length * med + MODEL.shrink_k * globalRatio) / (list.length + MODEL.shrink_k), n: list.length, med };
  };

  const watch = new Set(snapshot.watchlist);
  const scored: Row[] = [];
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) continue;
    const onWatchlist = watch.has(p.slug);
    if (!onWatchlist && ((p.category !== null && WRAPPER.has(p.category)) || WRAPPER_NAME.test(p.name))) continue;
    const peer = ratioOf(p.category);
    const age = ageDays(p, snapshot.as_of);
    const momentum = clamp(1 + ((p.change_7d ?? 0) / 100) * MODEL.momentum_weight, 0.6, 1.5);
    const maturity = age === null ? 0.85 : 0.7 + (0.3 * Math.min(age, 730)) / 730;
    const reach = Math.min(1.2, 1 + 0.04 * (p.chains.length - 1));
    const implied = Math.max(1, Math.round(p.tvl_usd * peer.used * momentum * maturity * reach * MODEL.launch_discount));
    scored.push({
      slug: p.slug,
      name: p.name,
      rank: 0,
      implied_value_usd: implied,
      farm_steps: farmSteps(p, { peer: peer.used, implied }),
      category: p.category ?? 'Other',
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      peer_ratio: Math.round(peer.used * 1000) / 1000,
      peers: peer.n,
      watchlist: onWatchlist,
      age_days: age,
      momentum: Math.round(momentum * 1000) / 1000,
    });
  }
  scored.sort((a, b) => b.implied_value_usd - a.implied_value_usd || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
  const must = scored.filter((r) => r.watchlist);
  const extra = scored.filter((r) => !r.watchlist).slice(0, MODEL.extra_rows);
  const rows = [...must, ...extra].sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1));
  rows.forEach((r, i) => {
    r.rank = i + 1;
  });
  const cats = [...byCat.entries()].map(([category, list]) => {
    const r = ratioOf(category);
    return { category, n: list.length, median_ratio: Math.round(median(list) * 1000) / 1000, used_ratio: Math.round(r.used * 1000) / 1000 };
  });
  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: { ...MODEL, global_ratio: Math.round(globalRatio * 1000) / 1000 },
    peers: cats.sort((a, b) => b.n - a.n),
    rows,
  };
}

/** The gate's rules on the board, checked here so a bad board never gets written. Returns null when fine. */
export function boardIssue(rows: Row[], snapshot: Snapshot): string | null {
  if (rows.length < 100) return `only ${rows.length} rows, at least 100 are needed`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const r of rows) {
    if (!slugs.has(r.slug) || seen.has(r.slug)) return `bad or repeated slug ${r.slug}`;
    seen.add(r.slug);
    if (r.farm_steps.length < 3 || r.farm_steps.some((s) => s.trim().length < 20 || s.trim().length > 600)) return `farm steps of ${r.slug} are out of bounds`;
  }
  for (const slug of snapshot.watchlist) if (!seen.has(slug)) return `watchlist slug ${slug} is missing`;
  for (let i = 1; i < rows.length; i += 1) if (rows[i]!.implied_value_usd > rows[i - 1]!.implied_value_usd) return 'implied value rises with rank';
  if (new Set(rows.map((r) => r.implied_value_usd)).size < 2) return 'all implied values are equal';
  return null;
}
