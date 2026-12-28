import { S } from './store.js';
import { spring } from './motion.js';

/* Настроение дьяволёнка: одно на все сцены. Каждое число плавно идёт от 0 до 1, рисунок берёт его раз в кадр. */
export const act = {
  hold: 0,     // палец удерживают на сцене
  rage: 0,     // разозлили
  annoy: 0,    // уже хмурится, но ещё терпит
  sleep: 0,    // ночь и пауза
  party: 0,    // салют из нот
  jolt: 0,     // вздрогнул: от нажатия и когда разбудили
};
const goal = { holding: false, pokes: 0, pokeAt: -1e9, rageTill: 0, partyTill: 0, quietSince: 0 };
const RAGE = 2800, PARTY = 2600, DOZE = 3500, ENOUGH = 5;
const isNight = (h = new Date().getHours()) => h >= 23 || h < 6;
let speed = 0, last = 0;

const glide = (from, to, dt, rate) => from + (to - from) * (1 - Math.exp(-dt * rate));
export function live(now = performance.now(), awake = S.playing) {
  const dt = Math.min(0.1, (now - last) / 1000);
  if (dt < 0.004) return act; // эту же минуту сцены уже спросил другой рисунок
  last = now;
  if (awake || goal.holding || now < goal.rageTill || now < goal.partyTill) goal.quietSince = now;
  const asleep = !S.still && isNight() && now - goal.quietSince > DOZE;
  if (!asleep && act.sleep > 0.6 && !goal.woke) { goal.woke = true; speed = 9; } // проснулся: подпрыгнул
  if (asleep) goal.woke = false;
  act.hold = glide(act.hold, +goal.holding, dt, goal.holding ? 3 : 5);
  act.rage = glide(act.rage, +(now < goal.rageTill), dt, now < goal.rageTill ? 9 : 2.6);
  act.annoy = glide(act.annoy, now - goal.pokeAt < 900 ? Math.min(1, (goal.pokes - 2) / 2) * (goal.pokes > 2) : 0, dt, 8);
  act.sleep = glide(act.sleep, +asleep, dt, asleep ? 0.9 : 6);
  act.party = glide(act.party, +(now < goal.partyTill), dt, 5);
  [act.jolt, speed] = spring(act.jolt, speed, 0, dt, 0.32, 0.42);
  return act;
}
export const hold = (on) => { goal.holding = on; };
export const isHolding = () => goal.holding;
export const party = () => { goal.partyTill = performance.now() + PARTY; };

/*
 * Нажатия. Первое сразу ставит паузу или включает. Второе подряд ждёт: вдруг это серия.
 * В серии музыка возвращается к тому, как было, и больше не дёргается, а дьяволёнок злится.
 */
export function createPokes(toggle, { now = () => performance.now(), later = setTimeout, cancel = clearTimeout, react = () => true } = {}) {
  const GAP = 380;
  let n = 0, at = -1e9, wait = 0, flipped = false;
  return () => {
    const t = now();
    n = t - at < GAP ? n + 1 : 1;
    at = t;
    cancel(wait);
    if (react()) { speed = -5; goal.pokes = n; goal.pokeAt = t; }
    if (n === 1) { toggle(); flipped = true; return; }
    if (n === 2) { wait = later(() => { toggle(); n = 0; }, GAP); return; }
    if (flipped) { toggle(); flipped = false; }
    if (n >= ENOUGH && react()) { goal.rageTill = t + RAGE; }
  };
}
