export function createChatEmbed({ region, invoke, onResult }) {
  let active;
  let last;
  let frame;
  let inFlight = false;

  function schedule() {
    if (frame === undefined) frame = requestAnimationFrame(sync);
  }

  async function sync() {
    frame = undefined;
    if (inFlight) return;
    const rect = region.getBoundingClientRect();
    const visible = active && !document.hidden && !document.querySelector('dialog[open]') &&
      rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.bottom > 0 &&
      rect.left < innerWidth && rect.top < innerHeight;
    const bounds = visible ? {
      x: rect.x, y: rect.y, width: rect.width, height: rect.height,
      viewportWidth: innerWidth, viewportHeight: innerHeight
    } : null;
    const target = active || last?.target;
    if (!target) return;
    const geometry = JSON.stringify(bounds);
    if (last?.target === target && last.geometry === geometry || !last && bounds === null) return;

    const previous = last;
    const input = { chatId: target.chatId, viewId: target.viewId, revision: ++target.revision, bounds };
    last = { target, geometry };
    inFlight = true;
    try {
      const result = await invoke(input);
      if (active === target && bounds && !target.reported) {
        target.reported = true;
        onResult({ input, result });
      }
      if (!active && bounds === null) onResult({ input, result });
    } catch (error) {
      if (active === target || !active && bounds === null) {
        if (bounds) {
          active = undefined;
          region.hidden = true;
        }
        if (bounds) last = previous;
        onResult({ input, error });
      }
    } finally {
      inFlight = false;
      schedule();
    }
  }

  const resize = new ResizeObserver(schedule);
  resize.observe(region);
  const toggleDialog = new MutationObserver(schedule);
  const dialog = document.querySelector('#menu-help-dialog');
  if (dialog) toggleDialog.observe(dialog, { attributes: true, attributeFilter: ['open'] });
  window.addEventListener('scroll', schedule, true);
  window.addEventListener('resize', schedule);
  document.addEventListener('visibilitychange', schedule);
  window.addEventListener('pagehide', schedule);

  return {
    show(chatId) {
      active = { chatId, viewId: crypto.randomUUID(), revision: 0, reported: false };
      region.hidden = false;
      region.scrollIntoView({ block: 'nearest' });
      schedule();
    },
    hide() {
      active = undefined;
      region.hidden = true;
      schedule();
    }
  };
}
