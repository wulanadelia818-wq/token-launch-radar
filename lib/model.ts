// Power-law token radar model (Node 22, standard library only).
//
// A protocol with no token will be priced, at launch, like the protocols that already trade. The snapshot holds
// every tokened protocol's market cap and TVL, so the model learns that relation from them and applies it to the
// pre-token ones. It was checked against the tokened protocols themselves, one at a time left out (leave-one-out),
// and what that check found shapes the model:
//
//   - Market cap grows slower than TVL: the fitted elasticity is about 0.5, so doubling TVL adds about 40% of value,
//     not 100%. A flat "market cap per dollar of TVL" ratio overprices the biggest protocols by a wide margin.
//   - Age, chain count and 7-day change did not lower the leave-one-out error, so they are not in the value.
//   - A category premium (shrunk toward zero) is kept only if it lowers the leave-one-out error; the dashboard shows
//     which variant won and by how much.
//
//   ln(implied) = a + b x ln(tvl / 1e8) + premium(category)
//   premium     = sum(residuals of the category's tokened peers) / (n + SHRINK_K)
//
// Each row carries an 80% range taken from the leave-one-out errors (their 10th and 90th percentiles), so the
// dashboard says how sure the number is. No protocol name is special-cased: one function scores every row.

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
  shrink_k: 8,
  extra_rows: 170, // at most this many below-floor rows besides the watchlist: the early names the radar exists to find
  tvl_scale: 1e8,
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
  low_usd: number;
  high_usd: number;
  premium: number;
  peers: number;
  watchlist: boolean;
  age_days: number | null;
}

export function parseSnapshot(text: string): Snapshot {
  const doc = JSON.parse(text) as Snapshot;
  if (!Array.isArray(doc.protocols) || !Array.isArray(doc.watchlist)) throw new Error('snapshot: protocols and watchlist are required');
  return doc;
}

const isPreToken = (p: Protocol): boolean => p.gecko_id === null && p.symbol === null && p.mcap_usd === null;
const isTokened = (p: Protocol): boolean => (p.mcap_usd ?? 0) > 0 && p.tvl_usd > 0;
const xOf = (p: Protocol): number => Math.log(p.tvl_usd / MODEL.tvl_scale);
const yOf = (p: Protocol): number => Math.log(p.mcap_usd as number);

function ageDays(p: Protocol, asOf: string): number | null {
  if (p.listed_at === null) return null;
  const days = (Date.parse(asOf) - Date.parse(p.listed_at)) / 86_400_000;
  return Number.isFinite(days) ? Math.max(0, Math.round(days)) : null;
}

/** Least squares line y = a + b x. */
function fitLine(points: Protocol[]): { a: number; b: number } {
  const n = points.length;
  const mx = points.reduce((s, p) => s + xOf(p), 0) / n;
  const my = points.reduce((s, p) => s + yOf(p), 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (const p of points) {
    sxx += (xOf(p) - mx) ** 2;
    sxy += (xOf(p) - mx) * (yOf(p) - my);
  }
  const b = sxx > 0 ? sxy / sxx : 0;
  return { a: my - b * mx, b };
}

interface Fit {
  a: number;
  b: number;
  premium: Map<string, { value: number; n: number }>;
}

function fit(points: Protocol[], withCategory: boolean): Fit {
  const { a, b } = fitLine(points);
  const sums = new Map<string, { sum: number; n: number }>();
  if (withCategory) {
    for (const p of points) {
      const key = p.category ?? 'Other';
      const cur = sums.get(key) ?? { sum: 0, n: 0 };
      cur.sum += yOf(p) - (a + b * xOf(p));
      cur.n += 1;
      sums.set(key, cur);
    }
  }
  const premium = new Map<string, { value: number; n: number }>();
  for (const [key, s] of sums) premium.set(key, { value: s.sum / (s.n + MODEL.shrink_k), n: s.n });
  return { a, b, premium };
}

function predictLog(f: Fit, p: Protocol): number {
  return f.a + f.b * xOf(p) + (f.premium.get(p.category ?? 'Other')?.value ?? 0);
}

const quantile = (sorted: number[], q: number): number => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1) + 0.5)))]!;

function ranks(values: number[]): number[] {
  const order = values.map((v, i) => [v, i] as const).sort((x, y) => x[0] - y[0]);
  const r = new Array<number>(values.length).fill(0);
  order.forEach(([, i], k) => {
    r[i] = k;
  });
  return r;
}

function spearman(a: number[], b: number[]): number {
  const ra = ranks(a);
  const rb = ranks(b);
  const n = a.length;
  const mean = (n - 1) / 2;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i += 1) {
    num += (ra[i]! - mean) * (rb[i]! - mean);
    den += (ra[i]! - mean) ** 2;
  }
  return den > 0 ? num / den : 0;
}

export interface Backtest {
  variant: 'tvl-only' | 'tvl+category';
  n: number;
  median_abs_log_error: number;
  median_factor: number;
  within_3x: number;
  spearman: number;
  q10: number;
  q90: number;
  tvl_only_median_abs_log_error: number;
  category_median_abs_log_error: number;
  elasticity: number;
  points: Array<{ name: string; category: string; predicted: number; actual: number }>;
}

