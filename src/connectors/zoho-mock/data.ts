/**
 * Deterministic fixture dataset for the mock Zoho connector.
 *
 * Simulates ~6 months of operating data for "Southcorner Trading Co.",
 * a fictional Indian SMB selling cycling gear through its online store
 * and a small dealer network. All records are generated with a seeded
 * RNG so every run produces identical data, but dates are anchored to
 * "today" so the dataset always looks current.
 *
 * When the real Zoho connector is built, it must expose the same tool
 * surface over live API data — agents will not change.
 */

// ---------- seeded RNG (mulberry32) ----------
function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20260708);
const pick = <T>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];
const randInt = (min: number, max: number) => Math.floor(rand() * (max - min + 1)) + min;

// ---------- date helpers ----------
export const TODAY = new Date();
export function daysAgo(n: number): Date {
  const d = new Date(TODAY);
  d.setDate(d.getDate() - n);
  return d;
}
export function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}
export const SYNCED_AT = new Date().toISOString();

// ---------- types ----------
export interface Product {
  sku: string;
  name: string;
  category: string;
  costPrice: number; // INR
  sellingPrice: number; // INR
  stockOnHand: number;
  reorderLevel: number;
  supplierLeadTimeDays: number;
}

export interface InvoiceLine {
  sku: string;
  qty: number;
  unitPrice: number;
  discountPct: number;
}

export interface Invoice {
  id: string;
  date: string; // ISO
  dueDate: string;
  customer: string;
  channel: 'online-store' | 'dealer' | 'marketplace';
  lines: InvoiceLine[];
  total: number;
  status: 'paid' | 'unpaid' | 'overdue';
}

export interface Expense {
  id: string;
  date: string;
  category: string;
  vendor: string;
  amount: number;
}

export interface Bill {
  id: string;
  vendor: string;
  date: string;
  dueDate: string;
  amount: number;
  status: 'paid' | 'open' | 'overdue';
}

export interface BankAccount {
  name: string;
  balance: number;
}

// ---------- products ----------
export const products: Product[] = [
  { sku: 'HLM-100', name: 'Battalion Road Helmet', category: 'Helmets', costPrice: 1450, sellingPrice: 2799, stockOnHand: 84, reorderLevel: 40, supplierLeadTimeDays: 21 },
  { sku: 'HLM-200', name: 'Battalion MTB Helmet', category: 'Helmets', costPrice: 1720, sellingPrice: 3299, stockOnHand: 31, reorderLevel: 35, supplierLeadTimeDays: 21 },
  { sku: 'LGT-050', name: 'USB Front Light 800lm', category: 'Lights', costPrice: 620, sellingPrice: 1499, stockOnHand: 210, reorderLevel: 60, supplierLeadTimeDays: 14 },
  { sku: 'LGT-051', name: 'Rear Blinker Light', category: 'Lights', costPrice: 240, sellingPrice: 699, stockOnHand: 342, reorderLevel: 80, supplierLeadTimeDays: 14 },
  { sku: 'JRS-300', name: 'Pro Cycling Jersey', category: 'Apparel', costPrice: 780, sellingPrice: 1899, stockOnHand: 122, reorderLevel: 50, supplierLeadTimeDays: 30 },
  { sku: 'JRS-310', name: 'Bib Shorts Padded', category: 'Apparel', costPrice: 940, sellingPrice: 2399, stockOnHand: 18, reorderLevel: 30, supplierLeadTimeDays: 30 },
  { sku: 'PMP-400', name: 'Floor Pump w/ Gauge', category: 'Tools', costPrice: 850, sellingPrice: 1999, stockOnHand: 64, reorderLevel: 25, supplierLeadTimeDays: 18 },
  { sku: 'TLK-410', name: 'Multi-tool 16 Function', category: 'Tools', costPrice: 380, sellingPrice: 999, stockOnHand: 155, reorderLevel: 40, supplierLeadTimeDays: 18 },
  { sku: 'SDL-500', name: 'Gel Comfort Saddle', category: 'Components', costPrice: 690, sellingPrice: 1699, stockOnHand: 47, reorderLevel: 25, supplierLeadTimeDays: 25 },
  { sku: 'TYR-600', name: 'Road Tyre 700x25c', category: 'Components', costPrice: 980, sellingPrice: 2199, stockOnHand: 96, reorderLevel: 50, supplierLeadTimeDays: 25 },
  { sku: 'BTL-700', name: 'Insulated Bottle 650ml', category: 'Accessories', costPrice: 210, sellingPrice: 599, stockOnHand: 480, reorderLevel: 100, supplierLeadTimeDays: 12 },
  { sku: 'BAG-710', name: 'Saddle Bag Medium', category: 'Accessories', costPrice: 330, sellingPrice: 899, stockOnHand: 12, reorderLevel: 30, supplierLeadTimeDays: 12 },
];

