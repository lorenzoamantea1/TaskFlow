"use client";

import type { ActivityLog } from "@/types/api";
import { describeActivityParts } from "@/utils/labels";

/**
 * The actor + sentence run shared by every activity list (audit D2):
 * actor in ink-1 medium, the verb quiet in ink-2, the object (with woven
 * metadata) back in ink-1 medium. Views own the surrounding row layout;
 * the phrasing comes from the single source in labels.ts.
 */
export function ActivitySentence({ log }: { log: ActivityLog }) {
  const { verb, object } = describeActivityParts(log);
  return (
    <>
      <span className="font-medium text-ink-1">{log.actor.username}</span>{" "}
      <span className="text-ink-2">{verb}</span>
      {object && <span className="font-medium text-ink-1"> {object}</span>}
    </>
  );
}
