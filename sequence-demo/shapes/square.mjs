export function squareArea(side) {
  if (side < 0) throw new RangeError("side must not be negative");
  return side ** 2;
}
