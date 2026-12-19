"use client";

import { useEffect, useRef, useState } from "react";
import type { AIGenerationOptions, AIQuizDraft } from "@/lib/quiz-ai";
import type { AIQuestionCount } from "@/components/builder/CreateSourceModals";
import {
  buildByoAiPrompt,
  BYO_DIRECT_PROVIDER_PRESETS,
  generateDirectByoDraft,
  parseByoAiJsonDraft,
  type ByoAiPreset,
} from "@/lib/builder/byo-ai-bridge";

type ByoAiModalProps = {
  aiTopic: string;
  aiCount: AIQuestionCount;
  aiOptions: AIGenerationOptions;
  onAiTopicChange: (value: string) => void;
  onAiCountChange: (value: AIQuestionCount) => void;
  onDraftImported: (draft: AIQuizDraft) => void;
};

const COUNTS: AIQuestionCount[] = [5, 10, 20, 30, 50, 65];

export function ByoAiBridgeBody({
  aiTopic,
  aiCount,
  aiOptions,
  onAiTopicChange,
  onAiCountChange,
  onDraftImported,
}: ByoAiModalProps) {
  const [preset, setPreset] = useState<ByoAiPreset>("standard");
  const [sourceNotes, setSourceNotes] = useState("");
  const [pastedJson, setPastedJson] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  // Optional in-memory-only direct HTTPS BYO-LLM state (never persisted to storage)
  const [showDirectApi, setShowDirectApi] = useState(false);
  const [apiUrl, setApiUrl] = useState<string>(BYO_DIRECT_PROVIDER_PRESETS[0].url);
  const [model, setModel] = useState<string>(BYO_DIRECT_PROVIDER_PRESETS[0].model);
  const [apiKey, setApiKey] = useState("");
  const [directLoading, setDirectLoading] = useState(false);
  const directAbortRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      directAbortRef.current?.abort();
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const prompt = buildByoAiPrompt({
    topic: aiTopic,
    sourceText: sourceNotes,
    questionCount: aiCount,
    preset,
    options: aiOptions,
  });

  async function handleCopyPrompt() {
    setError("");
    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
      setError("Could not access clipboard. Copy the prompt manually or use Direct HTTPS API below.");
      return;
    }
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setStatus("Prompt copied! Paste it into ChatGPT, Claude, Gemini, or any AI, then paste the JSON below.");
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError("Could not access clipboard. Copy the prompt manually or use Direct HTTPS API below.");
    }
  }

  function handleImportPastedJson() {
    setError("");
    setStatus("");
    try {
      const { draft } = parseByoAiJsonDraft(pastedJson, sourceNotes);
      onDraftImported(draft);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not import AI JSON.");
    }
  }

  async function handleDirectGenerate() {
    setError("");
    setStatus("");
    directAbortRef.current?.abort();
    const controller = new AbortController();
    directAbortRef.current = controller;
    setDirectLoading(true);
    try {
      const { draft } = await generateDirectByoDraft({
        apiUrl,
        apiKey,
        model,
        prompt,
        sourceText: sourceNotes,
        signal: controller.signal,
      });
      if (!controller.signal.aborted) {
        onDraftImported(draft);
      }
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) return;
      setError(err instanceof Error ? err.message : "Direct AI request failed.");
    } finally {
      if (directAbortRef.current === controller) {
        setDirectLoading(false);
      }
    }
  }

  return (
    <div className="byo-ai-bridge">
      <p className="byo-ai-bridge__intro">
        Use your own ChatGPT, Claude, Gemini, or Cursor subscription — zero API keys needed and no daily QuizWorld AI quota used.
      </p>

      <div className="byo-ai-bridge__presets" role="group" aria-label="Quiz format preset">
        <button
          type="button"
          className={preset === "standard" ? "builder-ai-chip is-selected" : "builder-ai-chip"}
          onClick={() => setPreset("standard")}
        >
          🧠 Standard Quiz
        </button>
        <button
          type="button"
          className={preset === "hallucination-hunter" ? "builder-ai-chip is-selected" : "builder-ai-chip"}
          onClick={() => setPreset("hallucination-hunter")}
        >
          🕵️ Hallucination Hunter (Spot the AI Bluff)
        </button>
      </div>

      <div className="byo-ai-bridge__field">
        <label htmlFor="byo-topic" className="builder-ai-options__label">1. Topic or Quiz Title</label>
        <input
          id="byo-topic"
          type="text"
          value={aiTopic}
          onChange={(e) => onAiTopicChange(e.target.value)}
          placeholder="e.g. AWS Networking Traps, World History Myths, Biology Ch. 4"
          className="builder-source-input"
          autoFocus
        />
      </div>

      <div className="byo-ai-bridge__field">
        <label htmlFor="byo-notes" className="builder-ai-options__label">
          Optional source notes <span className="builder-ai-options__optional">(grounds citations in your material)</span>
        </label>
        <textarea
          id="byo-notes"
          value={sourceNotes}
          onChange={(e) => setSourceNotes(e.target.value)}
          placeholder="Optional: paste lecture notes, docs, or an article excerpt…"
          rows={2}
          className="builder-source-input"
        />
      </div>

      <div className="byo-ai-bridge__copy-row">
        <div className="builder-question-counts">
          <span className="builder-question-counts__label">Q:</span>
          {COUNTS.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => onAiCountChange(n)}
              className={aiCount === n ? "btn btn-compact builder-question-count is-selected" : "btn btn-compact builder-question-count"}
            >
              {n}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => void handleCopyPrompt()} className="btn btn-secondary btn-compact">
          {copied ? "✅ Prompt Copied" : "📋 Copy Prompt for My AI"}
        </button>
      </div>

      <div className="byo-ai-bridge__field">
        <label htmlFor="byo-json" className="builder-ai-options__label">2. Paste JSON from Your AI</label>
        <textarea
          id="byo-json"
          value={pastedJson}
          onChange={(e) => setPastedJson(e.target.value)}
          placeholder='Paste the JSON block returned by ChatGPT, Claude, or Gemini here…'
          rows={4}
          className="builder-source-input builder-source-input--mono"
        />
      </div>

      <div className="byo-ai-bridge__actions">
        <button
          type="button"
          onClick={handleImportPastedJson}
          disabled={!pastedJson.trim()}
          className="btn btn-primary btn-compact"
        >
          Import into Builder
        </button>
        <button
          type="button"
          onClick={() => setShowDirectApi((prev) => !prev)}
          className="btn btn-secondary btn-compact"
        >
          {showDirectApi ? "Hide Direct API" : "🔌 Or Call Direct HTTPS API"}
        </button>
      </div>

      {showDirectApi && (
        <div className="byo-ai-bridge__direct">
          <p className="byo-ai-bridge__direct-note">
            Calls your provider directly from this tab. Your API key stays in memory only (cleared on reload) and is never sent to QuizWorld servers.
          </p>
          <div className="byo-ai-bridge__presets">
            {BYO_DIRECT_PROVIDER_PRESETS.map((provider) => (
              <button
                key={provider.id}
                type="button"
                className={apiUrl === provider.url ? "builder-ai-chip is-selected" : "builder-ai-chip"}
                onClick={() => {
                  setApiUrl(provider.url);
                  setModel(provider.model);
                }}
              >
                {provider.label}
              </button>
            ))}
          </div>
          <input
            type="url"
            value={apiUrl}
            onChange={(e) => setApiUrl(e.target.value)}
            placeholder="https://api.openai.com/v1/chat/completions"
            aria-label="Provider chat completions HTTPS URL"
            className="builder-ai-options__input"
          />
          <div className="byo-ai-bridge__direct-row">
            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="Model (e.g. gpt-4o-mini)"
              aria-label="Model name"
              className="builder-ai-options__input"
            />
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="API key (in memory only)"
              aria-label="Provider API key"
              autoComplete="off"
              className="builder-ai-options__input"
            />
          </div>
          <button
            type="button"
            onClick={() => void handleDirectGenerate()}
            disabled={directLoading || !apiKey.trim() || (!aiTopic.trim() && !sourceNotes.trim())}
            className="btn btn-primary btn-compact"
          >
            {directLoading ? "Generating via Your AI…" : "Generate via Your AI"}
          </button>
        </div>
      )}

      {status && <p className="byo-ai-bridge__status" role="status">{status}</p>}
      {error && <p className="byo-ai-bridge__error" role="alert">{error}</p>}
    </div>
  );
}
