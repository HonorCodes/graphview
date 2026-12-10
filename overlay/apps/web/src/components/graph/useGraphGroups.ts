import { useEffect } from "react";

import type { GraphTopicSession } from "./graphAutoGroup.logic";
import { recordUnseenSessions, type GraphGroupsState } from "./graphGroups.logic";
import { useProjects } from "~/state/entities";

import { useGraphAutoGroup, useGraphGroupsState } from "./graphViewPreferences";
import type { GraphSession } from "./useGraphSessions";
import { useGraphTopicModel } from "./useGraphTopicModel";

function topicOf(session: GraphSession, projectName: string): GraphTopicSession {
  const { thread } = session;
  return {
    key: session.key,
    title: thread.title,
    projectName,
    links: [
      ...(thread.issues ?? []).map((issue) => ({
        id: issue.url,
        label: issue.displayKey,
        title: issue.title,
      })),
      ...thread.pullRequests.map((pullRequest) => ({
        id: pullRequest.url,
        label: `#${pullRequest.number}`,
        title: pullRequest.snapshot?.title ?? null,
      })),
    ],
  };
}

/**
 * Topic groups for the board's sessions, with sessions it sees for the first time recorded under
 * a title-word topic until the topic model places them.
 */
export function useGraphGroups(sessions: readonly GraphSession[], standalone: ReadonlySet<string>) {
  const [stored, setStored] = useGraphGroupsState();
  const [autoGroup] = useGraphAutoGroup();
  const projectNameByKey = new Map(
    useProjects().map(
      (project) => [`${project.environmentId}:${project.id}`, project.title] as const,
    ),
  );
  const projectNameOf = (session: GraphSession) =>
    projectNameByKey.get(`${session.thread.environmentId}:${session.thread.projectId}`) ?? "";
  const state = recordUnseenSessions({
    state: stored,
    sessions: sessions
      .toSorted((a, b) => a.thread.createdAt.localeCompare(b.thread.createdAt))
      .map((session) => topicOf(session, projectNameOf(session))),
    autoGroup,
    newGroupId: (foundingKey) => `auto:${foundingKey}`,
    standalone,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- saves first sightings to localStorage, so each session is auto-grouped once
  useEffect(() => {
    if (state !== stored) setStored(state);
  }, [state, stored, setStored]);
  const update = (change: (current: GraphGroupsState) => GraphGroupsState) =>
    setStored((current) => change(current));
  const topicModel = useGraphTopicModel({ sessions, state, update, autoGroup, projectNameOf });
  return { state, update, topicModel };
}
