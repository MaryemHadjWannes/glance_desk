import type { ActionStep, ConfirmResponse } from '@glance/shared'

export class DeliveryRejected extends Error {}
export type Operation = {
  label: string
  execute: () => Promise<unknown>
  prepareRetry?: () => Promise<string>
}

/** Persist the boundary before every external call. A lost response is never retried automatically. */
export async function executeSteps(
  operations: Operation[],
  message: string,
  save: (steps: ActionStep[]) => Promise<void>,
): Promise<ConfirmResponse> {
  const steps: ActionStep[] = operations.map(({ label }) => ({ label, status: 'skipped' }))
  for (const [i, operation] of operations.entries()) {
    steps[i].status = 'uncertain'
    await save(steps)
    try {
      await operation.execute()
    } catch (err) {
      let retryId: string | undefined
      if (err instanceof DeliveryRejected) {
        steps[i].status = 'rejected'
        await save(steps)
        retryId = await operation.prepareRetry?.()
      }
      return {
        ok: false,
        message:
          steps.map(s => s.label + ' · ' + s.status).join(' / ') +
          (retryId ? ' · review retry in Actions' : ''),
        steps,
        retryId,
      }
    }
    steps[i].status = 'done'
    await save(steps)
  }
  return { ok: true, message, steps }
}
