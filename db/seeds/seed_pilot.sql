-- Seed tài khoản mẫu cho giai đoạn Pilot & Thẩm định T02 (S, M, B, C, O, Admin)
-- Mật khẩu mẫu mặc định cho tất cả tài khoản Pilot: 'PilotPass123!'
INSERT INTO account (id, login_id, display_name, password_hash, role, status) VALUES
  ('10000000-0000-0000-0000-000000000001', 'seller@pilot.local', 'Người bán Mẫu (S)', 'a1b2c3d4e5f60718293a4b5c6d7e8f90:a3eacf26981d81d909a3805d5c71b6e71b503fbd05577bcb9deb61c4f9d7d83bb2548b6fe1f93b2e5007467dab0b5bdf99875e535a0a92a5fec0bd94faa37472', 'member', 'active'),
  ('10000000-0000-0000-0000-000000000002', 'mod@pilot.local', 'Kiểm duyệt viên (M)', 'a1b2c3d4e5f60718293a4b5c6d7e8f90:a3eacf26981d81d909a3805d5c71b6e71b503fbd05577bcb9deb61c4f9d7d83bb2548b6fe1f93b2e5007467dab0b5bdf99875e535a0a92a5fec0bd94faa37472', 'moderator', 'active'),
  ('10000000-0000-0000-0000-000000000003', 'bidder1@pilot.local', 'Người đấu 1 (B)', 'a1b2c3d4e5f60718293a4b5c6d7e8f90:a3eacf26981d81d909a3805d5c71b6e71b503fbd05577bcb9deb61c4f9d7d83bb2548b6fe1f93b2e5007467dab0b5bdf99875e535a0a92a5fec0bd94faa37472', 'member', 'active'),
  ('10000000-0000-0000-0000-000000000004', 'bidder2@pilot.local', 'Người đấu 2 (C)', 'a1b2c3d4e5f60718293a4b5c6d7e8f90:a3eacf26981d81d909a3805d5c71b6e71b503fbd05577bcb9deb61c4f9d7d83bb2548b6fe1f93b2e5007467dab0b5bdf99875e535a0a92a5fec0bd94faa37472', 'member', 'active'),
  ('10000000-0000-0000-0000-000000000005', 'ops@pilot.local', 'Vận hành (O)', 'a1b2c3d4e5f60718293a4b5c6d7e8f90:a3eacf26981d81d909a3805d5c71b6e71b503fbd05577bcb9deb61c4f9d7d83bb2548b6fe1f93b2e5007467dab0b5bdf99875e535a0a92a5fec0bd94faa37472', 'operations', 'active'),
  ('10000000-0000-0000-0000-000000000006', 'admin@pilot.local', 'Quản trị viên (Admin)', 'a1b2c3d4e5f60718293a4b5c6d7e8f90:a3eacf26981d81d909a3805d5c71b6e71b503fbd05577bcb9deb61c4f9d7d83bb2548b6fe1f93b2e5007467dab0b5bdf99875e535a0a92a5fec0bd94faa37472', 'admin', 'active')
ON CONFLICT (login_id) DO UPDATE
  SET password_hash = COALESCE(account.password_hash, EXCLUDED.password_hash);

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
