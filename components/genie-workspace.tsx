'use client'

import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport, getToolName, isToolUIPart, type UIMessage } from 'ai'
import { useEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { ArrowUp, Loader2, Mic, MicOff, Square } from 'lucide-react'
import { useSWRConfig } from 'swr'
import { useCommerceSync } from '@/hooks/use-commerce'
import { keys } from '@/lib/api'
import type { CartView } from '@/lib/commerce/types'
import { buildGenieChatRequestBody, canSubmitChatMessage } from '@/lib/ai/chat-request'
import {
  speechRecognitionEndMessage,
  speechRecognitionErrorMessage,
  startVoiceRecognitionForAction,
  transcriptFromSpeechResults,
} from '@/lib/ai/voice-utils'
import {
  readConversationSession,
  startNewConversation,
  writeConversationSession,
  type GenieConversationSession,
  type SessionStorageLike,
} from '@/lib/ai/conversation-session'
import { cn } from '@/lib/utils'
import { CheckoutFlow } from './checkout-flow'
import { ChatToolPart, summarizeInput, type AnyToolPart } from './chat-tool-part'
import { ToolHistory, type LiveToolRun } from './tool-history'

const SUGGESTIONS = [
  'Something spicy and veg under ₹300',
  'Add a masala dosa to my cart',
  'Show my cart',
  'Preview my order',
]

const CART_TOOLS = new Set(['add_to_cart', 'view_cart'])
type GenieMessage = UIMessage<{ conversationContextToken?: string }>
type VoiceState = 'idle' | 'listening'

type SpeechRecognitionResultLike = {
  length: number
  [index: number]: { transcript: string }
}

type SpeechRecognitionEventLike = { results: SpeechRecognitionResultLike }
type SpeechRecognitionErrorLike = { error: string }

type SpeechRecognitionLike = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: SpeechRecognitionErrorLike) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike
type SpeechRecognitionSession = {
  recognition: SpeechRecognitionLike
  intentionalStop: boolean
  failed: boolean
  transcript: string
}

function createSessionId() {
  return globalThis.crypto?.randomUUID?.() ?? `genie_${Date.now()}_${Math.random().toString(36).slice(2)}`
}

function browserSessionStorage(): SessionStorageLike {
  try {
    return window.sessionStorage
  } catch {
    return { getItem: () => null, setItem: () => undefined, removeItem: () => undefined }
  }
}

export function GenieWorkspace({ firstName, userId }: { firstName: string; userId: string }) {
  const [session, setSession] = useState<GenieConversationSession>(() =>
    typeof window === 'undefined'
      ? { id: 'genie_server_session', contextToken: null }
      : readConversationSession(browserSessionStorage(), userId, createSessionId),
  )

  useEffect(() => writeConversationSession(browserSessionStorage(), userId, session), [session, userId])

  return (
    <GenieChatSession
      key={session.id}
      firstName={firstName}
      session={session}
      onSessionChange={setSession}
      onNewConversation={() => setSession(startNewConversation(browserSessionStorage(), userId, createSessionId))}
    />
  )
}

