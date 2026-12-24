// BI_CLIENT_DASHBOARD_v1 (Todd 2026-12-23) - the Boreal Risk Management app's home screen, a smaller BF-Client
// for US Personal Guarantee Insurance applicants: where the file is, the documents still needed (and why), the quote
// and policy, anything to sign, and the applicant's own details. No chat with staff and no Maya.
// Everything comes from one call, /applicants/me/dashboard (BI-Server BI_SERVER_APPLICANT_DASHBOARD_v1).
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { enablePushAfterSignIn } from "@/native/pushNotifications"; // BI_CLIENT_PUSH_OPT_IN_v241
import { clearToken } from "@/auth/token";
import { apiRequest, ApiError } from "@/api/client";
import FeatureTour from "@/components/onboarding/FeatureTour"; // BI_CLIENT_FEATURE_TOUR_v720
import { ProgressSteps, type ApplicantProgress } from "@/components/ApplicationProgress";
import { MAX_UPLOAD_BYTES } from "@/upload/normalize";
import { isScannerAvailable, scanContractAsPdfWithQuality } from "@/native/documentScanner";
import { HINT_TEXT } from "@/theme/palette";

export type DocItem = { type: string; label: string; why: string; status: "needed" | "received" | "accepted" | "sent_back"; reason: string | null; filename: string | null; uploadedAt: string | null };
export type Dashboard = {
  application: { publicId: string; businessName: string | null; updatedAt: string | null } | null;
  applications: Array<{ publicId: string; businessName: string | null }>;
  progress?: ApplicantProgress;
  documents?: { uploadsOpen: boolean; outstanding: number; items: DocItem[] };
  quote?: { loanAmount: number | null; coverageAmount: number | null; coveragePercent: number | null; annualPremium: number | null; validUntil: string | null } | null;
  policy?: { policyNumber: string | null; status: string; startDate: string | null; renewalDate: string | null; annualPremium: number | null; documents?: Array<{ id: string; filename: string; uploadedAt: string | null }> } | null;
  toSign?: Array<{ id: string; title: string; status: string; signedAt: string | null }>;
  profile?: { name: string | null; email: string | null; phone: string | null; businessName: string | null; businessAddress: string | null; website: string | null; lender: string | null };
};

/** Where a new applicant starts a US PGI application (the website's short form). */
export const START_URL = "https://www.boreal.insure/applications/new";
// The insurer takes PDF, Word, Excel and CSV (BI-Server PARTNER_ALLOWED_MIME). A paper document is scanned to a PDF.
const ACCEPT = ".pdf,.doc,.docx,.xls,.xlsx,.csv";
const EXTS = new Set(["pdf", "doc", "docx", "xls", "xlsx", "csv"]);
export function checkFile(f: Pick<File, "name" | "size">): void {
  const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
  if (!EXTS.has(ext)) throw new Error("unsupported_file_type");
  if (f.size > MAX_UPLOAD_BYTES) throw new Error("file_too_large");
}

export const usd = (n: number | null | undefined) =>
  n == null ? "-" : n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
export const longDate = (d: string | null | undefined) =>
  d ? new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "-";

const STATUS_WORDS: Record<DocItem["status"], { text: string; color: string; bg: string }> = {
  needed: { text: "Needed", color: "#92400e", bg: "#FEF3C7" },
  sent_back: { text: "Please re-upload", color: "#B00020", bg: "#FDECEE" },
  received: { text: "Received, being checked", color: "#0B1F3A", bg: "#E8EEF6" },
  accepted: { text: "Accepted", color: "#166534", bg: "#DCFCE7" },
};

