import { Messages } from "../types";
import { BaseLlm, FinishReason, LlmResponse, LlmStreamResult, ProviderError } from "./Base";

export class Groq extends BaseLlm {
  private static readonly API_URL = "https://api.groq.com/openai/v1/chat/completions";

  static async chat(model: string, messages: Messages): Promise<LlmResponse> {
    const response = await fetch(this.API_URL, {
      method: "POST",
            signal: AbortSignal.timeout(90000),
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${process.env.GROQ_API_KEY}`
      },
      body: JSON.stringify({
        model,
        max_completion_tokens: 1024,
        messages: messages.map(m => ({ role: m.role, content: m.content })),
        stream: false
      })
    });

    if (!response.ok) {
      const error = await response.text();
      throw new ProviderError(response.status, `Groq API error: ${error}`);
    }

    const data = await response.json();
    return {
      inputTokensConsumed: data.usage?.prompt_tokens ?? 0,
      outputTokensConsumed: data.usage?.completion_tokens ?? 0,
      completions: {
        // Groq uses OpenAI's finish_reason values natively — pass through directly.
        choices: data.choices.map((c: any) => ({
          message: { content: c.message.content },
          finish_reason: (c.finish_reason ?? "stop") as FinishReason,
        }))
      }
    };
  }

  static async chatStream(model: string, messages: Messages): Promise<LlmStreamResult> {
    const response = await fetch(this.API_URL, {
      method: "POST",
            signal: AbortSignal.timeout(90000),
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${process.env.GROQ_API_KEY}`
      },
      body: JSON.stringify({
        model,
        max_completion_tokens: 1024,
        messages: messages.map(m => ({ role: m.role, content: m.content })),
        stream: true
      })
    });

    if (!response.ok) {
      const error = await response.text();
      throw new ProviderError(response.status, `Groq Stream error: ${error}`);
    }

    let inputTokens = 0;
    let outputTokens = 0;
    let finishReason: FinishReason = "stop";

    async function* tokenGenerator(): AsyncGenerator<string, void, unknown> {
      const reader = response.body?.getReader();
      if (!reader) throw new Error("No stream body");
      const decoder = new TextDecoder();
      let buffer = "";
      try {
        while (true) {
          const { done, value } = await reader.read();
          buffer += decoder.decode(value, { stream: !done });
          const lines = buffer.split("\n");
          buffer = done ? "" : lines.pop() ?? "";
          for (const line of lines) {
            if (!line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (payload === "[DONE]") return;
            if (!payload) continue;
            const parsed = JSON.parse(payload);
            if (parsed.error) throw new Error("Upstream stream error");
            const choice = parsed.choices?.[0];
            if (choice?.delta?.content) yield choice.delta.content;
            if (choice?.finish_reason) finishReason = choice.finish_reason;
            const usage = parsed.usage ?? parsed.x_groq?.usage;
            if (usage) {
              inputTokens = usage.prompt_tokens ?? inputTokens;
              outputTokens = usage.completion_tokens ?? outputTokens;
            }
          }
          if (done) throw new Error("Incomplete upstream stream");
        }
      } finally {
        await reader.cancel().catch(() => {});
      }
    }

    return {
      stream: tokenGenerator(),
      getUsage: () => ({ inputTokens, outputTokens }),
      getFinishReason: () => finishReason,
    };
  }
}
