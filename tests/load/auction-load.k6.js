import http from "k6/http";
import { check, sleep } from "k6";
import { Rate, Trend } from "k6/metrics";

const bidLatency = new Trend("bid_http_duration_ms");
const serverErrorRate = new Rate("http_5xx_errors");

export const options = {
  scenarios: {
    steady_bidding: {
      executor: "constant-arrival-rate",
      rate: 20, // 20 lệnh đặt giá/giây trong 15 phút
      timeUnit: "1s",
      duration: "15m",
      preAllocatedVUs: 50,
      maxVUs: 200,
    },
    closing_burst: {
      executor: "shared-iterations",
      vus: 100,
      iterations: 100, // 100 lệnh đồng thời vào phiên nóng
      startTime: "14m50s",
    },
  },
  thresholds: {
    bid_http_duration_ms: ["p(95)<=500"],
    http_5xx_errors: ["rate<0.005"],
  },
};

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000";
const AUCTION_ID = __ENV.HOT_AUCTION_ID || "00000000-0000-0000-0000-000000000001";
const CSRF_TOKEN = __ENV.CSRF_TOKEN || "test-csrf";

export default function () {
  const key = `k6-${__VU}-${__ITER}-${Date.now()}`;
  const amount = String(100000 + __ITER * 10000);

  const res = http.post(
    `${BASE_URL}/v1/auctions/${AUCTION_ID}/bids`,
    JSON.stringify({ amount }),
    {
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": CSRF_TOKEN,
        "Idempotency-Key": key,
      },
    },
  );

  bidLatency.add(res.timings.duration);
  serverErrorRate.add(res.status >= 500);

  check(res, {
    "status is not 5xx": (r) => r.status < 500,
    "expected 201 or business rejection": (r) => [201, 409, 422, 429].includes(r.status),
  });
  sleep(0.05);
}
