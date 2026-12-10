import { part, plural, T, useGT } from "gt-react";
import { ChevronDownIcon, EllipsisIcon, GroupIcon } from "lucide-react";
import { useState, type RefObject } from "react";

import { cn } from "~/lib/utils";
import {
  RelativeTimeLabel,
  TopStatusIcon,
  useThreadRowTopStatus,
} from "../sidebar/threadRowStatus";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Menu, MenuCheckboxItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { graphHueStyle } from "./graphHue";
import { GraphGroupNameInput } from "./GraphNameInput";
import type { GraphTopicStatus } from "./graphGroups.logic";
import type { GraphSession } from "./useGraphSessions";
import type { GraphTopicModel } from "./useGraphTopicModel";

export interface GraphLegendGroup {
  readonly id: string;
  readonly name: string;
  readonly hue: number;
  readonly count: number;
}

export function GraphLegend(props: {
  readonly needsYou: readonly GraphSession[];
  readonly groups: readonly GraphLegendGroup[];
  readonly renamingGroupId: string | null;
  readonly regroup: Pick<GraphTopicModel, "canRegroup" | "regroup" | "status">;
  readonly search: {
    readonly query: string;
    readonly onQueryChange: (query: string) => void;
    /** Fits the view to the matches. */
    readonly onSubmit: () => void;
  };
  readonly searchInputRef: RefObject<HTMLInputElement | null>;
  /** Sessions with no topic. */
  readonly ungrouped: readonly GraphSession[];
  readonly onFocusSession: (key: string) => void;
  readonly onFitGroup: (groupId: string) => void;
  readonly onRenameStart: (groupId: string) => void;
  readonly onRenameEnd: (groupId: string, name: string | null) => void;
  /** Whether stacks and single-card topics show their topic's name. */
  readonly topicLabels: boolean;
  readonly onTopicLabelsChange: (shown: boolean) => void;
}) {
  const gt = useGT();
  const { search, searchInputRef } = props;
  const [open, setOpen] = useState(true);
  return (
    <div
      data-graph-legend=""
      className="w-56 rounded-lg border border-border bg-popover/95 text-popover-foreground shadow-md/5 backdrop-blur-sm"
    >
      <div className="flex items-center gap-0.5 pe-0.5">
        <Button
          variant="ghost"
          size="sm"
          className="min-w-0 flex-1 justify-between"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <T>Board</T>
          <ChevronDownIcon className={cn("transition-transform", !open && "-rotate-90")} />
        </Button>
        <Menu>
          <MenuTrigger
            render={<Button variant="ghost" size="icon-sm" />}
            aria-label={gt`Board options`}
          >
            <EllipsisIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuCheckboxItem
              checked={props.topicLabels}
              onCheckedChange={(checked) => props.onTopicLabelsChange(checked)}
            >
              <T>Show topic labels</T>
            </MenuCheckboxItem>
          </MenuPopup>
        </Menu>
      </div>
      {open ? (
        <div className="flex flex-col gap-2 px-1 pb-1.5">
          <div className="px-1">
            <Input
              ref={searchInputRef}
              type="search"
              size="sm"
              value={search.query}
              placeholder={gt`Search the board (/)`}
              aria-label={gt`Search the board`}
              onChange={(event) => search.onQueryChange(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  search.onSubmit();
                } else if (event.key === "Escape" && search.query !== "") {
                  event.preventDefault();
                  search.onQueryChange("");
                }
              }}
            />
          </div>
          {props.needsYou.length > 0 ? (
            <section aria-label={gt`Needs you`}>
              <GraphLegendHeading label={gt`Needs you`} count={props.needsYou.length} />
              {props.needsYou.map((session) => (
                <GraphLegendSession
                  key={session.key}
                  session={session}
                  onSelect={() => props.onFocusSession(session.key)}
                />
              ))}
            </section>
          ) : null}
          {props.ungrouped.length > 0 ? (
            <section aria-label={gt`Ungrouped`}>
              <GraphLegendHeading label={gt`Ungrouped`} count={props.ungrouped.length} />
              {props.ungrouped.map((session) => (
                <GraphLegendSession
                  key={session.key}
                  session={session}
                  onSelect={() => props.onFocusSession(session.key)}
                />
              ))}
            </section>
          ) : null}
          {props.groups.length > 0 ? (
            <section aria-label={gt`Groups`}>
              <GraphLegendHeading label={gt`Groups`} count={props.groups.length} />
              {props.groups.map((group) =>
                props.renamingGroupId === group.id ? (
                  <div key={group.id} className="px-2 py-0.5">
                    <GraphGroupNameInput
                      name={group.name}
                      onDone={(name) => props.onRenameEnd(group.id, name)}
                    />
                  </div>
                ) : (
                  <Button
                    key={group.id}
                    variant="ghost"
                    size="sm"
                    className="w-full justify-start"
                    style={graphHueStyle(group.hue)}
                    onClick={() => props.onFitGroup(group.id)}
                    onDoubleClick={() => props.onRenameStart(group.id)}
                  >
                    <span aria-hidden className="size-2 shrink-0 rounded-full bg-(--graph-hue)" />
                    <span className="min-w-0 flex-1 truncate text-start">{group.name}</span>
                    <span className="text-muted-foreground tabular-nums">{group.count}</span>
                  </Button>
                ),
              )}
            </section>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start"
            disabled={!props.regroup.canRegroup}
            onClick={props.regroup.regroup}
          >
            <GroupIcon />
            <T>Regroup with model</T>
          </Button>
          {props.regroup.status ? <GraphTopicStatusLine status={props.regroup.status} /> : null}
        </div>
      ) : null}
    </div>
  );
}

function GraphLegendHeading(props: { readonly label: string; readonly count: number }) {
  return (
    <div className="flex items-center justify-between px-2 pt-1 pb-0.5 text-xs text-muted-foreground">
      <span>{props.label}</span>
      <span className="tabular-nums">{props.count}</span>
    </div>
  );
}

function GraphLegendSession(props: {
  readonly session: GraphSession;
  readonly onSelect: () => void;
}) {
  const { session } = props;
  const topStatus = useThreadRowTopStatus({
    status: session.status,
    isUnread: session.isUnread,
    isWoke: session.isWoke,
    goalActive: session.thread.goal?.status === "active",
  });
  return (
    <Button variant="ghost" size="sm" className="w-full justify-start" onClick={props.onSelect}>
      {topStatus ? (
        <TopStatusIcon icon={topStatus.icon} className={cn("size-3.5", topStatus.className)} />
      ) : null}
      <span className="min-w-0 flex-1 truncate text-start">{session.thread.title}</span>
    </Button>
  );
}

function GraphTopicStatusLine({ status }: { readonly status: GraphTopicStatus }) {
  const gt = useGT();
  return (
    <p
      data-graph-topic-status=""
      className="flex flex-wrap items-baseline gap-x-2 px-2 pb-0.5 text-xs text-muted-foreground"
    >
      {status.kind === "running" ? (
        <span>{gt`Grouping…`}</span>
      ) : status.kind === "failed" ? (
        <span>
          {status.failure === "request"
            ? gt`Model grouping failed: the request did not go through`
            : gt`Model grouping failed: the answer could not be read`}
        </span>
      ) : (
        <>
          <span>
            {gt`Grouped by model: ${plural(
              { count: status.changed },
              {
                one: part`${{ count: status.changed }} session moved or renamed`,
                other: part`${{ count: status.changed }} sessions moved or renamed`,
              },
            )}`}
          </span>
          <span className="shrink-0 tabular-nums">
            <RelativeTimeLabel timestamp={status.at} />
          </span>
        </>
      )}
    </p>
  );
}
