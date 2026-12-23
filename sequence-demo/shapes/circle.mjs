export function circleArea(radius) {
  if (radius < 0) throw new RangeError("radius must not be negative");
  return Math.PI * radius ** 2;
}
