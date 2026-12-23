"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { sendChatMessage, type ChatMessage } from "@/lib/actions/chat";
import { readReceipt, transcribeAudio } from "@/lib/actions/bes-media";
import { useChat } from "@/components/ChatContext";

type UiMessage = ChatMessage & { image?: string };

const RECEIPT_PREFIX = "[Receipt photo]";
const MAX_RECORDING_S = 60;

const SUGGESTIONS: { label: string; prompt?: string; fill?: string }[] = [
  { label: "Today's brief", prompt: "Give me today's brief." },
  { label: "Can we afford…", fill: "Can we afford " },
  { label: "This week vs last week", prompt: "How does our spending this week compare to last week?" },
  { label: "Where do we overspend?", prompt: "Which categories do we keep overspending on?" },
  { label: "Sort uncategorized", prompt: "Help me sort my uncategorized expenses." },
  { label: "Bills this cutoff", prompt: "What bills are still due this cutoff?" },
  { label: "Net worth", prompt: "What's our net worth right now?" },
];

/** Shrinks a photo to at most 1600px as JPEG, so it uploads fast and fits the
 * server action's size limit. */
function shrinkImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("no canvas"));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("unreadable image"));
    };
    img.src = url;
  });
}

function Icon({ d, className = "h-[1.125rem] w-[1.125rem]" }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
      <path d={d} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const ICONS = {
  close: "M18 6 6 18M6 6l12 12",
  send: "M5 12h14M13 6l6 6-6 6",
  camera:
    "M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6L16.5 7h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5v-9ZM12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  mic: "M12 15a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3Zm6-3a6 6 0 0 1-12 0m6 6v3",
  newChat: "M12 5v14M5 12h14",
};

export function ChatWidget() {
  const { open, setOpen, senderRef } = useChat();
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const messagesRef = useRef<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [isPending, startTransition] = useTransition();
  const [busy, setBusy] = useState<null | "photo" | "voice">(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function commit(next: UiMessage[]) {
    messagesRef.current = next;
    setMessages(next);
  }

  function sendText(text: string, image?: string) {
    const content = text.trim();
    if (!content || isPending) return;
    setNotice(null);
    const next = [...messagesRef.current, { role: "user" as const, content, image }];
    commit(next);
    setInput("");
    startTransition(async () => {
      // Only role and text go to the server; photos stay on this device.
      const reply = await sendChatMessage(next.map(({ role, content }) => ({ role, content })));
      commit([...messagesRef.current, { role: "assistant", content: reply }]);
    });
  }

  // Lets ask() (e.g. from the daily brief) send through this widget.
  useEffect(() => {
    senderRef.current = (text: string) => sendText(text);
  });

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, open, isPending, busy]);

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    setNotice(null);
    setBusy("photo");
    let dataUrl: string;
    try {
      dataUrl = await shrinkImage(file);
    } catch {
      setBusy(null);
      setNotice("Couldn't open that photo. Try a JPG or PNG.");
      return;
    }
    const result = await readReceipt(dataUrl);
    setBusy(null);
    if (!result.message) {
      setNotice(result.error ?? "Couldn't read that receipt.");
      return;
    }
    sendText(result.message, dataUrl);
  }

  async function startRecording() {
    setNotice(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setNotice("Voice typing isn't supported on this browser.");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setNotice("Allow microphone access to use voice typing.");
      return;
    }
    const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((t) =>
      MediaRecorder.isTypeSupported(t)
    );
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks: Blob[] = [];
    const tick = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    const limit = window.setTimeout(() => recorder.state === "recording" && recorder.stop(), MAX_RECORDING_S * 1000);
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = async () => {
      window.clearInterval(tick);
      window.clearTimeout(limit);
      stream.getTracks().forEach((t) => t.stop());
      recorderRef.current = null;
      setRecording(false);
      const blob = new Blob(chunks, { type: recorder.mimeType || mime || "audio/webm" });
      if (blob.size < 1500) return; // tapped twice by accident
      setBusy("voice");
      const form = new FormData();
      form.append("audio", blob, "voice");
      const result = await transcribeAudio(form);
      setBusy(null);
      if (result.text) {
        setInput((prev) => (prev.trim() ? `${prev.trim()} ${result.text}` : result.text!));
        inputRef.current?.focus();
      } else {
        setNotice(result.error ?? "Didn't catch that.");
      }
    };
    recorderRef.current = recorder;
    setSeconds(0);
    setRecording(true);
    recorder.start();
  }

  function stopRecording() {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }

  function pickSuggestion(s: (typeof SUGGESTIONS)[number]) {
    if (s.prompt) {
      sendText(s.prompt);
    } else if (s.fill) {
      setInput(s.fill);
      inputRef.current?.focus();
    }
  }

  if (!open) return null;

  const working = isPending || busy !== null;
  const showChipRow = messages.length > 0 && !working && !recording && !input;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-end bg-black/30 lg:inset-auto lg:bottom-6 lg:right-6 lg:justify-start lg:bg-transparent"
      onClick={() => setOpen(false)}
    >
      <div
        className="flex h-[85dvh] flex-col rounded-t-3xl bg-white shadow-xl dark:bg-zinc-950 lg:h-[34rem] lg:w-[25rem] lg:rounded-3xl lg:border lg:border-zinc-200 lg:dark:border-zinc-800"
        onClick={(e) => e.stopPropagation()}
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="flex items-center justify-between gap-2 border-b border-zinc-100 px-4 py-3 dark:border-zinc-900">
          <div className="min-w-0">
            <p className="text-sm font-semibold">Bes AI</p>
            <p className="text-[0.6875rem] text-zinc-400">Logs, reports, receipts and voice</p>
          </div>
          <div className="flex items-center gap-1.5">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  commit([]);
                  setNotice(null);
                }}
                disabled={working}
                className="flex h-9 items-center gap-1 rounded-full bg-zinc-100 px-3 text-xs font-medium text-zinc-600 transition active:scale-95 disabled:opacity-40 dark:bg-zinc-900 dark:text-zinc-300"
              >
                <Icon d={ICONS.newChat} className="h-3.5 w-3.5" />
                New chat
              </button>
            )}
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close chat"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-100 text-zinc-500 transition active:scale-95 dark:bg-zinc-900 dark:text-zinc-400"
            >
              <Icon d={ICONS.close} className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-3">
          {messages.length === 0 && (
            <div className="flex h-full flex-col justify-end gap-4 pb-1">
              <div className="px-1">
                <p className="text-base font-semibold">Hi Bes! What do you need?</p>
                <p className="mt-1 text-sm leading-relaxed text-zinc-500 dark:text-zinc-400">
                  Log an expense in your own words, snap a receipt, hold a voice note, or ask about your reports.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => pickSuggestion(s)}
                    disabled={working}
                    className="rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-[0.8125rem] font-medium text-zinc-700 transition active:scale-95 disabled:opacity-40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="flex flex-col gap-3">
            {messages.map((m, i) => {
              const isReceipt = m.role === "user" && m.content.startsWith(RECEIPT_PREFIX);
              return (
                <div
                  key={i}
                  className={`max-w-[85%] whitespace-pre-wrap rounded-2xl text-sm leading-relaxed ${
                    m.role === "user"
                      ? "ml-auto bg-emerald-600 text-white"
                      : "mr-auto bg-zinc-100 text-zinc-900 dark:bg-zinc-900 dark:text-zinc-50"
                  } ${m.image ? "overflow-hidden p-1" : "px-3.5 py-2.5"}`}
                >
                  {m.image && (
                    // eslint-disable-next-line @next/next/no-img-element -- a local data URL, nothing to optimize
                    <img src={m.image} alt="Receipt" className="max-h-56 w-full rounded-xl object-cover" />
                  )}
                  {isReceipt ? (
                    <div className={m.image ? "px-2.5 pb-1.5 pt-2" : ""}>
                      <p className="text-[0.6875rem] font-semibold uppercase tracking-wide text-emerald-100">
                        Read from receipt
                      </p>
                      <p className="text-[0.8125rem]">{m.content.slice(RECEIPT_PREFIX.length).trim()}</p>
                    </div>
                  ) : (
                    m.content
                  )}
                </div>
              );
            })}
            {working && (
              <div className="mr-auto flex items-center gap-2 rounded-2xl bg-zinc-100 px-3.5 py-2.5 dark:bg-zinc-900">
                <span className="flex items-center gap-1">
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.3s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.15s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400" />
                </span>
                {busy && (
                  <span className="text-xs text-zinc-500">{busy === "photo" ? "Reading the receipt…" : "Listening back…"}</span>
                )}
              </div>
            )}
          </div>
        </div>

        {showChipRow && (
          <div className="flex gap-2 overflow-x-auto px-3 pb-1 pt-2 [scrollbar-width:none]">
            {SUGGESTIONS.map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => pickSuggestion(s)}
                className="shrink-0 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-zinc-600 transition active:scale-95 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
              >
                {s.label}
              </button>
            ))}
          </div>
        )}

        {notice && (
          <p role="status" className="px-4 pt-2 text-xs font-medium text-amber-600 dark:text-amber-400">
            {notice}
          </p>
        )}

        <div className="flex items-center gap-1.5 border-t border-zinc-100 px-3 py-3 dark:border-zinc-900">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              onPhoto(file);
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={working || recording}
            aria-label="Add a receipt photo"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-zinc-500 transition active:scale-95 disabled:opacity-40 dark:text-zinc-400"
          >
            <Icon d={ICONS.camera} />
          </button>

          {recording ? (
            <button
              type="button"
              onClick={stopRecording}
              className="flex h-10 flex-1 items-center gap-2 rounded-full bg-red-50 px-4 text-sm font-medium text-red-600 dark:bg-red-950/50 dark:text-red-400"
            >
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" />
              Listening… 0:{String(seconds).padStart(2, "0")}
              <span className="ml-auto text-xs font-semibold">Tap to stop</span>
            </button>
          ) : (
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") sendText(input);
              }}
              placeholder="Message Bes AI..."
              className="min-w-0 flex-1 rounded-full border border-zinc-200 bg-white px-4 py-2.5 text-sm outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-900"
            />
          )}

          {!recording && !input.trim() ? (
            <button
              type="button"
              onClick={startRecording}
              disabled={working}
              aria-label="Voice typing"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-zinc-600 transition active:scale-95 disabled:opacity-40 dark:bg-zinc-900 dark:text-zinc-300"
            >
              <Icon d={ICONS.mic} />
            </button>
          ) : (
            !recording && (
              <button
                type="button"
                onClick={() => sendText(input)}
                disabled={working || !input.trim()}
                aria-label="Send"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white transition active:scale-95 disabled:opacity-40"
              >
                <Icon d={ICONS.send} className="h-4 w-4" />
              </button>
            )
          )}
        </div>
      </div>
    </div>
  );
}
