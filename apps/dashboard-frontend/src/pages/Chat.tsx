import { googleKey, googleModels, googleReply } from "../lib/gemini";
import { DashboardLayout } from "@/components/DashboardLayout";
import { useEffect, useRef, useState, useCallback } from "react";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Send, Loader2, Bot, User, AlertCircle } from "lucide-react";

import { GATEWAY_API_URL } from "../lib/env";


const API_BASE = GATEWAY_API_URL;



type Message = {
    role: "user" | "assistant" | "system";
    content: string;
};

type Model = { slug: string; available: boolean };

// ── Streaming SSE Client ──────────────────────────────────────────────

async function streamChat(
    apiKey: string,
    model: string,
    messages: Message[],
    onToken: (token: string) => void,
  onDone: (id: string | null) => void,
    onError: (err: string) => void,
    conversationId?: string | null,
) {
    const res = await fetch(`${API_BASE}/v1/chat/completions`, {
        method: "POST",
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
            model,
            messages: messages.map(m => ({ role: m.role, content: m.content })),
            stream: true,
            ...(conversationId ? { conversation_id: conversationId } : {})
        }),
    });

    if (!res.ok) {
        const body = await res.json().catch(() => ({ message: "Request failed" }));
    onError(body.error?.message ?? body.message ?? `HTTP ${res.status}`);
        return;
    }

    const reader = res.body?.getReader();
    if (!reader) {
        onError("No response stream");
        return;
    }

    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed || !trimmed.startsWith("data: ")) continue;
            const payload = trimmed.slice(6);
            if (payload === "[DONE]") {
        onDone(res.headers.get("X-Warp-Conversation-Id"));
                return;
            }
            try {
                const parsed = JSON.parse(payload);
                if (parsed.error) {
                    onError(parsed.error.message ?? "Stream error");
                    return;
                }
                const token = parsed.choices?.[0]?.delta?.content;
                if (token) onToken(token);
            } catch {
        onError("The gateway sent an unreadable reply.");
        return;
            }
        }
    }
  onError("The stream ended before the reply was complete. Please try again.");
}

// ── Chat Page ─────────────────────────────────────────────────────────

