type CdpMessage = { id?: number; method?: string; params?: unknown; result?: unknown; error?: { message?: string } };

export type ChromeAttachOptions = {
  browserUrl: string;
  target: "newTab" | "existing";
  url?: string;
};

export type ChromeTargetInfo = {
  id: string;
  title: string;
  url: string;
  webSocketDebuggerUrl: string;
};

export type ChromeSnapshot = {
  url: string;
  title: string;
  visibleText: string;
};

export type ActStep =
  | { type: "goto"; url: string }
  | { type: "click"; selector: string; timeoutMs?: number }
  | { type: "type"; selector: string; text: string; clear?: boolean; timeoutMs?: number }
  | { type: "press"; key: string }
  | { type: "scroll"; deltaY: number; deltaX?: number }
  | { type: "waitForSelector"; selector: string; timeoutMs?: number }
  | { type: "waitForTimeout"; timeoutMs: number }
  | { type: "screenshot" };

function baseUrl(url: string): string {
  return url.replace(/\/+$/, "");
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return (await res.json()) as T;
}

function sleep(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms));
}

export class ChromeCdpSession {
  #ws: WebSocket;
  #nextId = 1;
  #pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  #events = new Map<string, Array<(params: unknown) => void>>();

  private constructor(ws: WebSocket) {
    this.#ws = ws;
    ws.onmessage = (ev) => {
      const msg = JSON.parse(typeof ev.data === "string" ? ev.data : Buffer.from(ev.data as ArrayBuffer).toString("utf8")) as CdpMessage;
      if (typeof msg.id === "number") {
        const pending = this.#pending.get(msg.id);
        if (!pending) return;
        this.#pending.delete(msg.id);
        if (msg.error) pending.reject(new Error(msg.error.message ?? "CDP error"));
        else pending.resolve(msg.result);
        return;
      }
      if (msg.method) {
        const handlers = this.#events.get(msg.method) ?? [];
        for (const h of handlers) h(msg.params);
      }
    };
  }

