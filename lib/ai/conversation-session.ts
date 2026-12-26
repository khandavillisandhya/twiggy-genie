export type GenieConversationSession = { id: string; contextToken: string | null }
export type SessionStorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function conversationSessionKey(userId: string) {
  return `twiggy-genie:conversation:${userId}`
}

export function readConversationSession(
  storage: SessionStorageLike,
  userId: string,
  makeId: () => string,
): GenieConversationSession {
  try {
    const raw = storage.getItem(conversationSessionKey(userId))
    if (raw) {
      const parsed: unknown = JSON.parse(raw)
      if (isSession(parsed)) return parsed
    }
  } catch {
    // Storage can be disabled; the in-memory session still works for this page view.
  }
  return { id: makeId(), contextToken: null }
}

export function writeConversationSession(
  storage: SessionStorageLike,
  userId: string,
  session: GenieConversationSession,
) {
  try {
    storage.setItem(conversationSessionKey(userId), JSON.stringify(session))
  } catch {
    // A storage failure must not block typed chat.
  }
}

export function startNewConversation(
  storage: SessionStorageLike,
  userId: string,
  makeId: () => string,
): GenieConversationSession {
  const session = { id: makeId(), contextToken: null }
  writeConversationSession(storage, userId, session)
  return session
}

function isSession(value: unknown): value is GenieConversationSession {
  if (!value || typeof value !== 'object') return false
  const session = value as Partial<GenieConversationSession>
  return typeof session.id === 'string' && /^[A-Za-z0-9_-]{8,100}$/.test(session.id) &&
    (session.contextToken === null || typeof session.contextToken === 'string' && session.contextToken.length <= 4096)
}
