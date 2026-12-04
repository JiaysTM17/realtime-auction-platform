import { z } from "zod";

export const VND_AMOUNT_REGEX = /^([1-9][0-9]{0,11}|1000000000000)$/;
export const VndAmountSchema = z
  .string()
  .regex(VND_AMOUNT_REGEX, "Số tiền VND phải là chuỗi số nguyên từ 1 đến 1.000.000.000.000");

export type VndAmount = z.infer<typeof VndAmountSchema>;

export const AccountRoleSchema = z.enum(["member", "moderator", "operations", "admin"]);
export type AccountRole = z.infer<typeof AccountRoleSchema>;

export const AccountStatusSchema = z.enum(["invited", "active", "locked"]);
export type AccountStatus = z.infer<typeof AccountStatusSchema>;

export const AuctionStateSchema = z.enum([
  "draft",
  "review",
  "approved",
  "sold",
  "expired",
  "cancelled",
]);
export type AuctionState = z.infer<typeof AuctionStateSchema>;

export const DisplayStateSchema = z.enum([
  "draft",
  "review",
  "scheduled",
  "live",
  "closing",
  "sold",
  "expired",
  "cancelled",
]);
export type DisplayState = z.infer<typeof DisplayStateSchema>;

export const BidAvailabilitySchema = z.enum([
  "NOT_AVAILABLE",
  "NOT_STARTED",
  "OPEN",
  "LIMIT_REACHED",
  "AUCTION_CLOSED",
  "CANCELLED",
]);
export type BidAvailability = z.infer<typeof BidAvailabilitySchema>;

export const OrderStatusSchema = z.enum(["new", "completed", "cancelled"]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const ErrorCodeSchema = z.enum([
  "INVALID_INPUT",
  "BID_TOO_LOW",
  "AUTH_REQUIRED",
  "FORBIDDEN",
  "NOT_FOUND",
  "AUCTION_CLOSED",
  "LIMIT_REACHED",
  "NOT_STARTED",
  "ALREADY_LEADING",
  "VERSION_CONFLICT",
  "KEY_REUSED",
  "BIDDING_FROZEN",
  "RATE_LIMITED",
  "TEMPORARY_FAILURE",
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ErrorResponseSchema = z.object({
  error: z.object({
    code: ErrorCodeSchema,
    message: z.string(),
    minimum: VndAmountSchema.optional(),
    fields: z.record(z.string()).optional(),
    correlationId: z.string(),
  }),
});
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

export const AuctionSnapshotSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string(),
  sellerAlias: z.string(),
  version: z.number().int().min(1),
  state: AuctionStateSchema,
  displayState: DisplayStateSchema,
  startPrice: VndAmountSchema,
  increment: VndAmountSchema,
  currentPrice: VndAmountSchema.nullable(),
  leadingBidId: z.string().uuid().nullable(),
  minimum: VndAmountSchema.nullable(),
  bidAvailability: BidAvailabilitySchema,
  publicCancelReason: z.string().nullable(),
  imageIds: z.array(z.string().uuid()),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  serverTime: z.string().datetime(),
});
export type AuctionSnapshot = z.infer<typeof AuctionSnapshotSchema>;

export const BidRecordSchema = z.object({
  bidId: z.string().uuid(),
  bidderAlias: z.string(),
  amount: VndAmountSchema,
  version: z.number().int().min(2),
  acceptedAt: z.string().datetime(),
});
export type BidRecord = z.infer<typeof BidRecordSchema>;

export const PlaceBidInputSchema = z.object({
  amount: VndAmountSchema,
});
export type PlaceBidInput = z.infer<typeof PlaceBidInputSchema>;

export const PlaceBidResponseSchema = z.object({
  bidId: z.string().uuid(),
  amount: VndAmountSchema,
  version: z.number().int().min(2),
  acceptedAt: z.string().datetime(),
});
export type PlaceBidResponse = z.infer<typeof PlaceBidResponseSchema>;

export const OrderRecordSchema = z.object({
  id: z.string().uuid(),
  auctionId: z.string().uuid(),
  winningBidId: z.string().uuid(),
  buyerId: z.string().uuid(),
  sellerId: z.string().uuid(),
  finalAmount: VndAmountSchema,
  status: OrderStatusSchema,
  resolveReason: z.string().nullable(),
  version: z.number().int().min(1),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type OrderRecord = z.infer<typeof OrderRecordSchema>;

export const ModerationInputSchema = z.object({
  action: z.enum(["approve", "return", "cancel"]),
  expectedVersion: z.number().int().min(1),
  reason: z.string().optional(),
  publicReason: z.string().optional(),
});
export type ModerationInput = z.infer<typeof ModerationInputSchema>;

export const ResolveOrderInputSchema = z.object({
  action: z.enum(["complete", "cancel"]),
  reason: z.string().min(5, "Lý do xử lý đơn tối thiểu 5 ký tự"),
  expectedVersion: z.number().int().min(1),
});
export type ResolveOrderInput = z.infer<typeof ResolveOrderInputSchema>;

export interface SseAuctionUpdatedPayload {
  id: string;
  version: number;
  state: AuctionState;
  displayState: DisplayState;
  currentPrice: VndAmount | null;
  leadingBidId: string | null;
  minimum: VndAmount | null;
  bidAvailability: BidAvailability;
  publicCancelReason: string | null;
  latestBid?: BidRecord;
}
