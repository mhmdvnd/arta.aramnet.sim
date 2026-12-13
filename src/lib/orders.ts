import { flushCallbacks, queueCallback } from './callbacks';
import { isOnStep } from './order-step';
import { commit, findProduct, getState } from './store';
import {
  FINAL_STATUSES,
  type Customer,
  type FaultKind,
  type Side,
  type SimOrder,
  type WireMeasurementType,
} from './types';
import { message, validationError, wire, type WireResult } from './wire';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_DESCRIPTION = 1000;
const MEASUREMENT_TYPES: readonly WireMeasurementType[] = ['quantity_based', 'weight_based', 'value_based'];

export interface PlaceResult extends WireResult {
  note: string;
}

interface OrderInput {
  productId: number;
  type: Side;
  price: number;
  measurementType: WireMeasurementType;
  amount: number | null;
  total: number | null;
  description: string | null;
}

/** The side whose `p` an order of `type` must match (open vendor question 2). */
export function priceSideFor(type: Side): Side {
  if (getState().settings.vendor.sideMapping === 'SAME') return type;
  return type === 'buy' ? 'sell' : 'buy';
}

function isFinalStatus(status: string): boolean {
  return (FINAL_STATUSES as readonly string[]).includes(status);
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  return null;
}

/** Laravel-style field validation + product rules. Returns the input or a 422. */
function validate(raw: Record<string, unknown>): OrderInput | WireResult {
  const errors: Record<string, string[]> = {};
  const add = (field: string, text: string) => (errors[field] ??= []).push(text);

  for (const forbidden of ['customer_id', 'created_by']) {
    if (forbidden in raw) add(forbidden, `The ${forbidden} field is prohibited.`);
  }
  const productId = toNumber(raw.product_id);
  if (productId === null || !Number.isInteger(productId)) add('product_id', 'The product id field must be an integer.');
  const type = raw.type;
  if (type !== 'buy' && type !== 'sell') add('type', 'The selected type is invalid.');
  const price = toNumber(raw.price);
  if (price === null) add('price', 'The price field is required.');
  const mt = raw.trade_measurement_type as WireMeasurementType;
  if (!MEASUREMENT_TYPES.includes(mt)) add('trade_measurement_type', 'The selected trade measurement type is invalid.');

  const amount = toNumber(raw.amount);
  const total = toNumber(raw.total);
  if (mt === 'value_based') {
    if (getState().settings.vendor.valueBased === 'REJECT_422') {
      add('trade_measurement_type', 'value_based is not enabled for this product.');
    } else if (total === null || total <= 0) {
      add('total', 'The total field is required.');
    }
  } else if (mt === 'quantity_based') {
    if (amount === null || !Number.isInteger(amount) || amount < 1) add('amount', 'The amount must be a positive integer.');
  } else if (mt === 'weight_based') {
    if (amount === null || amount <= 0) add('amount', 'The amount must be greater than 0.');
  }
  const description = raw.description;
  if (description !== undefined && description !== null) {
    if (typeof description !== 'string') add('description', 'The description must be a string.');
    else if (description.length > MAX_DESCRIPTION) add('description', 'The description may not be greater than 1000 characters.');
  }
  if (Object.keys(errors).length > 0) return validationError(errors);

  const product = findProduct(productId as number);
  if (!product || !product.isActive) return validationError({ product_id: ['The selected product is not available.'] });
  if (mt !== 'value_based' && mt !== product.measurementType) {
    return validationError({ trade_measurement_type: [`This product trades as ${product.measurementType}.`] });
  }
  if (mt === 'weight_based' && !isOnStep(amount as number, product.orderStep ?? null)) {
    return validationError({ amount: [`The amount must be a multiple of ${product.orderStep}.`] });
  }
  return {
    productId: productId as number,
    type: type as Side,
    price: price as number,
    measurementType: mt,
    amount: mt === 'value_based' ? null : amount,
    total: mt === 'value_based' ? total : null,
    description: typeof description === 'string' ? description : null,
  };
}