function leaveOneOut(tokened: Protocol[], withCategory: boolean): { errs: number[]; preds: number[] } {
  const errs: number[] = [];
  const preds: number[] = [];
  tokened.forEach((p, i) => {
    const rest = tokened.filter((_, j) => j !== i);
    const lp = predictLog(fit(rest, withCategory), p);
    preds.push(Math.exp(lp));
    errs.push(yOf(p) - lp); // positive: the model undershot
  });
  return { errs, preds };
}

const medianAbs = (errs: number[]): number => quantile(errs.map(Math.abs).sort((x, y) => x - y), 0.5);

export function backtest(tokened: Protocol[]): { bt: Backtest; useCategory: boolean } {
  const plain = leaveOneOut(tokened, false);
  const cat = leaveOneOut(tokened, true);
  const plainErr = medianAbs(plain.errs);
  const catErr = medianAbs(cat.errs);
  const useCategory = catErr < plainErr;
  const chosen = useCategory ? cat : plain;
  const sorted = [...chosen.errs].sort((x, y) => x - y);
  const actual = tokened.map((p) => p.mcap_usd as number);
  const bt: Backtest = {
    variant: useCategory ? 'tvl+category' : 'tvl-only',
    n: tokened.length,
    median_abs_log_error: round3(medianAbs(chosen.errs)),
    median_factor: round3(Math.exp(medianAbs(chosen.errs))),
    within_3x: round3(chosen.errs.filter((e) => Math.abs(e) <= Math.log(3)).length / chosen.errs.length),
    spearman: round3(spearman(chosen.preds, actual)),
    q10: quantile(sorted, 0.1),
    q90: quantile(sorted, 0.9),
    tvl_only_median_abs_log_error: round3(plainErr),
    category_median_abs_log_error: round3(catErr),
    elasticity: round3(fitLine(tokened).b),
    points: tokened.map((p, i) => ({ name: p.name, category: p.category ?? 'Other', predicted: Math.round(chosen.preds[i]!), actual: p.mcap_usd as number })),
  };
  return { bt, useCategory };
}

const round3 = (x: number): number => Math.round(x * 1000) / 1000;

/** Steps are written from the protocol's own chains and category: concrete, ordered, checkable. */
export function farmSteps(p: Protocol, row: { implied: number; low: number; high: number }): string[] {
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
    Derivatives: [`Trade a small position on ${chain} a few times a month with limit orders, and keep some margin deposited between trades.`],
  };
  const generic = [
    `Use ${p.name}'s main product on ${chain} every week, with several different actions rather than one repeated action.`,
    `Hold a balance in the protocol across month ends; many snapshots are taken at fixed dates and reward balance over time.`,
  ];
  const m = (x: number): string => (x >= 1e9 ? `$${(x / 1e9).toFixed(1)}B` : `$${Math.max(1, Math.round(x / 1e6))}M`);
  const steps = [
    ...common,
    ...(byCategory[cat] ?? generic),
    `Size it honestly: the model puts this launch near ${m(row.implied)}, with an 80% range of ${m(row.low)} to ${m(row.high)}. Spend only as much gas and time as a small share of that could repay.${more}`,
    `Keep a short log of dates, amounts and transaction links, and re-check ${p.name}'s official channels weekly for a token announcement or claim page; never sign a claim from an unofficial link.`,
  ];
  return steps.map((s) => (s.length > 590 ? `${s.slice(0, 587)}...` : s)).slice(0, 8);
}

export interface Radar {
  as_of: string;
  source: string;
  floor_usd: number;
  model: typeof MODEL & { a: number; b: number };
  backtest: Backtest;
  rows: Row[];
}

export function buildRadar(snapshot: Snapshot): Radar {
  const tokened = snapshot.protocols.filter(isTokened);
  const { bt, useCategory } = backtest(tokened);
  const f = fit(tokened, useCategory);
  const lo = Math.exp(bt.q10);
  const hi = Math.exp(bt.q90);
  const watch = new Set(snapshot.watchlist);
  const scored: Row[] = [];
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) continue;
    const onWatchlist = watch.has(p.slug);
    if (!onWatchlist && ((p.category !== null && WRAPPER.has(p.category)) || WRAPPER_NAME.test(p.name))) continue;
    const implied = Math.max(1, Math.round(Math.exp(predictLog(f, p))));
    const low = Math.max(1, Math.round(implied * lo));
    const high = Math.max(implied, Math.round(implied * hi));
    const prem = f.premium.get(p.category ?? 'Other');
    scored.push({
      slug: p.slug,
      name: p.name,
      rank: 0,
      implied_value_usd: implied,
      farm_steps: farmSteps(p, { implied, low, high }),
      category: p.category ?? 'Other',
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      low_usd: low,
      high_usd: high,
      premium: round3(Math.exp(prem?.value ?? 0)),
      peers: prem?.n ?? 0,
      watchlist: onWatchlist,
      age_days: ageDays(p, snapshot.as_of),
    });
  }
  scored.sort((a, b) => b.implied_value_usd - a.implied_value_usd || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
  const must = scored.filter((r) => r.watchlist);
  const extra = scored.filter((r) => !r.watchlist).slice(0, MODEL.extra_rows);
  const rows = [...must, ...extra].sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1));
  rows.forEach((r, i) => {
    r.rank = i + 1;
  });
  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: { ...MODEL, a: round3(f.a), b: round3(f.b) },
    backtest: bt,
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
