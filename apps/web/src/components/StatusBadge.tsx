export interface BadgeMeta {
  label: string;
  className: string;
  liveDot?: boolean;
}

export function getAuctionBadgeMeta(state: string): BadgeMeta {
  switch (state) {
    case "live":
      return { label: "Đang diễn ra", className: "badge badge-live", liveDot: true };
    case "approved":
      return { label: "Đã duyệt", className: "badge badge-live" };
    case "scheduled":
      return { label: "Sắp mở", className: "badge badge-scheduled" };
    case "review":
      return { label: "Chờ kiểm duyệt", className: "badge badge-scheduled" };
    case "closing":
      return { label: "Đang chốt", className: "badge badge-closing" };
    case "sold":
      return { label: "Đã bán", className: "badge badge-sold" };
    case "cancelled":
      return { label: "Đã hủy", className: "badge badge-cancelled" };
    case "draft":
      return { label: "Bản nháp", className: "badge badge-neutral" };
    case "expired":
      return { label: "Hết hạn", className: "badge badge-neutral" };
    default:
      return { label: state, className: "badge badge-neutral" };
  }
}

export function getOrderBadgeMeta(status: "new" | "completed" | "cancelled"): BadgeMeta {
  switch (status) {
    case "completed":
      return { label: "Hoàn tất", className: "badge badge-live" };
    case "cancelled":
      return { label: "Đã hủy", className: "badge badge-cancelled" };
    default:
      return { label: "Chờ xử lý", className: "badge badge-scheduled" };
  }
}

export function getRoleLabel(role: string): string {
  switch (role) {
    case "admin":
      return "Quản trị viên";
    case "operations":
      return "Vận hành";
    case "moderator":
      return "Kiểm duyệt viên";
    case "member":
      return "Thành viên";
    default:
      return role;
  }
}

export function StatusBadge({ meta }: { meta: BadgeMeta }) {
  return (
    <span className={meta.className}>
      {meta.liveDot && <span className="live-dot" aria-hidden="true" />}
      {meta.label}
    </span>
  );
}
