/** Aramnet wire values for a price side (`price_type` / order `type`). */
export type Side = 'buy' | 'sell';
export const SIDES: readonly Side[] = ['buy', 'sell'];

export type MeasurementType = 'quantity_based' | 'weight_based';
export type WireMeasurementType = MeasurementType | 'value_based';

/** Tick `t`: u new price, tr TTL extended, e expired, ec expired upstream, m closed by hand, cc closed upstream. */
export type TickType = 'u' | 'tr' | 'e' | 'ec' | 'm' | 'cc';
export const TICK_TYPES: readonly TickType[] = ['u', 'tr', 'e', 'ec', 'm', 'cc'];

/** One price side as Aramnet publishes it. `p` > 0 live, 0 expired, -1 closed. */
export interface PriceSide {
  p: number;
  v: number;
  /** Expiry (unix seconds); null = no expiry published. */
  e: number | null;
  t: TickType;
  /** Last live price and its expiry, set on close / expire. */
  lp: number | null;
  le: number | null;
  /** Unix seconds the side was last published (used for `r`). */
  publishedAt: number;
}

export interface Product {
  id: number;
  title: string;
  measurementType: MeasurementType;
  /** Hidden products are left out of the snapshot and reject orders (422). */
  isActive: boolean;
  /**
   * Local test only (Arta open-items plan B7): the order step of a weight item,
   * in the item's own unit. When set, a `weight_based` order whose amount is
   * not a whole multiple of it is answered 422. Null / absent = no check (the
   * vendor's real step is still an open question).
   */
  orderStep?: number | null;
  buy: PriceSide;
  sell: PriceSide;
}

export type FaultKind =
  | 'PRICE_MISMATCH_409'
  | 'RATE_LIMIT_429'
  | 'UNAVAILABLE_503'
  | 'VALIDATION_422'
  | 'TIMEOUT_AFTER_CREATE'
  | 'TIMEOUT_BEFORE_CREATE';

export interface ArmedFault {
  kind: FaultKind;
  /** Order calls left that get this fault. 0 = disarmed. */
  remaining: number;
  /** 429 only. */
  retryAfterSec: number;
}

export interface Customer {
  id: number;
  title: string;
  /** `X-SOCKET-KEY`. The key IS the customer. */
  accessKey: string;
  channelToken: string;
  /** Off = 403 on every call with this key (key disabled / expired). */
  isActive: boolean;
  /** Off = price-only access: orders get 403. */
  orderAccess: boolean;
  callbackUrl: string;
  /**
   * The web origin Aramnet allowed for this access (vendor note 2026-11-28).
   * Checked against the `Origin` header per `Settings.originCheck`; empty = any.
   */
  allowedOrigin: string;
  /** At-least-once: send every final callback twice. */
  callbackTwice: boolean;
  fault: ArmedFault;
}

export type SimMode = 'AUTO' | 'MANUAL';

/** Percent walk on one interval, or the 2026-12-02 production clock with a random step. */
export type TickerMode = 'PERCENT' | 'RECORDED';

/**
 * Where the `Origin` header is checked. Aramnet's note names the auth request;
 * whether the other calls check it is not known, so it is a setting.
 */
export type OriginCheck = 'OFF' | 'AUTH_ONLY' | 'ALL_CALLS';

/** Which wire call is being answered (for the Origin check and the rate limit). */
export type WireCall = 'AUTH' | 'PRICES' | 'ORDER_PLACE' | 'ORDER_GET';
export type FinalStatus = 'APPROVED' | 'REJECTED' | 'EXPIRED';
export const FINAL_STATUSES: readonly FinalStatus[] = ['APPROVED', 'REJECTED', 'EXPIRED'];

export interface StatusChange {
  at: string;
  status: string;
  note: string;
}

export interface CallbackAttempt {
  at: string;
  url: string;
  body: string;
  httpStatus: number | null;
  response: string;
}

