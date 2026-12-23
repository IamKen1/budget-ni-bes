import { Suspense, cache } from "react";
import dayjs from "dayjs";
import { getDailyBrief, getBriefTip, type DailyBrief as Brief } from "@/lib/brief";
import { BriefTipSkeleton, BriefTipText, DailyBriefCard, DailyBriefSkeleton } from "@/components/brief/DailyBriefCard";

// Home renders the brief twice (desktop and phone layouts, one hidden by CSS);
// cache() makes both share one load per request.
const loadBrief = cache(getDailyBrief);
const loadTip = cache(getBriefTip);

async function Tip({ brief }: { brief: Brief }) {
  const tip = await loadTip(brief);
  return tip ? <BriefTipText tip={tip} /> : null;
}

async function Loaded() {
  const brief = await loadBrief();
  return (
    <DailyBriefCard
      dateLabel={dayjs(brief.day).format("ddd, MMM D")}
      facts={brief.facts}
      tip={
        <Suspense fallback={<BriefTipSkeleton />}>
          <Tip brief={brief} />
        </Suspense>
      }
    />
  );
}

/** Home's daily brief. Streams in, so it never holds up the rest of the page;
 * the AI line streams in after the facts (made once a day, then saved). */
export function DailyBrief() {
  return (
    <Suspense fallback={<DailyBriefSkeleton />}>
      <Loaded />
    </Suspense>
  );
}
