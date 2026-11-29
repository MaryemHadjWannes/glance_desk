export const spaces = {
  today: 'Today',
  mail: 'Smart Inbox',
  work: 'Smart Workspace',
  log: 'Action Center',
  bot: 'AI Assistant',
  notes: 'Meetings & Presentations',
} as const
export type Space = keyof typeof spaces
type Profile = { label: string; space: Space; commands: string[] }
export const profiles: Record<string, Profile> = {
  manager: {
    label: 'Manager',
    space: 'today',
    commands: [
      'prepare my next meeting',
      'find meeting commitments',
      'move my next meeting by 30 minutes',
      'remind the team about the design review',
    ],
  },
  student: {
    label: 'Student & researcher',
    space: 'work',
    commands: [
      'open files',
      'when is the beta feedback deadline',
      'find file Onboarding spec, create revision task',
      'search my workspace for onboarding',
    ],
  },
  engineer: {
    label: 'Engineer & technician',
    space: 'work',
    commands: [
      'open files',
      'find file Partner programme, requirements checklist',
      'open tasks',
      'search my workspace for requirements',
    ],
  },
  sales: {
    label: 'Sales & consultant',
    space: 'mail',
    commands: [
      'what is the annual price per seat',
      'email Anna: follow up on annual pricing',
      'add task follow up on the quotation',
      'show my follow-ups',
    ],
  },
  developer: {
    label: 'Developer & freelancer',
    space: 'bot',
    commands: [
      'find file Onboarding spec, what is the sign-up target',
      'open tasks',
      'add task review the requirements',
      'search my workspace for onboarding',
    ],
  },
  admin: {
    label: 'Administration',
    space: 'mail',
    commands: ['open mail', 'open files', 'when am I free tomorrow', 'daily brief'],
  },
  custom: { label: 'Custom', space: 'log', commands: ['open tasks', 'open files', 'daily brief'] },
}

export function preferences(id: string, over: unknown): Profile {
  const preset = Object.hasOwn(profiles, id) ? profiles[id] : profiles.manager
  if (!over || typeof over !== 'object') return preset
  const input = over as Partial<Profile>
  return {
    label: preset.label,
    space: typeof input.space === 'string' && Object.hasOwn(spaces, input.space) ? input.space : preset.space,
    commands: Array.isArray(input.commands)
      ? input.commands
          .filter((s): s is string => typeof s === 'string' && !!s.trim())
          .slice(0, 8)
          .map(s => s.trim().slice(0, 240))
      : preset.commands,
  }
}

/** Read-only entry points. Roles change the order and emphasis, never permissions. */
export const roleGuides = {
  manager: {
    goal: 'Coordinate your team and prepare the next decision.',
    shortcuts: ['today', 'notes', 'log'],
  },
  student: {
    goal: 'Find learning material and organize your revision tasks.',
    shortcuts: ['work', 'today', 'log'],
  },
  engineer: {
    goal: 'Review technical documents, requirements and follow-ups.',
    shortcuts: ['work', 'notes', 'log'],
  },
  sales: { goal: 'Review customer messages, documents and follow-ups.', shortcuts: ['mail', 'work', 'log'] },
  developer: {
    goal: 'Find specifications and keep track of implementation tasks.',
    shortcuts: ['work', 'bot', 'log'],
  },
  admin: {
    goal: 'Process messages, organize documents and check the agenda.',
    shortcuts: ['mail', 'work', 'today'],
  },
  custom: { goal: 'Build a workspace around your own priorities.', shortcuts: ['today', 'work', 'log'] },
} as const satisfies Record<string, { goal: string; shortcuts: readonly Space[] }>

/** The apps each role leans on, shown on its card (every role can still use every app). */
export const roleApps: Record<string, readonly ('cal' | 'gmail' | 'drive' | 'notion' | 'tg')[]> = {
  manager: ['cal', 'gmail', 'notion', 'tg'],
  student: ['drive', 'notion', 'cal'],
  engineer: ['drive', 'notion', 'tg'],
  sales: ['gmail', 'drive', 'notion'],
  developer: ['drive', 'notion', 'tg'],
  admin: ['cal', 'gmail', 'drive'],
  custom: ['cal', 'gmail', 'drive', 'notion', 'tg'],
}

export function roleGuide(id: string) {
  return roleGuides[Object.hasOwn(roleGuides, id) ? (id as keyof typeof roleGuides) : 'manager']
}
