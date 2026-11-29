import type { AskAnswer } from '@glance/shared'

/** The answer branch of a CommandResponse. */
export type AnswerKind = { kind: 'answer'; heard: string; answer: AskAnswer }
