/**
 * Lightweight chainable DB client mock for unit tests migrating off HTTP /rest/v1/ fetch interception.
 */

class MockCompatQueryBuilder implements PromiseLike<{ data: unknown; error: unknown }> {
  private mode: "select" | "insert" | "upsert" | "update" | "delete" = "select";
  private rowMode: "many" | "single" | "maybeSingle" = "many";

  constructor(
    private readonly options?: {
      shouldFailWrite?: () => boolean;
      errorMessage?: string;
      errorCode?: string;
    },
  ) {}

  select(): this {
    return this;
  }
  insert(): this {
    this.mode = "insert";
    return this;
  }
  upsert(): this {
    this.mode = "upsert";
    return this;
  }
  update(): this {
    this.mode = "update";
    return this;
  }
  delete(): this {
    this.mode = "delete";
    return this;
  }
  eq(): this {
    return this;
  }
  neq(): this {
    return this;
  }
  gt(): this {
    return this;
  }
  gte(): this {
    return this;
  }
  lt(): this {
    return this;
  }
  lte(): this {
    return this;
  }
  like(): this {
    return this;
  }
  ilike(): this {
    return this;
  }
  is(): this {
    return this;
  }
  in(): this {
    return this;
  }
  not(): this {
    return this;
  }
  or(): this {
    return this;
  }
  order(): this {
    return this;
  }
  limit(): this {
    return this;
  }
  range(): this {
    return this;
  }
  single(): this {
    this.rowMode = "single";
    return this;
  }
  maybeSingle(): this {
    this.rowMode = "maybeSingle";
    return this;
  }

  // biome-ignore lint/suspicious/noThenProperty: Implements PromiseLike<DbResponse> for chainable query awaits.
  then<TResult1 = { data: unknown; error: unknown }, TResult2 = never>(
    onfulfilled?: ((value: { data: unknown; error: unknown }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    let result: { data: unknown; error: unknown };
    if (this.mode !== "select" && this.options?.shouldFailWrite?.()) {
      result = {
        data: null,
        error: {
          message: this.options.errorMessage ?? "Simulated database connection timeout (PGRST000)",
          code: this.options.errorCode ?? "PGRST000",
        },
      };
    } else if (this.mode === "select") {
      result = {
        data: this.rowMode === "many" ? [] : null,
        error: null,
      };
    } else {
      const row = { id: "mock-compat-row-id" };
      result = {
        data: this.rowMode === "many" ? [row] : row,
        error: null,
      };
    }
    return Promise.resolve(result).then(onfulfilled ?? undefined, onrejected ?? undefined);
  }
}

export function createRestCompatMockDb(options?: {
  shouldFailWrite?: () => boolean;
  errorMessage?: string;
  errorCode?: string;
}) {
  return {
    from(_table: string) {
      return new MockCompatQueryBuilder(options);
    },
  };
}
