// BI_CLIENT_DASHBOARD_v1 - the US PGI home screen: stage, documents with reasons, quote, signing, details.
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { stubApi } from "@/test-utils/chrome-pages";
import HomePage, { checkFile, START_URL, usd } from "@/pages/HomePage";

const base = {
  applications: [{ publicId: "BRM-1", businessName: "Acme LLC" }],
  application: { publicId: "BRM-1", businessName: "Acme LLC", updatedAt: null },
  progress: { publicId: "BRM-1", headline: "A document needs replacing", detail: "Upload a new copy.", updatedAt: null,
    steps: [{ key: "application", label: "Application", state: "done" }, { key: "documents", label: "Documents", state: "attention" }] },
  documents: { uploadsOpen: true, outstanding: 1, items: [
    { type: "profit_loss", label: "Profit and loss statement", why: "Shows how the business earns.", status: "sent_back", reason: "Missing two months", filename: "pl.pdf", uploadedAt: null },
    { type: "balance_sheet", label: "Balance sheet", why: "Shows what it owns.", status: "accepted", reason: null, filename: "bs.pdf", uploadedAt: null },
  ] },
  quote: { loanAmount: 1000000, coverageAmount: 500000, coveragePercent: 0.5, annualPremium: 2400, validUntil: "2027-01-15" },
  policy: null,
  toSign: [{ id: "s1", title: "PGI application", status: "sent", signedAt: null }],
  profile: { name: "Pat Lee", email: "pat@example.com", phone: "+15555550100", businessName: "Acme LLC", businessAddress: null, website: null, lender: "First Bank" },
};

const renderHome = () => render(<MemoryRouter><HomePage /></MemoryRouter>);
afterEach(() => { vi.unstubAllGlobals(); });

describe("home screen", () => {
  it("shows the stage, why a document was sent back, the quote in dollars, what to sign and the details", async () => {
    stubApi([["GET", /^\/applicants\/me\/dashboard/, base]]);
    renderHome();
    expect(await screen.findByRole("heading", { name: "A document needs replacing" })).toBeTruthy();
    const pl = screen.getByTestId("doc-profit_loss");
    expect(within(pl).getByText(/Missing two months/)).toBeTruthy();
    expect(within(pl).getByRole("button", { name: "Upload a new copy" })).toBeTruthy();
    expect(within(screen.getByTestId("doc-balance_sheet")).queryByRole("button")).toBeNull();
    expect(screen.getByTestId("quote").textContent).toContain("$2,400");
    expect(within(screen.getByTestId("to-sign")).getByRole("button", { name: "Review and sign" })).toBeTruthy();
    expect(screen.getByTestId("profile").textContent).toContain("First Bank");
  });

  it("uploads a replacement for the right document type", async () => {
    const fetchMock = stubApi([["GET", /^\/applicants\/me\/dashboard/, base], ["POST", /^\/applicants\/me\/documents$/, { ok: true, documents: [] }]]);
    renderHome();
    await screen.findByTestId("doc-profit_loss");
    const input = screen.getByTestId("file-profit_loss") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["%PDF-1.4"], "pl-full.pdf", { type: "application/pdf" })] } });
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => String(u).endsWith("/applicants/me/documents") && (i as RequestInit)?.method === "POST")).toBe(true));
    const call = fetchMock.mock.calls.find(([u]) => String(u).endsWith("/applicants/me/documents"))!;
    const body = (call[1] as RequestInit).body as FormData;
    expect(body.get("doc_types")).toBe("profit_loss");
    expect(body.get("app")).toBe("BRM-1");
    expect(await screen.findByRole("status")).toBeTruthy();
  });

  it("offers the short PGI form when there is no application yet", async () => {
    stubApi([["GET", /^\/applicants\/me\/dashboard/, { applications: [], application: null }]]);
    const open = vi.fn();
    vi.stubGlobal("open", open);
    renderHome();
    fireEvent.click(await screen.findByRole("button", { name: "Start my application" }));
    await waitFor(() => expect(open).toHaveBeenCalledWith(START_URL, "_blank", "noopener,noreferrer"));
  });

  it("takes the file types the insurer accepts and writes dollars", () => {
    expect(() => checkFile({ name: "a.pdf", size: 10 })).not.toThrow();
    expect(() => checkFile({ name: "a.xlsx", size: 10 })).not.toThrow();
    expect(() => checkFile({ name: "a.png", size: 10 })).toThrow("unsupported_file_type");
    expect(usd(2400)).toBe("$2,400");
  });
});
