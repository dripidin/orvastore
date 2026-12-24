/**
 * ORVA Store — Orders In-Memory & Persistent Fallback Store & Utilities
 * Persists fallback orders to src/data/fallback-orders.json and synchronizes with globalThis
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export interface FallbackOrderRecord {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  customerPhone2: string | null;
  wilayaCode: number;
  wilayaName: string;
  communeName: string;
  deliveryType: 'DOMICILE' | 'STOP_DESK';
  deliveryAddress: string;
  packId: string;
  productName: string;
  productPrice: number;
  shippingFee: number;
  totalPayable: number;
  status: 'PENDING' | 'CONFIRMED' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED' | 'RETURNED';
  originHub: 'BISKRA_07';
  createdAt: string;
  remarks?: any[];
  isSwitched?: boolean;
  conversionCount?: number;
  sourceOrderId?: string;
  idempotencyKey?: string;
  payloadHash?: string;
  fbCampaignId?: string;
  fbAdsetId?: string;
  fbAdId?: string;
  fbclid?: string;
  fbc?: string;
  fbp?: string;
  clientIp?: string;
  clientUserAgent?: string;
  eventSourceUrl?: string;
  utmCampaign?: string;
  attributionSource?: string;
  redexTrackingId?: string | null;
  trackingCode?: string | null;
  courierId?: string | null;
  courierName?: string | null;
  carrierStatus?: string | null;
  carrierStatusAr?: string | null;
  isSpam?: boolean;
  riskScore?: number;
  riskLevel?: string;
  riskDecision?: string;
  riskReasons?: string[];
  wilayaWarning?: boolean;
  wilayaDeliveryRate?: number | null;
  metadata?: Record<string, unknown>;
}

interface GlobalOrdersStorage {
  __fallbackOrdersStore?: FallbackOrderRecord[];
}

const globalForOrders = globalThis as unknown as GlobalOrdersStorage;

function getFallbackFilePath(): string {
  const envOverride = process.env.ORVA_FALLBACK_ORDERS_PATH?.trim();
  if (envOverride) {
    return path.resolve(envOverride);
  }
  const cwd = process.cwd();
  const projectRoot = fs.existsSync(path.join(cwd, 'src', 'data'))
    ? cwd
    : fs.existsSync(path.join(cwd, 'orvastore_project', 'src', 'data'))
      ? path.join(cwd, 'orvastore_project')
      : cwd;

  if (process.env.NODE_ENV === 'development') {
    return path.join(projectRoot, '.next-dev', 'dev-orders.json');
  }

  return path.join(projectRoot, 'src', 'data', 'fallback-orders.json');
}

export function getStoredFallbackOrders(): FallbackOrderRecord[] {
  const filePath = getFallbackFilePath();
  try {
    if (fs.existsSync(filePath)) {
      const data = fs.readFileSync(filePath, 'utf-8');
      if (data.trim()) {
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed)) {
          globalForOrders.__fallbackOrdersStore = parsed;
          return parsed;
        }
      }
    }
  } catch (err) {
    console.warn('[Orders Store File Read Error]:', err);
  }

  if (Array.isArray(globalForOrders.__fallbackOrdersStore)) {
    return globalForOrders.__fallbackOrdersStore;
  }

  return [];
}

export function saveAllFallbackOrders(orders: FallbackOrderRecord[]): void {
  globalForOrders.__fallbackOrdersStore = orders;
  const filePath = getFallbackFilePath();
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const content = orders.length === 0 ? '[]\n' : JSON.stringify(orders, null, 2) + '\n';
    fs.writeFileSync(filePath, content, 'utf-8');
  } catch (err) {
    console.warn('[Orders Store File Write Error]:', err);
  }
}

export function saveFallbackOrder(order: FallbackOrderRecord): void {
  const orders = getStoredFallbackOrders();
  const existingIdx = orders.findIndex(
    (o) => (o.id && o.id === order.id) || (o.orderNumber && o.orderNumber === order.orderNumber)
  );
  if (existingIdx >= 0) {
    orders[existingIdx] = order;
  } else {
    orders.unshift(order);
  }
  saveAllFallbackOrders(orders);
}

export const fallbackOrdersStore: FallbackOrderRecord[] = new Proxy([] as FallbackOrderRecord[], {
  get(_target, prop) {
    const list = getStoredFallbackOrders();
    if (prop === 'length') return list.length;
    if (prop === Symbol.iterator) return list[Symbol.iterator].bind(list);
    if (prop === 'push') {
      return (...items: FallbackOrderRecord[]) => {
        for (const item of items) {
          saveFallbackOrder(item);
        }
        return getStoredFallbackOrders().length;
      };
    }
    if (prop === 'unshift') {
      return (...items: FallbackOrderRecord[]) => {
        for (const item of items) {
          saveFallbackOrder(item);
        }
        return getStoredFallbackOrders().length;
      };
    }
    const val = (list as any)[prop];
    if (typeof val === 'function') {
      return val.bind(list);
    }
    return val;
  },
  set(_target, prop, value) {
    const list = getStoredFallbackOrders();
    (list as any)[prop] = value;
    saveAllFallbackOrders(list);
    return true;
  },
  has(_target, prop) {
    const list = getStoredFallbackOrders();
    return prop in list;
  },
  ownKeys(_target) {
    const list = getStoredFallbackOrders();
    return Reflect.ownKeys(list);
  },
  getOwnPropertyDescriptor(_target, prop) {
    const list = getStoredFallbackOrders();
    return Reflect.getOwnPropertyDescriptor(list, prop);
  },
});

export function generateOrderNumber(): string {
  const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let randomHex = '';
  for (let i = 0; i < 4; i++) {
    randomHex += chars[crypto.randomInt(0, chars.length)];
  }
  return `ORV-${dateStr}-${randomHex}`;
}