const customers = [
  'Arjun Mehta', 'Priya Nair', 'CycleWorld Kochi', 'Rahul Sharma', 'Deepa Iyer',
  'PedalPro Dealers', 'Vikram Singh', 'Anita Desai', 'TrailBlazers Bangalore', 'Karthik R',
  'Sneha Kulkarni', 'RideOn Chennai', 'Mohammed Ashraf', 'Divya Menon', 'GearUp Hyderabad',
  'Suresh Kumar', 'Lakshmi Pillai', 'SpeedZone Mumbai', 'Nikhil Joshi', 'Fatima Khan',
];

// ---------- invoices: ~6 months, seasonality + per-SKU popularity ----------
// popularity weights (BTL/LGT high-volume; JRS-310 & BAG-710 fast movers with thin stock)
const popularity: Record<string, number> = {
  'HLM-100': 6, 'HLM-200': 4, 'LGT-050': 9, 'LGT-051': 10, 'JRS-300': 5, 'JRS-310': 7,
  'PMP-400': 3, 'TLK-410': 6, 'SDL-500': 3, 'TYR-600': 5, 'BTL-700': 12, 'BAG-710': 8,
};
const weightedSkus: string[] = [];
for (const p of products) for (let i = 0; i < popularity[p.sku]; i++) weightedSkus.push(p.sku);

export const invoices: Invoice[] = [];
let invSeq = 1000;
for (let day = 180; day >= 1; day--) {
  const date = daysAgo(day);
  // gentle growth over time + weekend bump
  const growth = 1 + (180 - day) / 300;
  const weekend = [0, 6].includes(date.getDay()) ? 1.4 : 1;
  const orderCount = Math.max(1, Math.round((2 + rand() * 4) * growth * weekend));
  for (let o = 0; o < orderCount; o++) {
    const channel = rand() < 0.62 ? 'online-store' : rand() < 0.6 ? 'dealer' : 'marketplace';
    const lineCount = channel === 'dealer' ? randInt(2, 5) : randInt(1, 3);
    const chosen = new Set<string>();
    const lines: InvoiceLine[] = [];
    for (let l = 0; l < lineCount; l++) {
      const sku = pick(weightedSkus);
      if (chosen.has(sku)) continue;
      chosen.add(sku);
      const prod = products.find((p) => p.sku === sku)!;
      const qty = channel === 'dealer' ? randInt(3, 12) : randInt(1, 2);
      // dealers get a discount; occasional promo discounts online
      const discountPct = channel === 'dealer' ? 15 : rand() < 0.2 ? 10 : 0;
      lines.push({ sku, qty, unitPrice: prod.sellingPrice, discountPct });
    }
    if (lines.length === 0) continue;
    const total = Math.round(
      lines.reduce((s, l) => s + l.qty * l.unitPrice * (1 - l.discountPct / 100), 0),
    );
    const due = new Date(date);
    due.setDate(due.getDate() + (channel === 'dealer' ? 30 : 0));
    // dealers pay on credit; some overdue
    let status: Invoice['status'] = 'paid';
    if (channel === 'dealer') {
      if (due > TODAY) status = 'unpaid';
      else status = rand() < 0.25 ? 'overdue' : 'paid';
    }
    invoices.push({
      id: `INV-${invSeq++}`,
      date: iso(date),
      dueDate: iso(due),
      customer: pick(customers),
      channel,
      lines,
      total,
      status,
    });
  }
}