/** Takes one call off the customer's armed fault. */
function consumeFault(customer: Customer): FaultKind | null {
  if (customer.fault.remaining <= 0) return null;
  customer.fault.remaining -= 1;
  commit();
  return customer.fault.kind;
}

function findReplay(customer: Customer, key: string): SimOrder | undefined {
  const { idempotencyWindowSec } = getState().settings;
  const since = Date.now() - idempotencyWindowSec * 1000;
  return getState().orders.find(
    (o) => o.customerId === customer.id && o.idempotencyKey === key && Date.parse(o.createdAt) >= since,
  );
}

/** Vendor page: `201 {"status": true, "order_id": "{ORDER_ID}"}` (a replay answers the same body). */
function created(order: SimOrder): WireResult {
  return wire(201, { status: true, order_id: String(order.orderId) });
}

/** Decimal text as the vendor's GET example shows it (`"983000000"`, `"2"`). */
function decimalText(value: number | null): string | null {
  return value === null ? null : String(value);
}

function createOrder(customer: Customer, input: OrderInput, key: string | null, rawBody: string): SimOrder {
  const state = getState();
  const product = findProduct(input.productId)!;
  const now = new Date();
  const { settings } = state;
  const total = input.total ?? Math.round(input.price * (input.amount ?? 0));
  const order: SimOrder = {
    orderId: state.nextOrderId++,
    customerId: customer.id,
    productId: product.id,
    productTitle: product.title,
    type: input.type,
    price: input.price,
    tradeMeasurementType: input.measurementType,
    amount: input.amount,
    total,
    description: input.description,
    idempotencyKey: key,
    body: rawBody,
    status: settings.vendor.initialStatus,
    createdAt: now.toISOString(),
    decideAt: settings.mode === 'AUTO' ? new Date(now.getTime() + settings.autoDelaySec * 1000).toISOString() : null,
    history: [{ at: now.toISOString(), status: settings.vendor.initialStatus, note: `created (${settings.mode})` }],
    callbacks: [],
    pendingCallbacks: [],
  };
  state.orders.push(order);
  commit();
  return order;
}

/**
 * POST /orders decision, in order: (identity is checked by the route) → order access →
 * armed fault → Idempotency-Key format → replay → validation → side open → price → create.
 */
export function placeOrder(customer: Customer, idempotencyKey: string | null, rawBody: string): PlaceResult {
  const settings = getState().settings;
  if (!customer.orderAccess) return { ...message(403, 'Order access is not enabled for this key.'), note: 'price-only key' };

  const fault = consumeFault(customer);
  const hangMs = settings.hangSec * 1000;
  switch (fault) {
    case 'RATE_LIMIT_429':
      return { ...wire(429, { message: 'Too Many Attempts.' }, { 'Retry-After': String(customer.fault.retryAfterSec) }), note: 'fault 429' };
    case 'UNAVAILABLE_503':
      return { ...message(503, 'Order engine is not ready.'), note: 'fault 503 (not created)' };
    case 'VALIDATION_422':
      return { ...validationError({ order: ['Business rule failed (simulated).'] }), note: 'fault 422' };
    case 'TIMEOUT_BEFORE_CREATE':
      return { status: 504, body: null, hangMs, note: 'fault timeout before create (not created)' };
    default:
      break;
  }

  if (idempotencyKey !== null && !UUID_RE.test(idempotencyKey)) {
    return { ...validationError({ 'Idempotency-Key': ['The Idempotency-Key must be a valid UUID.'] }), note: 'bad Idempotency-Key' };
  }

  let parsed: Record<string, unknown>;
  try {
    const json: unknown = JSON.parse(rawBody || '{}');
    parsed = json && typeof json === 'object' && !Array.isArray(json) ? (json as Record<string, unknown>) : {};
  } catch {
    parsed = {};
  }

  if (fault === 'PRICE_MISMATCH_409') {
    const product = findProduct(Number(parsed.product_id));
    const side = parsed.type === 'sell' || parsed.type === 'buy' ? priceSideFor(parsed.type) : 'buy';
    return {
      ...wire(409, { error: 'PRICE_MISMATCH', expected_price: product ? product[side].p : null, submitted_price: toNumber(parsed.price) }),
      note: 'fault 409',
    };
  }

  const timeoutAfterCreate = fault === 'TIMEOUT_AFTER_CREATE';
  const finish = (result: WireResult, note: string): PlaceResult =>
    timeoutAfterCreate ? { ...result, hangMs, note: `fault timeout after create; real answer ${result.status} ${note}` } : { ...result, note };

  if (idempotencyKey !== null && settings.vendor.replayAnswer === 'ORIGINAL_201') {
    const replay = findReplay(customer, idempotencyKey);
    if (replay) return finish(created(replay), `replay of order ${replay.orderId}`);
  }

  const input = validate(parsed);
  if ('status' in input) return finish(input, 'validation');

  const product = findProduct(input.productId)!;
  const live = product[priceSideFor(input.type)].p;
  if (live <= 0) {
    return finish(validationError({ type: [`This product is not tradable for ${input.type} right now.`] }), `side closed (p=${live})`);
  }
  if (input.price !== live) {
    return finish(wire(409, { error: 'PRICE_MISMATCH', expected_price: live, submitted_price: input.price }), 'price mismatch');
  }

  const order = createOrder(customer, input, idempotencyKey, rawBody);
  return finish(created(order), `created order ${order.orderId}`);
}

