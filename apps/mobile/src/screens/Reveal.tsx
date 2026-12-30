// An account's secret and QR code, once the user proved to be here: the fingerprint that unlocks
// this vault (asked by itself where it is the default unlock), or the master password. They hide
// after REVEAL_SECONDS like any secret (app/secret-page.ts). To share the account with another
// app, Rust copies its link or saves its QR code as a PNG where the user picks.
import { type EntryView, type Revealed, entryLabel, errorText } from "@lockra/shared";
import {
  Banner,
  Button,
  PasswordField,
  QrView,
  Toggle,
  useBackend,
  useSubmit,
  useT,
  useToaster,
} from "@lockra/ui";
import { type SubmitEvent, useState } from "react";
import { useNav } from "../app/nav";
import { overPhoneScreen } from "../app/phone-screen";
import { shown, useAutoFingerprint } from "../app/presence";
import { useSecretAnswer, useSecretPage } from "../app/secret-page";
import { Page } from "../components/Page";

export function Reveal({ entry }: { entry: EntryView }) {
  const t = useT();
  const nav = useNav();
  const { backend } = useBackend();
  const [password, setPassword] = useState("");
  const [revealed, setRevealed] = useState<{ answer: Revealed; at: number } | undefined>(undefined);
  const submit = useSubmit();
  const left = useSecretPage(revealed?.at);
  const deliver = useSecretAnswer();
  const { back } = nav;
  const ask = async (typed?: string) => {
    const answer = await submit.run(() =>
      backend.dispatch(
        typed === undefined
          ? { command: "entry_reveal", id: entry.id, reason: t("entry.revealReason") }
          : { command: "entry_reveal", id: entry.id, password: typed },
      ),
    );
    setPassword("");
    // The fingerprint's prompt may outlast the page: a page gone shows nothing.
    if (answer !== undefined) deliver(() => setRevealed({ answer, at: Date.now() }));
  };
  const fingerprint = useAutoFingerprint(() => ask());
  const onSubmit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (password === "") return;
    await ask(password);
  };
  const failure = shown(submit.error);
  const error = failure === undefined ? undefined : errorText(t, failure);
  const name = entryLabel(entry.issuer, entry.account);
  if (revealed === undefined) {
    return (
      <Page title={t("entry.revealTitle")} testId="page-reveal">
        <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
          <p className="text-[14px] text-fg">
            {t(fingerprint === null ? "entry.revealPrompt" : "entry.revealPromptBiometric", {
              name,
            })}
          </p>
          {fingerprint !== null && (
            <Button
              variant="outline"
              size="lg"
              icon="fingerprint"
              loading={submit.busy}
              onClick={() => void ask()}>
              {t("mobile.verifyWith")}
            </Button>
          )}
          <PasswordField
            size="lg"
            label={t("unlock.password")}
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
            error={error}
          />
          <Button
            variant="primary"
            size="lg"
            type="submit"
            loading={submit.busy}
            disabled={password === ""}>
            {t("entry.revealSubmit")}
          </Button>
        </form>
      </Page>
    );
  }
  const { answer } = revealed;
  return (
    <Page title={name} testId="page-reveal">
      <div className="flex flex-col gap-4" data-testid="revealed">
        <Banner tone="warn" marker="icon">
          {t("entry.revealWarning")}
        </Banner>
        <div className="self-center">
          <QrView svg={answer.svg} label={t("ui.a11y.qr")} size={240} />
        </div>
        <div>
          <div className="text-[12px] text-fg-muted">{t("entry.revealSecret")}</div>
          <div
            className="mono text-[16px] break-all text-fg select-all"
            data-testid="revealed-secret">
            {answer.secret}
          </div>
        </div>
        <div>
          <div className="text-[12px] text-fg-muted">{t("entry.revealUri")}</div>
          <div className="mono text-[12px] break-all text-fg-muted select-all">{answer.uri}</div>
        </div>
        <ShareRevealed id={entry.id} />
        <p className="text-[13px] text-fg-subtle" data-testid="reveal-countdown">
          {t("export.hideIn", { s: left })}
        </p>
        <Button variant="primary" size="lg" onClick={back}>
          {t("common.done")}
        </Button>
      </div>
    </Page>
  );
}

/** The shown account to another authenticator app: its link to the clipboard, or its QR code to a
 *  PNG where the user picks once they agreed the image is not encrypted; Rust does both. The
 *  save's outcome is a toast: the page may hide itself while the picker is open. */
function ShareRevealed({ id }: { id: string }) {
  const t = useT();
  const { backend } = useBackend();
  const toaster = useToaster();
  const copying = useSubmit();
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);
  const copy = () => void copying.run(() => backend.dispatch({ command: "entry_copy_uri", id }));
  const save = async () => {
    setSaving(true);
    try {
      const name = await overPhoneScreen(() => backend.saveEntryQr(id, agreed));
      if (name !== null) toaster.info(t("export.file.saved", { name }));
    } catch (error) {
      toaster.error(error);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="flex flex-col gap-3" data-testid="reveal-share">
      <p className="text-[13px] text-fg-muted">{t("entry.revealShare")}</p>
      <Button variant="outline" size="lg" icon="copy" onClick={copy}>
        {t("entry.revealCopyUri")}
      </Button>
      <Button
        variant="outline"
        size="lg"
        icon="download"
        disabled={!agreed}
        loading={saving}
        onClick={() => void save()}>
        {t("entry.revealSaveQr")}
      </Button>
      <Toggle checked={agreed} onChange={setAgreed} label={t("entry.revealSaveAck")} />
      {copying.error !== undefined && (
        <p role="alert" className="text-[13px] text-danger">
          {errorText(t, copying.error)}
        </p>
      )}
    </div>
  );
}
