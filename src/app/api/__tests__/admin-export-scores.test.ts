import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET, POST } from "../admin/export-scores/route";
import * as authGuard from "@/lib/auth-guard";

describe("/api/admin/export-scores", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it("GET rejects non-admin requests with 403", async () => {
        vi.spyOn(authGuard, "requireAuth").mockRejectedValue({
            message: "Akses ditolak.",
            status: 403,
        });

        const res = await GET();
        expect(res.status).toBe(403);
    });

    it("POST rejects non-admin requests with 403", async () => {
        vi.spyOn(authGuard, "requireAuth").mockRejectedValue({
            message: "Akses ditolak.",
            status: 403,
        });

        const req = new Request("http://localhost/api/admin/export-scores", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ templateIds: ["t1"] }),
        });

        const res = await POST(req);
        expect(res.status).toBe(403);
    });

    it("POST validates empty templateIds with 400", async () => {
        vi.spyOn(authGuard, "requireAuth").mockResolvedValue({
            id: "admin-1",
            role: "admin",
            name: "Admin",
        } as any);

        const req = new Request("http://localhost/api/admin/export-scores", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ templateIds: [] }),
        });

        const res = await POST(req);
        expect(res.status).toBe(400);
    });
});
