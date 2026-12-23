// BI_CLIENT_SIGNED_IN_DESTINATION_v368 - where a signed-in applicant lands, for
// every way in (text code, Face ID button, Face ID unlock). Both sign-ins used to
// go to /start (Step 1) even for an applicant whose application was already
// submitted, who then saw "Tell us who you are" instead of their status page.
// A notification deep link still wins; then the server's own progress decides.
import { api } from "@/api/client";
import { consumeNativeDestination } from "@/native/deepLinks";

type Progress = { steps?: Array<{ key?: string; state?: string }> } | null;

// BI_CLIENT_DASHBOARD_v1 (Todd 2026-12-23) - the app is for US PGI applicants only. Everyone lands on the home screen,
// which shows their application, or a button to start one on the website's short PGI form.
export function destinationFor(_progress: Progress): "/home" {
  return "/home";
}

export async function signedInDestination(): Promise<string> {
  const deepLink = consumeNativeDestination();
  if (deepLink) return deepLink;
  try {
    const r = await api.get<{ progress: Progress }>("/applicants/me/progress");
    return destinationFor(r?.progress ?? null);
  } catch {
    return "/home";
  }
}
