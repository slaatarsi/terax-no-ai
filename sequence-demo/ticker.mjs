import { setTimeout as sleep } from "node:timers/promises";

for (let n = 1; n <= 40; n++) {
  await sleep(1000);
  console.log(`tick ${n} of 40`);
}
console.log("ticker done");
