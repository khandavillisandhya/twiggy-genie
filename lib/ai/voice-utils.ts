export type SpeechResultsLike = {
  length: number
  [index: number]: { transcript: string }
}

export function transcriptFromSpeechResults(results: SpeechResultsLike) {
  return Array.from({ length: results.length }, (_, index) => results[index].transcript)
    .join(' ')
    .trim()
}

export function startVoiceRecognitionForAction(
  action: 'voice-button' | 'typed-message',
  start: () => void,
) {
  if (action !== 'voice-button') return false
  start()
  return true
}

export function speechRecognitionErrorMessage(error: string): string | null {
  switch (error) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission was denied. You can still type to Genie.'
    case 'no-speech':
      return 'I didn’t hear anything. Tap the microphone and try again, or type your request.'
    case 'audio-capture':
      return 'No microphone was available. Check your microphone connection or type your request.'
    case 'network':
      return 'Speech recognition could not reach its service. Please try again or type your request.'
    case 'language-not-supported':
      return 'Speech recognition does not support this language in your browser. You can type your request.'
    case 'aborted':
      return null
    default:
      return 'Speech recognition failed. Please try again or type your request.'
  }
}

export function speechRecognitionEndMessage(
  intentionalStop: boolean,
  failed: boolean,
  transcript: string,
) {
  return !intentionalStop && !failed && !transcript.trim()
    ? 'I didn’t hear anything. Tap the microphone and try again, or type your request.'
    : null
}

export function assistantTextForSpeech(parts: readonly { type: string; text?: string }[]) {
  const text = parts
    .flatMap((part) => part.type === 'text' && typeof part.text === 'string' ? [part.text] : [])
    .join(' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[#*_`>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text || /(?:\btool call\b|\binternal error\b|^\s*[{[])/i.test(text)) return null
  return text
}
