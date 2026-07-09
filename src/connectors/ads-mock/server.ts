/**
 * Mock Meta Ads + Google Ads connector — implements the `ads-platform`
 * capability (docs/06-integrations.md). Read-only in this phase.
 *
 * Fixture note: platform-claimed revenue is deliberately optimistic
 * (each platform claims attribution generously), so the Marketing agent's
 * sales-verified attribution against actual order data has something real
 * to find. Weekly spend roughly matches the ads lines in the expense ledger.
 */
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { TODAY, iso, daysAgo, source } from '../zoho-mock/data.js';
import { enabledAdPlatforms } from '../../registry.js';

const json = (data: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
});

interface Campaign {
  id: string;
  platform: 'meta' | 'google' | 'amazon';
  name: string;
  objective: string;
  target: string; // category or audience it pushes
  status: 'active' | 'paused';
  /** weekly multipliers over 12 weeks (oldest→newest) applied to baseSpend */
  spendCurve: number[];
  baseWeeklySpend: number; // INR
  claimedRoas: number; // platform-reported ROAS (deliberately generous)
  baseCtrPct: number;
  /** CTR trend per week (fatigue = negative) */
  ctrTrendPct: number;
}

const grow = (n: number, rate: number) => Array.from({ length: 12 }, (_, i) => +(n * (1 + rate * i)).toFixed(3));

const campaigns: Campaign[] = [
  { id: 'M-PROSP-HLM', platform: 'meta', name: 'Helmet Safety Prospecting', objective: 'conversions', target: 'Helmets', status: 'active', spendCurve: grow(1, 0.03), baseWeeklySpend: 9500, claimedRoas: 2.6, baseCtrPct: 1.9, ctrTrendPct: -0.09 },
  { id: 'M-RETAR-ALL', platform: 'meta', name: 'Sitewide Retargeting', objective: 'conversions', target: 'All products', status: 'active', spendCurve: grow(1, 0.02), baseWeeklySpend: 6800, claimedRoas: 6.8, baseCtrPct: 2.8, ctrTrendPct: -0.02 },
  { id: 'M-CATA-APP', platform: 'meta', name: 'Apparel Catalog Sales', objective: 'catalog_sales', target: 'Apparel', status: 'active', spendCurve: grow(1, 0.04), baseWeeklySpend: 7200, claimedRoas: 3.4, baseCtrPct: 1.5, ctrTrendPct: -0.01 },
  { id: 'G-BRAND', platform: 'google', name: 'Brand Search', objective: 'search', target: 'Brand terms', status: 'active', spendCurve: grow(1, 0.01), baseWeeklySpend: 3200, claimedRoas: 9.5, baseCtrPct: 8.2, ctrTrendPct: 0 },
  { id: 'G-SHOP', platform: 'google', name: 'Shopping — All Products', objective: 'shopping', target: 'All products', status: 'active', spendCurve: grow(1, 0.03), baseWeeklySpend: 6400, claimedRoas: 3.1, baseCtrPct: 1.1, ctrTrendPct: 0.01 },
  { id: 'G-PMAX-LGT', platform: 'google', name: 'PMax — Lights', objective: 'performance_max', target: 'Lights', status: 'active', spendCurve: grow(1, 0.05), baseWeeklySpend: 4100, claimedRoas: 4.0, baseCtrPct: 1.4, ctrTrendPct: 0.02 },
  { id: 'A-SP-ACC', platform: 'amazon', name: 'Sponsored Products — Accessories', objective: 'sponsored_products', target: 'Accessories', status: 'active', spendCurve: grow(1, 0.04), baseWeeklySpend: 3800, claimedRoas: 3.6, baseCtrPct: 0.9, ctrTrendPct: 0.01 },
  { id: 'A-SB-BRAND', platform: 'amazon', name: 'Sponsored Brands — Storefront', objective: 'sponsored_brands', target: 'Brand terms', status: 'active', spendCurve: grow(1, 0.02), baseWeeklySpend: 2100, claimedRoas: 5.1, baseCtrPct: 0.6, ctrTrendPct: 0 },
];

/**
 * Prepaid ad-account balances (Indian ad accounts commonly run prepaid).
 * days_of_spend_left = balance / trailing daily spend. Meta and Amazon are
 * deliberately low so balance alerts have something real to catch.
 */
function accountBalances() {
  const daily = (platform: Campaign['platform']) =>
    campaigns.filter((c) => c.platform === platform && c.status === 'active')
      .reduce((s, c) => s + (c.baseWeeklySpend * c.spendCurve[11]) / 7, 0);
  const rows = ([
    ['meta', 9800, false],
    ['google', 41500, false],
    ['amazon', 2600, false],
  ] as [Campaign['platform'], number, boolean][]).map(([platform, balance, autoRecharge]) => {
    const d = daily(platform);
    const daysLeft = +(balance / d).toFixed(1);
    return {
      platform,
      currency: 'INR',
      balance,
      avg_daily_spend: Math.round(d),
      days_of_spend_left: daysLeft,
      auto_recharge: autoRecharge,
      status: daysLeft < 2 ? 'CRITICAL — campaigns pause when balance hits zero' : daysLeft < 5 ? 'LOW' : 'OK',
    };
  });
  return rows;
}

interface WeeklyStat {
  week_start: string;
  spend: number;
  impressions: number;
  clicks: number;
  ctr_pct: number;
  conversions: number;
  platform_claimed_revenue: number;
}

