export function wakeDecision(mode: unknown, paused: boolean, enabled: boolean, reason: string) {
  if (mode !== 'reserved2' || paused || !enabled) return 'skip';
  return ['proactiveCheck', 'ownerEventAlarm', 'ownerMorningAlarm'].includes(reason) ? 'check-target' : 'allow';
}

type DeliveryResult = { ok?: boolean; skipped?: boolean; queued?: boolean } | void;

export function wakeDeliveryDecision(result: DeliveryResult) {
  if (result && (result.ok === false || result.skipped === true)) return 'rollback';
  return result && result.queued === true ? 'queued' : 'accepted';
}

type WakeOutcome = {
  privateChat: boolean;
  deliveryUnknown?: boolean | undefined;
  fastSilentPreBlocked?: boolean;
  hadExplicitWakeConfig?: boolean;
  hadExplicitMarkRead?: boolean;
  sendToolSucceeded?: boolean;
  preSleepWaitEnabled: boolean;
};

export function wakeSettlementDecision(outcome: WakeOutcome) {
  if (outcome.privateChat) return 'private';
  if (outcome.deliveryUnknown || outcome.fastSilentPreBlocked || outcome.hadExplicitWakeConfig || outcome.hadExplicitMarkRead) return 'explicit';
  if (outcome.sendToolSucceeded && !outcome.preSleepWaitEnabled) return 'acknowledge';
  return 'missing-config';
}