  static async attach(opts: ChromeAttachOptions): Promise<{ session: ChromeCdpSession; target: ChromeTargetInfo }> {
    const base = baseUrl(opts.browserUrl);
    let target: ChromeTargetInfo;
    if (opts.target === "newTab") {
      const created = await fetchJson<ChromeTargetInfo>(
        `${base}/json/new?${encodeURIComponent(opts.url ?? "about:blank")}`,
        { method: "PUT" },
      );
      target = created;
    } else {
      const list = await fetchJson<ChromeTargetInfo[]>(`${base}/json/list`);
      const page = list.find((t) => t.webSocketDebuggerUrl && t.url && !t.url.startsWith("chrome-extension://")) ?? list[0];
      if (!page) throw new Error("No debuggable Chrome targets found");
      target = page;
    }
    if (!target.webSocketDebuggerUrl) throw new Error("Target missing webSocketDebuggerUrl");
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error("WebSocket connection failed"));
    });
    const session = new ChromeCdpSession(ws);
    await session.send("Page.enable");
    await session.send("Runtime.enable");
    await session.send("DOM.enable");
    await session.send("Network.enable");
    return { session, target };
  }

  on(method: string, handler: (params: unknown) => void) {
    const arr = this.#events.get(method) ?? [];
    arr.push(handler);
    this.#events.set(method, arr);
  }

  async send(method: string, params?: Record<string, unknown>): Promise<unknown> {
    const id = this.#nextId++;
    const payload = { id, method, params };
    const p = new Promise<unknown>((resolve, reject) => this.#pending.set(id, { resolve, reject }));
    this.#ws.send(JSON.stringify(payload));
    return await p;
  }

  async evaluate<T = unknown>(expression: string): Promise<T> {
    const res = (await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })) as { result?: { value?: T } };
    return (res?.result?.value ?? null) as T;
  }

  async goto(url: string, timeoutMs = 30_000): Promise<{ url: string }> {
    const load = this.waitForEvent("Page.loadEventFired", timeoutMs);
    await this.send("Page.navigate", { url });
    await load;
    const finalUrl = await this.evaluate<string>("location.href");
    return { url: finalUrl };
  }

  async reload(timeoutMs = 30_000): Promise<void> {
    const load = this.waitForEvent("Page.loadEventFired", timeoutMs);
    await this.send("Page.reload", { ignoreCache: true });
    await load;
  }

  async back(timeoutMs = 30_000): Promise<boolean> {
    const hist = (await this.send("Page.getNavigationHistory")) as { currentIndex?: number; entries?: Array<{ id?: number }> };
    const idx = hist.currentIndex ?? 0;
    const prev = hist.entries?.[idx - 1]?.id;
    if (!prev) return false;
    const load = this.waitForEvent("Page.loadEventFired", timeoutMs);
    await this.send("Page.navigateToHistoryEntry", { entryId: prev });
    await load;
    return true;
  }

  async forward(timeoutMs = 30_000): Promise<boolean> {
    const hist = (await this.send("Page.getNavigationHistory")) as { currentIndex?: number; entries?: Array<{ id?: number }> };
    const idx = hist.currentIndex ?? 0;
    const next = hist.entries?.[idx + 1]?.id;
    if (!next) return false;
    const load = this.waitForEvent("Page.loadEventFired", timeoutMs);
    await this.send("Page.navigateToHistoryEntry", { entryId: next });
    await load;
    return true;
  }

  waitForEvent(method: string, timeoutMs: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${method}`)), timeoutMs);
      const handler = () => {
        clearTimeout(timer);
        const arr = this.#events.get(method) ?? [];
        this.#events.set(
          method,
          arr.filter((h) => h !== handler),
        );
        resolve();
      };
      this.on(method, handler);
    });
  }

  async waitForSelector(selector: string, timeoutMs = 10_000): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const present = await this.evaluate<boolean>(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
      if (present) return;
      await sleep(200);
    }
    throw new Error(`Timeout waiting for selector: ${selector}`);
  }

  async snapshot(): Promise<ChromeSnapshot> {
    const [url, title] = await Promise.all([
      this.evaluate<string>("location.href"),
      this.evaluate<string>("document.title"),
    ]);
    const visibleText = await this.evaluate<string>(
      `(function(){const el=document.body; return el? (el.innerText||'') : '';})()`,
    );
    return { url, title, visibleText };
  }

  async screenshot(): Promise<{ base64: string }> {
    const res = (await this.send("Page.captureScreenshot", { format: "png" })) as { data?: string };
    if (!res?.data) throw new Error("Screenshot failed");
    return { base64: res.data };
  }

  async extract(query: string): Promise<unknown> {
    if (query.startsWith("js:")) {
      const expr = query.slice(3);
      return await this.evaluate(expr);
    }
    if (query.startsWith("css:")) {
      const sel = query.slice(4);
      return await this.evaluate<string>(
        `(function(){const el=document.querySelector(${JSON.stringify(sel)}); return el? (el.innerText||el.textContent||'') : null;})()`,
      );
    }
    return await this.evaluate<string>(
      `(function(){const el=document.querySelector(${JSON.stringify(query)}); return el? (el.innerText||el.textContent||'') : null;})()`,
    );
  }

  async click(selector: string, timeoutMs = 10_000): Promise<void> {
    await this.waitForSelector(selector, timeoutMs);
    const root = (await this.send("DOM.getDocument", { depth: 1 })) as { root?: { nodeId?: number } };
    const rootNodeId = root?.root?.nodeId;
    if (!rootNodeId) throw new Error("DOM root not found");
    const q = (await this.send("DOM.querySelector", { nodeId: rootNodeId, selector })) as { nodeId?: number };
    const nodeId = q?.nodeId;
    if (!nodeId) throw new Error(`Selector not found: ${selector}`);
    const model = (await this.send("DOM.getBoxModel", { nodeId })) as { model?: { content?: number[] } };
    const pts = model?.model?.content;
    if (!pts || pts.length < 8) throw new Error("Box model not available");
    const xs = [pts[0], pts[2], pts[4], pts[6]].filter((n): n is number => typeof n === "number");
    const ys = [pts[1], pts[3], pts[5], pts[7]].filter((n): n is number => typeof n === "number");
    const x = xs.reduce((a, b) => a + b, 0) / xs.length;
    const y = ys.reduce((a, b) => a + b, 0) / ys.length;
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", clickCount: 0 });
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  }

  async type(selector: string, text: string, clear = false, timeoutMs = 10_000): Promise<void> {
    await this.click(selector, timeoutMs);
    if (clear) {
      await this.evaluate(
        `(function(){const el=document.querySelector(${JSON.stringify(selector)}); if(!el) return false; if('value' in el) el.value=''; el.dispatchEvent(new Event('input',{bubbles:true})); return true;})()`,
      );
    }
    await this.send("Input.insertText", { text });
  }

  async press(key: string): Promise<void> {
    await this.send("Input.dispatchKeyEvent", { type: "keyDown", key });
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", key });
  }

  async scroll(deltaY: number, deltaX = 0): Promise<void> {
    await this.evaluate(`window.scrollBy(${deltaX}, ${deltaY});`);
  }

  async act(steps: ActStep[], rateLimitMs: number): Promise<Array<{ step: ActStep; ok: boolean; error?: string }>> {
    const results: Array<{ step: ActStep; ok: boolean; error?: string }> = [];
    for (const step of steps) {
      try {
        if (step.type === "goto") await this.goto(step.url);
        else if (step.type === "click") await this.click(step.selector, step.timeoutMs);
        else if (step.type === "type") await this.type(step.selector, step.text, step.clear ?? false, step.timeoutMs);
        else if (step.type === "press") await this.press(step.key);
        else if (step.type === "scroll") await this.scroll(step.deltaY, step.deltaX ?? 0);
        else if (step.type === "waitForSelector") await this.waitForSelector(step.selector, step.timeoutMs);
        else if (step.type === "waitForTimeout") await sleep(step.timeoutMs);
        else if (step.type === "screenshot") await this.screenshot();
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

  close() {
    this.#ws.close();
  }
}
