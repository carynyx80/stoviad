// Timer loop around Keeper.run(). Errors (unreachable RPC, etc.) are logged and retried next tick.
export class Worker {
  constructor({ keeper, intervalMs, log }) {
    this.keeper = keeper;
    this.intervalMs = intervalMs;
    this.log = log;
    this.timer = null;
    this.running = false;
    this.stopped = false;
    this.lastRunAt = null;
    this.lastError = null;
    this.lastResults = [];
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const { results } = await this.keeper.run();
      this.lastResults = results;
      this.lastError = null;
      if (results.length) this.log.info({ count: results.length }, "keeper pass done");
    } catch (e) {
      this.lastError = e?.shortMessage || e?.message || String(e);
      this.log.error({ err: this.lastError }, "keeper pass failed; retrying next tick");
    } finally {
      this.lastRunAt = new Date().toISOString();
      this.running = false;
    }
  }

  start(firstDelayMs = 2000) {
    const loop = async () => {
      if (this.stopped) return;
      await this.tick();
      if (!this.stopped) this.timer = setTimeout(loop, this.intervalMs);
    };
    this.timer = setTimeout(loop, firstDelayMs);
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }
}
