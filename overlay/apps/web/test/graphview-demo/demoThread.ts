import {
  MessageId,
  ProjectId,
  ProviderInstanceId,
  RunId,
  ThreadId,
  TurnItemId,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

const AT = DateTime.makeUnsafe(Date.now() - 96_000);
const MODEL = { instanceId: ProviderInstanceId.make("codex"), model: "default" };

interface DemoScript {
  readonly instruction: string;
  readonly reply: string;
  readonly command: { readonly input: string; readonly output: string };
}

const WIND_SHADER: DemoScript = {
  instruction:
    "Add wind sway to the grass shader: one sine per blade, faded out past the LOD distance.",
  reply:
    "Blades now bend from the root, with the phase taken from world position:\n\n" +
    "```glsl\n" +
    "float sway = sin(uTime * uWindSpeed + dot(worldPos.xz, vec2(0.13, 0.07)));\n" +
    "worldPos.xyz += uWindDir * sway * height * height * lodFade;\n" +
    "```\n\n" +
    "Measuring the frame cost next.",
  command: {
    input: "npm run bench -- --scene meadow --pass grass",
    output: "grass pass  0.42 ms -> 0.47 ms  (+0.05 ms at 40k blades)",
  },
};

const RAGDOLL_LIMITS: DemoScript = {
  instruction: "Clamp the ragdoll's elbows and knees so limbs stop folding backwards on impact.",
  reply:
    "Each hinge now takes its twist range from the rest pose:\n\n" +
    "```ts\n" +
    "elbow.limit({ twist: [0, 145] });\n" +
    "knee.limit({ twist: [-150, 0] });\n" +
    "```\n\n" +
    "Replaying the fall tests next.",
  command: { input: "npm test -- ragdoll", output: "12 passed, 0 failed" },
};

const SCRIPTS: Readonly<Record<string, DemoScript>> = {
  "Grass wind shader": WIND_SHADER,
  "Ragdoll joint limits": RAGDOLL_LIMITS,
};

const scriptFor = (title: string): DemoScript =>
  SCRIPTS[title] ?? {
    instruction: `Pick up "${title}" where the plan leaves it and report when the tests pass.`,
    reply:
      "The plan's next step is in place, and the tests that cover it pass:\n\n" +
      "```sh\nnpm test -- --changed\n```\n\nMoving on to the step after it.",
    command: { input: "npm test -- --changed", output: "24 passed, 0 failed" },
  };

/** A short invented thread for a demo session's window: an instruction, a reply, a command, and work still running. */
export function demoThreadProjection(
  threadId: string,
  title: string,
): OrchestrationV2ThreadProjection {
  const id = ThreadId.make(threadId);
  const runId = RunId.make(`${threadId}-run`);
  const script = scriptFor(title);
  const base = (suffix: string, ordinal: number) => ({
    id: TurnItemId.make(`${threadId}-${suffix}`),
    threadId: id,
    runId,
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal,
    status: "completed" as const,
    title: null,
    startedAt: AT,
    completedAt: AT,
    updatedAt: AT,
  });
  const items: OrchestrationV2TurnItem[] = [
    {
      ...base("user", 0),
      type: "user_message",
      messageId: MessageId.make(`${threadId}-user`),
      text: script.instruction,
      attachments: [],
      inputIntent: "turn_start",
      createdBy: "user",
      creationSource: "web",
    },
    {
      ...base("reply", 1),
      type: "assistant_message",
      messageId: MessageId.make(`${threadId}-reply`),
      text: script.reply,
      streaming: false,
    },
    {
      ...base("command", 2),
      type: "command_execution",
      input: script.command.input,
      output: script.command.output,
      exitCode: 0,
    },
  ];
  return {
    thread: {
      id,
      projectId: ProjectId.make("graphview-demo-project"),
      title,
      providerInstanceId: MODEL.instanceId,
      modelSelection: MODEL,
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: "main",
      worktreePath: null,
      activeProviderThreadId: null,
      lineage: { rootThreadId: id, parentThreadId: null, relationshipToParent: null },
      forkedFrom: null,
      createdBy: "user",
      creationSource: "web",
      createdAt: AT,
      updatedAt: AT,
      archivedAt: null,
      settledOverride: null,
      settledAt: null,
      lastVisitedAt: AT,
      deletedAt: null,
    },
    runs: [
      {
        id: runId,
        threadId: id,
        ordinal: 1,
        providerInstanceId: MODEL.instanceId,
        modelSelection: MODEL,
        providerThreadId: null,
        userMessageId: MessageId.make(`${threadId}-user`),
        rootNodeId: null,
        activeAttemptId: null,
        status: "running",
        requestedAt: AT,
        startedAt: AT,
        completedAt: null,
        checkpointId: null,
        contextHandoffId: null,
      },
    ],
    attempts: [],
    nodes: [],
    subagents: [],
    providerSessions: [],
    providerThreads: [],
    providerTurns: [],
    runtimeRequests: [],
    messages: [],
    plans: [],
    turnItems: items,
    checkpointScopes: [],
    checkpoints: [],
    contextHandoffs: [],
    contextTransfers: [],
    visibleTurnItems: items.map((item, position) => ({
      position,
      visibility: "local",
      sourceThreadId: id,
      sourceItemId: item.id,
      item,
    })),
    updatedAt: AT,
  };
}