// ---------- expenses: monthly recurring + variable ----------
const expenseCats: [string, string, number, number][] = [
  // [category, vendor, base amount, variance]
  ['Rent', 'Skyline Properties', 85000, 0],
  ['Salaries', 'Payroll', 420000, 15000],
  ['Marketing - Ads', 'Meta Ads', 95000, 40000],
  ['Marketing - Ads', 'Google Ads', 55000, 25000],
  ['Shipping & Logistics', 'Shiprocket', 62000, 20000],
  ['Software & Subscriptions', 'Zoho / SaaS', 14000, 2000],
  ['Utilities', 'KSEB / Airtel', 9500, 1500],
  ['Packaging', 'PackWell Supplies', 18000, 6000],
  ['Professional Fees', 'CA Associates', 12000, 4000],
];

export const expenses: Expense[] = [];
let expSeq = 500;
for (let m = 5; m >= 0; m--) {
  const monthDate = new Date(TODAY.getFullYear(), TODAY.getMonth() - m, 5);
  if (monthDate > TODAY) continue;
  for (const [category, vendor, base, variance] of expenseCats) {
    // ads spend grows over time (mirrors revenue growth)
    const growthFactor = category.startsWith('Marketing') ? 1 + (5 - m) * 0.08 : 1;
    const amount = Math.round((base + (rand() * 2 - 1) * variance) * growthFactor);
    expenses.push({
      id: `EXP-${expSeq++}`,
      date: iso(monthDate),
      category,
      vendor,
      amount,
    });
  }
}

// ---------- bills (accounts payable) ----------
export const bills: Bill[] = [];
let billSeq = 200;
const suppliers = ['Hero Components Ltd', 'Shenzen Lights Co (importer)', 'TextilePro Tirupur', 'ToolKraft India'];
for (let i = 0; i < 14; i++) {
  const date = daysAgo(randInt(2, 75));
  const due = new Date(date);
  due.setDate(due.getDate() + 45);
  const amount = randInt(40, 400) * 1000;
  const status: Bill['status'] = due < TODAY ? (rand() < 0.3 ? 'overdue' : 'paid') : rand() < 0.5 ? 'open' : 'paid';
  bills.push({
    id: `BILL-${billSeq++}`,
    vendor: pick(suppliers),
    date: iso(date),
    dueDate: iso(due),
    amount,
    status,
  });
}

// ---------- bank ----------
export const bankAccounts: BankAccount[] = [
  { name: 'HDFC Current A/c', balance: 2184500 },
  { name: 'ICICI Savings A/c', balance: 391200 },
  { name: 'Razorpay Settlement (in transit)', balance: 168400 },
];

// ---------- shared helpers for tools ----------
export function productBySku(sku: string): Product | undefined {
  return products.find((p) => p.sku === sku);
}

export function invoicesBetween(from: string, to: string): Invoice[] {
  return invoices.filter((i) => i.date >= from && i.date <= to);
}

export function lineRevenue(l: InvoiceLine): number {
  return l.qty * l.unitPrice * (1 - l.discountPct / 100);
}

export function lineCogs(l: InvoiceLine): number {
  const p = productBySku(l.sku);
  return p ? l.qty * p.costPrice : 0;
}

/** Standard provenance stamp attached to every tool response. */
export function source(system: string) {
  return { system, synced_at: SYNCED_AT, note: 'mock connector — deterministic fixture data' };
}
