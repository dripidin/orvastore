/**
 * ORVA Store — Precision Financial & Currency Engine (`OrvaMoney`)
 *
 * Inspired by Shopify/money: eliminates IEEE-754 floating-point drift by representing
 * amounts as exact integer minor units (`DZD` stored cleanly in centimes/dinars),
 * with Shopify's lossless remainder `allocate()` distribution across order items
 * and EcoDrip multi-currency conversion (`DZD`, `USD`, `EUR`, `TND`, `MAD`, `SAR`).
 */

export type SupportedCurrency = "DZD" | "USD" | "EUR" | "TND" | "MAD" | "SAR";

const CURRENCY_DECIMALS: Record<SupportedCurrency, number> = {
  DZD: 2,
  USD: 2,
  EUR: 2,
  TND: 3,
  MAD: 2,
  SAR: 2,
};

export class OrvaMoney {
  readonly minorUnits: number;
  readonly currency: SupportedCurrency;

  private constructor(minorUnits: number, currency: SupportedCurrency = "DZD") {
    this.minorUnits = Math.round(minorUnits);
    this.currency = currency;
  }

  static zero(currency: SupportedCurrency = "DZD"): OrvaMoney {
    return new OrvaMoney(0, currency);
  }

  static fromMajor(amount: number, currency: SupportedCurrency = "DZD"): OrvaMoney {
    if (!Number.isFinite(amount)) return OrvaMoney.zero(currency);
    const scale = 10 ** CURRENCY_DECIMALS[currency];
    return new OrvaMoney(Math.round(amount * scale), currency);
  }

  static fromDzd(dzd: number): OrvaMoney {
    return OrvaMoney.fromMajor(dzd, "DZD");
  }

  static fromMinor(minorUnits: number, currency: SupportedCurrency = "DZD"): OrvaMoney {
    return new OrvaMoney(Number.isFinite(minorUnits) ? minorUnits : 0, currency);
  }

  private assertSameCurrency(other: OrvaMoney): void {
    if (other.currency !== this.currency) {
      throw new Error(`Currency mismatch: ${this.currency} vs ${other.currency}`);
    }
  }

  toMajor(): number {
    const scale = 10 ** CURRENCY_DECIMALS[this.currency];
    return Math.round((this.minorUnits / scale) * scale) / scale;
  }

  toDzdRounded(): number {
    return Math.round(this.toMajor());
  }

  add(other: OrvaMoney): OrvaMoney {
    this.assertSameCurrency(other);
    return new OrvaMoney(this.minorUnits + other.minorUnits, this.currency);
  }

  subtract(other: OrvaMoney): OrvaMoney {
    this.assertSameCurrency(other);
    return new OrvaMoney(this.minorUnits - other.minorUnits, this.currency);
  }

  multiply(factor: number): OrvaMoney {
    if (!Number.isFinite(factor)) return OrvaMoney.zero(this.currency);
    return new OrvaMoney(Math.round(this.minorUnits * factor), this.currency);
  }

  /**
   * Distributes an amount proportionally without losing a single centime/dinar to rounding.
   * Identical mathematical invariant to Shopify Money#allocate(splits).
   */
  allocate(weights: readonly number[]): OrvaMoney[] {
    if (weights.length === 0) return [];
    const safeWeights = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
    const totalWeight = safeWeights.reduce((sum, w) => sum + w, 0);
    if (totalWeight <= 0) {
      return weights.map(() => OrvaMoney.zero(this.currency));
    }

    const totalMinor = this.minorUnits;
    const isNegative = totalMinor < 0;
    const absMinor = Math.abs(totalMinor);
    const shares = safeWeights.map((w) => Math.floor((absMinor * w) / totalWeight));
    let remainder = absMinor - shares.reduce((sum, s) => sum + s, 0);

    for (let i = 0; i < shares.length && remainder > 0; i += 1) {
      if (safeWeights[i] > 0) {
        shares[i] += 1;
        remainder -= 1;
      }
    }

    return shares.map((s) => new OrvaMoney(isNegative ? -s : s, this.currency));
  }

  /** Converts foreign amount using a frozen rate (e.g., 1 USD = 245 DZD) into exact DZD. */
  convertTo(target: SupportedCurrency, ratePerSourceUnit: number): OrvaMoney {
    if (target === this.currency) return this;
    const safeRate = Number.isFinite(ratePerSourceUnit) && ratePerSourceUnit > 0 ? ratePerSourceUnit : 1;
    return OrvaMoney.fromMajor(this.toMajor() * safeRate, target);
  }

  format(): string {
    if (this.currency === "DZD") {
      return `${new Intl.NumberFormat("fr-DZ").format(this.toDzdRounded())} د.ج`;
    }
    return `${this.toMajor().toFixed(CURRENCY_DECIMALS[this.currency])} ${this.currency}`;
  }
}
