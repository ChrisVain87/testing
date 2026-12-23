import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { decrypt, encrypt } from '../common/crypto';

export const PROVIDERS = ['anthropic', 'openai', 'google', 'xai'] as const;
export type Provider = (typeof PROVIDERS)[number];

/** Gemini and Grok both speak the OpenAI wire format. */
const OPENAI_COMPATIBLE: Record<Exclude<Provider, 'anthropic'>, string | undefined> = {
  openai: undefined,
  google: 'https://generativelanguage.googleapis.com/v1beta/openai/',
  xai: 'https://api.x.ai/v1',
};

/** Not chat models; keep them out of the picker. */
const NOT_CHAT = /embed|tts|audio|whisper|image|imagen|dall|moderation|realtime|transcribe|veo|video|aqa|sora|davinci|babbage/i;

@Injectable()
export class LlmService {
  constructor(private readonly config: ConfigService) {}

  seal = (apiKey: string) => encrypt(apiKey, this.config.getOrThrow('encryptionKey'));

  private openai(provider: Exclude<Provider, 'anthropic'>, apiKey: string) {
    return new OpenAI({ apiKey, baseURL: OPENAI_COMPATIBLE[provider], timeout: 120_000, maxRetries: 1 });
  }

  /** Asking for the model list doubles as a free key check, and never goes stale. */
  async listModels(provider: Provider, apiKey: string): Promise<string[]> {
    try {
      const ids: string[] = [];
      const page = provider === 'anthropic'
        ? new Anthropic({ apiKey, maxRetries: 1 }).models.list()
        : this.openai(provider, apiKey).models.list();
      for await (const m of page as AsyncIterable<{ id: string }>) ids.push(m.id.replace(/^models\//, ''));
      return ids.filter((id) => !NOT_CHAT.test(id));
    } catch (e) {
      throw new BadRequestException(this.explain(e));
    }
  }

  async ask(provider: Provider, model: string, sealedKey: string, system: string, user: string): Promise<string> {
    const apiKey = decrypt(sealedKey, this.config.getOrThrow('encryptionKey'));
    if (provider === 'anthropic') {
      const message = await new Anthropic({ apiKey, maxRetries: 1 }).messages.create({
        model,
        max_tokens: 16000,
        system,
        messages: [{ role: 'user', content: user }],
      });
      if (message.stop_reason === 'refusal') throw new Error('The model declined this prompt');
      if (message.stop_reason === 'max_tokens') throw new Error('The model ran out of room before finishing its plan');
      return message.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    }
    const reply = await this.openai(provider, apiKey).chat.completions.create({
      model,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      response_format: { type: 'json_object' },
    });
    return reply.choices[0]?.message?.content ?? '';
  }

  /** A message that is safe to show: provider SDK errors can echo parts of the key. */
  explain(e: unknown): string {
    const status = (e as { status?: number })?.status;
    if (status === 401 || status === 403) return 'The provider rejected this API key';
    if (status === 404) return 'The provider does not know this model';
    if (status === 429) return 'The provider says you are out of quota or going too fast';
    if (status && status >= 500) return 'The provider is having trouble right now';
    if (status) return `The provider refused the request (${status})`;
    if (e instanceof SyntaxError) return 'The model answered with broken JSON';
    if (e instanceof OpenAI.APIConnectionError || e instanceof Anthropic.APIConnectionError) return 'Could not reach the provider';
    return e instanceof Error ? e.message.slice(0, 160) : 'Something went wrong';
  }
}
