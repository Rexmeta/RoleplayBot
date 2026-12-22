import { afterEach, describe, expect, it, vi } from 'vitest';
import { CustomProvider } from '../../server/services/providers/customProvider';

// 직접 만든 페르소나: goals 목록이 없고 personality가 객체이다.
const persona = {
  id: 'user-persona-1',
  name: '하늘',
  role: '친구',
  personality: { traits: ['다정함'] },
} as any;

const scenario = { _userPersonaSystemPrompt: '성격 특성: 다정함' } as any;

const config = { apiKey: 'k', model: 'm', baseUrl: 'https://custom.test/v1' } as any;

function sentPrompt(fetchMock: ReturnType<typeof vi.fn>): string {
  const body = JSON.parse(fetchMock.mock.calls[0][1].body);
  return body.messages?.[0].content ?? body.input_value;
}

function expectCleanPrompt(prompt: string) {
  expect(prompt).toContain('성격 특성: 다정함');
  expect(prompt).not.toContain('[object Object]');
  expect(prompt).not.toContain('undefined');
}

describe('CustomProvider with a user-created persona', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['openai', { choices: [{ message: { content: '반가워' } }] }],
    ['custom', { response: '반가워' }],
  ])('replies in the %s format', async (apiFormat, payload) => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(payload)));
    vi.stubGlobal('fetch', fetchMock);

    const provider = new CustomProvider({ ...config, apiFormat });
    const result = await provider.generateResponse(scenario, [], persona);

    expect(result.content).toBe('반가워');
    expectCleanPrompt(sentPrompt(fetchMock));
  });

  it('streams a reply in the openai format', async () => {
    const sse = 'data: {"choices":[{"delta":{"content":"반가워"}}]}\n\ndata: [DONE]\n\n';
    const fetchMock = vi.fn(async () => new Response(sse));
    vi.stubGlobal('fetch', fetchMock);

    const provider = new CustomProvider(config);
    const chunks: string[] = [];
    for await (const chunk of await provider.generateStreamingResponse(scenario, [], persona, '안녕')) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual(['반가워']);
    expectCleanPrompt(sentPrompt(fetchMock));
  });

  it('analyzes emotion without leaking the personality object', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: '반가워' } }] })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: '{"emotion":"기쁨","reason":"인사"}' } }] })));
    vi.stubGlobal('fetch', fetchMock);

    const result = await new CustomProvider(config).generateResponse(scenario, [], persona, '안녕');

    expect(result.emotion).toBe('기쁨');
    const emotionPrompt = JSON.parse(fetchMock.mock.calls[1][1].body).messages[0].content;
    expect(emotionPrompt).not.toContain('[object Object]');
    expect(emotionPrompt).not.toContain('성격:');
  });

  it('generates feedback instead of the error fallback', async () => {
    const report = { scores: {}, summary: '평가 완료' };
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(report) } }] })));
    vi.stubGlobal('fetch', fetchMock);

    const feedback = await new CustomProvider(config).generateFeedback(
      scenario, [{ sender: 'user', message: '안녕' } as any], persona);

    expect(feedback.summary).toBe('평가 완료');
    expect(sentPrompt(fetchMock)).not.toContain('평가 목표:');
  });
});
