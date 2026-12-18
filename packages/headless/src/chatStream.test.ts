import { describe, expect, it } from 'vitest'
import { defaultChatStreamParser } from './chatStream'

describe('chat stream parser', () => {
  it('normalises OpenAI content and reasoning deltas', () => {
    expect(
      defaultChatStreamParser({
        choices: [{ delta: { content: 'Hello' } }],
      }),
    ).toEqual({ type: 'delta', text: 'Hello' })
    expect(
      defaultChatStreamParser({
        choices: [{ delta: { reasoning_content: 'Thinking' } }],
      }),
    ).toEqual({ type: 'reasoning', text: 'Thinking' })
  })

  it('normalises Anthropic thinking deltas', () => {
    expect(
      defaultChatStreamParser({
        type: 'content_block_delta',
        delta: { type: 'thinking_delta', thinking: 'Consider' },
      }),
    ).toEqual({ type: 'reasoning', text: 'Consider' })
  })

  it('normalises Gemini thought parts', () => {
    expect(
      defaultChatStreamParser({
        candidates: [{ content: { parts: [{ text: 'Plan', thought: true }] } }],
      }),
    ).toEqual({ type: 'reasoning', text: 'Plan' })
    expect(
      defaultChatStreamParser({
        candidates: [{ content: { parts: [{ text: 'Answer' }] } }],
      }),
    ).toEqual({ type: 'delta', text: 'Answer' })
  })

  it('recognises completion markers', () => {
    expect(defaultChatStreamParser('[DONE]')).toEqual({ type: 'done' })
    expect(defaultChatStreamParser({ done: true })).toEqual({ type: 'done' })
  })

  it('accepts plain text tokens', () => {
    expect(defaultChatStreamParser('token')).toEqual({ type: 'delta', text: 'token' })
  })
})