// BI_CLIENT_POLICY_DOCS_v1 - fetch the file with the sign-in token and show it in a viewer over the screen.
async function openPolicyDoc(id: string, filename: string) {
  const { ENV } = await import("@/env");
  const { getCachedToken } = await import("@/auth/token");
  const token = getCachedToken();
  const res = await fetch(`${ENV.API_BASE}${ENV.API_PREFIX}/applicants/me/policy-documents/${encodeURIComponent(id)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) { window.alert("That document could not be opened. Please try again."); return; }
  const url = URL.createObjectURL(await res.blob());
  const wrap = document.createElement("div");
  wrap.setAttribute("data-testid", "policy-viewer");
  wrap.style.cssText = "position:fixed;inset:0;z-index:1000;background:#fff;display:flex;flex-direction:column;padding-top:env(safe-area-inset-top)";
  const bar = document.createElement("div");
  bar.style.cssText = "display:flex;justify-content:space-between;align-items:center;padding:10px 14px;border-bottom:1px solid #E2E8F0;font-weight:600";
  bar.textContent = filename;
  const close = document.createElement("button");
  close.textContent = "Close";
  close.type = "button";
  close.onclick = () => { wrap.remove(); URL.revokeObjectURL(url); };
  bar.appendChild(close);
  const frame = document.createElement("iframe");
  frame.src = url;
  frame.title = filename;
  frame.style.cssText = "flex:1;border:0;width:100%";
  wrap.append(bar, frame);
  document.body.appendChild(wrap);
}

async function openOutside(url: string) {
  try {
    const { Capacitor } = await import("@capacitor/core");
    if (Capacitor.isNativePlatform()) {
      const { AppLauncher } = await import("@capacitor/app-launcher");
      await AppLauncher.openUrl({ url });
      return;
    }
  } catch { /* fall through to the browser */ }
  window.open(url, "_blank", "noopener,noreferrer");
}

function uploadError(err: unknown): string {
  const code = err instanceof ApiError ? err.code : err instanceof Error ? err.message : "";
  if (err instanceof ApiError && err.serverMessage) return err.serverMessage;
  if (code === "unsupported_file_type" || code === "mime_not_allowed" || code === "extension_not_allowed") return "That file type isn't supported. Use PDF, Word or Excel, or tap Scan to photograph a paper copy.";
  if (code === "file_too_large") return "That file is over 25 MB. Please choose a smaller file.";
  if (code === "offline") return "You're offline. Connect and try again.";
  return "That upload didn't go through. Please try again.";
}

const btn: React.CSSProperties = { padding: "10px 16px", fontSize: 15, fontWeight: 600, borderRadius: 8, border: "none", background: "#BF9B49", color: "#0B1F3A", cursor: "pointer" };
const linkBtn: React.CSSProperties = { background: "none", border: "none", color: "#0B1F3A", cursor: "pointer", padding: 0, fontSize: 14, textDecoration: "underline" };
const row: React.CSSProperties = { display: "flex", justifyContent: "space-between", gap: 12, padding: "6px 0", fontSize: 15 };

function DocRow({ d, open, onUpload, busy, onScan }: { d: DocItem; open: boolean; onUpload: (d: DocItem, f: File) => void; busy: boolean; onScan?: (d: DocItem) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const s = STATUS_WORDS[d.status];
  const canUpload = open && (d.status === "needed" || d.status === "sent_back" || d.status === "received");
  return (
    <li data-testid={`doc-${d.type}`} style={{ borderTop: "1px solid #E4EAF2", padding: "12px 0" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "flex-start" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 15, color: "#0B1F3A" }}>{d.label}</div>
          <div style={{ fontSize: 13, color: HINT_TEXT, marginTop: 2 }}>{d.why}</div>
        </div>
        <span style={{ flexShrink: 0, fontSize: 12, fontWeight: 600, color: s.color, background: s.bg, borderRadius: 999, padding: "3px 8px" }}>{s.text}</span>
      </div>
      {d.status === "sent_back" && d.reason ? <p role="alert" style={{ margin: "8px 0 0", fontSize: 14, color: "#B00020" }}>Why it was sent back: {d.reason}</p> : null}
      {d.filename && d.status !== "needed" ? <p style={{ margin: "6px 0 0", fontSize: 13, color: HINT_TEXT }}>On file: {d.filename}</p> : null}
      {canUpload ? (
        <div style={{ marginTop: 10 }}>
          <input ref={input} type="file" accept={ACCEPT} hidden data-testid={`file-${d.type}`}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onUpload(d, f); }} />
          <button type="button" style={{ ...btn, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={() => input.current?.click()}>
            {busy ? "Uploading…" : d.status === "needed" ? "Upload" : "Upload a new copy"}
          </button>
          {onScan ? <button type="button" disabled={busy} onClick={() => onScan(d)} style={{ ...btn, background: "#fff", border: "1px solid #BF9B49", marginLeft: 8 }}>Scan</button> : null}
        </div>
      ) : null}
    </li>
  );
}

export default function HomePage() {
  const navigate = useNavigate();
  useEffect(() => { void enablePushAfterSignIn(); }, []);
  const [d, setD] = useState<Dashboard | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [app, setApp] = useState<string | null>(null);
  const [busyDoc, setBusyDoc] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await apiRequest<Dashboard>(`/applicants/me/dashboard${app ? `?app=${encodeURIComponent(app)}` : ""}`);
      setD(r); setLoadError(false);
      if (r?.progress?.headline) void import("@/native/clientWidget").then((m) => m.updateClientWidget(r.progress?.headline, r.documents?.outstanding ?? 0)).catch(() => undefined);
    } catch { setLoadError(true); }
  }, [app]);

  useEffect(() => {
    void load();
    const onResume = () => { void load(); };
    window.addEventListener("boreal:native-resume", onResume);
    return () => window.removeEventListener("boreal:native-resume", onResume);
  }, [load]);

  async function upload(doc: DocItem, file: File) {
    setNote(null); setBusyDoc(doc.type);
    try {
      checkFile(file);
      const f = file;
      const form = new FormData();
      form.append("files", f, f.name);
      form.append("doc_types", doc.type);
      if (d?.application?.publicId) form.append("app", d.application.publicId);
      await apiRequest("/applicants/me/documents", { method: "POST", body: form });
      setNote({ ok: true, text: `Thanks. We received your ${doc.label.toLowerCase()}.` });
      await load();
    } catch (err) { setNote({ ok: false, text: uploadError(err) }); }
    finally { setBusyDoc(null); }
  }

  const canScan = isScannerAvailable();
  async function scan(doc: DocItem) {
    try {
      const r = await scanContractAsPdfWithQuality();
      if (r.file) await upload(doc, new File([r.file], `${doc.type}.pdf`, { type: "application/pdf" }));
    } catch { setNote({ ok: false, text: "The scanner couldn't start. Choose a file instead." }); }
  }

  async function openSign(id: string) {
    try {
      const r = await apiRequest<{ url: string }>(`/applicants/me/sign-requests/${encodeURIComponent(id)}/open`, { method: "POST" });
      if (r?.url) await openOutside(r.url);
      void load();
    } catch { setNote({ ok: false, text: "That document couldn't be opened. Please try again." }); }
  }

  async function deleteAccount() {
    setDeleting(true); setDeleteError(null);
    try {
      await apiRequest("/applicants/account/delete", { method: "POST" });
      await clearToken();
      navigate("/");
    } catch { setDeleteError("Could not delete your account. Please try again or contact support."); setDeleting(false); }
  }

  const signOut = () => {
    void import("@/native/deviceSignIn").then((m) => m.disableFaceIdSignIn()).catch((): void => undefined)
      .finally(() => clearToken().finally(() => navigate("/")));
  };

  const docs = d?.documents;
  const outstanding = docs?.items.filter((x) => docs.uploadsOpen && (x.status === "needed" || x.status === "sent_back")) ?? [];
  const toSign = (d?.toSign ?? []).filter((s) => s.status !== "signed");

  return (
    <div className="bi-page">
      <div className="bi-page__inner bi-page__inner--narrow" data-testid="dashboard">
        <FeatureTour />
        {note ? <div role={note.ok ? "status" : "alert"} className="bi-card" style={{ marginBottom: 12, color: note.ok ? "#166534" : "#B00020", fontSize: 14 }}>{note.text}</div> : null}
        {loadError && !d ? <div role="alert" className="bi-card" style={{ marginBottom: 12 }}>We couldn't load your application. Pull down or reopen the app to try again.</div> : null}
        {!d && !loadError ? <div className="bi-card" role="status">Loading…</div> : null}

        {d && !d.application ? (
          <section className="bi-card" data-testid="no-application" style={{ marginBottom: 16 }}>
            <h1 style={{ marginTop: 0 }}>Personal Guarantee Insurance</h1>
            <p className="bi-page__lede">Protect your personal assets if the business can't repay a loan you guaranteed. Start your application and it will show up here, with the documents we need and where it stands.</p>
            <button type="button" style={btn} onClick={() => void openOutside(START_URL)}>Start my application</button>
            <p style={{ fontSize: 13, color: HINT_TEXT, marginBottom: 0 }}>Already applied? Sign in with the same mobile number you used on the application.</p>
          </section>
        ) : null}

        {d?.application ? <>
          {d.applications.length > 1 ? (
            <label style={{ display: "block", marginBottom: 12, fontSize: 14 }}>
              Application{" "}
              <select value={d.application.publicId} onChange={(e) => setApp(e.target.value)} style={{ fontSize: 15, padding: 6 }}>
                {d.applications.map((a) => <option key={a.publicId} value={a.publicId}>{a.businessName ?? a.publicId}</option>)}
              </select>
            </label>
          ) : null}

          {d.progress ? (
            <section className="bi-card" data-testid="application-progress" aria-label="Application progress" style={{ marginBottom: 16 }}>
              {d.application.businessName ? <div style={{ fontSize: 13, color: HINT_TEXT, marginBottom: 4 }}>{d.application.businessName}</div> : null}
              <h1 style={{ margin: "0 0 4px", fontSize: 20 }}>{d.progress.headline}</h1>
              <p style={{ margin: "0 0 14px", fontSize: 14, color: HINT_TEXT }}>{d.progress.detail}</p>
              <ProgressSteps steps={d.progress.steps} />
            </section>
          ) : null}

          {toSign.length ? (
            <section className="bi-card" data-testid="to-sign" style={{ marginBottom: 16 }}>
              <h2 style={{ marginTop: 0, fontSize: 18 }}>To sign</h2>
              <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {toSign.map((s) => (
                  <li key={s.id} style={{ ...row, alignItems: "center", borderTop: "1px solid #E4EAF2" }}>
                    <span>{s.title}</span>
                    <button type="button" style={btn} onClick={() => void openSign(s.id)}>Review and sign</button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {docs?.items.length ? (
            <section className="bi-card" data-testid="documents" style={{ marginBottom: 16 }}>
              <h2 style={{ marginTop: 0, fontSize: 18 }}>Documents</h2>
              <p style={{ margin: "0 0 4px", fontSize: 14, color: HINT_TEXT }}>
                {!docs.uploadsOpen ? "Your documents are with the insurer. We'll let you know if anything else is needed."
                  : outstanding.length ? `${outstanding.length} still needed. Upload each one below, or tap Scan to photograph a paper copy.`
                  : "Thanks, we have everything we asked for. We'll let you know if anything needs replacing."}
              </p>
              <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {docs.items.map((x) => <DocRow key={x.type} d={x} open={docs.uploadsOpen} busy={busyDoc === x.type} onUpload={(doc, f) => void upload(doc, f)} onScan={canScan ? (doc) => void scan(doc) : undefined} />)}
              </ul>
            </section>
          ) : null}

          {d.policy ? (
            <section className="bi-card" data-testid="policy" style={{ marginBottom: 16 }}>
              <h2 style={{ marginTop: 0, fontSize: 18 }}>Your policy</h2>
              <div style={row}><span>Policy number</span><strong>{d.policy.policyNumber ?? "-"}</strong></div>
              <div style={row}><span>Status</span><strong style={{ textTransform: "capitalize" }}>{d.policy.status.replace(/_/g, " ")}</strong></div>
              <div style={row}><span>Start date</span><strong>{longDate(d.policy.startDate)}</strong></div>
              <div style={row}><span>Renewal date</span><strong>{longDate(d.policy.renewalDate)}</strong></div>
              <div style={row}><span>Annual premium</span><strong>{usd(d.policy.annualPremium)}</strong></div>
              {/* BI_CLIENT_POLICY_DOCS_v1 - the policy papers, opened inside the app */}
              {d.policy.documents?.length ? (
                <div data-testid="policy-docs" style={{ marginTop: 12 }}>
                  <div style={{ fontWeight: 600, marginBottom: 6 }}>Policy documents</div>
                  {d.policy.documents.map((doc) => (
                    <button key={doc.id} type="button" className="bi-btn bi-btn--secondary" style={{ display: "block", width: "100%", marginBottom: 6, textAlign: "left" }}
                      onClick={() => void openPolicyDoc(doc.id, doc.filename)}>{doc.filename}</button>
                  ))}
                </div>
              ) : <p style={{ fontSize: 13, color: HINT_TEXT, marginBottom: 0 }}>Your policy documents will appear here once the insurer issues them.</p>}
            </section>
          ) : d.quote ? (
            <section className="bi-card" data-testid="quote" style={{ marginBottom: 16 }}>
              <h2 style={{ marginTop: 0, fontSize: 18 }}>Your quote</h2>
              <div style={row}><span>Loan amount</span><strong>{usd(d.quote.loanAmount)}</strong></div>
              <div style={row}><span>Amount covered</span><strong>{usd(d.quote.coverageAmount)}</strong></div>
              <div style={row}><span>Annual premium</span><strong>{usd(d.quote.annualPremium)}</strong></div>
              {d.quote.validUntil ? <div style={row}><span>Quote valid until</span><strong>{longDate(d.quote.validUntil)}</strong></div> : null}
              <p style={{ fontSize: 13, color: HINT_TEXT, marginBottom: 0 }}>Coverage is subject to the insurer's underwriting, policy terms, conditions and exclusions.</p>
            </section>
          ) : null}

          {d.profile ? (
            <section className="bi-card" data-testid="profile" style={{ marginBottom: 16 }}>
              <h2 style={{ marginTop: 0, fontSize: 18 }}>Your details</h2>
              <div style={row}><span>Name</span><strong>{d.profile.name ?? "-"}</strong></div>
              <div style={row}><span>Email</span><strong style={{ overflowWrap: "anywhere" }}>{d.profile.email ?? "-"}</strong></div>
              <div style={row}><span>Mobile</span><strong>{d.profile.phone ?? "-"}</strong></div>
              <div style={row}><span>Business</span><strong>{d.profile.businessName ?? "-"}</strong></div>
              {d.profile.businessAddress ? <div style={row}><span>Address</span><strong style={{ textAlign: "right" }}>{d.profile.businessAddress}</strong></div> : null}
              {d.profile.lender ? <div style={row}><span>Lender</span><strong>{d.profile.lender}</strong></div> : null}
              <p style={{ fontSize: 13, color: HINT_TEXT, marginBottom: 0 }}>Something wrong? Email info@boreal.financial and we'll correct it.</p>
            </section>
          ) : null}
        </> : null}

        <section className="bi-card" data-testid="account">
          <h2 style={{ marginTop: 0, fontSize: 18 }}>Account</h2>
          <button type="button" onClick={signOut} style={linkBtn}>Sign out</button>
          <div style={{ marginTop: 20, paddingTop: 14, borderTop: "1px solid rgba(11,31,58,0.12)" }}>
            {!confirming ? (
              <button type="button" onClick={() => { setDeleteError(null); setConfirming(true); }} style={{ ...linkBtn, color: "#B00020" }}>Delete my account</button>
            ) : (
              <div>
                <p style={{ margin: "0 0 10px", fontSize: 14, color: "#0B1F3A" }}>This permanently deletes your application and uploaded documents. This cannot be undone.</p>
                <button type="button" disabled={deleting} onClick={() => void deleteAccount()}
                  style={{ ...btn, background: "#B00020", color: "#fff", marginRight: 12, opacity: deleting ? 0.6 : 1 }}>{deleting ? "Deleting…" : "Yes, delete everything"}</button>
                <button type="button" disabled={deleting} onClick={() => setConfirming(false)} style={linkBtn}>Cancel</button>
              </div>
            )}
            {deleteError ? <p style={{ marginTop: 10, fontSize: 13, color: "#B00020" }}>{deleteError}</p> : null}
          </div>
        </section>
      </div>
    </div>
  );
}
