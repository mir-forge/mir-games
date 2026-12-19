let _ctx = null;

export function setPluginContext(ctx) {
  _ctx = ctx;
}

export function getPluginContext() {
  return _ctx;
}

export async function invoke(channel, ...args) {
  if (!_ctx) throw new Error('mir-games plugin context not initialized');
  const res = await _ctx.ipc.invoke(channel, ...args);
  if (res && typeof res === 'object' && 'ok' in res) {
    if (!res.ok) throw new Error(res.error || '操作失败');
    return res.data;
  }
  return res;
}

export function notify(text, type = 'info') {
  try {
    _ctx?.notify?.(text, type);
  } catch {
    // ignore
  }
}

/**
 * 当前激活的全局面板是不是 mir-games。
 *
 * MIR 把 registerGlobal 的面板一直挂在 DOM 上（`visibility:hidden`），组件不会卸载，
 * 所以游戏循环必须靠这里判断「面板还在不在前台」，切走就停 rAF。
 * 拿不到 API 时保守返回 true（只影响循环是否跑，不影响正确性）。
 */
export function isPanelActive() {
  const panels = _ctx?.panels;
  if (!panels || typeof panels.getActiveGlobalId !== 'function') return true;
  try {
    return panels.getActiveGlobalId() === 'mir-games';
  } catch {
    return true;
  }
}
