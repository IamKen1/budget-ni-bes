"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

type ChatContextValue = {
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Opens Bes AI and sends this message right away. */
  ask: (prompt: string) => void;
  /** ChatWidget registers how to send; ask() uses it. */
  senderRef: React.RefObject<((text: string) => void) | null>;
};

const ChatContext = createContext<ChatContextValue | null>(null);

export function ChatProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const senderRef = useRef<((text: string) => void) | null>(null);
  const ask = useCallback((prompt: string) => {
    setOpen(true);
    senderRef.current?.(prompt);
  }, []);
  const value = useMemo(() => ({ open, setOpen, ask, senderRef }), [open, ask]);
  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChat() {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error("useChat must be used within ChatProvider");
  return ctx;
}
