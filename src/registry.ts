/**
 * Connector registry + runtime settings (docs/04-architecture.md: the
 * "deployment manifest" made editable).
 *
 * data/settings.json holds per-connector state (enabled, mode, credentials)
 * and scheduler job toggles. The orchestrator assembles the swarm from this
 * on every query, so settings changes apply without a server restart.
 *
 * Pilot-phase note: credentials live in a local gitignored JSON file. The
 * production design (docs/07) is a vault; this file is the seam where it
 * plugs in.
 */
import fs from 'node:fs';
import path from 'node:path';
import { auditWrite } from './audit.js';

export interface CredentialField {
  key: string;
  label: string;
  secret?: boolean; // masked in the UI and in GET responses
  placeholder?: string;
}

export interface ConnectorDef {
  id: string;
  label: string;
  capabilities: string[];
  /** which agents go offline if this connector is disabled */
  requiredBy: string[];
  credentialFields: CredentialField[];
  docsUrl?: string;
}

/** Static catalog: what CAN be connected (mirrors docs/06-integrations.md). */
export const CONNECTOR_DEFS: ConnectorDef[] = [
  {
    id: 'zoho-books',
    label: 'Zoho Books',
    capabilities: ['accounting-ledger'],
    requiredBy: ['accounting'],
    credentialFields: [
      { key: 'client_id', label: 'OAuth Client ID' },
      { key: 'client_secret', label: 'OAuth Client Secret', secret: true },
      { key: 'refresh_token', label: 'Refresh Token', secret: true },
      { key: 'organization_id', label: 'Organization ID' },
      { key: 'region', label: 'API Region', placeholder: 'in | com | eu' },
    ],
  },
  {
    id: 'zoho-inventory',
    label: 'Zoho Inventory',
    capabilities: ['order-source', 'inventory'],
    requiredBy: ['sales'],
    credentialFields: [
      { key: 'client_id', label: 'OAuth Client ID' },
      { key: 'client_secret', label: 'OAuth Client Secret', secret: true },
      { key: 'refresh_token', label: 'Refresh Token', secret: true },
      { key: 'organization_id', label: 'Organization ID' },
      { key: 'region', label: 'API Region', placeholder: 'in | com | eu' },
    ],
  },
  {
    id: 'storefront',
    label: 'Shopify (storefront + fulfilment + billing)',
    capabilities: ['order-source', 'fulfilment', 'platform-billing'],
    requiredBy: ['ecommerce'],
    credentialFields: [
      { key: 'shop_domain', label: 'Store domain', placeholder: 'yourstore.myshopify.com' },
      { key: 'admin_token', label: 'Admin API access token', secret: true },
    ],
  },
  {
    id: 'meta-ads',
    label: 'Meta Ads',
    capabilities: ['ads-platform'],
    requiredBy: [],
    credentialFields: [
      { key: 'system_user_token', label: 'System User Token', secret: true },
      { key: 'ad_account_id', label: 'Ad Account ID', placeholder: 'act_…' },
    ],
  },
  {
    id: 'google-ads',
    label: 'Google Ads',
    capabilities: ['ads-platform'],
    requiredBy: [],
    credentialFields: [
      { key: 'developer_token', label: 'Developer Token', secret: true },
      { key: 'oauth_refresh_token', label: 'OAuth Refresh Token', secret: true },
      { key: 'customer_id', label: 'Customer ID', placeholder: '123-456-7890' },
    ],
  },
  {
    id: 'amazon-ads',
    label: 'Amazon Ads',
    capabilities: ['ads-platform'],
    requiredBy: [],
    credentialFields: [
      { key: 'client_id', label: 'LWA Client ID' },
      { key: 'client_secret', label: 'LWA Client Secret', secret: true },
      { key: 'refresh_token', label: 'Refresh Token', secret: true },
      { key: 'profile_id', label: 'Profile ID' },
    ],
  },
  {
    id: 'support-desk',
    label: 'Zoho Desk (support)',
    capabilities: ['support-desk'],
    requiredBy: ['support'],
    credentialFields: [
      { key: 'client_id', label: 'OAuth Client ID' },
      { key: 'client_secret', label: 'OAuth Client Secret', secret: true },
      { key: 'refresh_token', label: 'Refresh Token', secret: true },
      { key: 'org_id', label: 'Org ID' },
    ],
  },
  {
    id: 'compliance',
    label: 'Compliance calendar & contracts (internal)',
    capabilities: ['compliance'],
    requiredBy: ['finops'],
    credentialFields: [],
  },
];

