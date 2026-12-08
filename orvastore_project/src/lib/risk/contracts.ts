import { z } from "zod";

export const RiskLevelSchema = z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);
export type RiskLevel = z.infer<typeof RiskLevelSchema>;

export const RiskDispositionSchema = z.enum(["ALLOW", "SPAM", "BLOCK"]);
export type RiskDisposition = z.infer<typeof RiskDispositionSchema>;

export const CustomerTrustStatusSchema = z.enum(["NEUTRAL", "TRUSTED_BUYER", "WATCHLIST", "BLOCKED"]);
export type CustomerTrustStatus = z.infer<typeof CustomerTrustStatusSchema>;

export const BehavioralSignalsSchema = z.object({
  deviceId: z
    .string()
    .trim()
    .max(128)
    .regex(/^[A-Za-z0-9_.:-]*$/)
    .optional(),
  formFillDurationMs: z.number().int().min(0).max(86_400_000).optional(),
  pageDwellMs: z.number().int().min(0).max(86_400_000).optional(),
  keystrokeCount: z.number().int().min(0).max(50_000).optional(),
  pointerOrScrollCount: z.number().int().min(0).max(100_000).optional(),
  namePasted: z.boolean().optional(),
  phonePasted: z.boolean().optional(),
  phoneChangeCount: z.number().int().min(0).max(1_000).optional(),
  ttclid: z.string().trim().max(2048).optional(),
  ttp: z.string().trim().max(255).optional(),
});

export type BehavioralSignals = z.infer<typeof BehavioralSignalsSchema>;

export interface OrderRiskAssessment {
  score: number;
  level: RiskLevel;
  decision: RiskDisposition;
  isSpam: boolean;
  wilayaWarning: boolean;
  wilayaDeliveryRate: number | null;
  wilayaReturnedOrders: number;
  wilayaOutcomesCount: number;
  reasons: string[];
  telegramWarningLine: string | null;
  clientIpHash: string | null;
  deviceId: string | null;
  behavioralSignals: BehavioralSignals | null;
}

export const SpamAiJudgmentSchema = z.enum(["SPAM", "SUSPICIOUS", "ALLOW"]);
export type SpamAiJudgment = z.infer<typeof SpamAiJudgmentSchema>;

export const SpamAiReportSchema = z.object({
  summary: z.string(),
  reasons: z.array(z.string()),
  recommendation: z.string(),
});
export type SpamAiReport = z.infer<typeof SpamAiReportSchema>;

export const RiskOrderMutationActionSchema = z.enum([
  "MOVE_TO_ORDERS",
  "MOVE_TO_SPAMS",
  "BLOCK_SENDER",
  "TRUST_SENDER",
  "TRUST",
  "BLOCK",
  "UNBLOCK",
  "ARCHIVE_FAKE_ORDER",
  "UNARCHIVE",
  "UNARCHIVE_FAKE_ORDER",
]);

export type RiskOrderMutationAction = z.infer<typeof RiskOrderMutationActionSchema>;

export const RiskOrderMutationInputSchema = z.object({
  action: RiskOrderMutationActionSchema,
  reason: z.string().trim().max(240).optional(),
});

export type RiskOrderMutationInput = z.infer<typeof RiskOrderMutationInputSchema>;

export const SpamsListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  level: z.enum(["ALL", "MEDIUM", "HIGH", "CRITICAL"]).default("ALL"),
  search: z.string().trim().max(120).optional(),
  section: z.enum(["active", "archived"]).default("active"),
});

export type SpamsListQuery = z.infer<typeof SpamsListQuerySchema>;

export interface ApiErrorEnvelope {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface SpamQuarantineItem {
  orderId: string;
  createdAt: string;
  customerName: string;
  phone: string;
  wilaya: string;
  commune: string;
  productName: string;
  totalDzd: number;
  status: string;
  riskScore: number;
  riskLevel: RiskLevel;
  riskDecision: RiskDisposition;
  riskReasons: string[];
  wilayaWarning: boolean;
  wilayaDeliveryRate: number | null;
  aiRiskVerdict: string | null;
  aiJudgment: SpamAiJudgment | null;
  aiReport: SpamAiReport | null;
  fakeOrderArchived: boolean;
  deviceId: string | null;
  behavioralSignals: BehavioralSignals | null;
  attributionSource: string | null;
}

export interface SpamsListResponse {
  success: true;
  data: SpamQuarantineItem[];
  summary: {
    totalSpams: number;
    blockedSignalsCount: number;
    criticalCount: number;
    todaySpamsCount: number;
  };
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
}

export interface RiskOrderMutationResponse {
  success: true;
  data: {
    orderId: string;
    isSpam: boolean;
    riskScore: number;
    riskLevel: RiskLevel;
    riskDecision: RiskDisposition;
    leadSignalDispatched: boolean;
  };
}

export interface RiskAiVerdictResponse {
  success: true;
  data: {
    orderId: string;
    verdict: string;
    judgment: SpamAiJudgment;
    report: SpamAiReport;
  };
}
