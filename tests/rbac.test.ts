import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetUser = vi.fn();
const mockGetActiveBan = vi.fn();
const mockAdminMaybeSingle = vi.fn();

vi.mock("react", () => ({
  cache: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: mockAdminMaybeSingle }) }),
    }),
  })),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(() => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: mockAdminMaybeSingle }) }),
    }),
  })),
}));

vi.mock("@/lib/bans", () => ({
  getActiveBan: (...args: unknown[]) => mockGetActiveBan(...args),
}));

import {
  isAdminRole,
  isBootstrapAdminEmail,
  isSuperAdminRole,
  requireAdmin,
  requireApprovedUser,
  requireSuperAdmin,
} from "@/lib/auth";

describe("RBAC & route guards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetActiveBan.mockResolvedValue(null);
    process.env.ADMIN_EMAILS = "boss@example.com";
  });

  it("correctly evaluates role helpers", () => {
    expect(isAdminRole("candidate")).toBe(false);
    expect(isAdminRole("admin")).toBe(true);
    expect(isAdminRole("superadmin")).toBe(true);
    expect(isSuperAdminRole("admin")).toBe(false);
    expect(isSuperAdminRole("superadmin")).toBe(true);
    expect(isBootstrapAdminEmail("BOSS@example.com")).toBe(true);
    expect(isBootstrapAdminEmail("user@example.com")).toBe(false);
  });

  it("returns 401 when unauthenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
    const res = await requireApprovedUser();
    expect(res.error?.status).toBe(401);
  });

  it("blocks pending and banned candidates with 403", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1", email: "c@ex.com" } }, error: null });
    mockAdminMaybeSingle.mockResolvedValue({
      data: { id: "u1", email: "c@ex.com", role: "candidate", status: "pending", program_id: null },
      error: null,
    });
    expect((await requireApprovedUser()).error?.status).toBe(403);

    mockAdminMaybeSingle.mockResolvedValue({
      data: { id: "u1", email: "c@ex.com", role: "candidate", status: "approved", program_id: "p1" },
      error: null,
    });
    mockGetActiveBan.mockResolvedValue({ reason: "Cheating", expires_at: null });
    expect((await requireApprovedUser()).error?.status).toBe(403);
  });

  it("enforces candidate vs admin vs superadmin boundaries", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u2", email: "c@ex.com" } }, error: null });
    mockAdminMaybeSingle.mockResolvedValue({
      data: { id: "u2", email: "c@ex.com", role: "candidate", status: "approved", program_id: "p1" },
      error: null,
    });
    expect((await requireApprovedUser()).profile?.id).toBe("u2");
    expect((await requireAdmin()).error?.status).toBe(403);
    expect((await requireSuperAdmin()).error?.status).toBe(403);

    mockAdminMaybeSingle.mockResolvedValue({
      data: { id: "u3", email: "a@ex.com", role: "admin", status: "approved", program_id: null },
      error: null,
    });
    expect((await requireAdmin()).profile?.id).toBe("u3");
    expect((await requireSuperAdmin()).error?.status).toBe(403);

    mockAdminMaybeSingle.mockResolvedValue({
      data: { id: "u4", email: "s@ex.com", role: "superadmin", status: "approved", program_id: null },
      error: null,
    });
    expect((await requireSuperAdmin()).profile?.id).toBe("u4");
  });
});
