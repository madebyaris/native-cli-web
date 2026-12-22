/**
 * Waypoint loop for the couriers on the floor plane.
 * The path is open: after the last point the courier jumps back to the first,
 * so both ends must sit outside the camera view.
 */
export type Point = { x: number; z: number; wait?: number };

export function pathLength(points: Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z);
  }
  return total;
}

/** Position and heading (radians, 0 = toward +z) after `distance` along the path. */
export function pointOnPath(points: Point[], distance: number) {
  const length = pathLength(points);
  let left = ((distance % length) + length) % length;

  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const segment = Math.hypot(b.x - a.x, b.z - a.z);
    if (left <= segment) {
      const t = segment === 0 ? 0 : left / segment;
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, heading: Math.atan2(b.x - a.x, b.z - a.z) };
    }
    left -= segment;
  }

  const last = points[points.length - 1]!;
  return { x: last.x, z: last.z, heading: 0 };
}

/** Distances along the path where the courier stops, with how long it waits. */
export function pathStops(points: Point[]) {
  const stops: { at: number; wait: number }[] = [];
  points.forEach((point, i) => {
    if (point.wait) stops.push({ at: pathLength(points.slice(0, i + 1)), wait: point.wait });
  });
  return stops;
}
