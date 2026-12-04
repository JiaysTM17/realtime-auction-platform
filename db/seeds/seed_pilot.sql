-- Seed tài khoản mẫu cho giai đoạn Pilot & Thẩm định T02 (S, M, B, C, O, Admin)
-- Ghi chú: Mật khẩu mẫu khi tạo bằng script dev hoặc reset qua admin; hash scrypt mẫu cho 'PilotPass123!'
INSERT INTO account (id, login_id, display_name, role, status) VALUES
  ('10000000-0000-0000-0000-000000000001', 'seller@pilot.local', 'Người bán Mẫu (S)', 'member', 'active'),
  ('10000000-0000-0000-0000-000000000002', 'mod@pilot.local', 'Kiểm duyệt viên (M)', 'moderator', 'active'),
  ('10000000-0000-0000-0000-000000000003', 'bidder1@pilot.local', 'Người đấu 1 (B)', 'member', 'active'),
  ('10000000-0000-0000-0000-000000000004', 'bidder2@pilot.local', 'Người đấu 2 (C)', 'member', 'active'),
  ('10000000-0000-0000-0000-000000000005', 'ops@pilot.local', 'Vận hành (O)', 'operations', 'active'),
  ('10000000-0000-0000-0000-000000000006', 'admin@pilot.local', 'Quản trị viên (Admin)', 'admin', 'active')
ON CONFLICT (login_id) DO NOTHING;

-- Phiên đấu giá mẫu (Cuốn sách mẫu — 100.000 đ, bước 10.000 đ, mở ngay trong 60 phút)
INSERT INTO auction (id, seller_id, title, description, start_price, increment, starts_at, ends_at, state, version)
VALUES (
  '20000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000001',
  'Sách Thiết kế Hệ thống Phân tán (Bản mẫu Pilot)',
  'Cuốn sách mẫu phục vụ thẩm định luồng đặt giá, đồng bộ SSE và xử lý rớt mạng theo kịch bản T02.',
  100000,
  10000,
  clock_timestamp(),
  clock_timestamp() + interval '60 minutes',
  'approved',
  3
)
ON CONFLICT (id) DO NOTHING;