export function Chat() {
    const [messages, setMessages] = useState<Message[]>([]);
    const [input, setInput] = useState("");
    const [isSending, setIsSending] = useState(false);
    const [streamingContent, setStreamingContent] = useState("");
    const [selectedModel, setSelectedModel] = useState("");
    const [models, setModels] = useState<Model[]>([]);
    const [modelsLoading, setModelsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [apiKey, setApiKey] = useState("");
    const direct = googleKey(apiKey);
    const pending = useRef<AbortController | null>(null);
    useEffect(() => () => pending.current?.abort(), []);
    const [currentConversationId, setCurrentConversationId] = useState<string | null>(null);

    const messagesEndRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!apiKey) return;
    setModelsLoading(true);
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]);
    async function discover() {
      if (googleKey(apiKey)) {
          const choices = await googleModels(apiKey, signal);
          if (!signal.aborted) { setModels(choices); setSelectedModel(choices[0]!.slug); }
          return;
        }
        const result = await fetch(API_BASE + "/v1/models", {
        headers: { Authorization: "Bearer " + apiKey }, signal,
      });
      if (result.status === 401) throw new Error("Warp rejected this key. Check that it is active in API Keys.");
        if (!result.ok) throw new Error("Warp model discovery is unavailable. Try again shortly.");
      const payload: { data: {id: string}[] } = await result.json();
      if (signal.aborted) return;
      const choices = payload.data.map(({ id }) => ({ slug: id, available: true }));
      if (!choices.length) throw new Error("No models configured. Check provider credentials and model mappings.");

      setModels(choices);
      setSelectedModel(choices[0]!.slug);
    }
    discover().catch((err) => {
      if (!controller.signal.aborted) { setApiKey(""); setError(signal.aborted ? "Model discovery timed out. Please reconnect." : err instanceof Error ? err.message : "Could not load models."); }
    }).finally(() => {
      if (!controller.signal.aborted) setModelsLoading(false);
    });
    return () => controller.abort();
  }, [apiKey]);

    const startNewChat = () => {
        if (isSending) return;
        setError(null); setInput("");
        setMessages([]);
        setCurrentConversationId(null);
        setStreamingContent("");
    };

    // Auto-scroll
    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages, streamingContent]);

    // Keep errors visible until the user retries.
    const handleSend = useCallback(async () => {
        const trimmed = input.trim();
        if (!trimmed || isSending || !selectedModel) return;

        if (!apiKey) {
            setError("No API key found. Create one in API Keys.");
            return;
        }

        const userMsg: Message = { role: "user", content: trimmed };
        const updatedMessages = [...messages, userMsg];
        setMessages(updatedMessages);
        setInput("");
        setError(null);
        setIsSending(true);
        setStreamingContent("");

    // Only send the conversation. Account metrics stay on the dashboard.
    const apiMessages = updatedMessages;

        let accumulated = "";
        try {
            if (googleKey(apiKey)) {
                pending.current = new AbortController();
                try {
                    const reply = await googleReply(apiKey, selectedModel, updatedMessages,
                      AbortSignal.any([pending.current.signal, AbortSignal.timeout(90000)]));
                    setMessages([...updatedMessages, {role:"assistant",content:reply}]);
                } catch (err) {
                    setMessages(messages);
                    setInput(trimmed);
                    setError(err instanceof Error ? err.message : "Google could not be reached.");
                } finally {
                    setIsSending(false);
                }
                return;
            }
            await streamChat(
                apiKey,
                selectedModel,
                apiMessages,
                (token) => {
                    setIsSending(true);
                    setStreamingContent((prev) => prev + token);
                    accumulated += token;
                },
        (id) => {
          if (id) setCurrentConversationId(id);
                    if (accumulated) {
                        setMessages((prev) => [
                            ...prev,
                            { role: "assistant", content: accumulated },
                        ]);
                    }
                    setStreamingContent("");
                    setIsSending(false);

                },
                (errMsg) => {
                    setError(errMsg);
                    setMessages(messages);
                    setInput(trimmed);
                    setStreamingContent("");
                    setIsSending(false);
                },
                currentConversationId
            );
        } catch (err) {
            setError("Could not reach Warp. Check your connection and retry.");
            setStreamingContent("");
            setIsSending(false);
        }
    }, [input, isSending, selectedModel, apiKey, messages, currentConversationId]);

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            handleSend();
        }
    };

    return (
        <DashboardLayout>
            <div className="flex flex-col h-[calc(100dvh-5rem)] md:h-[calc(100dvh-4rem)] min-h-[510px]">
                {/* Header */}
                <div className="flex flex-wrap gap-3 items-center justify-between pb-4 border-b border-border/50">
                    <div>
                        <h1 className="text-2xl font-bold tracking-tight">Chat</h1>
                        <p className="text-muted-foreground text-sm mt-1 max-w-md">
                          {direct ? "Gemini direct · Messages go to Google. This chat stays in this tab." :
                            apiKey ? "Warp gateway · Uses your Warp balance." : "Use a Gemini key directly with Google, or a Warp key for gateway routing."}
                        </p>
                    </div>
                    <div className="flex flex-wrap gap-2 items-center min-w-0">
                      {!apiKey ? (
                        <form className="space-y-2 text-sm w-full" onSubmit={ev => {
                          ev.preventDefault();
                          const key = String(new FormData(ev.currentTarget).get("access-key") ?? "").trim();
                          if (!googleKey(key) && !/^sk-or-v1-[a-f0-9]{48}$/.test(key)) {
                            setError("Enter a Gemini API key or a key created in Warp’s API Keys page.");
                            return;
                          }
                          ev.currentTarget.reset();
                          setError(null); setApiKey(key);
                        }}>
                          <label htmlFor="access-key" className="text-white font-medium">Gemini or Warp API key</label>
                          <div className="flex gap-2">
                            <input id="access-key" name="access-key" type="password" autoComplete="off" spellCheck={false}
                              className="min-w-0 flex-1 rounded-lg border border-white/20 bg-zinc-950 px-3 py-2 text-base text-white"
                              placeholder="Paste your key" required />
                            <button className="rounded-lg bg-[#d70036] px-4 py-2 text-white font-semibold" type="submit">Connect</button>
                          </div>
                          <p className="text-xs text-zinc-400">Held in memory until you leave. Gemini uses your Google quota.</p>
                          <div className="flex gap-4 text-xs text-zinc-200">
                            <a className="underline" href="/api-keys">Create Warp key</a>
                            <a className="underline" target="_blank" rel="noreferrer" href="https://aistudio.google.com/apikey">Get Gemini key</a>
                          </div>
                        </form>
                    ) : modelsLoading || !selectedModel ? (
                            <div className="flex items-center gap-2 text-muted-foreground text-sm">
                                <Loader2 className="size-3.5 animate-spin" />
                                Loading models...
                            </div>
                        ) : (
                            <Select value={selectedModel} onValueChange={setSelectedModel}>
                                <SelectTrigger className="w-[280px] bg-card/50 border-border/50">
                                    <SelectValue placeholder="Select a model" />
                                </SelectTrigger>
                                <SelectContent>
                                    {models.map((m) => (
                                        <SelectItem
                                            key={m.slug}
                                            value={m.slug}
                                            disabled={!m.available}
                                            className={!m.available ? "opacity-50 cursor-not-allowed" : ""}
                                        >
                                            <span className="font-mono text-xs" title={!m.available ? "Provider not available" : undefined}>
                                                {m.slug}
                                                {!m.available && (
                                                    <span className="ml-2 text-muted-foreground/60 text-[10px] font-sans">
                                                        (unavailable)
                                                    </span>
                                                )}
                                            </span>
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        )}
                        {apiKey && <>
                          <button disabled={isSending} onClick={startNewChat} className="text-xs underline text-white">New chat</button>
                          <button disabled={isSending} className="text-xs underline text-white" onClick={() => {
                              startNewChat(); setInput(""); setApiKey(""); setSelectedModel(""); setModels([]); setError(null);
                          }}>Disconnect</button>
                        </>}
                    </div>
                </div>

                {/* Messages */}
                <div className="flex-1 overflow-y-auto py-6 space-y-4 min-h-0">
                    {messages.length === 0 && !isSending && (
                        <div className="flex flex-col items-center justify-center h-full text-center">
                            <div className="flex items-center justify-center size-16 rounded-2xl bg-primary/5 border border-primary/10 mb-4">
                                <Bot className="size-7 text-primary/60" />
                            </div>
                            <h3 className="text-lg font-semibold text-foreground/80">
                                Start a conversation
                            </h3>
                            <p className="text-muted-foreground text-sm mt-1 max-w-sm">
                                {apiKey ? "Select a model and send a message." : "Connect a key above to load models."}
                            </p>
                        </div>
                    )}

                    {messages.map((msg, i) => (
                        <MessageBubble key={i} message={msg} />
                    ))}

                    {/* Streaming assistant message */}
                    {isSending && streamingContent && (
                        <MessageBubble
                            message={{ role: "assistant", content: streamingContent }}
                            isStreaming
                        />
                    )}

                    {/* Typing indicator */}
                    {isSending && !streamingContent && (
                        <div className="flex items-start gap-3">
                            <div className="flex items-center justify-center size-8 rounded-lg bg-primary/10 border border-primary/20 shrink-0">
                                <Bot className="size-4 text-primary" />
                            </div>
                            <div className="bg-card/60 border border-border/40 rounded-2xl rounded-tl-sm px-4 py-3">
                                <div className="flex items-center gap-1.5">
                                    <div className="size-1.5 rounded-full bg-muted-foreground/60 animate-bounce [animation-delay:0ms]" />
                                    <div className="size-1.5 rounded-full bg-muted-foreground/60 animate-bounce [animation-delay:150ms]" />
                                    <div className="size-1.5 rounded-full bg-muted-foreground/60 animate-bounce [animation-delay:300ms]" />
                                </div>
                            </div>
                        </div>
                    )}

                    <div ref={messagesEndRef} />
                </div>

                {/* Error toast */}
                {error && (
                    <div role="alert" className="flex items-center gap-2 px-4 py-2.5 mb-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-sm">
                        <AlertCircle className="size-4 shrink-0" />
                        {error}
                    </div>
                )}

                {/* Input */}
                <div className="border-t border-border/50 pt-4 pb-2">
                    <div className="flex items-end gap-3">
                        <div className="flex-1 relative">
                            <textarea
                                ref={inputRef}
                                value={input}
                                onChange={(e) => setInput(e.target.value)}
                                onKeyDown={handleKeyDown}
                                disabled={isSending || !selectedModel}
                                placeholder={
                                    isSending
                                        ? "Waiting for response..."
                                        : "Type a message... (Enter to send)"
                                }
                                rows={1}
                                className="w-full resize-none rounded-xl border border-border/50 bg-card/30 px-4 py-3 pr-12 text-sm placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/30 disabled:opacity-50 disabled:cursor-not-allowed transition-all text-white"
                                style={{ minHeight: "48px", maxHeight: "120px" }}
                                onInput={(e) => {
                                    const t = e.target as HTMLTextAreaElement;
                                    t.style.height = "auto";
                                    t.style.height = Math.min(t.scrollHeight, 120) + "px";
                                }}
                            />
                        </div>
                        <button
                            aria-label="Send message" onClick={handleSend}
                            disabled={isSending || !input.trim() || !selectedModel}
                            className="flex items-center justify-center size-12 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed transition-all shrink-0"
                        >
                            {isSending ? (
                                <Loader2 className="size-4 animate-spin" />
                            ) : (
                                <Send className="size-4" />
                            )}
                        </button>
                    </div>
                </div>
            </div>
        </DashboardLayout>
    );
}

// ── Message Bubble ────────────────────────────────────────────────────

function MessageBubble({
    message,
    isStreaming,
}: {
    message: Message;
    isStreaming?: boolean;
}) {
    const isUser = message.role === "user";

    return (
        <div className={`flex items-start gap-3 ${isUser ? "flex-row-reverse" : ""}`}>
            <div
                className={`flex items-center justify-center size-8 rounded-lg border shrink-0 ${isUser
                        ? "bg-accent/50 border-border/30"
                        : "bg-primary/10 border-primary/20"
                    }`}
            >
                {isUser ? (
                    <User className="size-4 text-muted-foreground" />
                ) : (
                    <Bot className="size-4 text-primary" />
                )}
            </div>
            <div
                className={`max-w-[75%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap wrap-break-word ${isUser
                        ? "bg-primary text-primary-foreground rounded-tr-sm"
                        : "bg-card/60 border border-border/40 text-foreground rounded-tl-sm"
                    }`}
            >
                {message.content}
                {isStreaming && (
                    <span className="inline-block w-1.5 h-4 ml-0.5 bg-primary/60 animate-pulse rounded-sm align-middle" />
                )}
            </div>
        </div>
    );
}
