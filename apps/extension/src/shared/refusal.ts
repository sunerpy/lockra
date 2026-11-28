// How a refusal of the app's (docs/formats.md §10), or one of the extension's own failures, reads.
import { type ExtensionT, extensionZhCN } from "@lockra/shared/i18n/extension";

type Worded = Exclude<keyof typeof extensionZhCN.refusal, "other">;

const WORDED = new Set(Object.keys(extensionZhCN.refusal).filter((key) => key !== "other"));

export function isWorded(code: string): code is Worded {
  return WORDED.has(code);
}

/** A refusal in words; one of a later version names its code. */
export function refusalText(t: ExtensionT, code: string): string {
  return isWorded(code) ? t(`refusal.${code}`) : t("refusal.other", { code });
}

/** Why a scan (`card` false) or a button of its card got nothing: a page that changed while it
 *  was captured added no account, one that changed under the card did nothing; `no_match` there is
 *  a scan Lockra no longer gives codes for here, `not_found` an account no longer in Lockra. */
export function scanText(t: ExtensionT, code: string, card = false): string {
  if (code === "navigated") return card ? t("scan.cardNavigated") : t("scan.navigated");
  if (code === "no_match") return t("scan.expired");
  if (code === "not_found") return t("scan.gone");
  return refusalText(t, code);
}
