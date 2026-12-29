import { createSignal } from "@plasma-media/kiln";

let arriveGeneration = 1;
export function resetHookAuditState(): void {
  arriveGeneration = 1;
  sharedLoads = 0;
  errorShouldFail = true;
}
export function bumpArriveGeneration(): void {
  arriveGeneration += 1;
}
export function currentArriveGeneration(): number {
  return arriveGeneration;
}

let sharedLoads = 0;
export function nextSharedLoad(): number {
  sharedLoads += 1;
  return sharedLoads;
}

let errorShouldFail = true;
export function allowErrorRecovery(): void {
  errorShouldFail = false;
}
export function shouldErrorFail(): boolean {
  return errorShouldFail;
}

export const [auditTick, setAuditTick] = createSignal(0);
