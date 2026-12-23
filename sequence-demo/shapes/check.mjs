import assert from "node:assert/strict";
import { circleArea } from "./circle.mjs";
import { squareArea } from "./square.mjs";
import { triangleArea } from "./triangle.mjs";

assert.equal(circleArea(1), Math.PI);
assert.equal(squareArea(3), 9);
assert.equal(triangleArea(4, 3), 6);
assert.throws(() => circleArea(-1), RangeError);
assert.throws(() => squareArea(-1), RangeError);
assert.throws(() => triangleArea(-1, 3), RangeError);
assert.throws(() => triangleArea(4, -1), RangeError);

console.log("shapes ok");
