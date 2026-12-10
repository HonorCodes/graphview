import { useGT } from "gt-react";
import { useRef } from "react";

import { Input } from "../ui/input";

export function GraphGroupNameInput(props: {
  readonly name: string;
  readonly onDone: (name: string | null) => void;
  /** Defaults to naming a group. */
  readonly label?: string;
  readonly className?: string;
}) {
  const gt = useGT();
  const groupName = gt`Group name`;
  // Enter or Escape ends the edit; the blur that follows as focus moves on must not end it again.
  const ended = useRef(false);
  const end = (name: string | null) => {
    if (ended.current) return;
    ended.current = true;
    props.onDone(name);
  };
  return (
    <Input
      autoFocus
      size="compact"
      defaultValue={props.name}
      aria-label={props.label ?? groupName}
      className={props.className ?? "w-36"}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") end(event.currentTarget.value.trim() || null);
        else if (event.key === "Escape") end(null);
      }}
      onBlur={(event) => end(event.currentTarget.value.trim() || null)}
    />
  );
}