export interface SimOrder {
  orderId: number;
  customerId: number;
  productId: number;
  productTitle: string;
  type: Side;
  price: number;
  tradeMeasurementType: WireMeasurementType;
  amount: number | null;
  total: number | null;
  description: string | null;
  idempotencyKey: string | null;
  /** Raw request body as received. */
  body: string;
  status: string;
  createdAt: string;
  /** AUTO mode: ISO time of the automatic decision. */
  decideAt: string | null;
  history: StatusChange[];
  callbacks: CallbackAttempt[];
  /** Pending callback deliveries (retry queue). */
  pendingCallbacks: PendingCallback[];
}

export interface PendingCallback {
  status: string;
  dueAt: string;
  attempt: number;
}

export interface ApiLogEntry {
  at: string;
  method: string;
  path: string;
  customerId: number | null;
  httpStatus: number;
  note: string;
}

/** Open vendor questions are settings, never a single hard-coded truth. */
export interface VendorAssumptions {
  /** Q1: unit of `p`. Display + Arta pair hint only; numbers are never rescaled. */
  priceUnit: 'RIAL' | 'TOMAN';
  /** Q1 (answered: IRR): snapshot product `currency`; ticks carry it as `c` only when not IRR. */
  currencyCode: string;
  /** Q2: which side's `p` an order `type=buy` must match. SAME = buy→buy. OPPOSITE = buy→sell. */
  sideMapping: 'SAME' | 'OPPOSITE';
  /** Q3: callback signing. NONE = as documented. */
  callbackSigning: 'NONE' | 'HMAC_SHA256';
  /** Q3: HMAC secret (used only when signing is on). */
  callbackSecret: string;
  /** Q3: retries after a failed callback delivery (every 5 s). */
  callbackRetries: number;
  /** Q5: status of a new order. */
  initialStatus: string;
  /** Q6: server `pusher:ping` interval. */
  pingIntervalSec: number;
  /** Q8: value_based orders. */
  valueBased: 'REJECT_422' | 'ACCEPT';
  /** Q9: answer to a repeated Idempotency-Key inside the window. */
  replayAnswer: 'ORIGINAL_201' | 'NEW_ORDER';
  /** Q10: include `description` in GET /orders/{id} and the callback. */
  echoDescription: boolean;
}

export interface Settings {
  mode: SimMode;
  /** AUTO: seconds before the decision. */
  autoDelaySec: number;
  autoDecision: FinalStatus;
  idempotencyWindowSec: number;
  /** Global: the source IP is blocked → 403 everywhere, sockets refused. */
  ipBlocked: boolean;
  /** `Origin` check against the customer's `allowedOrigin`; mismatch or missing → 403. */
  originCheck: OriginCheck;
  /**
   * Calls per key per window on auth + snapshot (real service: `x-ratelimit-limit: 20`).
   * Over the limit → 429 + `Retry-After`. 0 = off. The window length is sim-invented.
   */
  rateLimitPerWindow: number;
  rateLimitWindowSec: number;
  /**
   * After a new sell price (`u`), also send a `tr` tick with the same `p`, `v`, `e`
   * (seen on the real feed 2026-11-28).
   */
  trEchoAfterUpdate: boolean;
  /** Seconds a TIMEOUT fault holds the request before answering 504. */
  hangSec: number;
  /** Published TTL for a new price (`e`, `r`); 0 = no expiry. */
  priceTtlSec: number;
  /** Walk prices while on. Which walk is `tickerMode`. */
  tickerEnabled: boolean;
  /** PERCENT: one interval for every product. RECORDED: the 2026-12-02 gaps, random amounts. */
  tickerMode: TickerMode;
  /** Seconds between percent walks. The scheduler pass itself is 1 s. Ignored by RECORDED. */
  tickerIntervalSec: number;
  /** Half-width of the random percent. 1 means each tick draws from −1 % to +1 %. Ignored by RECORDED. */
  tickerStepPercent: number;
  vendor: VendorAssumptions;
}

/** Fixed Pusher app identity of this sim. */
export interface PusherApp {
  appId: string;
  appKey: string;
  appSecret: string;
}

export interface SocketView {
  socketId: string;
  connectedAt: string;
  channels: string[];
  lastPongAt: string | null;
}

export interface SimStateView {
  app: PusherApp;
  settings: Settings;
  customers: Customer[];
  products: Product[];
  orders: SimOrder[];
  apiLog: ApiLogEntry[];
  sockets: SocketView[];
}
