// @vitest-environment node
// Every refusal of the protocol has its words, and the manifests' strings (_locales) are the i18n's.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { extensionEn, extensionTranslator, extensionZhCN } from "@lockra/shared/i18n/extension";
import { REFUSALS } from "../protocol/schemas";
import { isWorded, refusalText, scanText } from "./refusal";

function messages(locale: "en" | "zh_CN"): Record<string, { message: string }> {
  const path = resolve(import.meta.dirname, `../../public/_locales/${locale}/messages.json`);
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, { message: string }>;
}

describe("the extension's words", () => {
  it("say every refusal of the protocol, and name a later one by its code", () => {
    expect(REFUSALS.filter((refusal) => !isWorded(refusal))).toEqual([]);
    const t = extensionTranslator("en");
    expect(refusalText(t, "no_match")).toBe("No login matches this site.");
    expect(refusalText(t, "later_refusal")).toBe("Not done (later_refusal).");
    expect(refusalText(t, "other")).toBe("Not done (other).");
  });

  it("say why a scan added nothing, in its own words where a fill's would mislead", () => {
    const t = extensionTranslator("zh-CN");
    expect(scanText(t, "no_account")).toBe("窗口中没有找到可以添加的账号二维码。");
    expect(scanText(t, "several_accounts")).toContain("「验证码」页导入");
    expect(scanText(t, "not_account")).toContain("不是验证器账号");
    expect(scanText(t, "microsoft_only")).toContain("其他验证器应用");
    expect(scanText(t, "account_unsupported")).toContain("不支持的参数");
    for (const own of ["too_large", "capture_failed", "update_app"])
      expect(isWorded(own)).toBe(true);
    // A page that changed, or a scan Lockra no longer gives codes for, is the scan's to word.
    expect(scanText(t, "navigated")).toBe("截图时页面变了，没有添加账号。");
    expect(scanText(t, "no_match")).toContain("请重新扫描");
    expect(scanText(t, "locked")).toBe(refusalText(t, "locked"));
    expect(scanText(t, "later_refusal")).toBe("没有完成（later_refusal）。");
  });

  it("give the manifests their name, description, the shortcuts' names and the menu's item", () => {
    for (const [locale, dictionary] of [
      ["en", extensionEn],
      ["zh_CN", extensionZhCN],
    ] as const) {
      const file = messages(locale);
      expect({
        locale,
        name: file.name?.message,
        description: file.description?.message,
        command: file.commandFill?.message,
        menu: file.commandMenu?.message,
        scan: file.commandScan?.message,
        menuScan: file.menuScan?.message,
      }).toEqual({
        locale,
        name: dictionary.manifest.name,
        description: dictionary.manifest.description,
        command: dictionary.manifest.commandFill,
        menu: dictionary.manifest.commandMenu,
        scan: dictionary.manifest.commandScan,
        menuScan: dictionary.manifest.menuScan,
      });
    }
    // The manifest names the scan command's description, and no key of its own.
    const manifest = JSON.parse(
      readFileSync(resolve(import.meta.dirname, "../../manifest/base.json"), "utf8"),
    ) as { commands: Record<string, unknown>; permissions: string[] };
    expect(manifest.commands["scan-qr"]).toEqual({ description: "__MSG_commandScan__" });
    expect(manifest.permissions).toContain("contextMenus");
    // The stores' limit on a description.
    expect(extensionEn.manifest.description.length).toBeLessThanOrEqual(132);
  });
});
