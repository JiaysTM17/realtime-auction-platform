# Nền tảng Đấu giá & Sàn giao dịch Thời gian thực (Real-Time Auction Platform)

![Status](https://img.shields.io/badge/Status-Pre--Code%20Baseline%20v3.1-black)
![Architecture](https://img.shields.io/badge/Architecture-Modular%20Monolith%20%2B%20Worker-black)
![Database](https://img.shields.io/badge/Database-PostgreSQL%2016%2B%20(PITR)-black)
![Realtime](https://img.shields.io/badge/Realtime-SSE%20%2B%20Redis%20Pub%2FSub-black)
![Contract](https://img.shields.io/badge/API-OpenAPI%203.1.0-black)

> **Hồ sơ Thiết kế Kỹ thuật, Kiến trúc Hệ thống & Kế hoạch Triển khai Toàn diện (Từ A đến Z)** cho dự án web **Nền tảng Đấu giá & Sàn giao dịch Thời gian thực** — được kiểm toán và chuẩn hóa trước khi viết dòng mã nguồn đầu tiên (`Pre-Code Baseline v3.1`).

---

## 1. Ý tưởng Dự án & Phạm vi Giai đoạn Pilot

Dự án xây dựng nền tảng web đấu giá trực tuyến thời gian thực hoạt động theo mô hình **chỉ giao dịch qua đấu giá (100% Auction-Only)**. Trong giai đoạn **Pilot (thử nghiệm có kiểm soát)**, hệ thống phục vụ nhóm thành viên được mời với hàng mẫu, mỗi phiên bán duy nhất một món hàng, tối đa một người thắng và tạo ra một đơn hàng mô phỏng để đối soát.

### Mục tiêu Cốt lõi
1. **Minh bạch phân xử & Đồng thời tuyệt đối:** Mọi tranh chấp đặt giá ở cùng một mili-giây đều được tuần tự hóa tại PostgreSQL; tuyệt đối không ghi trùng, không sai người thắng.
2. **Trải nghiệm Thời gian thực Tin cậy:** Cập nhật giá tức thì qua Server-Sent Events (SSE), tự động phát hiện hụt gói tin, chống lùi phiên bản (`anti-rollback`) và phân biệt rạch ròi giữa *"Đã ghi nhận giá"*, *"Đang dẫn đầu"* và *"Đã thắng"*.
3. **Thước đo Thành công Pilot:** Đạt **CSAT >= 90%** (tối thiểu 30 phản hồi hợp lệ đạt mức 4–5/5 điểm) và **đối soát 100% phiên đã bán khớp 1-1 với đơn hàng**.

---

## 2. Kiến trúc Hệ thống & Quy trình Kỹ thuật Cốt lõi

Hệ thống áp dụng kiến trúc **Modular Monolith** viết bằng **TypeScript (Node.js LTS + Fastify)** kết hợp **React + TypeScript (Vite)** cho Frontend, **PostgreSQL 16+** làm nguồn chân lý duy nhất (Single Source of Truth) và tiến trình nền **Dedicated Worker** tách biệt nhưng dùng chung `packages/domain` & `packages/contracts`.

```mermaid
flowchart LR
    Client["Trình duyệt (React + TS)"] -- "HTTPS REST (Đặt giá / Quản trị)" --> LB["Nginx / Reverse Proxy (TLS)"]
    Client -- "HTTPS SSE (GET /v1/auctions/:id/events)" --> LB
    LB --> API["apps/api (Fastify HTTP + SSE Gateway)"]
    API -- "READ COMMITTED + FOR UPDATE" --> PG[("PostgreSQL 16+ Primary (PITR)")]
    API -- "Upload / Serve Ảnh (sharp xóa EXIF)" --> S3[("S3-Compatible Storage")]
    Worker["apps/worker (Settlement + Outbox Relay)"] -- "FOR UPDATE SKIP LOCKED" --> PG
    Worker -- "Publish auction.updated" --> Redis[("Redis 7+ Pub/Sub")]
    Redis -- "Fan-out tới các Gateway" --> API
```

### Quy trình Xử lý Lệnh Đặt giá (`POST /v1/auctions/{id}/bids`)
Toàn bộ luồng xử lý diễn ra trong **1 Transaction duy nhất** với mức cô lập **`READ COMMITTED`** (tuyệt đối không gọi I/O mạng bên trong khóa DB):

1. **Kiểm tra Đầu vào & Cờ Khẩn cấp:** Xác thực session cookie (`HttpOnly`, `Secure`, `SameSite=Lax`), kiểm tra `X-CSRF-Token`, Rate Limit theo `(actor_id, auction_id)` & IP, và kiểm tra `system_flag.bidding_frozen = false`.
2. **Idempotency Lock (`command_result`):** `INSERT ... ON CONFLICT (actor_id, idempotency_key) DO NOTHING`. Nếu đã tồn tại: khớp `request_hash` thì trả lại đúng kết quả cũ (kể cả sau khi phiên đóng); khác `request_hash` trả `409 KEY_REUSED`.
3. **Pessimistic Row Lock (`auction`):** `SELECT ... FROM auction WHERE id = $1 FOR UPDATE`. Vì dùng `READ COMMITTED`, giao dịch chờ khóa thứ hai sẽ đọc lại đúng hàng `auction` mới nhất sau khi giao dịch trước commit và trả lỗi nghiệp vụ `422 BID_TOO_LOW` kèm `minimum` mới (tránh lỗi `40001 serialization failure`).
4. **Phân xử Thời gian Thực (`clock_timestamp()`):** Đọc `clock_timestamp()` **sau khi lấy được khóa hàng** để xét cửa sổ `[starts_at, ends_at)` và lưu `accepted_at`.
5. **Ghi Nhận & Outbox:** Lấy/tạo bí danh ẩn danh theo phiên (`auction_alias`), ghi `bid` (tăng `version`), cập nhật `auction.leading_bid_id`, ghi sự kiện công khai vào `outbox`, lưu `command_result` và `COMMIT`.

### Máy trạng thái Phiên đấu giá (State Machine)

```mermaid
stateDiagram-v2
    [*] --> draft: Người bán tạo nháp
    draft --> review: Gửi duyệt (đủ trường + >=1 ảnh ready)
    review --> draft: Kiểm duyệt trả về / Người bán rút về
    review --> approved: Kiểm duyệt viên khác chủ duyệt (khóa nội dung & lịch)
    approved --> cancelled: Kiểm duyệt hủy trước ends_at (giữ bid, 0 đơn)
    approved --> sold: Worker chốt sau ends_at (có bid -> tạo 1 trade_order)
    approved --> expired: Worker chốt sau ends_at (0 bid -> hết hạn)
```

---

## 3. Bộ Công nghệ, Phần mềm & Kỹ thuật Áp dụng

| Nhóm | Công nghệ / Công cụ | Vai trò & Kỹ thuật Chuyên sâu |
| :--- | :--- | :--- |
| **Frontend** | React 18/19, TypeScript (Strict), Vite, TanStack Query, `EventSource`, Zod | Anti-rollback version SSE, gap detection, 5 vùng màn hình đấu giá chống nhầm trạng thái, chuẩn trợ năng **WCAG 2.2 AA** (NVDA + Keyboard-only). |
| **Backend & Worker** | Node.js LTS (20/22), TypeScript, Fastify, `pg` (node-postgres), `sharp`, `pino`, `argon2` | SQL tường minh, kiểm tra magic bytes & xóa EXIF/GPS ảnh, log JSON ẩn dữ liệu nhạy cảm (`correlationId`), `FOR UPDATE SKIP LOCKED`. |
| **Database & Cache** | PostgreSQL 16+ (PITR / WAL archiving), `node-pg-migrate`, Redis 7+ (Pub/Sub) | 12 bảng chuẩn, khóa ngoại kép `DEFERRABLE INITIALLY DEFERRED` cho `leading_bid_id`, `LATERAL JOIN` chống N+1 (`<= 3` queries), keyset cursor pagination. |
| **DevOps & Proxy** | Docker Engine / Compose, Nginx, Prometheus, Grafana, S3 / MinIO | Nginx `proxy_buffering off` cho SSE, 6 cổng CI/CD tự động, migration tương thích ngược, cờ dừng khẩn cấp `bidding_frozen`. |
| **QA, Load & A11y** | Vitest, Playwright, k6, NVDA | Kiểm thử tích hợp `A01–A14` & `Fixture F` trên PostgreSQL thật; tải k6 **500 SSE + 20 bids/s** (`p95 <= 500ms`, SSE `<= 1s`, chốt `<= 5s`). |

---

## 4. Lộ trình Phát triển Dự án & Bàn giao Khách hàng (Từ A đến Z)

![Lộ trình Phát triển Dự án & Bàn giao Khách hàng](assets/roadmap_az.png)

### Tóm tắt Lộ trình 6 Tuần Xây dựng (`T01` – `T10`)
- **Định biên nhân lực:** `48` ngày công kỹ sư cơ sở + `12` ngày dự phòng (`60` ngày công cho 1 BE + 1 FE), `15` ngày QA, `8` ngày PO/Thiết kế, `4` ngày Vận hành.
- **Tuần 1 (`T01–T02`):** Dựng repo, PostgreSQL DDL, OpenAPI, CI/CD & Prototype UX (kịch bản cuốn sách 100k/110k/120k + ngắt mạng).
- **Tuần 2 (`T03–T04`):** Tài khoản mời, CSRF, upload ảnh xóa EXIF, Danh mục cursor, Tạo tin & Hàng chờ duyệt.
- **Tuần 3 (`T05–T06`):** Lõi đặt giá (`FOR UPDATE` + `Idempotency-Key` + `Outbox`) — *Demo tranh giá đồng thời*.
- **Tuần 4 (`T06–T08`):** Luồng SSE real-time, Worker chốt phiên (`SKIP LOCKED`), Đơn mô phỏng & Hủy phiên.
- **Tuần 5 (`T08–T09`):** UI Đơn hàng/Vận hành, WCAG AA, chạy trọn bộ `A01–A14`, `Fixture F`, tải k6 & kiểm tra N+1.
- **Tuần 6 (`T10`):** Diễn tập khôi phục PITR (`RPO <= 5m`, `RTO <= 60m`), UAT, bàn giao Runbook & Ký Go/No-Go mở Pilot.

### Lộ trình Mở rộng Phase 2 (Thương mại hóa sau Pilot)
Sau khi Pilot đạt CSAT >= 90% và đối soát 100%, khách hàng mở rộng theo 5 trụ cột: **eKYC & Pháp lý TMĐT** (Luật 91/2025 & 122/2025) → **Thanh toán & Ký quỹ Escrow** (VNPay/MoMo/VietQR, thu/hoàn cọc) → **Logistics giao nhận** → **Thu phí/Hoa hồng & Hóa đơn điện tử** → **Anti-sniping & Tìm kiếm nâng cao**.

---

## 5. Cấu trúc Thư mục Repository

```text
realtime-auction-platform/
├── README.md                                          # Tổng quan kỹ thuật & điều hướng dự án
├── assets/
│   └── roadmap_az.png                                 # Sơ đồ lộ trình A-Z (300 DPI)
├── contracts/
│   └── openapi.yaml                                   # Hợp đồng HTTP API v1 (OpenAPI 3.1.0)
├── db/
│   └── schema.sql                                     # PostgreSQL 16+ DDL (12 bảng + system_flag)
└── docs/                                              # Bộ 17 tài liệu Word (.docx) chuẩn báo cáo trình duyệt
    ├── HO-SO-CHUAN-BI-DU-AN-TONG-HOP-A-Z.docx         # Hồ sơ tổng hợp A-Z hoàn chỉnh nhất (v3.1)
    ├── README.docx                                    # Điều hướng hồ sơ theo vai trò
    ├── 00-tong-quan-va-phe-duyet/                     # Báo cáo rà soát v3, Phiếu trình D01–D06, Lộ trình bàn giao
    ├── 01-san-pham-va-ux/                             # Đặc tả P01–P06, US01–US10, UX/UI & WCAG 2.2 AA
    ├── 02-kien-truc-va-du-lieu/                       # Kiến trúc, Schema DDL, Công cụ & Kỹ thuật, Quy chuẩn Git/Code
    ├── 03-hop-dong-api-va-su-kien/                    # Hợp đồng OpenAPI v1 & Giao thức SSE
    ├── 04-ke-hoach-va-van-hanh/                       # Kế hoạch 6 tuần, CI/CD & Runbook, Cấu hình môi trường (.env)
    ├── 05-kiem-thu-va-nghiem-thu/                     # Ma trận truy vết, Fixture F, A01–A14 & Kịch bản k6
    └── 99-tai-lieu-goc-docx/                          # Lưu trữ 17 tài liệu phân tích gốc v2.1
```

---

## 6. Mốc Kiểm tra Trước khi Mở Code (`D01` – `D06`)
- Xem chi tiết và ký phê duyệt 6 quyết định khởi động (`D01–D06`) tại `docs/00-tong-quan-va-phe-duyet/02-phieu-trinh-duyet-va-quyet-dinh-D01-D06.docx` hoặc `docs/HO-SO-CHUAN-BI-DU-AN-TONG-HOP-A-Z.docx`.
