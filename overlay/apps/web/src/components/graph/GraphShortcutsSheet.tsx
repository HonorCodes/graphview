import { T, useMessages } from "gt-react";

import { isMacPlatform } from "~/lib/utils";
import { Kbd, KbdGroup } from "../ui/kbd";
import { Sheet, SheetHeader, SheetPopup, SheetTitle } from "../ui/sheet";
import { GRAPH_KEY_BINDINGS, GRAPH_POINTER_CONTROLS, graphKeyLabels } from "./graphShortcuts";

/** The board's controls, listed from the table its key handler reads. */
export function GraphShortcutsSheet(props: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const m = useMessages();
  const mac = isMacPlatform(navigator.platform);
  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetPopup side="right" className="w-[min(88vw,24rem)]">
        <SheetHeader>
          <SheetTitle>
            <T>Board controls</T>
          </SheetTitle>
        </SheetHeader>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-6 pb-6 text-sm">
          <section>
            <h3 className="pb-1.5 text-xs font-medium text-muted-foreground">
              <T>Keyboard</T>
            </h3>
            <dl data-graph-shortcuts="keys" className="flex flex-col gap-1.5">
              {GRAPH_KEY_BINDINGS.filter((binding) => binding.alias !== true).map((binding) => (
                <div
                  key={`${binding.command}:${binding.keys.join(" ")}`}
                  className="flex items-center justify-between gap-3"
                >
                  <dt>{m(binding.label)}</dt>
                  <dd className="flex flex-wrap justify-end gap-1">
                    {graphKeyLabels(binding, mac).map((keys) => (
                      <KbdGroup key={keys.join("+")}>
                        {keys.map((key) => (
                          <Kbd key={key}>{key}</Kbd>
                        ))}
                      </KbdGroup>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
          <section>
            <h3 className="pb-1.5 text-xs font-medium text-muted-foreground">
              <T>Mouse and trackpad</T>
            </h3>
            <dl className="flex flex-col gap-1.5">
              {GRAPH_POINTER_CONTROLS.map((control) => (
                <div key={m(control.gesture)} className="flex items-start justify-between gap-3">
                  <dt className="text-muted-foreground">{m(control.gesture)}</dt>
                  <dd className="text-end">{m(control.label)}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </SheetPopup>
    </Sheet>
  );
}
