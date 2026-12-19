/**
 * 确定性伪随机（mulberry32）——三款游戏的逻辑模块只接受注入的 `rng`，
 * 单测与回放都能复现同一局，渲染层用 `Math.random` 或带种子的 rng 都可以。
 */

export function mulberry32(seed = 1) {
  let a = (Number(seed) >>> 0) || 1;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 0..n-1 的整数。 */
export function randInt(rng, n) {
  return Math.floor(rng() * n);
}

/** Fisher–Yates 洗牌，返回新数组（不改原数组）。 */
export function shuffle(list, rng) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = randInt(rng, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function pick(list, rng) {
  return list[randInt(rng, list.length)];
}
