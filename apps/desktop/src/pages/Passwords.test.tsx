import {
  MOCK_PASSWORD,
  MockBackend,
  type MockOptions,
  mockEntry,
  mockItemView,
  sampleEntries,
  sampleItems,
} from "@lockra/shared/mock";
import { act, fireEvent, screen, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { ready, renderApp } from "../test/render";

/** The app with password management on and the sample logins (twelve, three favourites). */
function renderPasswords(options: MockOptions = {}) {
  const entries = sampleEntries();
  const backend = new MockBackend({
    entries,
    passwords: true,
    items: sampleItems(entries),
    ...options,
    settings: { locale: "zh-cn", ...options.settings },
  });
  return renderApp({ backend });
}

async function openPage(user: UserEvent) {
  await ready();
  await user.click(
    within(screen.getByRole("navigation", { name: "主导航" })).getByRole("button", {
      name: /^密码/,
    }),
  );
  return within(await screen.findByTestId("page-passwords"));
}

function rows(): HTMLElement[] {
  return screen.getAllByTestId("password-row");
}

function names(): string[] {
  return rows().map((r) => r.querySelector(".truncate")?.textContent ?? "");
}

function row(name: string): HTMLElement {
  const found = rows().find((r) => r.querySelector(".truncate")?.textContent === name);
  if (!found) throw new Error(`no row ${name}`);
  return found;
}

function detail() {
  return within(screen.getByTestId("item-detail"));
}

function lastCall(backend: MockBackend, command: string) {
  return backend.calls.filter((c) => c.command === command).at(-1);
}

describe("Passwords", () => {
  it("is offered only where password management is", async () => {
    const { user, backend } = renderApp();
    await ready();
    const nav = within(screen.getByRole("navigation", { name: "主导航" }));
    expect(nav.queryByRole("button", { name: /^密码/ })).toBeNull();
    // Nor are the link suggestions asked for.
    expect(backend.calls.filter((c) => c.command.startsWith("link_suggestions"))).toEqual([]);
    await user.keyboard("{Control>}k{/Control}");
    const palette = within(await screen.findByRole("dialog", { name: "命令菜单" }));
    expect(palette.queryByText("密码")).toBeNull();
  });

  it("lists the logins in their groups, with the facts, the filters and the tags (board 01)", async () => {
    const { user } = renderPasswords();
    const page = await openPage(user);
    expect(page.getByRole("heading", { level: 1, name: "密码" })).toBeInTheDocument();
    expect(page.getByTestId("page-subtitle")).toHaveTextContent("12 个登录项 · 2 个分组");
    expect(
      screen.getAllByTestId("passwords-section").map((s) => s.getAttribute("aria-label")),
    ).toEqual(["个人", "工作", "未分组"]);
    // Favourites first in each group, then by name.
    expect(names().slice(4, 9)).toEqual(["GitHub", "AWS 控制台", "Cloudflare", "Figma", "Notion"]);
    expect(within(row("GitHub")).getByTestId("row-favorite-mark")).toBeInTheDocument();
    expect(within(row("招商银行")).getByTestId("row-protected")).toBeInTheDocument();
    expect(row("GitHub")).toHaveTextContent("验证码");
    expect(row("V2EX")).toHaveTextContent("冲突");

    const chips = within(page.getByTestId("passwords-chips"));
    await user.click(chips.getByRole("radio", { name: "收藏 3" }));
    expect(names()).toEqual(["GitHub", "Google", "招商银行"]);
    expect(screen.queryAllByTestId("passwords-section")).toHaveLength(0);
    await user.click(chips.getByRole("radio", { name: /^全部/ }));

    await user.click(page.getByTestId("passwords-tags-menu"));
    await user.click(screen.getByRole("menuitemcheckbox", { name: "开发 · 3" }));
    expect(names()).toEqual(["GitHub", "AWS 控制台", "Cloudflare"]);
    await user.click(chips.getByRole("radio", { name: "个人 4" }));
    expect(screen.queryAllByTestId("password-row")).toHaveLength(0);
    await user.click(page.getByTestId("passwords-tags-clear"));
    expect(names()).toHaveLength(4);
  });

  it("searches, and offers a new login named after what found nothing", async () => {
    const { user } = renderPasswords();
    const page = await openPage(user);
    const search = page.getByTestId("passwords-search");
    await user.type(search, "acme");
    // The user names and the email addresses are searched too.
    expect(names()).toEqual(["AWS 控制台", "Cloudflare", "Figma", "Notion"]);
    await user.clear(search);
    await user.type(search, "paypal");
    expect(page.getByText("没有匹配「paypal」的登录项")).toBeInTheDocument();
    await user.click(page.getByTestId("passwords-create-from-search"));
    const form = within(screen.getByRole("dialog", { name: "新建登录项" }));
    expect(form.getByTestId("item-form-title")).toHaveValue("paypal");
  });

  it("selects with a click or the arrows, shows the details and copies with Enter", async () => {
    const { user, backend } = renderPasswords();
    const page = await openPage(user);
    expect(page.getByTestId("items-overview")).toHaveTextContent(
      "详情会显示在这里。也可以按 ↑ ↓ 在列表中移动。",
    );
    await user.click(row("GitHub"));
    expect(row("GitHub")).toHaveAttribute("aria-selected", "true");
    expect(detail().getByRole("heading", { level: 2, name: "GitHub" })).toBeInTheDocument();
    expect(detail().getByText("octocat")).toBeInTheDocument();
    expect(detail().getByTestId("detail-code")).toHaveTextContent("关联「GitHub: octocat」");
    expect(detail().getByText("https://github.com/login")).toBeInTheDocument();
    expect(detail().getByText("2 条")).toBeInTheDocument();
    await user.keyboard("{ArrowDown}");
    expect(row("AWS 控制台")).toHaveAttribute("aria-selected", "true");
    expect(detail().getByRole("heading", { level: 2, name: "AWS 控制台" })).toBeInTheDocument();
    await user.keyboard("{ArrowUp}{Enter}");
    expect(lastCall(backend, "item_copy")).toMatchObject({ part: { type: "password" } });
    expect(within(row("GitHub")).getByTestId("row-copied")).toHaveTextContent("已复制密码");
    await user.click(within(row("Figma")).getByTestId("row-copy-username"));
    expect(lastCall(backend, "item_copy")).toMatchObject({ part: { type: "email" } });
  });

  it("keeps the header and the tools in place while the list and the details scroll on their own", async () => {
    const { user } = renderPasswords();
    const page = await openPage(user);
    expect(screen.getByTestId("page-passwords")).toHaveClass(
      "flex",
      "h-full",
      "min-h-0",
      "flex-col",
    );
    expect(page.getByTestId("page-header")).toHaveClass("shrink-0");
    expect(page.getByTestId("passwords-tools")).toHaveClass("shrink-0");
    const split = page.getByTestId("passwords-split");
    expect(split).toHaveClass(
      "grid",
      // A floor: many rows of filters push the page down rather than squeeze the list away.
      "min-h-[320px]",
      "flex-1",
      "grid-cols-[minmax(0,3fr)_minmax(0,2fr)]",
    );
    expect(split).not.toHaveClass("items-start");
    // The list scrolls in its card; its section headings stay at the top of it, on the card's
    // surface (its opaque role: 澄空's fill would let the rows show through).
    const scroller = page.getByTestId("passwords-scroll");
    expect(scroller).toHaveClass("min-h-0", "flex-1", "overflow-y-auto");
    expect(within(scroller).getByTestId("passwords-list")).toBeInTheDocument();
    const headings = page.getAllByTestId("passwords-group-toggle");
    expect(headings).toHaveLength(3);
    for (const heading of headings)
      expect(heading).toHaveClass("sticky", "top-0", "bg-surface-solid");
    // The detail column: as tall as the list, its card scrolling on its own, no sticky wrapper.
    const column = page.getByTestId("passwords-detail");
    expect(column).toHaveClass("min-h-0");
    expect(column).not.toHaveClass("sticky");
    expect(page.getByTestId("items-overview")).toHaveClass("h-full", "overflow-y-auto");
    await user.click(row("GitHub"));
    const card = screen.getByTestId("item-detail");
    expect(card.parentElement).toBe(column);
    expect(card).toHaveClass("h-full", "overflow-y-auto");
    expect(card.className).not.toMatch(/max-h-/);
  });

  it("shows an overview while no login is selected: the counts, the logins used last; a click opens one", async () => {
    const { user } = renderPasswords();
    const page = await openPage(user);
    const overview = within(page.getByTestId("items-overview"));
    expect(overview.getByRole("heading", { level: 2, name: "概览" })).toBeInTheDocument();
    expect(overview.getByTestId("overview-logins")).toHaveTextContent(/^登录项12$/);
    expect(overview.getByTestId("overview-with-code")).toHaveTextContent(/^带验证码4$/);
    expect(overview.getByTestId("overview-favorites")).toHaveTextContent(/^收藏3$/);
    expect(overview.getByTestId("overview-groups")).toHaveTextContent(/^分组2$/);
    // Figma was used last, then GitHub; the others never were.
    expect(overview.getByRole("heading", { level: 3, name: "最近使用" })).toBeInTheDocument();
    const recent = overview.getAllByTestId("overview-recent");
    expect(recent.map((r) => r.querySelector(".truncate")?.textContent)).toEqual([
      "Figma",
      "GitHub",
    ]);
    expect(recent[0]).toHaveTextContent("alex@acme.dev");
    expect(page.getByTestId("items-overview")).toHaveTextContent("详情会显示在这里");
    await user.click(recent[0] ?? document.body);
    expect(row("Figma")).toHaveAttribute("aria-selected", "true");
    expect(detail().getByRole("heading", { level: 2, name: "Figma" })).toBeInTheDocument();
    expect(page.queryByTestId("items-overview")).toBeNull();
    // The overview is gone with the button that was clicked: the focus moves to the login's row,
    // where ↑ ↓ and Enter go on working.
    await vi.waitFor(() => expect(row("Figma")).toHaveFocus());
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toHaveAttribute("data-testid", "password-row");
    expect(document.activeElement).not.toBe(row("Figma"));
  });

  it("lists the logins added last while none was used, six at most, and counts only codes that exist", async () => {
    const github = mockEntry("GitHub", "octocat");
    const items = Array.from({ length: 8 }, (_, i) => ({
      view: mockItemView(`登录 ${i + 1}`, {
        username: `user${i + 1}`,
        created_at_ms: 1_790_000_000_000 + i * 60_000,
        // One linked to an account that exists, one to an account since deleted.
        totp_entry: i === 0 ? github.view.id : i === 1 ? "gone" : null,
      }),
    }));
    const { user } = renderPasswords({ entries: [github], items });
    const page = await openPage(user);
    const overview = within(page.getByTestId("items-overview"));
    expect(overview.getByTestId("overview-logins")).toHaveTextContent(/8$/);
    expect(overview.getByTestId("overview-with-code")).toHaveTextContent(/1$/);
    expect(overview.getByTestId("overview-favorites")).toHaveTextContent(/0$/);
    expect(overview.getByTestId("overview-groups")).toHaveTextContent(/0$/);
    expect(overview.queryByRole("heading", { level: 3, name: "最近使用" })).toBeNull();
    expect(overview.getByRole("heading", { level: 3, name: "最近添加" })).toBeInTheDocument();
    expect(
      overview
        .getAllByTestId("overview-recent")
        .map((r) => r.querySelector(".truncate")?.textContent),
    ).toEqual(["登录 8", "登录 7", "登录 6", "登录 5", "登录 4", "登录 3"]);
  });

  it("switches the rows to 紧凑 and back, the choice kept in the settings", async () => {
    const { user, backend } = renderPasswords();
    const page = await openPage(user);
    const control = page.getByTestId("passwords-rows");
    expect(control).toHaveAccessibleName("行高");
    // Between the sort and the list's ⋯.
    expect(
      page.getByTestId("passwords-sort").compareDocumentPosition(control) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      control.compareDocumentPosition(page.getByTestId("passwords-more")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const choice = within(control);
    expect(choice.getByRole("radio", { name: "标准" })).toHaveAttribute("aria-checked", "true");
    expect(rows().filter((r) => r.hasAttribute("data-compact"))).toEqual([]);
    await user.click(choice.getByRole("radio", { name: "紧凑" }));
    expect(lastCall(backend, "settings_set")).toMatchObject({
      settings: { item_rows: "compact", item_sort: "name" },
    });
    await vi.waitFor(() =>
      expect(choice.getByRole("radio", { name: "紧凑" })).toHaveAttribute("aria-checked", "true"),
    );
    expect(rows()).toHaveLength(12);
    expect(rows().every((r) => r.dataset.compact === "true")).toBe(true);
    await user.click(choice.getByRole("radio", { name: "标准" }));
    expect(lastCall(backend, "settings_set")).toMatchObject({
      settings: { item_rows: "standard" },
    });
    await vi.waitFor(() =>
      expect(rows().filter((r) => r.hasAttribute("data-compact"))).toEqual([]),
    );
  });

  it("opens with the rows the settings keep", async () => {
    const { user } = renderPasswords({ settings: { item_rows: "compact" } });
    await openPage(user);
    expect(rows()).toHaveLength(12);
    expect(rows().every((r) => r.dataset.compact === "true")).toBe(true);
  });

  it("links a login's code from its detail, changes it and unlinks it, without the edit dialog", async () => {
    const { user, backend } = renderPasswords();
    await openPage(user);
    await user.click(row("Figma"));
    expect(detail().queryByTestId("detail-code")).not.toBeInTheDocument();
    expect(detail().getByTestId("detail-no-code")).toHaveTextContent("未关联验证码");
    await user.click(detail().getByTestId("detail-code-link"));
    let picker = within(await screen.findByTestId("item-form-code-picker"));
    await user.click(picker.getAllByTestId("item-form-code-option")[0] as HTMLElement);
    const linked = lastCall(backend, "item_update");
    expect(linked).toMatchObject({ patch: { totp_entry: expect.any(String) } });
    expect(await detail().findByTestId("detail-code")).toBeInTheDocument();
    expect(screen.queryByTestId("item-form-code-picker")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: /编辑/ })).not.toBeInTheDocument();
    // Another account, from the row itself.
    await user.click(detail().getByRole("button", { name: "更换验证码" }));
    picker = within(await screen.findByTestId("item-form-code-picker"));
    await user.click(picker.getAllByTestId("item-form-code-option")[1] as HTMLElement);
    const changed = lastCall(backend, "item_update");
    expect(changed).toMatchObject({ patch: { totp_entry: expect.any(String) } });
    expect(changed).not.toEqual(linked);
    // Unlinked.
    await user.click(detail().getByRole("button", { name: "取消关联验证码" }));
    expect(lastCall(backend, "item_update")).toMatchObject({ patch: { totp_entry: null } });
    expect(await detail().findByTestId("detail-code-link")).toBeInTheDocument();
  });

  it("offers no code to link or unlink on a login of a later Lockra", async () => {
    const entries = sampleEntries();
    const github = entries.find((e) => e.view.issuer === "GitHub")?.view.id ?? null;
    const { user } = renderPasswords({
      entries,
      items: [
        { view: mockItemView("Linked", { read_only: true, totp_entry: github }) },
        { view: mockItemView("Unlinked", { read_only: true }) },
      ],
    });
    await openPage(user);
    await user.click(row("Linked"));
    expect(detail().getByTestId("detail-copy-code")).toBeInTheDocument();
    expect(detail().queryByTestId("detail-code-change")).not.toBeInTheDocument();
    expect(detail().queryByTestId("detail-code-unlink")).not.toBeInTheDocument();
    await user.click(row("Unlinked"));
    expect(detail().queryByTestId("detail-no-code")).not.toBeInTheDocument();
  });

  it("opens a login's code picker from any page when an extension asks to link a code", async () => {
    // 2026-10-20: the extension's save prompt took a one-time code (NDKEY's ADFS asks for it in a
    // password field) and offers 「关联验证码…」. The account is picked here, never in the browser.
    const entries = sampleEntries();
    const items = sampleItems(entries);
    const id = (title: string) => items.find((i) => i.view.title === title)?.view.id ?? "";
    const { user, backend } = renderPasswords({ entries, items });
    await ready();
    expect(screen.getByTestId("page-codes")).toBeInTheDocument();
    act(() => backend.simulateLinkCodeRequest(id("Figma"), "chrome"));
    expect(await screen.findByText("Chrome 请求为「Figma」关联验证码")).toBeInTheDocument();
    const picker = await screen.findByRole("dialog", { name: "关联验证码" });
    expect(screen.getByTestId("page-passwords")).toBeInTheDocument();
    expect(row("Figma")).toHaveAttribute("aria-selected", "true");
    expect(detail().getByRole("heading", { level: 2, name: "Figma" })).toBeInTheDocument();
    await user.click(within(picker).getAllByTestId("item-form-code-option")[0] as HTMLElement);
    expect(lastCall(backend, "item_update")).toMatchObject({
      id: id("Figma"),
      patch: { totp_entry: expect.any(String) },
    });
    expect(await detail().findByTestId("detail-code")).toBeInTheDocument();
    expect(screen.queryByTestId("item-form-code-picker")).not.toBeInTheDocument();
    // A login linked already opens it the same way: the user changes its code there, or not.
    const updates = () => backend.calls.filter((c) => c.command === "item_update").length;
    const before = updates();
    act(() => backend.simulateLinkCodeRequest(id("GitHub"), "chrome"));
    const again = await screen.findByRole("dialog", { name: "关联验证码" });
    expect(detail().getByRole("heading", { level: 2, name: "GitHub" })).toBeInTheDocument();
    await user.click(within(again).getByRole("button", { name: "取消" }));
    expect(screen.queryByTestId("item-form-code-picker")).not.toBeInTheDocument();
    expect(updates()).toBe(before);
    // Once: the login shown again later opens no picker by itself.
    await user.click(row("Figma"));
    await user.click(row("GitHub"));
    expect(detail().getByRole("heading", { level: 2, name: "GitHub" })).toBeInTheDocument();
    expect(screen.queryByTestId("item-form-code-picker")).not.toBeInTheDocument();
  });

  it("opens no code picker over a dialog the user has open, but over another login's picker", async () => {
    const entries = sampleEntries();
    const items = sampleItems(entries);
    const id = (title: string) => items.find((i) => i.view.title === title)?.view.id ?? "";
    const { user, backend } = renderPasswords({ entries, items });
    await ready();
    await user.keyboard("{Control>}n{/Control}");
    const adding = await screen.findByRole("dialog", { name: "手动添加账号" });
    act(() => backend.simulateLinkCodeRequest(id("Figma"), "chrome"));
    // The toast says what was asked; the dialog stays as it is.
    expect(await screen.findByText("Chrome 请求为「Figma」关联验证码")).toBeInTheDocument();
    expect(screen.queryByTestId("item-form-code-picker")).toBeNull();
    expect(screen.queryByTestId("page-passwords")).toBeNull();
    expect(adding).toBeInTheDocument();
    // A code picker open on another login gives way: the request is what the user just did.
    await user.keyboard("{Escape}");
    await openPage(user);
    await user.click(row("Figma"));
    await user.click(detail().getByTestId("detail-code-link"));
    await screen.findByTestId("item-form-code-picker");
    act(() => backend.simulateLinkCodeRequest(id("GitHub"), "chrome"));
    expect(await screen.findByText("Chrome 请求为「GitHub」关联验证码")).toBeInTheDocument();
    expect(await detail().findByRole("heading", { level: 2, name: "GitHub" })).toBeInTheDocument();
    expect(await screen.findAllByTestId("item-form-code-picker")).toHaveLength(1);
    // It goes with its pane: another page closes it, and coming back opens none.
    await user.keyboard("{Control>}k{/Control}");
    await screen.findByRole("dialog", { name: "命令菜单" });
    await user.keyboard("备份{Enter}");
    expect(await screen.findByTestId("page-backup")).toBeInTheDocument();
    await openPage(user);
    expect(detail().getByRole("heading", { level: 2, name: "GitHub" })).toBeInTheDocument();
    expect(screen.queryByTestId("item-form-code-picker")).not.toBeInTheDocument();
  });

  it("shows the notes and hidden fields on request and hides them after two minutes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { user, backend } = renderPasswords();
      await openPage(user);
      await user.click(row("GitHub"));
      await user.click(detail().getByTestId("detail-notes-show"));
      expect(detail().getByTestId("detail-notes")).toHaveTextContent(
        "公司组织 acme-corp 的管理员。",
      );
      expect(lastCall(backend, "item_reveal")).toMatchObject({ parts: { notes: true } });
      await user.click(detail().getByTestId("detail-field-show"));
      expect(detail().getByText("a1b2-c3d4-e5f6")).toBeInTheDocument();
      expect(backend.calls.some((c) => c.command === "secret_view_closed")).toBe(false);
      act(() => {
        vi.advanceTimersByTime(121_000);
      });
      expect(detail().queryByTestId("detail-notes")).toBeNull();
      expect(detail().queryByText("a1b2-c3d4-e5f6")).toBeNull();
      expect(lastCall(backend, "secret_view_closed")).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks a 「填充前验证」 login for the master password before its secret leaves", async () => {
    const { user, backend } = renderPasswords();
    await openPage(user);
    await user.click(within(row("招商银行")).getByTestId("row-copy-password"));
    const verify = within(screen.getByRole("dialog", { name: "验证身份" }));
    expect(verify.getByText("输入主密码以复制「招商银行」。")).toBeInTheDocument();
    await user.type(verify.getByLabelText("主密码"), "wrong{Enter}");
    expect(await verify.findByText("密码错误")).toBeInTheDocument();
    await user.type(verify.getByLabelText("主密码"), `${MOCK_PASSWORD}{Enter}`);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(lastCall(backend, "item_copy")).toMatchObject({
      part: { type: "password" },
      password: MOCK_PASSWORD,
    });
    // The user name is no secret: it goes without asking.
    await user.click(row("招商银行"));
    await user.click(detail().getByTestId("detail-copy-username"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows a password in its own dialog, then ends the secret view (board 08)", async () => {
    const { user, backend } = renderPasswords({ platform: "linux" });
    await openPage(user);
    await user.click(within(row("GitHub")).getByTestId("password-row-menu"));
    await user.click(screen.getByRole("menuitem", { name: "显示密码…" }));
    const shown = within(await screen.findByRole("dialog", { name: "GitHub · octocat" }));
    expect(shown.getByTestId("item-revealed-password")).toHaveTextContent("x7#Kq9!vLm2@Rt4z");
    expect(shown.getByText("16 个字符 · 大小写字母、数字和符号")).toBeInTheDocument();
    expect(shown.getByText("Linux 无法阻止截屏或录屏，请注意屏幕共享。")).toBeInTheDocument();
    expect(shown.getByTestId("item-reveal-countdown")).toHaveTextContent("密码将在 120 秒后隐藏");
    await user.click(shown.getByTestId("item-reveal-copy"));
    expect(lastCall(backend, "item_copy")).toMatchObject({ part: { type: "password" } });
    expect(backend.calls.some((c) => c.command === "secret_view_closed")).toBe(false);
    await user.click(shown.getByRole("button", { name: "完成" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(backend.calls.at(-1)).toEqual({ command: "secret_view_closed" });
  });

  it("adds a login with a generated password and selects it (boards 06, 09)", async () => {
    const { user, backend } = renderPasswords();
    await openPage(user);
    await user.keyboard("{Control>}n{/Control}");
    const dialog = screen.getByRole("dialog", { name: "新建登录项" });
    const form = within(dialog);
    expect(form.getByTestId("item-form-save")).toBeDisabled();
    await user.type(form.getByTestId("item-form-title"), "Example");
    await user.type(form.getByTestId("item-form-username"), "me");
    await user.type(form.getByRole("textbox", { name: "网站" }), "not a url");
    await user.click(form.getByTestId("item-form-save"));
    expect(form.getByTestId("item-form-errors")).toHaveTextContent("有 1 处需要修改");
    expect(form.getByText("这不是一个网址")).toBeInTheDocument();
    const site = form.getByRole("textbox", { name: "网站" });
    expect(site).toHaveFocus();
    await user.clear(site);
    await user.type(site, "example.com");

    await user.click(form.getByTestId("item-form-generate"));
    const generator = within(screen.getByRole("dialog", { name: "生成密码" }));
    const made = await generator.findByTestId("generator-password");
    await vi.waitFor(() => expect(made.textContent).not.toBe("—"));
    const password = made.textContent ?? "";
    expect(lastCall(backend, "generator_generate")).toMatchObject({ domain: "example.com" });
    await user.click(generator.getByTestId("generator-use"));
    expect(form.getByTestId("item-form-password")).toHaveValue(password);

    await user.click(form.getByTestId("item-form-add-field"));
    const field = within(form.getByTestId("item-form-field"));
    await user.type(field.getByRole("textbox", { name: "名称" }), "PIN");
    await user.click(field.getByRole("radio", { name: "隐藏" }));
    await user.type(field.getByLabelText("值"), "1234");
    await user.click(form.getByRole("radio", { name: /填充前验证/ }));
    await user.click(form.getByTestId("item-form-save"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(lastCall(backend, "item_add")).toMatchObject({
      draft: {
        title: "Example",
        username: "me",
        password: { type: "generated" },
        urls: [{ url: "example.com", matching: "domain" }],
        protection: "confirm",
        fields: [{ label: "PIN", value: { type: "set", value: "1234" }, hidden: true }],
      },
    });
    expect(row("Example")).toHaveAttribute("aria-selected", "true");
    expect(detail().getByRole("heading", { level: 2, name: "Example" })).toBeInTheDocument();
  });

  it("edits only what changed, keeps the secrets it did not show, and deletes after confirming", async () => {
    const { user, backend } = renderPasswords();
    await openPage(user);
    await user.click(row("GitHub"));
    await user.click(detail().getByTestId("item-edit"));
    let form = within(screen.getByRole("dialog", { name: "编辑登录项" }));
    expect(form.getByTestId("item-form-password")).toHaveValue("");
    expect(form.getByTestId("item-form-password")).toHaveAttribute("placeholder", "（不变）");
    expect(form.getByTestId("item-form-code")).toHaveTextContent("GitHub");
    const title = form.getByTestId("item-form-title");
    await user.clear(title);
    await user.type(title, "GitHub 公司");
    // Typing a password and taking it back keeps the old one.
    await user.type(form.getByTestId("item-form-password"), "x");
    await user.clear(form.getByTestId("item-form-password"));
    await user.click(form.getByTestId("item-form-notes-load"));
    expect(form.getByTestId("item-form-notes")).toHaveValue(
      "公司组织 acme-corp 的管理员。\n恢复码打印件在抽屉里。",
    );
    await user.click(form.getByTestId("item-form-code-unlink"));
    await user.click(form.getByTestId("item-form-save"));
    const patch = lastCall(backend, "item_update");
    expect(patch).toMatchObject({ patch: { title: "GitHub 公司", totp_entry: null } });
    expect(patch).not.toHaveProperty("patch.password");
    expect(patch).toHaveProperty("patch.notes", {
      type: "set",
      value: "公司组织 acme-corp 的管理员。\n恢复码打印件在抽屉里。",
    });
    expect(backend.calls.at(-1)).toEqual({ command: "secret_view_closed" });

    await user.click(detail().getByTestId("item-edit"));
    form = within(screen.getByRole("dialog", { name: "编辑登录项" }));
    await user.click(form.getByTestId("item-form-delete"));
    const confirm = within(screen.getByRole("dialog", { name: "删除登录项？" }));
    expect(confirm.getByTestId("item-delete")).toHaveTextContent(
      "「GitHub 公司」会从这台设备上删除",
    );
    await user.click(confirm.getByRole("button", { name: "取消" }));
    expect(screen.getByRole("dialog", { name: "编辑登录项" })).toBeInTheDocument();
    await user.click(form.getByTestId("item-form-delete"));
    await user.click(
      within(screen.getByRole("dialog", { name: "删除登录项？" })).getByTestId(
        "item-delete-confirm",
      ),
    );
    expect(lastCall(backend, "item_delete")).toMatchObject({ ids: [expect.any(String)] });
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(names()).not.toContain("GitHub 公司");
    expect(screen.getByTestId("items-overview")).toBeInTheDocument();
    expect(screen.queryByTestId("item-detail")).toBeNull();
  });

  it("settles a conflict with the other value (board 05-c)", async () => {
    const { user, backend } = renderPasswords();
    await openPage(user);
    await user.click(row("V2EX"));
    const conflict = within(detail().getByTestId("item-conflict"));
    expect(conflict.getByTestId("item-conflict-take")).toBeDisabled();
    await user.click(conflict.getByTestId("item-conflict-show"));
    expect(conflict.getByText("v2ex-Other#99")).toBeInTheDocument();
    await user.click(conflict.getByTestId("item-conflict-take"));
    expect(lastCall(backend, "item_update")).toMatchObject({
      patch: { settle: [{ field: "password", take: "v2-1" }] },
    });
    await vi.waitFor(() => expect(detail().queryByTestId("item-conflict")).toBeNull());
    expect(row("V2EX")).not.toHaveTextContent("冲突");
  });

  it("folds a group and keeps it folded (the core keeps it per device)", async () => {
    const { user, backend } = renderPasswords();
    const page = await openPage(user);
    const work = screen
      .getAllByTestId("passwords-section")
      .find((s) => s.getAttribute("aria-label") === "工作");
    if (!work) throw new Error("no 工作");
    await user.click(within(work).getByTestId("passwords-group-toggle"));
    expect(lastCall(backend, "view_collapse_items")).toEqual({
      command: "view_collapse_items",
      groups: ["工作"],
    });
    expect(within(work).queryAllByTestId("password-row")).toHaveLength(0);
    await user.click(page.getByTestId("passwords-more"));
    await user.click(screen.getByRole("menuitem", { name: "全部展开" }));
    expect(lastCall(backend, "view_collapse_items")).toEqual({
      command: "view_collapse_items",
      groups: [],
    });
    expect(names()).toHaveLength(12);
  });

  it("sorts as chosen, the choice kept in the settings", async () => {
    const { user, backend } = renderPasswords();
    const page = await openPage(user);
    await user.selectOptions(page.getByTestId("passwords-sort"), "recent");
    expect(lastCall(backend, "settings_set")).toMatchObject({ settings: { item_sort: "recent" } });
    // Figma was used last; the favourites stay first.
    const work = screen
      .getAllByTestId("passwords-section")
      .find((s) => s.getAttribute("aria-label") === "工作");
    expect(
      within(work ?? document.body)
        .getAllByTestId("password-row")
        .map((r) => r.querySelector(".truncate")?.textContent),
    ).toEqual(["GitHub", "Figma", "AWS 控制台", "Cloudflare", "Notion"]);
  });

  it("moves a login to another group from its menu (board 04-g)", async () => {
    const { user, backend } = renderPasswords();
    await openPage(user);
    const move = async () => {
      fireEvent.contextMenu(row("Notion"), { clientX: 200, clientY: 300 });
      await user.click(
        within(screen.getByTestId("password-context")).getByRole("menuitem", {
          name: "移到分组…",
        }),
      );
      return within(screen.getByRole("dialog", { name: "移到分组" }));
    };
    let dialog = await move();
    const field = dialog.getByRole("combobox", { name: "分组" });
    expect(field).toHaveValue("工作");
    await user.clear(field);
    await user.type(field, "个人");
    await user.click(dialog.getByRole("button", { name: "移动" }));
    expect(lastCall(backend, "item_update")).toMatchObject({ patch: { group: "个人" } });
    expect(await screen.findByText("已把「Notion」移到「个人」")).toBeInTheDocument();
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Out of every group.
    dialog = await move();
    await user.clear(dialog.getByRole("combobox", { name: "分组" }));
    await user.click(dialog.getByRole("button", { name: "移动" }));
    expect(lastCall(backend, "item_update")).toMatchObject({ patch: { group: "" } });
    expect(await screen.findByText("已把「Notion」移出分组")).toBeInTheDocument();
  });

  it("links a code made on the spot: a pasted link, a key typed in, a QR code (board 07-c)", async () => {
    const { user, backend } = renderPasswords();
    await openPage(user);
    await user.click(row("Notion"));
    await user.click(detail().getByTestId("item-edit"));
    const form = within(screen.getByRole("dialog", { name: "编辑登录项" }));
    const create = async (name: string) => {
      await user.click(
        form.queryByTestId("item-form-code-link") ?? form.getByRole("button", { name: "更换…" }),
      );
      await user.click(
        within(screen.getByTestId("item-form-code-picker")).getByRole("button", { name }),
      );
    };
    // A link pasted.
    await create("粘贴 otpauth 链接…");
    const link = within(screen.getByRole("dialog", { name: "粘贴 otpauth 链接" }));
    await user.type(
      link.getByRole("textbox", { name: "otpauth 链接" }),
      "otpauth://totp/Notion:alex?secret=MFRGGZDFMZTWQ2LK&issuer=Notion",
    );
    await user.click(link.getByRole("button", { name: "添加" }));
    expect(form.getByTestId("item-form-code")).toHaveTextContent("Notion");
    expect(screen.queryByTestId("item-form-code-picker")).toBeNull();
    // A key typed in, in its place.
    await create("手动输入密钥…");
    const manual = within(screen.getByRole("dialog", { name: "手动添加账号" }));
    await user.type(manual.getByRole("textbox", { name: "服务名称" }), "Notion 备用");
    await user.type(manual.getByLabelText("密钥"), "JBSWY3DPEHPK3PXQ");
    await user.click(manual.getByRole("button", { name: "添加" }));
    expect(form.getByTestId("item-form-code")).toHaveTextContent("Notion 备用");
    // A QR code: a screenshot of it on the clipboard.
    backend.setClipboard("otpauth://totp/Scan:me?secret=GEZDGNBVGY3TQOJR&issuer=Scan");
    await create("扫描二维码…");
    let scan = within(screen.getByRole("dialog", { name: "扫描二维码" }));
    await user.click(scan.getByRole("button", { name: "读取剪贴板" }));
    expect(form.getByTestId("item-form-code")).toHaveTextContent("Scan");
    const scanned = (await backend.getState()).entries.find((e) => e.issuer === "Scan");
    // An image of several accounts: said, nothing linked; cancelled, the picker again.
    backend.setImagePick("otpauth://totp/A:a?secret=GEZDGNBV\notpauth://totp/B:b?secret=MFRGGZDF");
    await create("扫描二维码…");
    scan = within(screen.getByRole("dialog", { name: "扫描二维码" }));
    await user.click(scan.getByRole("button", { name: "选择图片…" }));
    expect(scan.getByRole("alert")).toHaveTextContent("这里有不止一个账号");
    await user.click(scan.getByRole("button", { name: "取消" }));
    expect(screen.getByTestId("item-form-code-picker")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await vi.waitFor(() => expect(screen.queryByTestId("item-form-code-picker")).toBeNull());
    await user.click(form.getByTestId("item-form-save"));
    expect(lastCall(backend, "item_update")).toMatchObject({
      patch: { totp_entry: scanned?.id },
    });
  });

  it("links a code even before there is any account", async () => {
    const { user } = renderPasswords({ phase: "unlocked", entries: [], items: [] });
    await openPage(user);
    await user.keyboard("{Control>}n{/Control}");
    const form = within(screen.getByRole("dialog", { name: "新建登录项" }));
    await user.click(form.getByTestId("item-form-code-link"));
    const picker = within(screen.getByTestId("item-form-code-picker"));
    expect(picker.getByText("没有匹配的验证码账号")).toBeInTheDocument();
    expect(picker.getByRole("button", { name: "扫描二维码…" })).toBeInTheDocument();
  });

  it("opens a login's menu with a right click", async () => {
    const { user } = renderPasswords();
    await openPage(user);
    fireEvent.contextMenu(row("Notion"), { clientX: 200, clientY: 300 });
    const menu = within(screen.getByTestId("password-context"));
    await user.click(menu.getByRole("menuitem", { name: "编辑…" }));
    expect(
      within(screen.getByRole("dialog", { name: "编辑登录项" })).getByTestId("item-form-title"),
    ).toHaveValue("Notion");
  });

  it("copies from the command palette: Enter the password, Tab to the other actions (board 11)", async () => {
    const { user, backend } = renderPasswords();
    await ready();
    await user.keyboard("{Control>}k{/Control}");
    const palette = within(await screen.findByRole("dialog", { name: "命令菜单" }));
    await user.keyboard("Figma");
    expect(palette.getByTitle("Figma · alex@acme.dev")).toBeInTheDocument();
    await user.keyboard("{Tab}{Enter}");
    expect(lastCall(backend, "item_copy")).toMatchObject({ part: { type: "email" } });
    await user.keyboard("{Control>}k{/Control}");
    await user.keyboard("Figma{Enter}");
    expect(lastCall(backend, "item_copy")).toMatchObject({ part: { type: "password" } });
  });

  it("goes to the generator page with Ctrl G: a new password on request, copied by Rust", async () => {
    const { user, backend } = renderPasswords();
    await ready();
    await user.keyboard("{Control>}g{/Control}");
    const generator = within(await screen.findByTestId("page-generator"));
    expect(screen.queryByRole("dialog")).toBeNull();
    await vi.waitFor(() =>
      expect(generator.getByTestId("generator-password").textContent).not.toBe("—"),
    );
    const before = backend.calls.filter((c) => c.command === "generator_generate").length;
    await user.click(generator.getByTestId("generator-regenerate"));
    await vi.waitFor(() =>
      expect(backend.calls.filter((c) => c.command === "generator_generate").length).toBe(
        before + 1,
      ),
    );
    await user.click(generator.getByRole("radio", { name: "口令" }));
    await vi.waitFor(() =>
      expect(lastCall(backend, "generator_generate")).toMatchObject({
        options: { kind: "passphrase" },
      }),
    );
    await user.click(generator.getByTestId("generator-copy"));
    expect(lastCall(backend, "generator_copy")).toBeDefined();
    expect(lastCall(backend, "settings_set")).toMatchObject({
      settings: { generator: { kind: "passphrase" } },
    });
    // Leaving the page takes the password off the screen.
    expect(backend.calls.some((c) => c.command === "secret_view_closed")).toBe(false);
    await user.click(
      within(screen.getByRole("navigation", { name: "主导航" })).getByRole("button", {
        name: /^验证码/,
      }),
    );
    expect(await screen.findByTestId("page-codes")).toBeInTheDocument();
    expect(backend.calls.at(-1)).toEqual({ command: "secret_view_closed" });
  });

  it("goes to the generator page from the add menu's 「生成密码…」 (board 04-f)", async () => {
    const { user } = renderPasswords();
    const page = await openPage(user);
    await user.click(page.getByTestId("add-item-menu"));
    await user.click(screen.getByRole("menuitem", { name: "生成密码… · Ctrl G" }));
    expect(await screen.findByTestId("page-generator")).toBeInTheDocument();
    expect(screen.queryByTestId("page-passwords")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("Link suggestions", () => {
  /** Codes and logins that pair up: two of a high level, a login with two codes of the medium
   *  level, one of the low level, and a read-only login that is never suggested. */
  function linkVault() {
    const aws = mockEntry("AWS", "root");
    const github = mockEntry("GitHub", "octocat");
    const personal = mockEntry("Google", "alex@gmail.com");
    const work = mockEntry("Google", "work@acme.dev");
    const game = mockEntry("Game", "player-one");
    const proton = mockEntry("Proton", "alex@proton.me");
    const login = (title: string, fields: Parameters<typeof mockItemView>[1] = {}) => ({
      view: mockItemView(title, fields),
    });
    const items = [
      login("GitHub", { username: "octocat" }),
      login("AWS 控制台", {
        username: "root",
        urls: [{ url: "https://signin.aws.amazon.com", matching: "host" }],
      }),
      login("Google"),
      login("Steam", { username: "player-one" }),
      login("Proton", { email: "alex@proton.me", read_only: true }),
      login("Notion", { email: "alex@acme.dev" }),
    ];
    const entries = [aws, github, personal, work, game, proton];
    const id = (title: string) => items.find((i) => i.view.title === title)?.view.id ?? "";
    return { entries, items, id, aws, github, personal, work, game };
  }

  function suggestion(login: string, code: string): HTMLElement {
    const box = screen.getByRole("checkbox", { name: `关联「${login}」和「${code}」` });
    const line = box.closest<HTMLElement>('[data-testid="link-suggestion"]');
    if (!line) throw new Error(`no suggestion ${login} → ${code}`);
    return line;
  }

  function ticked(): string[] {
    return screen
      .getAllByTestId("link-suggestion")
      .filter((line) => within(line).getByRole<HTMLInputElement>("checkbox").checked)
      .map((line) => within(line).getByRole("checkbox").getAttribute("aria-label") ?? "");
  }

  async function openSuggestions(user: UserEvent) {
    await user.click(await screen.findByTestId("passwords-link-suggestions"));
    return within(screen.getByRole("dialog", { name: "关联建议" }));
  }

  it("finds suggestions by search and level, and links only the ticked ones shown", async () => {
    const vault = linkVault();
    const { user, backend } = renderPasswords({ entries: vault.entries, items: vault.items });
    await openPage(user);
    const dialog = await openSuggestions(user);
    const shown = () =>
      screen
        .queryAllByTestId("link-suggestion")
        .map((line) => within(line).getByRole("checkbox").getAttribute("aria-label"));
    const aws = "关联「AWS 控制台」和「AWS: root」";
    const github = "关联「GitHub」和「GitHub: octocat」";
    const steam = "关联「Steam」和「Game: player-one」";

    // By the login's name or the code's account.
    const search = dialog.getByRole("searchbox", { name: "搜索登录项或验证码…" });
    await user.type(search, "octo");
    expect(shown()).toEqual([github]);
    expect(dialog.getByTestId("link-suggestions-count")).toHaveTextContent("已选 1 个");
    await user.clear(search);
    await user.type(search, "player");
    expect(shown()).toEqual([steam]);

    // Nothing found: one click shows every suggestion again.
    await user.clear(search);
    await user.type(search, "nowhere");
    expect(shown()).toEqual([]);
    expect(dialog.getByText("没有符合条件的建议")).toBeInTheDocument();
    await user.click(dialog.getByTestId("link-suggestions-clear"));
    expect(search).toHaveValue("");
    expect(shown()).toHaveLength(5);

    // One level at a time, with its count; 全选 ticks the rows shown, and the others keep theirs.
    const levels = within(dialog.getByRole("radiogroup", { name: "按匹配程度筛选" }));
    expect(levels.getByRole("radio", { name: "全部 5" })).toBeChecked();
    await user.click(levels.getByRole("radio", { name: "仅账号一致 1" }));
    expect(shown()).toEqual([steam]);
    await user.click(dialog.getByRole("button", { name: "全选" }));
    expect(ticked()).toEqual([steam]);
    await user.click(levels.getByRole("radio", { name: "服务名称和账号一致 2" }));
    expect(shown()).toEqual([aws, github]);
    await user.click(within(suggestion("AWS 控制台", "AWS: root")).getByRole("checkbox"));
    expect(ticked()).toEqual([github]);

    // 关联所选 links what is ticked and shown: GitHub, not Steam behind the filter.
    await user.click(dialog.getByTestId("link-suggestions-apply"));
    await vi.waitFor(() => expect(lastCall(backend, "link_suggestions_apply")).toBeDefined());
    const call = lastCall(backend, "link_suggestions_apply");
    expect(call?.command === "link_suggestions_apply" ? call.links : []).toEqual([
      { item_id: vault.id("GitHub"), entry_id: vault.github.view.id },
    ]);
    // Back to every level: Steam is still ticked, AWS still not.
    await user.click(levels.getByRole("radio", { name: /^全部/ }));
    await vi.waitFor(() => expect(shown()).not.toContain(github));
    expect(ticked()).toEqual([steam]);
  });

  it("keeps one code a login ticked across ignoring a row and bringing it back", async () => {
    const vault = linkVault();
    const { user, backend } = renderPasswords({ entries: vault.entries, items: vault.items });
    await openPage(user);
    const dialog = await openSuggestions(user);
    const personal = "关联「Google」和「Google: alex@gmail.com」";
    const work = "关联「Google」和「Google: work@acme.dev」";
    await user.click(within(suggestion("Google", "Google: alex@gmail.com")).getByRole("checkbox"));
    // Ignoring the ticked one leaves the login one code, which the core ticks.
    await user.click(
      within(suggestion("Google", "Google: alex@gmail.com")).getByTestId("link-suggestion-ignore"),
    );
    await vi.waitFor(() => expect(screen.queryByRole("checkbox", { name: personal })).toBeNull());
    expect(ticked()).toContain(work);
    // Unticked and ticked again by hand, then the ignored one is back: still one of the two.
    const other = within(suggestion("Google", "Google: work@acme.dev")).getByRole("checkbox");
    await user.click(other);
    await user.click(other);
    await user.click(dialog.getByTestId("link-suggestions-restore"));
    await screen.findByRole("checkbox", { name: personal });
    expect(ticked().filter((name) => name === personal || name === work)).toEqual([work]);
    await user.click(dialog.getByTestId("link-suggestions-apply"));
    await vi.waitFor(() => expect(lastCall(backend, "link_suggestions_apply")).toBeDefined());
    const call = lastCall(backend, "link_suggestions_apply");
    const links = call?.command === "link_suggestions_apply" ? call.links : [];
    expect(links.filter((l) => l.item_id === vault.id("Google"))).toEqual([
      { item_id: vault.id("Google"), entry_id: vault.work.view.id },
    ]);
  });

  it("lists the suggestions with their levels: high and medium ticked, low not, one code a login", async () => {
    const vault = linkVault();
    const { user } = renderPasswords({ entries: vault.entries, items: vault.items });
    const page = await openPage(user);
    expect(await page.findByTestId("passwords-link-suggestions")).toHaveTextContent(
      "关联建议（5）",
    );
    const dialog = await openSuggestions(user);
    const lines = dialog.getAllByTestId("link-suggestion");
    // By level, a login's rows together; the read-only login is never offered.
    expect(
      lines.map((line) => within(line).getByRole("checkbox").getAttribute("aria-label")),
    ).toEqual([
      "关联「AWS 控制台」和「AWS: root」",
      "关联「GitHub」和「GitHub: octocat」",
      "关联「Google」和「Google: alex@gmail.com」",
      "关联「Google」和「Google: work@acme.dev」",
      "关联「Steam」和「Game: player-one」",
    ]);
    expect(dialog.queryByText(/Proton/)).toBeNull();
    expect(
      within(suggestion("GitHub", "GitHub: octocat")).getByText("服务名称和账号一致"),
    ).toHaveAttribute("data-tone", "ok");
    const google = suggestion("Google", "Google: alex@gmail.com");
    expect(within(google).getByText("服务名称一致")).toHaveAttribute("data-tone", "info");
    expect(within(google).getByText("多个候选")).toHaveAttribute(
      "title",
      "这个登录项有多个可能的验证码，请选择其中一个。",
    );
    const steam = suggestion("Steam", "Game: player-one");
    expect(within(steam).getByText("仅账号一致")).toHaveAttribute("data-tone", "neutral");
    expect(within(steam).queryByText("多个候选")).toBeNull();
    expect(ticked()).toEqual([
      "关联「AWS 控制台」和「AWS: root」",
      "关联「GitHub」和「GitHub: octocat」",
    ]);
    expect(dialog.getByTestId("link-suggestions-count")).toHaveTextContent("已选 2 个");

    // A login's code is one of its rows: ticking one unticks the other.
    await user.click(within(google).getByRole("checkbox"));
    const other = suggestion("Google", "Google: work@acme.dev");
    await user.click(within(other).getByRole("checkbox"));
    expect(within(google).getByRole("checkbox")).not.toBeChecked();
    expect(within(other).getByRole("checkbox")).toBeChecked();
    await user.click(dialog.getByRole("button", { name: "全不选" }));
    expect(ticked()).toEqual([]);
    expect(dialog.getByTestId("link-suggestions-apply")).toBeDisabled();
    expect(dialog.getByTestId("link-suggestions-apply")).toHaveTextContent("未选择建议");
    // 全选 leaves the choice between a login's codes to the user.
    await user.click(dialog.getByRole("button", { name: "全选" }));
    expect(ticked()).toEqual([
      "关联「AWS 控制台」和「AWS: root」",
      "关联「GitHub」和「GitHub: octocat」",
      "关联「Steam」和「Game: player-one」",
    ]);
    await user.click(within(other).getByRole("checkbox"));
    await user.click(within(suggestion("AWS 控制台", "AWS: root")).getByRole("checkbox"));
    expect(dialog.getByTestId("link-suggestions-apply")).toHaveTextContent("关联所选（3）");
  });

  it("links the ticked pairs, and the logins show their codes", async () => {
    const vault = linkVault();
    const { user, backend } = renderPasswords({ entries: vault.entries, items: vault.items });
    await openPage(user);
    const dialog = await openSuggestions(user);
    await user.click(within(suggestion("Steam", "Game: player-one")).getByRole("checkbox"));
    await user.click(within(suggestion("Google", "Google: work@acme.dev")).getByRole("checkbox"));
    await user.click(dialog.getByTestId("link-suggestions-apply"));
    expect(lastCall(backend, "link_suggestions_apply")).toEqual({
      command: "link_suggestions_apply",
      links: [
        { item_id: vault.id("AWS 控制台"), entry_id: vault.aws.view.id },
        { item_id: vault.id("GitHub"), entry_id: vault.github.view.id },
        { item_id: vault.id("Google"), entry_id: vault.work.view.id },
        { item_id: vault.id("Steam"), entry_id: vault.game.view.id },
      ],
    });
    expect(await screen.findByText("已为 4 个登录项关联验证码")).toBeInTheDocument();
    // Nothing left to suggest: the dialog says so.
    expect(await dialog.findByText("没有可关联的建议")).toBeInTheDocument();
    expect(dialog.queryByTestId("link-suggestions-restore")).toBeNull();
    await user.click(dialog.getByRole("button", { name: "关闭" }));
    for (const name of ["AWS 控制台", "GitHub", "Google", "Steam"])
      expect(row(name)).toHaveTextContent("验证码");
    expect(row("Notion")).not.toHaveTextContent("验证码");
    await vi.waitFor(() =>
      expect(screen.queryByTestId("passwords-link-suggestions")).not.toBeInTheDocument(),
    );
  });

  it("links or ignores one suggestion, and brings back the ignored ones", async () => {
    const vault = linkVault();
    const { user, backend } = renderPasswords({ entries: vault.entries, items: vault.items });
    const page = await openPage(user);
    let dialog = await openSuggestions(user);
    await user.click(
      within(suggestion("GitHub", "GitHub: octocat")).getByTestId("link-suggestion-link"),
    );
    expect(lastCall(backend, "link_suggestions_apply")).toMatchObject({
      links: [{ item_id: vault.id("GitHub"), entry_id: vault.github.view.id }],
    });
    expect(await screen.findByText("已为 1 个登录项关联验证码")).toBeInTheDocument();
    await vi.waitFor(() => expect(dialog.getAllByTestId("link-suggestion")).toHaveLength(4));
    // The other ticks stay as they were.
    expect(ticked()).toEqual(["关联「AWS 控制台」和「AWS: root」"]);
    await user.click(
      within(suggestion("Steam", "Game: player-one")).getByTestId("link-suggestion-ignore"),
    );
    expect(lastCall(backend, "link_suggestions_ignore")).toEqual({
      command: "link_suggestions_ignore",
      links: [{ item_id: vault.id("Steam"), entry_id: vault.game.view.id }],
    });
    await vi.waitFor(() => expect(dialog.getAllByTestId("link-suggestion")).toHaveLength(3));
    expect(dialog.getByTestId("link-suggestions-restore")).toHaveTextContent("恢复已忽略的 1 条");
    for (const [login, code] of [
      ["AWS 控制台", "AWS: root"],
      ["Google", "Google: alex@gmail.com"],
      ["Google", "Google: work@acme.dev"],
    ]) {
      await user.click(
        within(suggestion(login ?? "", code ?? "")).getByTestId("link-suggestion-ignore"),
      );
      const name = `关联「${login}」和「${code}」`;
      await vi.waitFor(() => expect(dialog.queryByRole("checkbox", { name })).toBeNull());
    }
    expect(await dialog.findByText("没有可关联的建议")).toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "关闭" }));
    // Only ignored ones are left: the button stays, without a count.
    expect(page.getByTestId("passwords-link-suggestions")).toHaveTextContent(/^关联建议$/);
    dialog = await openSuggestions(user);
    await user.click(dialog.getByTestId("link-suggestions-restore"));
    expect(lastCall(backend, "link_suggestions_restore")).toBeDefined();
    await vi.waitFor(() => expect(dialog.getAllByTestId("link-suggestion")).toHaveLength(4));
    expect(dialog.queryByTestId("link-suggestions-restore")).toBeNull();
    expect(page.getByTestId("passwords-link-suggestions")).toHaveTextContent("关联建议（4）");
  });

  it("says which pairs were skipped", async () => {
    const vault = linkVault();
    const backend = new MockBackend({
      entries: vault.entries,
      passwords: true,
      items: vault.items,
      settings: { locale: "zh-cn" },
    });
    const { user } = renderApp({ backend });
    await openPage(user);
    const dialog = await openSuggestions(user);
    // Linked on another device meanwhile: the core counts it out.
    const run = backend.dispatch.bind(backend);
    vi.spyOn(backend, "dispatch").mockImplementation(async (command) =>
      command.command === "link_suggestions_apply" ? { linked: 1, skipped: 1 } : run(command),
    );
    await user.click(dialog.getByTestId("link-suggestions-apply"));
    expect(
      await screen.findByText("已为 1 个登录项关联验证码 · 1 个已跳过：登录项已关联或已不存在"),
    ).toBeInTheDocument();
  });

  it("is not offered when nothing pairs up", async () => {
    const { user, backend } = renderPasswords({
      entries: [mockEntry("Dropbox", "alex@example.com")],
      items: [{ view: mockItemView("Notion", { email: "alex@acme.dev" }) }],
    });
    const page = await openPage(user);
    await vi.waitFor(() => expect(lastCall(backend, "link_suggestions")).toBeDefined());
    await act(async () => {});
    expect(page.queryByTestId("passwords-link-suggestions")).toBeNull();
    // Nor does the overview speak of them.
    expect(page.getByTestId("items-overview")).toBeInTheDocument();
    expect(page.queryByTestId("overview-links")).toBeNull();
  });

  it("opens the same suggestions from the overview's 查看", async () => {
    const vault = linkVault();
    const { user } = renderPasswords({ entries: vault.entries, items: vault.items });
    const page = await openPage(user);
    const tools = await page.findByTestId("passwords-link-suggestions");
    const n = /（(\d+)）/.exec(tools.textContent ?? "")?.[1];
    expect(Number(n)).toBeGreaterThan(0);
    const line = page.getByTestId("overview-links");
    expect(line).toHaveTextContent(`${n} 条关联建议`);
    await user.click(within(line).getByRole("button", { name: "查看" }));
    // One dialog, the tools' own.
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    const dialog = within(screen.getByRole("dialog", { name: "关联建议" }));
    expect(dialog.getAllByTestId("link-suggestion").length).toBeGreaterThan(0);
    await user.click(dialog.getByRole("button", { name: "关闭" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