// marketing needs at least one ads platform
export const ADS_CONNECTOR_IDS = ['meta-ads', 'google-ads', 'amazon-ads'];

export interface ConnectorState {
  enabled: boolean;
  mode: 'mock' | 'live';
  credentials: Record<string, string>;
}

export interface Settings {
  connectors: Record<string, ConnectorState>;
  jobs: Record<string, boolean>; // scheduler job -> enabled
}

const SETTINGS_FILE = path.resolve(process.cwd(), 'data', 'settings.json');

function defaults(): Settings {
  const connectors: Record<string, ConnectorState> = {};
  for (const def of CONNECTOR_DEFS) connectors[def.id] = { enabled: true, mode: 'mock', credentials: {} };
  return {
    connectors,
    jobs: { daily_briefing: true, stock_scan: true, spend_compliance_scan: true, ops_scan: true },
  };
}

let cache: Settings | null = null;
let cacheMtime = 0;

export function getSettings(): Settings {
  try {
    const m = fs.statSync(SETTINGS_FILE).mtimeMs;
    if (!cache || m !== cacheMtime) {
      const onDisk = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) as Settings;
      const d = defaults();
      // merge so new connectors/jobs appear with defaults
      cache = {
        connectors: { ...d.connectors, ...onDisk.connectors },
        jobs: { ...d.jobs, ...onDisk.jobs },
      };
      cacheMtime = m;
    }
    return cache;
  } catch {
    cache = defaults();
    return cache;
  }
}

export function saveSettings(s: Settings): void {
  fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(s, null, 2));
  cache = null; // force re-read (mtime may not tick within fs resolution)
  cacheMtime = 0;
}

export function connectorEnabled(id: string): boolean {
  return getSettings().connectors[id]?.enabled ?? false;
}

export function enabledAdPlatforms(): ('meta' | 'google' | 'amazon')[] {
  const map: Record<string, 'meta' | 'google' | 'amazon'> = { 'meta-ads': 'meta', 'google-ads': 'google', 'amazon-ads': 'amazon' };
  return ADS_CONNECTOR_IDS.filter(connectorEnabled).map((id) => map[id]);
}

export function updateConnector(id: string, patch: Partial<ConnectorState>): ConnectorState | null {
  const def = CONNECTOR_DEFS.find((d) => d.id === id);
  if (!def) return null;
  const s = getSettings();
  const cur = s.connectors[id] ?? { enabled: true, mode: 'mock' as const, credentials: {} };
  const next: ConnectorState = {
    enabled: patch.enabled ?? cur.enabled,
    mode: patch.mode ?? cur.mode,
    credentials: { ...cur.credentials, ...(patch.credentials ?? {}) },
  };
  s.connectors[id] = next;
  saveSettings(s);
  auditWrite({ event: 'ConnectorUpdated', connector: id, enabled: next.enabled, mode: next.mode, credential_keys: Object.keys(patch.credentials ?? {}) });
  return next;
}

export function setJobEnabled(job: string, enabled: boolean): boolean {
  const s = getSettings();
  if (!(job in s.jobs)) return false;
  s.jobs[job] = enabled;
  saveSettings(s);
  auditWrite({ event: 'JobToggled', job, enabled });
  return true;
}

export function jobEnabled(job: string): boolean {
  return getSettings().jobs[job] ?? true;
}

/** Redacted view for the API/UI: secret credential values become '•set•' markers. */
export function connectorsView() {
  const s = getSettings();
  return CONNECTOR_DEFS.map((def) => {
    const st = s.connectors[def.id];
    const credentials: Record<string, string> = {};
    for (const f of def.credentialFields) {
      const v = st.credentials[f.key];
      credentials[f.key] = v ? (f.secret ? '•set•' : v) : '';
    }
    return { ...def, enabled: st.enabled, mode: st.mode, credentials };
  });
}
