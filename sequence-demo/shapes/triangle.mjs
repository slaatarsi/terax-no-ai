export function triangleArea(base, height) {
  if (base < 0) throw new RangeError("base must not be negative");
  if (height < 0) throw new RangeError("height must not be negative");
  return (base * height) / 2;
}