function GenieChatSession({
  firstName,
  session,
  onSessionChange,
  onNewConversation,
}: {
  firstName: string
  session: GenieConversationSession
  onSessionChange: (session: GenieConversationSession) => void
  onNewConversation: () => void
}) {
  const sync = useCommerceSync()
  const { mutate } = useSWRConfig()
  const [input, setInput] = useState('')
  const [voiceState, setVoiceState] = useState<VoiceState>('idle')
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const seen = useRef(new Map<string, string>())
  const recognitionRef = useRef<SpeechRecognitionSession | null>(null)
  const submissionPending = useRef(false)

  const { messages, sendMessage, status, stop, error, clearError } = useChat({
    id: session.id,
    transport: new DefaultChatTransport<GenieMessage>({
      api: '/api/chat',
      prepareSendMessagesRequest: ({ body, id, messages: chatMessages, trigger, messageId }) => {
        const lastAssistant = [...chatMessages].reverse().find((message) => message.role === 'assistant')
        const lastContextToken = lastAssistant?.metadata?.conversationContextToken
        return {
          body: buildGenieChatRequestBody({
            body,
            id,
            messages: chatMessages,
            trigger,
            messageId,
            conversationContextToken: lastContextToken ?? session.contextToken ?? undefined,
            conversationId: session.id,
          }),
        }
      },
    }),
    onFinish: () => sync(),
  })
  const busy = status === 'submitted' || status === 'streaming'

  useEffect(() => {
    const lastAssistant = [...messages].reverse().find((message) => message.role === 'assistant')
    const token = lastAssistant?.metadata?.conversationContextToken
    if (token && token !== session.contextToken) onSessionChange({ ...session, contextToken: token })
  }, [messages, onSessionChange, session])

  useEffect(() => {
    if (status === 'ready' || status === 'error') submissionPending.current = false
  }, [status])

  useEffect(() => () => {
    const session = recognitionRef.current
    if (session) {
      session.intentionalStop = true
      session.recognition.abort()
    }
  }, [])

  const toolParts = useMemo(
    () =>
      messages.flatMap((m) =>
        m.role === 'assistant' ? (m.parts.filter((p) => isToolUIPart(p)) as AnyToolPart[]) : [],
      ),
    [messages],
  )

  // Push every tool state change to the shared SWR cache so the cart panel and
  // tool history reflect what Genie did as soon as each call settles.
  useEffect(() => {
    for (const part of toolParts) {
      if (seen.current.get(part.toolCallId) === part.state) continue
      seen.current.set(part.toolCallId, part.state)
      const tool = getToolName(part)
      if (part.state === 'input-available') {
        mutate(keys.toolRuns)
      } else if (part.state === 'output-available') {
        sync(CART_TOOLS.has(tool) ? (part.output as CartView) : undefined)
      } else if (part.state === 'output-error') {
        sync()
      }
    }
  }, [toolParts, sync, mutate])

  const live: LiveToolRun[] = toolParts
    .filter((p) => p.state === 'input-streaming')
    .map((p) => ({ id: p.toolCallId, tool: getToolName(p), status: 'pending', inputSummary: summarizeInput(p.input) }))

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages])

  function submit(text: string, selectedRestaurantId?: string) {
    const value = text.trim()
    if (!canSubmitChatMessage(value, busy, submissionPending.current)) return
    submissionPending.current = true
    stopRecognition()
    setVoiceState('idle')
    setVoiceError(null)
    clearError()
    sendMessage(
      { text: value },
      selectedRestaurantId ? { body: { selectedRestaurantId } } : undefined,
    )
    setInput('')
  }

  function stopRecognition() {
    const session = recognitionRef.current
    if (!session) return
    session.intentionalStop = true
    recognitionRef.current = null
    session.recognition.stop()
    setVoiceState('idle')
  }

  function toggleListening() {
    if (voiceState === 'listening') {
      stopRecognition()
      return
    }

    const browserWindow = window as Window & {
      SpeechRecognition?: SpeechRecognitionConstructor
      webkitSpeechRecognition?: SpeechRecognitionConstructor
    }
    const Recognition = browserWindow.SpeechRecognition ?? browserWindow.webkitSpeechRecognition
    if (busy) return
    if (!Recognition) {
      setVoiceError('Voice input is unavailable here. You can keep typing.')
      return
    }

    setVoiceError(null)
    setInput('')
    const recognition = new Recognition()
    recognition.lang = 'en-IN'
    recognition.continuous = false
    recognition.interimResults = true
    const session: SpeechRecognitionSession = {
      recognition,
      intentionalStop: false,
      failed: false,
      transcript: '',
    }
    recognition.onresult = (event) => {
      if (recognitionRef.current !== session) return
      session.transcript = transcriptFromSpeechResults(event.results)
      if (session.transcript) {
        setInput(session.transcript)
        setVoiceError(null)
      }
    }
    recognition.onerror = (event) => {
      if (recognitionRef.current !== session) return
      session.failed = true
      setVoiceState('idle')
      const message = speechRecognitionErrorMessage(event.error)
      if (message) setVoiceError(message)
    }
    recognition.onend = () => {
      if (recognitionRef.current !== session) return
      recognitionRef.current = null
      setVoiceState('idle')
      const message = speechRecognitionEndMessage(session.intentionalStop, session.failed, session.transcript)
      if (message) setVoiceError(message)
    }
    recognitionRef.current = session
    setVoiceState('listening')
    try {
      startVoiceRecognitionForAction('voice-button', () => recognition.start())
    } catch {
      if (recognitionRef.current === session) recognitionRef.current = null
      setVoiceState('idle')
      setVoiceError('Voice input could not start. Please try again or type your request.')
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <section
        aria-label="Chat with Genie"
        className="flex h-[70dvh] min-h-[28rem] flex-col overflow-hidden rounded-xl border border-primary bg-background"
      >
        <div className="flex items-center justify-between border-b border-primary/20 px-4 py-2">
          <span className="text-xs text-muted-foreground">Restaurant chat</span>
          <button
            type="button"
            onClick={onNewConversation}
            disabled={busy}
            className="text-xs text-primary underline underline-offset-4 disabled:opacity-50"
          >
            New conversation
          </button>
        </div>
        <div ref={scrollRef} className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 md:p-6" aria-live="polite">
          {messages.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
              <p className="font-serif text-3xl text-primary text-balance">Hi {firstName}, what are you craving?</p>
              <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
                Ask for dishes, build your cart and check out. Your diet and allergens are enforced on every step.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => submit(s)}
                    className="rounded-full border border-primary/40 px-3 py-1.5 text-sm text-primary hover:bg-secondary"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => (
              <div key={m.id} className={cn('flex flex-col gap-2', m.role === 'user' ? 'items-end' : 'items-start')}>
                {m.parts.map((part, i) => {
                  if (part.type === 'text') {
                    if (!part.text.trim()) return null
                    return m.role === 'user' ? (
                      <p
                        key={i}
                        className="max-w-[85%] rounded-xl bg-primary px-4 py-2.5 text-sm leading-relaxed text-primary-foreground"
                      >
                        {part.text}
                      </p>
                    ) : (
                      <div
                        key={i}
                        className="max-w-[92%] text-sm leading-relaxed text-foreground [&_li]:ml-4 [&_ol]:list-decimal [&_p+p]:mt-2 [&_strong]:font-medium [&_ul]:list-disc"
                      >
                        <ReactMarkdown>{part.text}</ReactMarkdown>
                      </div>
                    )
                  }
                  if (isToolUIPart(part)) {
                    return (
                      <div key={part.toolCallId} className="w-full max-w-[92%]">
                        <ChatToolPart
                          part={part as AnyToolPart}
                          onSelectRestaurant={(restaurantId, restaurantName) =>
                            submit(`Show menu for ${restaurantName}`, restaurantId)
                          }
                        />
                      </div>
                    )
                  }
                  return null
                })}
              </div>
            ))
          )}
          {status === 'submitted' && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Genie is thinking…
            </p>
          )}
          {error && (
            <div role="alert" className="flex flex-col items-start gap-2 rounded-md bg-destructive/5 p-3 text-sm text-destructive">
              <p>{error.message || 'Genie could not respond right now. Please try again.'}</p>
              <button type="button" onClick={() => clearError()} className="underline underline-offset-4">
                Dismiss
              </button>
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            submit(input)
          }}
          className="flex items-end gap-2 border-t border-primary/20 bg-secondary p-3"
        >
          <label htmlFor="genie-input" className="sr-only">
            Message Genie
          </label>
          <textarea
            id="genie-input"
            value={input}
            onChange={(e) => {
              if (recognitionRef.current) stopRecognition()
              setInput(e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey) return
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              e.preventDefault()
              submit(input)
            }}
            rows={1}
            placeholder="e.g. Make the dosa two, then preview my order"
            className="max-h-32 min-h-11 flex-1 resize-none rounded-md border border-primary/40 bg-background px-3 py-2.5 text-sm leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={toggleListening}
              disabled={busy}
              aria-label={voiceState === 'listening' ? 'Stop voice input' : 'Use voice'}
              title="Use voice input"
              className={cn(
                'flex h-11 items-center gap-2 rounded-md border border-primary px-3 text-sm text-primary hover:bg-background disabled:cursor-not-allowed disabled:opacity-40',
                voiceState === 'listening' && 'bg-accent',
              )}
            >
              {voiceState === 'listening'
                ? <MicOff className="size-4" aria-hidden />
                : <Mic className="size-4" aria-hidden />}
              {voiceState === 'listening' ? 'Stop voice' : 'Use voice'}
            </button>
          </div>
          {busy ? (
            <button
              type="button"
              onClick={() => stop()}
              aria-label="Stop Genie"
              className="flex size-11 shrink-0 items-center justify-center rounded-md border border-primary text-primary hover:bg-background"
            >
              <Square className="size-4" aria-hidden />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              aria-label="Send message"
              className="flex size-11 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground disabled:opacity-50"
            >
              <ArrowUp className="size-5" aria-hidden />
            </button>
          )}
        </form>
        {voiceError && (
          <p role="status" className="border-t border-primary/10 px-3 py-2 text-xs text-muted-foreground">
            {voiceError} Typed chat is still available.
          </p>
        )}
      </section>

      <aside className="flex flex-col gap-6" aria-label="Cart and tool activity">
        <div className="rounded-xl border border-primary bg-background p-5">
          <CheckoutFlow dense />
        </div>
        <ToolHistory live={live} />
      </aside>
    </div>
  )
}
