import {
  VND_AMOUNT_REGEX,
  type AuctionState,
  type BidAvailability,
  type DisplayState,
  type ErrorCode,
  type VndAmount,
} from "@auction/contracts";

export const PILOT_MAX_VND = 1_000_000_000_000n;

export function parseVndAmount(raw: string): bigint | null {
  if (!VND_AMOUNT_REGEX.test(raw)) return null;
  const val = BigInt(raw);
  if (val < 1n || val > PILOT_MAX_VND) return null;
  return val;
}

export function formatVnd(amount: string | bigint | number): string {
  const num = typeof amount === "bigint" ? amount : BigInt(amount);
  return `${num.toLocaleString("vi-VN")} đ`;
}

export function computeNextMinimum(
  startPrice: bigint,
  increment: bigint,
  currentPrice: bigint | null,
): bigint | null {
  const nextMin = currentPrice === null ? startPrice : currentPrice + increment;
  if (nextMin > PILOT_MAX_VND) return null;
  return nextMin;
}

export interface AuctionTimingInput {
  state: AuctionState;
  startsAt: Date;
  endsAt: Date;
  now: Date;
  startPrice: bigint;
  increment: bigint;
  currentPrice: bigint | null;
}

export function computeDisplayAndAvailability(input: AuctionTimingInput): {
  displayState: DisplayState;
  bidAvailability: BidAvailability;
  minimum: VndAmount | null;
} {
  const { state, startsAt, endsAt, now, startPrice, increment, currentPrice } = input;

  if (state === "draft") {
    return { displayState: "draft", bidAvailability: "NOT_AVAILABLE", minimum: null };
  }
  if (state === "review") {
    return { displayState: "review", bidAvailability: "NOT_AVAILABLE", minimum: null };
  }
  if (state === "sold") {
    return { displayState: "sold", bidAvailability: "AUCTION_CLOSED", minimum: null };
  }
  if (state === "expired") {
    return { displayState: "expired", bidAvailability: "AUCTION_CLOSED", minimum: null };
  }
  if (state === "cancelled") {
    return { displayState: "cancelled", bidAvailability: "CANCELLED", minimum: null };
  }

  // state === "approved"
  if (now.getTime() < startsAt.getTime()) {
    return { displayState: "scheduled", bidAvailability: "NOT_STARTED", minimum: null };
  }
  if (now.getTime() >= endsAt.getTime()) {
    return { displayState: "closing", bidAvailability: "AUCTION_CLOSED", minimum: null };
  }

  const nextMin = computeNextMinimum(startPrice, increment, currentPrice);
  if (nextMin === null) {
    return { displayState: "live", bidAvailability: "LIMIT_REACHED", minimum: null };
  }

  return {
    displayState: "live",
    bidAvailability: "OPEN",
    minimum: nextMin.toString() as VndAmount,
  };
}

export interface BidValidationContext {
  state: AuctionState;
  startsAt: Date;
  endsAt: Date;
  now: Date;
  sellerId: string;
  actorId: string;
  leadingBidderId: string | null;
  startPrice: bigint;
  increment: bigint;
  currentPrice: bigint | null;
  bidAmountRaw: string;
}

export type BidValidationResult =
  | { ok: true; amount: bigint }
  | { ok: false; httpStatus: number; code: ErrorCode; message: string; minimum?: VndAmount };

export function validateBidPlacement(ctx: BidValidationContext): BidValidationResult {
  const amount = parseVndAmount(ctx.bidAmountRaw);
  if (amount === null) {
    return {
      ok: false,
      httpStatus: 422,
      code: "INVALID_INPUT",
      message: "Số tiền đặt phải là số nguyên từ 1 đến 1.000.000.000.000 VND.",
    };
  }

  if (ctx.actorId === ctx.sellerId) {
    return {
      ok: false,
      httpStatus: 403,
      code: "FORBIDDEN",
      message: "Chủ phiên đấu giá không được tự đặt giá cho món hàng của mình.",
    };
  }

  if (ctx.state !== "approved") {
    return {
      ok: false,
      httpStatus: 409,
      code: "AUCTION_CLOSED",
      message: "Phiên đấu giá hiện không mở nhận giá.",
    };
  }

  if (ctx.now.getTime() < ctx.startsAt.getTime()) {
    return {
      ok: false,
      httpStatus: 409,
      code: "NOT_STARTED",
      message: "Phiên đấu giá chưa đến giờ mở.",
    };
  }

  if (ctx.now.getTime() >= ctx.endsAt.getTime()) {
    return {
      ok: false,
      httpStatus: 409,
      code: "AUCTION_CLOSED",
      message: "Phiên đấu giá đã đóng.",
    };
  }

  if (ctx.leadingBidderId !== null && ctx.actorId === ctx.leadingBidderId) {
    return {
      ok: false,
      httpStatus: 409,
      code: "ALREADY_LEADING",
      message: "Bạn đang là người dẫn đầu hiện tại.",
    };
  }

  const nextMin = computeNextMinimum(ctx.startPrice, ctx.increment, ctx.currentPrice);
  if (nextMin === null) {
    return {
      ok: false,
      httpStatus: 409,
      code: "LIMIT_REACHED",
      message: "Giá phiên đấu giá đã đạt trần giới hạn Pilot.",
    };
  }

  if (amount < nextMin) {
    return {
      ok: false,
      httpStatus: 422,
      code: "BID_TOO_LOW",
      message: `Giá đặt tối thiểu hiện tại là ${formatVnd(nextMin)}.`,
      minimum: nextMin.toString() as VndAmount,
    };
  }

  return { ok: true, amount };
}

export function canModerateAuction(actorId: string, sellerId: string): boolean {
  return actorId !== sellerId;
}
