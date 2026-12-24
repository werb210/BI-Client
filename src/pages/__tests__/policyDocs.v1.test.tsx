// BI_CLIENT_POLICY_DOCS_v1
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { stubApi } from "@/test-utils/chrome-pages";
import HomePage from "@/pages/HomePage";

const dash = {
  applications: [{ publicId: "BRM-1", businessName: "Acme LLC" }],
  application: { publicId: "BRM-1", businessName: "Acme LLC", updatedAt: null },
  progress: { publicId: "BRM-1", headline: "Your policy is in place", detail: "", updatedAt: null, steps: [] },
  documents: { uploadsOpen: false, outstanding: 0, items: [] },
  quote: null,
  policy: { policyNumber: "POL-9", status: "active", startDate: "2026-12-20", renewalDate: "2027-12-20", annualPremium: 2400, documents: [{ id: "d1", filename: "Policy wording.pdf", uploadedAt: null }] },
  toSign: [],
  profile: { name: "Pat Lee", email: null, phone: null, businessName: "Acme LLC", businessAddress: null, website: null, lender: null },
};
afterEach(() => { vi.unstubAllGlobals(); });

describe("policy documents", () => {
  it("lists the policy papers under the policy", async () => {
    stubApi([["GET", /^\/applicants\/me\/dashboard/, dash]]);
    render(<MemoryRouter><HomePage /></MemoryRouter>);
    expect(await screen.findByRole("button", { name: "Policy wording.pdf" })).toBeTruthy();
  });
  it("says where they will appear when there are none yet", async () => {
    stubApi([["GET", /^\/applicants\/me\/dashboard/, { ...dash, policy: { ...dash.policy, documents: [] } }]]);
    render(<MemoryRouter><HomePage /></MemoryRouter>);
    expect(await screen.findByText(/will appear here once the insurer issues them/)).toBeTruthy();
  });
});