function weeklyStats(c: Campaign): WeeklyStat[] {
  const stats: WeeklyStat[] = [];
  for (let w = 0; w < 12; w++) {
    const weeksAgoNum = 11 - w;
    const spend = Math.round(c.baseWeeklySpend * c.spendCurve[w]);
    const ctr = Math.max(0.3, c.baseCtrPct + c.ctrTrendPct * w);
    const cpm = c.platform === 'meta' ? 210 : 160; // INR per 1000 impressions
    const impressions = Math.round((spend / cpm) * 1000);
    const clicks = Math.round((impressions * ctr) / 100);
    const claimedRevenue = Math.round(spend * c.claimedRoas * (0.9 + 0.2 * ((w * 7 + c.id.length) % 10) / 10));
    const conversions = Math.max(1, Math.round(claimedRevenue / 1900));
    stats.push({
      week_start: iso(daysAgo(weeksAgoNum * 7 + 6)),
      spend,
      impressions,
      clicks,
      ctr_pct: +ctr.toFixed(2),
      conversions,
      platform_claimed_revenue: claimedRevenue,
    });
  }
  return stats;
}

/** Platforms whose connector is enabled in Settings. */
const activePlatforms = () => new Set(enabledAdPlatforms());

const getAccountBalances = tool(
  'account_balances',
  'Prepaid ad-account balances per connected platform (Meta, Google, Amazon): current balance, trailing daily spend, days of spend left, and auto-recharge flag. When balance hits zero the platform pauses all campaigns — treat low balances as urgent.',
  {},
  async () => {
    const on = activePlatforms();
    return json({
      connected_platforms: [...on],
      accounts: accountBalances().filter((a) => on.has(a.platform)),
      source: source('ads-platform-mock'),
    });
  },
  { annotations: { readOnlyHint: true } },
);

const listCampaigns = tool(
  'list_campaigns',
  'List all ad campaigns across Meta, Google, and Amazon Ads with platform, objective, target product category, status, and current weekly spend level. Amounts in INR.',
  { platform: z.enum(['meta', 'google', 'amazon']).optional() },
  async (args) => {
    let rows = campaigns.filter((c) => activePlatforms().has(c.platform));
    if (args.platform) rows = rows.filter((c) => c.platform === args.platform);
    return json({
      connected_platforms: [...activePlatforms()],
      campaigns: rows.map((c) => ({
        id: c.id, platform: c.platform, name: c.name, objective: c.objective,
        target: c.target, status: c.status,
        current_weekly_spend: Math.round(c.baseWeeklySpend * c.spendCurve[11]),
      })),
      source: source('ads-platform-mock (Meta + Google)'),
    });
  },
  { annotations: { readOnlyHint: true } },
);

const campaignPerformance = tool(
  'campaign_performance',
  'Weekly performance per campaign over the last 12 weeks: spend, impressions, clicks, CTR, conversions, and PLATFORM-CLAIMED revenue/ROAS. IMPORTANT: claimed revenue is platform-attributed and typically overstates true impact — verify against actual sales data before trusting it.',
  {
    campaign_id: z.string().describe('One campaign id, e.g. M-RETAR-ALL. Omit for all.').optional(),
    platform: z.enum(['meta', 'google', 'amazon']).optional(),
    weeks: z.number().describe('How many recent weeks (default 4, max 12)').optional(),
  },
  async (args) => {
    let rows = campaigns.filter((c) => activePlatforms().has(c.platform));
    if (args.campaign_id) rows = rows.filter((c) => c.id === args.campaign_id);
    if (args.platform) rows = rows.filter((c) => c.platform === args.platform);
    const weeks = Math.min(args.weeks ?? 4, 12);
    const result = rows.map((c) => {
      const stats = weeklyStats(c).slice(-weeks);
      const spend = stats.reduce((s, w) => s + w.spend, 0);
      const claimed = stats.reduce((s, w) => s + w.platform_claimed_revenue, 0);
      return {
        id: c.id, platform: c.platform, name: c.name, target: c.target,
        totals: {
          spend,
          platform_claimed_revenue: claimed,
          platform_claimed_roas: +(claimed / spend).toFixed(2),
          clicks: stats.reduce((s, w) => s + w.clicks, 0),
          avg_ctr_pct: +(stats.reduce((s, w) => s + w.ctr_pct, 0) / stats.length).toFixed(2),
        },
        weekly: stats,
      };
    });
    return json({
      weeks_covered: weeks,
      currency: 'INR',
      total_spend: result.reduce((s, r) => s + r.totals.spend, 0),
      total_platform_claimed_revenue: result.reduce((s, r) => s + r.totals.platform_claimed_revenue, 0),
      attribution_warning: 'Platform-claimed revenue double-counts across platforms and includes organic sales. Cross-check against actual channel revenue (Sales data) for true ROAS.',
      campaigns: result,
      source: source('ads-platform-mock (Meta + Google)'),
    });
  },
  { annotations: { readOnlyHint: true } },
);

export const adsPlatformServer = createSdkMcpServer({
  name: 'ads-platform',
  version: '0.1.0',
  tools: [listCampaigns, campaignPerformance, getAccountBalances],
});

export const adsPlatformToolNames = [
  'mcp__ads-platform__list_campaigns',
  'mcp__ads-platform__campaign_performance',
  'mcp__ads-platform__account_balances',
];
