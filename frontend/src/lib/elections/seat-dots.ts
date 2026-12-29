const ROWS = 11, INNER = 200, OUTER = 480, CENTRE = 500;

/** `n` seats as points of a half circle in a 1000 by 520 drawing, left to right, so neighbours in the list sit together. */
export function seatDots(n: number): [number, number][] {
  const radii = Array.from({ length: ROWS }, (_, i) => INNER + ((OUTER - INNER) * i) / (ROWS - 1));
  const sum = radii.reduce((a, r) => a + r, 0);
  let left = n;
  const dots = radii.flatMap((r, i) => {
    const count = i === ROWS - 1 ? left : Math.round((n * r) / sum);
    left -= count;
    return Array.from({ length: count }, (_, k) => ({ angle: count === 1 ? Math.PI / 2 : Math.PI * (1 - k / (count - 1)), r }));
  });
  return dots.sort((a, b) => b.angle - a.angle || a.r - b.r).map(({ angle, r }) => [Math.round((CENTRE + r * Math.cos(angle)) * 10) / 10, Math.round((CENTRE - r * Math.sin(angle)) * 10) / 10]);
}
