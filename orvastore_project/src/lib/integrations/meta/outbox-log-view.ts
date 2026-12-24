export type MetaOutboxEventFilter = "all" | "Purchase" | "OrderDelivered" | "other";

export type MetaOutboxBucketKey = "Purchase" | "OrderDelivered" | "other";

export interface MetaOutboxRowLike {
  id: string;
  eventName: string;
  eventId: string;
  orderId: string | null;
  status: string;
  attemptCount: number;
  maxAttempts: number;
  httpStatus: number | null;
  metaFbtraceId: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface MetaOutboxLogBucket<T extends MetaOutboxRowLike = MetaOutboxRowLike> {
  key: MetaOutboxBucketKey;
  title: string;
  totalCount: number;
  events: T[];
}

export const DEFAULT_META_OUTBOX_ROWS_PER_TABLE = 20;

/** Classifies an outbox row into one of the three Delivery Log table columns. */
export function classifyMetaOutboxBucket(eventName: string): MetaOutboxBucketKey {
  const clean = eventName.trim();
  if (clean === "Purchase") return "Purchase";
  if (clean === "OrderDelivered") return "OrderDelivered";
  return "other";
}

/**
 * Filters and partitions server-sent Meta CAPI outbox events into 3 event-grouped tables
 * (`Purchase`, `OrderDelivered`, `أحداث أخرى`), showing more than 10 events cleanly.
 */
export function buildMetaOutboxLogBuckets<T extends MetaOutboxRowLike>(
  events: readonly T[],
  options: {
    filter?: MetaOutboxEventFilter;
    limitPerColumn?: number;
  } = {},
): MetaOutboxLogBucket<T>[] {
  const filter = options.filter ?? "all";
  const limit = Math.max(11, Math.min(100, Math.floor(options.limitPerColumn ?? DEFAULT_META_OUTBOX_ROWS_PER_TABLE)));

  const purchase: T[] = [];
  const delivered: T[] = [];
  const other: T[] = [];

  for (const ev of events) {
    const bucket = classifyMetaOutboxBucket(ev.eventName);
    if (bucket === "Purchase") {
      purchase.push(ev);
    } else if (bucket === "OrderDelivered") {
      delivered.push(ev);
    } else {
      other.push(ev);
    }
  }

  const prioritizeAttentionRows = (rows: T[]): T[] => {
    const attention: T[] = [];
    const settled: T[] = [];
    for (const row of rows) {
      if (row.status !== "SENT" && row.status !== "SKIPPED") {
        attention.push(row);
      } else {
        settled.push(row);
      }
    }
    return [...attention, ...settled];
  };

  const orderedPurchase = prioritizeAttentionRows(purchase);
  const orderedDelivered = prioritizeAttentionRows(delivered);
  const orderedOther = prioritizeAttentionRows(other);

  const allBuckets: MetaOutboxLogBucket<T>[] = [
    {
      key: "Purchase",
      title: "Purchase",
      totalCount: orderedPurchase.length,
      events: orderedPurchase.slice(0, limit),
    },
    {
      key: "OrderDelivered",
      title: "OrderDelivered",
      totalCount: orderedDelivered.length,
      events: orderedDelivered.slice(0, limit),
    },
    {
      key: "other",
      title: "أحداث أخرى (Lead / اختبار)",
      totalCount: orderedOther.length,
      events: orderedOther.slice(0, limit),
    },
  ];

  if (filter === "all") return allBuckets;
  return allBuckets.filter((b) => b.key === filter);
}
