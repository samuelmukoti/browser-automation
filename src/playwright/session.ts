import type { ActStep } from "../chrome/cdp.js";

type AnyPage = any;
type AnyContext = any;

async function importPlaywright(): Promise<any> {
  return await Function('return import("playwright")')();
}

function sleep(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms));
}

export class PlaywrightSession {
  #context: AnyContext;
  #page: AnyPage;

  private constructor(context: AnyContext, page: AnyPage) {
    this.#context = context;
    this.#page = page;
  }

  static async start(opts: { headless: boolean; persistentProfile?: string }): Promise<PlaywrightSession> {
    const pw = await importPlaywright().catch(() => null);
    if (!pw) throw new Error('Playwright not installed; run `bun add -d playwright` (or use a Playwright MCP server).');

    const chromium = pw.chromium;
    if (opts.persistentProfile) {
      const context = await chromium.launchPersistentContext(opts.persistentProfile, { headless: opts.headless });
      const page = context.pages()[0] ?? (await context.newPage());
      return new PlaywrightSession(context, page);
    }
    const browser = await chromium.launch({ headless: opts.headless });
    const context = await browser.newContext();
    const page = await context.newPage();
    return new PlaywrightSession(context, page);
  }

  async goto(url: string): Promise<{ url: string }> {
    await this.#page.goto(url, { waitUntil: "load" });
    return { url: this.#page.url() };
  }

  async reload(): Promise<void> {
    await this.#page.reload({ waitUntil: "load" });
  }

  async back(): Promise<boolean> {
    const res = await this.#page.goBack({ waitUntil: "load" }).catch(() => null);
    return Boolean(res);
  }

  async forward(): Promise<boolean> {
    const res = await this.#page.goForward({ waitUntil: "load" }).catch(() => null);
    return Boolean(res);
  }

  async snapshot(): Promise<{ url: string; title: string; visibleText: string }> {
    const [url, title, visibleText] = await Promise.all([
      this.#page.url(),
      this.#page.title(),
      this.#page.evaluate(() => document.body?.innerText ?? ""),
    ]);
    return { url, title, visibleText };
  }

  async extract(query: string): Promise<unknown> {
    if (query.startsWith("js:")) {
      const expr = query.slice(3);
      return await this.#page.evaluate((s: string) => (0, eval)(s), expr);
    }
    const selector = query.startsWith("css:") ? query.slice(4) : query;
    const loc = this.#page.locator(selector).first();
    if ((await loc.count()) === 0) return null;
    const text = await loc.innerText().catch(async () => await loc.textContent());
    return text;
  }

  async act(steps: ActStep[], rateLimitMs: number): Promise<Array<{ step: ActStep; ok: boolean; error?: string }>> {
    const results: Array<{ step: ActStep; ok: boolean; error?: string }> = [];
    for (const step of steps) {
      try {
        if (step.type === "goto") await this.goto(step.url);
        else if (step.type === "click") await this.#page.locator(step.selector).first().click({ timeout: step.timeoutMs ?? 10_000 });
        else if (step.type === "type") {
          const loc = this.#page.locator(step.selector).first();
          await loc.click({ timeout: step.timeoutMs ?? 10_000 });
          if (step.clear) await loc.fill("");
          await loc.type(step.text);
        } else if (step.type === "press") await this.#page.keyboard.press(step.key);
        else if (step.type === "scroll")
          await this.#page.evaluate(
            ({ dx, dy }) => window.scrollBy(dx, dy),
            { dx: step.deltaX ?? 0, dy: step.deltaY },
          );
        else if (step.type === "waitForSelector") await this.#page.waitForSelector(step.selector, { timeout: step.timeoutMs ?? 10_000 });
        else if (step.type === "waitForTimeout") await sleep(step.timeoutMs);
        else if (step.type === "screenshot") await this.#page.screenshot();
        else {
          const _exhaustive: never = step;
          void _exhaustive;
        }
        results.push({ step, ok: true });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        results.push({ step, ok: false, error: message });
      }
      if (rateLimitMs > 0) await sleep(rateLimitMs);
    }
    return results;
  }

  async close() {
    await this.#context.close().catch(() => {});
  }
}
