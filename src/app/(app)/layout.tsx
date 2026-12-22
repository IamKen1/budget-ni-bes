import { BottomNav } from "@/components/BottomNav";
import { ChatWidget } from "@/components/ChatWidget";
import { DesktopChatButton } from "@/components/DesktopChatButton";
import { ChatProvider } from "@/components/ChatContext";
import { ToastProvider } from "@/components/ToastContext";
import { TransactionDetailProvider } from "@/components/TransactionDetailContext";
import { TransactionDetailModal } from "@/components/TransactionDetailModal";
import { BalanceVisibilityProvider } from "@/components/BalanceVisibilityContext";

// Every page here reads live data from the database. Without this, pages with
// no request-time input (/transactions/new, /loans, /accounts, /accounts/history)
// were prerendered as static HTML at build time, and kept showing that old copy
// of the account/category lists until some action happened to revalidate that
// exact path. That's why a new category could be picked in Edit (fetched fresh)
// but not in New Transaction.
export const dynamic = "force-dynamic";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <BalanceVisibilityProvider>
      <ToastProvider>
        <TransactionDetailProvider>
          <ChatProvider>
            <div className="flex min-h-dvh flex-col lg:h-dvh">
              <main className="mx-auto w-full max-w-lg flex-1 px-4 pt-[max(env(safe-area-inset-top),1rem)] pb-[calc(env(safe-area-inset-bottom)+6rem)] lg:max-w-none lg:overflow-y-auto lg:px-0 lg:pt-0 lg:pb-0">
                {children}
              </main>
              <TransactionDetailModal />
              <ChatWidget />
              <DesktopChatButton />
              <div className="lg:hidden">
                <BottomNav />
              </div>
            </div>
          </ChatProvider>
        </TransactionDetailProvider>
      </ToastProvider>
    </BalanceVisibilityProvider>
  );
}
