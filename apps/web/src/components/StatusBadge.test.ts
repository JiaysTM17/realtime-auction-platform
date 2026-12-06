import { describe, expect, it } from "vitest";
import { getAuctionBadgeMeta, getOrderBadgeMeta, getRoleLabel } from "./StatusBadge";

describe("@auction/web — StatusBadge metadata", () => {
  it("maps auction states to consistent Vietnamese labels and classes", () => {
    expect(getAuctionBadgeMeta("live")).toEqual({
      label: "Đang diễn ra",
      className: "badge badge-live",
      liveDot: true,
    });
    expect(getAuctionBadgeMeta("review").className).toBe("badge badge-scheduled");
    expect(getAuctionBadgeMeta("sold").label).toBe("Đã bán");
    expect(getAuctionBadgeMeta("cancelled").className).toBe("badge badge-cancelled");
    expect(getAuctionBadgeMeta("draft").label).toBe("Bản nháp");
  });

  it("maps order statuses accurately", () => {
    expect(getOrderBadgeMeta("new").label).toBe("Chờ xử lý");
    expect(getOrderBadgeMeta("completed").className).toBe("badge badge-live");
    expect(getOrderBadgeMeta("cancelled").className).toBe("badge badge-cancelled");
  });

  it("maps account roles to Vietnamese display labels", () => {
    expect(getRoleLabel("admin")).toBe("Quản trị viên");
    expect(getRoleLabel("operations")).toBe("Vận hành");
    expect(getRoleLabel("moderator")).toBe("Kiểm duyệt viên");
    expect(getRoleLabel("member")).toBe("Thành viên");
  });
});
