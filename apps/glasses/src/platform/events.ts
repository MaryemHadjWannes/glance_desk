// Translates raw Even Hub bridge events into app-level inputs.
import { OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk'

export type Input =
  | { type: 'audio'; pcm: Uint8Array }
  | { type: 'menu'; id: number }
  | { type: 'tap' }
  | { type: 'doubleTap' }
  | { type: 'swipe'; dir: 1 | -1 }
  | { type: 'longPress' }
  | { type: 'longPressRelease' }
  | { type: 'overlayOpened' }
  | { type: 'overlayClosed' }
  | { type: 'exit' }

/**
 * CLICK_EVENT is 0 and protobuf drops zero values, so a tap can arrive with an
 * envelope but no eventType. Resolve that default only when the envelope exists,
 * so audio-only frames never count as taps (pattern from the official template).
 */
function eventTypeOf(envelope?: { eventType?: OsEventTypeList }): OsEventTypeList | null {
  if (!envelope) return null
  return envelope.eventType ?? OsEventTypeList.CLICK_EVENT
}

export function decode(event: EvenHubEvent): Input[] {
  const inputs: Input[] = []

  const pcm = event.audioEvent?.audioPcm
  if (pcm) inputs.push({ type: 'audio', pcm })

  // Menu clicks arrive on the same subscription, whichever container captures input.
  const menuId = event.menuItemClickEvent?.itemID
  if (menuId !== undefined) return [...inputs, { type: 'menu', id: menuId }]

  const type = eventTypeOf(event.sysEvent) ?? eventTypeOf(event.textEvent) ?? eventTypeOf(event.listEvent)
  switch (type) {
    case OsEventTypeList.CLICK_EVENT:
      inputs.push({ type: 'tap' })
      break
    case OsEventTypeList.DOUBLE_CLICK_EVENT:
      inputs.push({ type: 'doubleTap' })
      break
    case OsEventTypeList.SCROLL_TOP_EVENT:
      inputs.push({ type: 'swipe', dir: -1 })
      break
    case OsEventTypeList.SCROLL_BOTTOM_EVENT:
      inputs.push({ type: 'swipe', dir: 1 })
      break
    case OsEventTypeList.LONG_PRESS_EVENT:
      inputs.push({ type: 'longPress' })
      break
    case OsEventTypeList.LONG_PRESS_RELEASE_EVENT:
      inputs.push({ type: 'longPressRelease' })
      break
    case OsEventTypeList.FOREGROUND_ENTER_EVENT:
      inputs.push({ type: 'overlayOpened' })
      break
    case OsEventTypeList.FOREGROUND_EXIT_EVENT:
      inputs.push({ type: 'overlayClosed' })
      break
    case OsEventTypeList.SYSTEM_EXIT_EVENT:
    case OsEventTypeList.ABNORMAL_EXIT_EVENT:
      inputs.push({ type: 'exit' })
      break
  }
  return inputs
}
