import { createFileRoute } from "@tanstack/react-router";

import { GraphViewPage } from "../components/graph/GraphViewPage";

export const Route = createFileRoute("/_chat/graph")({
  component: GraphViewPage,
});
