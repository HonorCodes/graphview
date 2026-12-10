import { ArrowUpIcon } from "lucide-react";
import * as Effect from "effect/Effect";
import { Atom } from "effect/reactivity";
import { useMessages } from "gt-react";
import { useEffect, useState } from "react";

import { ComposerSurface } from "../../src/components/chat/ComposerSurface";
import { ReadOnlyThreadTimeline } from "../../src/components/chat/ReadOnlyThreadTimeline";
import type { TurnItemSource } from "../../src/components/chat/timelineRowContext";
import { DEFAULT_COMPOSER_PLACEHOLDER } from "../../src/composerPlaceholder";
import { demoShells } from "./demoStore";
import { demoThreadProjection } from "./demoThread";

const NO_DETAIL = Atom.make(Effect.never);
const TURN_ITEM_SOURCE: TurnItemSource = { detail: () => NO_DETAIL };
const NO_ATTACHMENT_URLS: ReadonlyMap<string, string> = new Map();
const ignore = () => {};

/**
 * The demo has no server, so a window draws the session's invented thread with the timeline every
 * thread uses, above a composer that takes no input.
 */
export default function DemoWindowThread(props: {
  readonly threadKey: string;
  readonly focusWhenReady: boolean;
  readonly whenOpened: () => Promise<void>;
  readonly onReady: () => void;
}) {
  const { focusWhenReady, whenOpened, onReady } = props;
  const m = useMessages();
  const threadId = props.threadKey.split(":").at(-1)!;
  const [projection] = useState(() =>
    demoThreadProjection(
      threadId,
      demoShells().find((shell) => shell.id === threadId)?.title ?? threadId,
    ),
  );
  useEffect(() => {
    if (!focusWhenReady) return;
    let cancelled = false;
    void whenOpened().then(() => {
      if (!cancelled) onReady();
    });
    return () => {
      cancelled = true;
    };
  }, [focusWhenReady, whenOpened, onReady]);
  return (
    <div
      data-chat-canvas
      className="flex min-h-0 flex-1 flex-col [--chat-lane-inset-end:0px] [--chat-lane-inset-start:0px] [--chat-timeline-gutter:0px]"
    >
      <ReadOnlyThreadTimeline
        threadKey={`demo-${threadId}`}
        projection={projection}
        historyControls={undefined}
        turnItemSource={TURN_ITEM_SOURCE}
        attachmentUrls={() => NO_ATTACHMENT_URLS}
        onImageExpand={ignore}
        onFileOpen={ignore}
        renderHtmlRender={() => null}
      >
        {() => (
          <div className="chat-composer-lane flex shrink-0 flex-col pt-1.5 pb-4">
            <ComposerSurface.Shell>
              <ComposerSurface.Host>
                <div className="relative z-10 flex flex-col gap-3 px-4 pt-3.5 pb-2.5">
                  <p className="truncate text-sm text-placeholder">
                    {m(DEFAULT_COMPOSER_PLACEHOLDER)}
                  </p>
                  <div className="flex justify-end">
                    <span className="flex size-8 items-center justify-center rounded-full bg-primary/90 text-primary-foreground">
                      <ArrowUpIcon aria-hidden className="size-4" />
                    </span>
                  </div>
                </div>
              </ComposerSurface.Host>
            </ComposerSurface.Shell>
          </div>
        )}
      </ReadOnlyThreadTimeline>
    </div>
  );
}
