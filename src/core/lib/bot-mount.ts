/**
 * The mount / cleanup lifecycle of the assistant widget, kept out of the React component so it can be
 * tested without React (`scripts/check-bot-mount.mjs` in the CLI package pins it).
 *
 * The SDK shares ONE widget per shop on a page: a second `mount()` that arrives while the first is
 * still fetching the bot's settings JOINS it and receives the same instance. That makes a late
 * cleanup dangerous. Run 1 of an effect is cleaned up after it called `mount()` (a route flip, Fast
 * Refresh, a remount of the provider), run 2 starts at once and joins the same pending mount, and
 * when it resolves run 1's `.then` used to destroy "its" widget: the instance run 2 had just been
 * handed, so the shopper got no widget at all until the next full reload.
 *
 * The rule: a run that was cancelled destroys the widget it mounted only when NOBODY wants one any
 * more (`claim.wanted` is false). If a newer run wants it, that run adopts the instance, and its own
 * cleanup is the one that destroys it.
 */
export interface MountedBot {
  destroy(): void;
}

/** Shared by every run of one component (a ref): is a widget wanted right now? */
export interface BotMountClaim {
  wanted: boolean;
}

export interface StartBotMountOptions<T extends MountedBot> {
  claim: BotMountClaim;
  /**
   * Does the dynamic import and the SDK `mount()`. Receives `isCancelled` so it can skip `mount()`
   * entirely when this run was cleaned up before the import resolved (CF-082): `mount()` fetches
   * the settings, so a run that never mounts costs no request.
   */
  mount: (isCancelled: () => boolean) => Promise<T | null>;
  /** Called with the widget once this run owns it, and with `null` when this run lets go of it. */
  onMounted: (bot: T | null) => void;
}

/** Starts one run. Returns the cleanup for the effect. */
export function startBotMount<T extends MountedBot>({
  claim,
  mount,
  onMounted,
}: StartBotMountOptions<T>): () => void {
  let bot: T | null = null;
  let cancelled = false;
  claim.wanted = true;

  void mount(() => cancelled)
    .then((mounted) => {
      if (!mounted) return;
      if (cancelled) {
        // A newer run that joined the same pending mount adopts the instance; only destroy it when
        // nobody wants it any more.
        if (!claim.wanted) mounted.destroy();
        return;
      }
      bot = mounted;
      onMounted(mounted);
    })
    .catch(() => {
      // The widget is optional: a failed import or settings request must never break the page.
    });

  return () => {
    cancelled = true;
    claim.wanted = false;
    onMounted(null);
    bot?.destroy();
    bot = null;
  };
}