/** GET /orders/{id} body; another customer's order is 404. */
export function getOrderWire(customer: Customer, id: string): WireResult {
  const order = getState().orders.find((o) => String(o.orderId) === id && o.customerId === customer.id);
  if (!order) return message(404, 'Order not found.');
  // Vendor GET example: order_id, price, amount and total are strings.
  const body: Record<string, unknown> = {
    order_id: String(order.orderId),
    product_id: order.productId,
    type: order.type,
    price: decimalText(order.price),
    amount: decimalText(order.amount),
    total: decimalText(order.total),
    status: order.status,
    created_at: order.createdAt,
  };
  if (getState().settings.vendor.echoDescription) body.description = order.description;
  return wire(200, body);
}

/**
 * Sets a status (UI or AUTO) and queues the callback. Approve / reject / expire only
 * while not final; a custom status (open question 5) is always allowed.
 */
export function setOrderStatus(orderId: number, status: string, note: string): string | null {
  const state = getState();
  const order = state.orders.find((o) => o.orderId === orderId);
  if (!order) return 'order not found';
  const target = status.trim().toUpperCase();
  if (!target) return 'status is empty';
  if (isFinalStatus(target) && isFinalStatus(order.status)) return 'order is already final';
  order.status = target;
  order.decideAt = null;
  order.history.push({ at: new Date().toISOString(), status: target, note });
  const customer = state.customers.find((c) => c.id === order.customerId);
  if (customer) queueCallback(order, customer, target);
  commit();
  void flushCallbacks();
  return null;
}

/** Re-sends the current status callback (at-least-once testing). */
export function resendCallback(orderId: number): string | null {
  const state = getState();
  const order = state.orders.find((o) => o.orderId === orderId);
  if (!order) return 'order not found';
  const customer = state.customers.find((c) => c.id === order.customerId);
  if (!customer) return 'customer not found';
  queueCallback(order, customer, order.status);
  void flushCallbacks();
  return null;
}

/** AUTO mode: decide every order whose `decideAt` has passed. */
export function decideDueOrders(): void {
  const { settings, orders } = getState();
  const now = Date.now();
  for (const order of orders) {
    if (order.decideAt && Date.parse(order.decideAt) <= now && !isFinalStatus(order.status)) {
      setOrderStatus(order.orderId, settings.autoDecision, 'AUTO');
    }
  }
}
