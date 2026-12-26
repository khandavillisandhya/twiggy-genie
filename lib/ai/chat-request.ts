type ChatRequestTrigger = 'submit-message' | 'regenerate-message'

export function buildGenieChatRequestBody<TMessage>({
  body,
  id,
  messages,
  trigger,
  messageId,
  conversationContextToken,
  conversationId,
}: {
  body: Record<string, unknown> | undefined
  id: string
  messages: TMessage[]
  trigger: ChatRequestTrigger
  messageId: string | undefined
  conversationContextToken?: string
  conversationId?: string
}) {
  return {
    ...body,
    id,
    messages,
    trigger,
    messageId,
    ...(conversationContextToken ? { conversationContextToken } : {}),
    ...(conversationId ? { conversationId } : {}),
  }
}

export function canSubmitChatMessage(text: string, busy: boolean, submissionPending: boolean) {
  return Boolean(text.trim()) && !busy && !submissionPending
}
