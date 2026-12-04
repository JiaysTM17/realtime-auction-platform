-- ============================================================================
-- Nền tảng Đấu giá & Sàn giao dịch Thời gian thực — PostgreSQL Schema (v3.0)
-- Target Engine: PostgreSQL 16+
-- Quy ước:
--   - Toàn bộ thời gian lưu TIMESTAMPTZ (UTC).
--   - Tiền tệ lưu BIGINT (số nguyên VND, 1 .. 1_000_000_000_000).
--   - Phân xử thời gian đặt giá dùng clock_timestamp() sau khi lấy khóa hàng.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. TÀI KHOẢN, PHIÊN ĐĂNG NHẬP & MỜI THÀNH VIÊN
-- ----------------------------------------------------------------------------
CREATE TABLE account (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    login_id        VARCHAR(120) NOT NULL UNIQUE, -- email hoặc mã định danh mời
    display_name    VARCHAR(120) NOT NULL,
    password_hash   TEXT,                         -- NULL khi mới ở trạng thái invited
    role            VARCHAR(20) NOT NULL CHECK (role IN ('member', 'moderator', 'operations', 'admin')),
    status          VARCHAR(20) NOT NULL CHECK (status IN ('invited', 'active', 'locked')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE invite_token (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id      UUID NOT NULL REFERENCES account(id) ON DELETE CASCADE,
    token_hash      TEXT NOT NULL UNIQUE,
    expires_at      TIMESTAMPTZ NOT NULL,
    used_at         TIMESTAMPTZ,
    revoked_at      TIMESTAMPTZ,
    created_by      UUID NOT NULL REFERENCES account(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE password_reset_token (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id      UUID NOT NULL REFERENCES account(id) ON DELETE CASCADE,
    token_hash      TEXT NOT NULL UNIQUE,
    expires_at      TIMESTAMPTZ NOT NULL,
    used_at         TIMESTAMPTZ,
    issued_by       UUID NOT NULL REFERENCES account(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE user_session (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id      UUID NOT NULL REFERENCES account(id) ON DELETE CASCADE,
    token_hash      TEXT NOT NULL UNIQUE,
    csrf_secret     TEXT NOT NULL,
    expires_at      TIMESTAMPTZ NOT NULL,
    revoked_at      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    last_seen_at    TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX idx_user_session_account_active
    ON user_session(account_id)
    WHERE revoked_at IS NULL;

-- ----------------------------------------------------------------------------
-- 2. PHIÊN ĐẤU GIÁ, ẢNH & BÍ DANH THEO PHIÊN
-- ----------------------------------------------------------------------------
CREATE TABLE auction (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seller_id       UUID NOT NULL REFERENCES account(id),
    title           VARCHAR(120),                 -- Cho phép NULL khi draft; bắt buộc khi submit
    description     TEXT,
    start_price     BIGINT CHECK (start_price IS NULL OR (start_price >= 1 AND start_price <= 1000000000000)),
    increment       BIGINT CHECK (increment IS NULL OR (increment >= 1 AND increment <= 1000000000000)),
    starts_at       TIMESTAMPTZ,
    ends_at         TIMESTAMPTZ,
    state           VARCHAR(20) NOT NULL DEFAULT 'draft'
                    CHECK (state IN ('draft', 'review', 'approved', 'sold', 'expired', 'cancelled')),
    leading_bid_id  UUID,                         -- Ràng buộc FK kép tới bid(auction_id, id) bên dưới
    version         INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    return_reason   TEXT,                         -- Lý do trả về từ kiểm duyệt
    public_cancel_reason TEXT,                    -- Lý do hủy công khai đã biên tập
    created_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT chk_auction_schedule
        CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at),
    CONSTRAINT chk_auction_ready_fields
        CHECK (
            state = 'draft' OR (
                title IS NOT NULL AND char_length(trim(title)) >= 5
                AND description IS NOT NULL AND char_length(trim(description)) >= 20
                AND start_price IS NOT NULL
                AND increment IS NOT NULL
                AND starts_at IS NOT NULL
                AND ends_at IS NOT NULL
            )
        )
);

-- Chỉ mục cho worker chốt phiên & danh mục phân trang cursor
CREATE INDEX idx_auction_settlement
    ON auction(state, ends_at)
    WHERE state = 'approved';

CREATE INDEX idx_auction_catalog_cursor
    ON auction(state, ends_at ASC, id ASC);

CREATE INDEX idx_auction_seller_cursor
    ON auction(seller_id, created_at DESC, id DESC);

CREATE TABLE image (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id        UUID NOT NULL REFERENCES account(id),
    auction_id      UUID REFERENCES auction(id) ON DELETE SET NULL,
    sort_order      SMALLINT NOT NULL DEFAULT 0,
    object_key      TEXT NOT NULL UNIQUE,
    mime_type       VARCHAR(32) NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png')),
    size_bytes      INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
    status          VARCHAR(20) NOT NULL DEFAULT 'ready'
                    CHECK (status IN ('pending', 'ready', 'deleted')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX idx_image_auction_order
    ON image(auction_id, sort_order ASC, id ASC)
    WHERE auction_id IS NOT NULL AND status = 'ready';

CREATE INDEX idx_image_orphan_cleanup
    ON image(created_at)
    WHERE auction_id IS NULL AND status != 'deleted';

CREATE TABLE auction_alias (
    auction_id      UUID NOT NULL REFERENCES auction(id) ON DELETE CASCADE,
    bidder_id       UUID NOT NULL REFERENCES account(id),
    alias_label     VARCHAR(32) NOT NULL,         -- Vd: "Người đấu #A3F1"
    PRIMARY KEY (auction_id, bidder_id),
    UNIQUE (auction_id, alias_label)
);

-- ----------------------------------------------------------------------------
-- 3. LỊCH SỬ ĐẶT GIÁ (BẤT BIẾN) & RÀNG BUỘC KÉP LEADING BID
-- ----------------------------------------------------------------------------
CREATE TABLE bid (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auction_id      UUID NOT NULL REFERENCES auction(id),
    bidder_id       UUID NOT NULL REFERENCES account(id),
    amount          BIGINT NOT NULL CHECK (amount >= 1 AND amount <= 1000000000000),
    version         INTEGER NOT NULL CHECK (version >= 2),
    accepted_at     TIMESTAMPTZ NOT NULL,         -- Ghi từ clock_timestamp() sau khóa hàng
    UNIQUE (auction_id, id),
    UNIQUE (auction_id, version)
);

CREATE INDEX idx_bid_history_cursor
    ON bid(auction_id, version DESC);

-- Ngăn tuyệt đối việc gán nhầm leading_bid_id từ phiên khác
ALTER TABLE auction
    ADD CONSTRAINT fk_auction_leading_bid
    FOREIGN KEY (id, leading_bid_id)
    REFERENCES bid(auction_id, id)
    DEFERRABLE INITIALLY DEFERRED;

-- ----------------------------------------------------------------------------
-- 4. ĐƠN HÀNG MÔ PHỎNG (TỐI ĐA 1 ĐƠN / PHIÊN)
-- ----------------------------------------------------------------------------
CREATE TABLE trade_order (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auction_id      UUID NOT NULL UNIQUE REFERENCES auction(id),
    winning_bid_id  UUID NOT NULL,
    buyer_id        UUID NOT NULL REFERENCES account(id),
    seller_id       UUID NOT NULL REFERENCES account(id),
    final_amount    BIGINT NOT NULL CHECK (final_amount >= 1 AND final_amount <= 1000000000000),
    status          VARCHAR(20) NOT NULL DEFAULT 'new'
                    CHECK (status IN ('new', 'completed', 'cancelled')),
    resolve_reason  TEXT,
    version         INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT chk_buyer_not_seller CHECK (buyer_id <> seller_id),
    CONSTRAINT fk_order_winning_bid
        FOREIGN KEY (auction_id, winning_bid_id) REFERENCES bid(auction_id, id)
);

CREATE INDEX idx_order_buyer_cursor ON trade_order(buyer_id, created_at DESC, id DESC);
CREATE INDEX idx_order_seller_cursor ON trade_order(seller_id, created_at DESC, id DESC);

-- ----------------------------------------------------------------------------
-- 5. IDEMPOTENCY, OUTBOX & AUDIT LOG
-- ----------------------------------------------------------------------------
CREATE TABLE command_result (
    actor_id        UUID NOT NULL REFERENCES account(id),
    idempotency_key VARCHAR(128) NOT NULL,
    request_path    VARCHAR(128) NOT NULL,
    request_hash    CHAR(64) NOT NULL,            -- SHA-256 hex của payload chuẩn hóa
    status_code     SMALLINT NOT NULL,
    response_body   JSONB NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (actor_id, idempotency_key)
);

CREATE TABLE outbox (
    id              BIGSERIAL PRIMARY KEY,
    auction_id      UUID NOT NULL REFERENCES auction(id),
    version         INTEGER NOT NULL,
    event_type      VARCHAR(40) NOT NULL,         -- Vd: 'auction.updated'
    payload         JSONB NOT NULL,               -- Chỉ chứa dữ liệu công khai
    created_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    published_at    TIMESTAMPTZ,
    UNIQUE (auction_id, version)
);

CREATE INDEX idx_outbox_unpublished
    ON outbox(id ASC)
    WHERE published_at IS NULL;

CREATE TABLE audit (
    id              BIGSERIAL PRIMARY KEY,
    actor_type      VARCHAR(20) NOT NULL CHECK (actor_type IN ('user', 'system')),
    actor_id        TEXT NOT NULL,                -- UUID user hoặc định danh worker (vd: 'worker-1')
    action          VARCHAR(64) NOT NULL,         -- Vd: 'auction.approve', 'auction.cancel', 'order.resolve'
    entity_type     VARCHAR(32) NOT NULL CHECK (entity_type IN ('account', 'auction', 'trade_order', 'system')),
    entity_id       UUID NOT NULL,
    version_before  INTEGER,
    version_after   INTEGER,
    reason          TEXT,                         -- Lý do nội bộ
    public_reason   TEXT,                         -- Lý do công khai (nếu có)
    correlation_id  VARCHAR(64) NOT NULL,
    metadata        JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX idx_audit_entity ON audit(entity_type, entity_id, created_at DESC);
CREATE INDEX idx_audit_correlation ON audit(correlation_id);

-- ----------------------------------------------------------------------------
-- 6. CỜ VẬN HÀNH KHẨN CẤP (EMERGENCY SWITCH)
-- ----------------------------------------------------------------------------
CREATE TABLE system_flag (
    flag_key        VARCHAR(64) PRIMARY KEY,
    enabled         BOOLEAN NOT NULL DEFAULT FALSE,
    updated_by      UUID REFERENCES account(id),
    reason          TEXT,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

INSERT INTO system_flag (flag_key, enabled, reason)
VALUES ('bidding_frozen', FALSE, 'Khởi tạo mặc định cho Pilot')
ON CONFLICT (flag_key) DO NOTHING;