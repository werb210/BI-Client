// BI_CLIENT_SIGNED_IN_DESTINATION_v368
import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ get: vi.fn(), deepLink: null as string | null }));
vi.mock("@/api/client", () => ({ api: { get: (...a: unknown[]) => h.get(...a) } }));
vi.mock("@/native/deepLinks", () => ({ consumeNativeDestination: () => h.deepLink }));

import { destinationFor, signedInDestination } from "../signedInDestination";

const steps = (first: string) => ({ steps: [{ key: "application", state: first }, { key: "documents", state: "upcoming" }] });

describe("a signed-in applicant lands in the right place", () => {
  it("a submitted application goes to the status page", () => {
    expect(destinationFor(steps("done"))).toBe("/home");
  });
  // BI_CLIENT_DASHBOARD_v1 - US PGI only: everyone lands on the home screen, which offers the short form when needed.
  it("an unfinished, cancelled or missing application also goes home", () => {
    expect(destinationFor(steps("current"))).toBe("/home");
    expect(destinationFor(steps("stopped"))).toBe("/home");
    expect(destinationFor(null)).toBe("/home");
  });
  it("asks the server, and falls back to home if it cannot", async () => {
    h.deepLink = null;
    h.get.mockResolvedValueOnce({ progress: steps("done") });
    expect(await signedInDestination()).toBe("/home");
    expect(h.get).toHaveBeenLastCalledWith("/applicants/me/progress");
    h.get.mockRejectedValueOnce(new Error("offline"));
    expect(await signedInDestination()).toBe("/home");
  });
  it("a notification deep link still wins", async () => {
    h.deepLink = "/requirements/abc";
    expect(await signedInDestination()).toBe("/requirements/abc");
  });
});
