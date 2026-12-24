import { MockBackend, sampleEntries, sampleItems } from "@lockra/shared/mock";
import { act, screen, within } from "@testing-library/react";
import { ready, renderApp } from "../test/render";

describe("Shell", () => {
  it("navigates with the sidebar, and each page titles itself (board A1)", async () => {
    const { user } = renderApp();
    await ready();
    const title = () => screen.getByRole("heading", { level: 1 });
    expect(title()).toHaveTextContent("验证码");
    for (const [nav, page] of [
      ["导入", "page-import"],
      ["导出", "page-export"],
      ["备份", "page-backup"],
      ["验证码", "page-codes"],
    ] as const) {
      await user.click(
        within(screen.getByRole("navigation", { name: "主导航" })).getByRole("button", {
          name: new RegExp(`^${nav}`),
        }),
      );
      expect(await screen.findByTestId(page)).toBeInTheDocument();
      expect(title()).toHaveTextContent(nav);
    }
  });

  it("keeps only the drag strip and the window's own things in the title bar", async () => {
    renderApp();
    await ready();
    const banner = screen.getByRole("banner");
    expect(within(banner).queryByRole("heading")).toBeNull();
    expect(screen.queryByTestId("title-bar-readout")).toBeNull();
    expect(screen.queryByTestId("title-bar-search")).toBeNull();
    // The shortcut footer is gone; the keys live in the buttons' tooltips.
    expect(screen.queryByRole("contentinfo")).toBeNull();
    expect(screen.getByTestId("sidebar-lock")).toHaveAttribute("title", "锁定 · Ctrl L");
    expect(screen.getByTestId("sidebar-settings")).toHaveAttribute("title", "设置 · Ctrl ,");
  });

  it("opens Settings › 同步 from the sidebar's 同步", async () => {
    const { user } = renderApp();
    await ready();
    await user.click(
      within(screen.getByRole("navigation", { name: "主导航" })).getByRole("button", {
        name: "同步",
      }),
    );
    const dialog = await screen.findByRole("dialog", { name: "设置" });
    expect(within(dialog).getByRole("tab", { name: "同步" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    // Still on the codes: 同步 is not a page.
    expect(screen.getByTestId("page-codes")).toBeInTheDocument();
  });

  it("regression: the shell's row cannot grow past the window, so only the page body scrolls", async () => {
    renderApp();
    await ready();
    const shell = screen.getByTestId("shell");
    expect(shell.style.gridTemplateRows).toBe("minmax(0, 1fr)");
    expect(shell).toHaveClass("h-full", "overflow-hidden");
    expect(screen.getByTestId("page-body")).toHaveClass("min-h-0", "overflow-y-auto");
  });

  it("bounds 密码 to the window, its list and details scrolling; the other pages keep the body's scroll", async () => {
    const entries = sampleEntries();
    const { user } = renderApp({
      backend: new MockBackend({
        entries,
        passwords: true,
        items: sampleItems(entries),
        settings: { locale: "zh-cn" },
      }),
    });
    await ready();
    const body = () => screen.getByTestId("page-body");
    const column = () => body().firstElementChild;
    const nav = within(screen.getByRole("navigation", { name: "主导航" }));
    const scrolling = () => {
      expect(body()).toHaveClass("min-h-0", "overflow-y-auto");
      expect(body()).not.toHaveClass("overflow-hidden");
      expect(column()).toHaveClass("max-w-[1040px]", "pb-8");
      expect(column()).not.toHaveClass("h-full");
    };
    scrolling();
    await user.click(nav.getByRole("button", { name: /^密码/ }));
    expect(await screen.findByTestId("page-passwords")).toBeInTheDocument();
    // The body keeps its scroll: a menu or rows of filters taller than the window stay reachable.
    expect(body()).toHaveClass("min-h-0", "overflow-y-auto");
    expect(body()).not.toHaveClass("overflow-hidden");
    expect(column()).toHaveClass("flex", "h-full", "min-h-0", "max-w-[1600px]", "flex-col", "pb-6");
    // The list and the details keep a floor, so many filters push the page down instead of
    // squeezing the list away.
    expect(screen.getByTestId("passwords-split")).toHaveClass("min-h-[320px]");
    expect(column()).not.toHaveClass("max-w-[1040px]");
    // 生成器, a page of 密码, scrolls as the others do.
    await user.click(screen.getByTestId("passwords-generator"));
    expect(await screen.findByTestId("page-generator")).toBeInTheDocument();
    scrolling();
    await user.click(nav.getByRole("button", { name: /^导入/ }));
    expect(await screen.findByTestId("page-import")).toBeInTheDocument();
    scrolling();
  });

  it("reads out the vault state, the auto-lock and the sync on the sidebar's status card", async () => {
    const { user } = renderApp();
    await ready();
    expect(screen.getByTestId("sidebar-status")).toHaveTextContent(
      "已解锁5 分钟后自动锁定未开启同步",
    );
    // The icon rail keeps the buttons and drops the card.
    await user.click(screen.getByRole("button", { name: "收起为图标栏" }));
    expect(screen.queryByTestId("sidebar-status")).toBeNull();
    expect(screen.getByTestId("sidebar-buttons")).toHaveClass("flex-col");
    expect(screen.getByTestId("sidebar-lock")).toBeInTheDocument();
  });

  it("copies an account's code from the command palette", async () => {
    const { user, backend } = renderApp();
    await ready();
    await user.keyboard("{Control>}k{/Control}");
    const palette = await screen.findByRole("dialog", { name: "命令菜单" });
    expect(within(palette).getByText("组件展示（仅开发版）")).toBeInTheDocument();
    await user.keyboard("Cloudflare{Enter}");
    expect(screen.queryByRole("dialog", { name: "命令菜单" })).not.toBeInTheDocument();
    expect(backend.calls.at(-1)).toMatchObject({ command: "entry_copy" });
  });

  it("runs the actions of the palette", async () => {
    const { user, backend } = renderApp({
      mock: { clipboard: "otpauth://totp/Clip:me?secret=JBSWY3DPEHPK3PXP" },
    });
    await ready();
    const run = async (label: string) => {
      await user.keyboard("{Control>}k{/Control}");
      await screen.findByRole("dialog", { name: "命令菜单" });
      await user.keyboard(`${label}{Enter}`);
    };
    await run("粘贴 otpauth");
    expect(screen.getByRole("dialog", { name: "粘贴 otpauth 链接" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await run("扫描图片");
    expect(await screen.findByTestId("page-import")).toBeInTheDocument();
    await run("备份");
    expect(await screen.findByTestId("page-backup")).toBeInTheDocument();
    await run("从剪贴板");
    expect(backend.calls.at(-1)).toEqual({ command: "import_clipboard" });
    await run("设置");
    expect(await screen.findByRole("dialog", { name: "设置" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await run("锁定");
    expect(await screen.findByTestId("page-unlock")).toBeInTheDocument();
  });

  it("answers the global shortcuts", async () => {
    const { user } = renderApp();
    await ready();
    await user.keyboard("/");
    expect(screen.getByTestId("codes-search")).toHaveFocus();
    await user.click(
      within(screen.getByRole("navigation", { name: "主导航" })).getByRole("button", {
        name: /^导出/,
      }),
    );
    await user.keyboard("{Control>}f{/Control}");
    expect(await screen.findByTestId("codes-search")).toHaveFocus();
    await user.keyboard("{Control>}n{/Control}");
    expect(screen.getByRole("dialog", { name: "手动添加账号" })).toBeInTheDocument();
    // An open dialog keeps the keys to itself.
    await user.keyboard("{Control>}l{/Control}");
    expect(screen.getByTestId("page-codes")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await user.keyboard("{Control>}l{/Control}");
    expect(await screen.findByTestId("page-unlock")).toBeInTheDocument();
  });

  it("locks from the sidebar, collapses it, and cycles the theme", async () => {
    const { user, backend } = renderApp();
    await ready();
    await user.click(screen.getByRole("button", { name: "收起为图标栏" }));
    expect(localStorage.getItem("lockra.sidebar.collapsed")).toBe("1");
    await user.click(screen.getByRole("button", { name: "展开侧栏" }));
    expect(localStorage.getItem("lockra.sidebar.collapsed")).toBe("0");
    await user.click(screen.getByRole("button", { name: /切换到/ }));
    expect(backend.calls.at(-1)).toMatchObject({
      command: "settings_set",
      settings: { follow_system_theme: false, theme: "light" },
    });
    await user.click(screen.getByRole("button", { name: /切换到/ }));
    expect(backend.calls.at(-1)).toMatchObject({ settings: { theme: "dark" } });
    await user.click(screen.getByTestId("sidebar-lock"));
    expect(await screen.findByTestId("page-unlock")).toBeInTheDocument();
  });

  it("goes to the import page when a preview arrives (a drop, a restore)", async () => {
    const { backend } = renderApp();
    await ready();
    await act(async () => {
      await backend.pickImportFiles("images");
    });
    expect(screen.getByTestId("page-import")).toBeInTheDocument();
    expect(
      within(screen.getByRole("navigation", { name: "主导航" })).getByText("3"),
    ).toBeInTheDocument();
  });
});
