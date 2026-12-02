import fs from 'node:fs';
import path from 'node:path';
import { getHub } from './hub';
import { SqliteStateRepository, type SimSnapshot, type StateRepository } from './state-repository';
import type {
  ApiLogEntry,
  Customer,
  MeasurementType,
  PriceSide,
  Product,
  PusherApp,
  Settings,
  SimStateView,
} from './types';

const MAX_API_LOG = 100;

/** Fixed Pusher identity. Override with env when two sims must differ. */
export const PUSHER_APP: PusherApp = {
  appId: process.env.ARAMNET_SIM_APP_ID ?? '1',
  appKey: process.env.ARAMNET_SIM_APP_KEY ?? 'aramnet-sim-key',
  appSecret: process.env.ARAMNET_SIM_APP_SECRET ?? 'aramnet-sim-secret',
};

export const DEFAULT_SETTINGS: Settings = {
  mode: 'AUTO',
  autoDelaySec: 5,
  autoDecision: 'APPROVED',
  idempotencyWindowSec: 300,
  ipBlocked: false,
  originCheck: 'AUTH_ONLY',
  rateLimitPerWindow: 20,
  rateLimitWindowSec: 60,
  trEchoAfterUpdate: true,
  hangSec: 30,
  // Real feed 2026-11-28: r ≈ 60 000 s on most products.
  priceTtlSec: 60000,
  tickerEnabled: false,
  tickerMode: 'RECORDED',
  tickerIntervalSec: 60,
  tickerStepPercent: 1,
  vendor: {
    priceUnit: 'RIAL',
    currencyCode: 'IRR',
    sideMapping: 'SAME',
    callbackSigning: 'NONE',
    callbackSecret: 'sim-callback-secret',
    callbackRetries: 3,
    initialStatus: 'PROCESSING',
    pingIntervalSec: 30,
    valueBased: 'REJECT_422',
    replayAnswer: 'ORIGINAL_201',
    echoDescription: false,
  },
};

interface SeedFile {
  products: { id: number; title: string; measurementType: MeasurementType; buy: number; sell: number }[];
  customers: { id: number; title: string; accessKey: string; channelToken: string; callbackUrl: string; allowedOrigin?: string }[];
}

export function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

export function newSide(p: number, ttlSec = 0): PriceSide {
  const at = nowSec();
  return { p, v: 1, e: ttlSec > 0 ? at + ttlSec : null, t: 'u', lp: null, le: null, publishedAt: at };
}

type NewCustomerFields = Pick<Customer, 'id' | 'title' | 'accessKey' | 'channelToken' | 'callbackUrl'> & {
  allowedOrigin?: string;
};

export function newCustomer(fields: NewCustomerFields): Customer {
  return {
    ...fields,
    allowedOrigin: fields.allowedOrigin?.trim() ?? '',
    isActive: true,
    orderAccess: true,
    callbackTwice: false,
    fault: { kind: 'PRICE_MISMATCH_409', remaining: 0, retryAfterSec: 2 },
  };
}

/** Read at runtime (not imported) so the custom server and the Next bundles both find it. */
function readSeed(): SeedFile {
  const file = path.join(process.cwd(), 'data', 'seed.json');
  return JSON.parse(fs.readFileSync(file, 'utf8')) as SeedFile;
}

function createState(): SimSnapshot {
  const seed = readSeed();
  return {
    settings: structuredClone(DEFAULT_SETTINGS),
    products: seed.products.map((p) => ({
      id: p.id,
      title: p.title,
      measurementType: p.measurementType,
      isActive: true,
      buy: newSide(p.buy, DEFAULT_SETTINGS.priceTtlSec),
      sell: newSide(p.sell, DEFAULT_SETTINGS.priceTtlSec),
    })),
    customers: seed.customers.map(newCustomer),
    orders: [],
    apiLog: [],
    nextOrderId: 50001,
  };
}

/**
 * Live state on globalThis: the custom server (tsx) and every Next route bundle load
 * their own copy of this module, but all of them must see one state.
 * SQLite (`data/aramnet-sim.sqlite`) is the write-through copy restored on restart.
 */
const globalForSim = globalThis as unknown as {
  __aramnetSim?: SimSnapshot;
  __aramnetRepo?: StateRepository;
};

function getRepository(): StateRepository {
  globalForSim.__aramnetRepo ??= new SqliteStateRepository();
  return globalForSim.__aramnetRepo;
}

export function getState(): SimSnapshot {
  if (!globalForSim.__aramnetSim) {
    const loaded = getRepository().load();
    if (loaded) {
      // Defaults first so an older snapshot gains newly added settings.
      loaded.settings = {
        ...DEFAULT_SETTINGS,
        ...loaded.settings,
        vendor: { ...DEFAULT_SETTINGS.vendor, ...loaded.settings.vendor },
      };
      // Customers saved before 2026-11-28 have no allowed origin (= any).
      loaded.customers = loaded.customers.map((c) => ({ ...c, allowedOrigin: c.allowedOrigin ?? '' }));
      globalForSim.__aramnetSim = loaded;
    } else {
      globalForSim.__aramnetSim = createState();
      commit();
    }
  }
  return globalForSim.__aramnetSim;
}

/** Persist the live state after any mutation. */
export function commit(): void {
  getRepository().save(getState());
}

export function resetState(): void {
  globalForSim.__aramnetSim = createState();
  commit();
}

export function channelFor(customer: Customer): string {
  return `private-pricing-ext.${PUSHER_APP.appId}.customer_${customer.id}.${customer.channelToken}`;
}

export function findCustomerByKey(key: string): Customer | undefined {
  return getState().customers.find((c) => c.accessKey === key);
}

export function findProduct(id: number): Product | undefined {
  return getState().products.find((p) => p.id === id);
}

export function logApi(entry: Omit<ApiLogEntry, 'at'>): void {
  const state = getState();
  state.apiLog = [{ at: new Date().toISOString(), ...entry }, ...state.apiLog].slice(0, MAX_API_LOG);
  commit();
}

export function toView(): SimStateView {
  const { settings, customers, products, orders, apiLog } = getState();
  return {
    app: PUSHER_APP,
    settings,
    customers,
    products,
    orders: [...orders].reverse(),
    apiLog,
    sockets: getHub()?.listSockets() ?? [],
  };
}
