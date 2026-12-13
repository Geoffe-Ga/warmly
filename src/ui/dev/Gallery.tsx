import type { JSX } from "preact";
import { useMemo, useRef, useState } from "preact/hooks";

import { AiError } from "../../ai/errors";
import type { ReflectRequest } from "../../ai/provider";
import { AiRequestController } from "../../ai/request-controller";
import { AiDisclosureDialog } from "../components/AiDisclosureDialog";
import { AiRequestStatus, useAiRequest } from "../components/AiRequestStatus";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { CheckboxGroup } from "../components/CheckboxGroup";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { TextArea, TextField } from "../components/Field";
import { PageLayout } from "../components/PageLayout";
import { StatusBanner } from "../components/StatusBanner";
import { Icon } from "../icons/Icon";
import { ICON_NAMES } from "../icons/names";

/** A synthetic request for the disclosure sample. It is never sent. */
const SAMPLE_REQUEST: ReflectRequest = {
  kind: "reflect",
  question: "Synthetic question",
  // Enough invented text to show what a large request looks like.
  entries: Array.from({ length: 14 }, (_, index) => ({
    id: `sample-entry-${String(index + 1)}`,
    contentHash: "0".repeat(64),
    responses: {
      good: "Synthetic sample text. ".repeat(20),
      improve: "Synthetic sample text. ".repeat(20),
      loved: "Synthetic sample text. ".repeat(20),
    },
  })),
};

/** A small synthetic request for the request-status sample. */
const SMALL_REQUEST: ReflectRequest = {
  kind: "reflect",
  question: "Synthetic question",
  entries: [
    {
      id: "sample-entry",
      contentHash: "0".repeat(64),
      responses: {
        good: "Synthetic sample text.",
        improve: "Synthetic sample text.",
        loved: "Synthetic sample text.",
      },
    },
  ],
};

/** How the sample request ends: the three things a real one can do. */
type SampleEnding = "answer" | "fail" | "wait";

/**
 * The states of an AI request, driven by a stand-in that sends nothing: an
 * answer, a failure, and a wait that only Cancel ends.
 */
function AiRequestSample(): JSX.Element {
  const ending = useRef<SampleEnding>("answer");
  const controller = useMemo(
    () =>
      new AiRequestController<ReflectRequest, string>(
        (_request, _consent, signal) => {
          if (ending.current === "fail") {
            return Promise.reject(new AiError("rate_limited"));
          }
          if (ending.current === "answer") {
            return Promise.resolve("An answer came back.");
          }
          return new Promise<string>((_resolve, reject) => {
            signal.addEventListener("abort", () => {
              reject(new DOMException("Cancelled", "AbortError"));
            });
          });
        },
      ),
    [],
  );
  const state = useAiRequest(controller);
  const ask = (how: SampleEnding): void => {
    ending.current = how;
    controller.ask(SMALL_REQUEST);
  };

  return (
    <Card heading="AI request">
      <p role="status">
        {state.phase === "done" ? state.result : "No answer yet."}
      </p>
      <div class="button-row">
        <Button
          onClick={() => {
            ask("answer");
          }}
        >
          Ask and get an answer
        </Button>
        <Button
          onClick={() => {
            ask("fail");
          }}
        >
          Ask and fail
        </Button>
        <Button
          onClick={() => {
            ask("wait");
          }}
        >
          Ask and wait
        </Button>
      </div>
      <AiRequestStatus controller={controller} />
    </Card>
  );
}

/** Path of the gallery. It never exists in a production build. */
export const GALLERY_PATH = "/dev/components";

/**
 * Every component in the kit on one page, with synthetic content. Used for
 * visual review and for the Playwright accessibility check of the kit. It is
 * never part of a production build.
 *
 * @returns The gallery screen.
 */
export function Gallery(): JSX.Element {
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [feelings, setFeelings] = useState<string[]>(["calm"]);
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState("Nothing chosen yet.");
  const [asking, setAsking] = useState(false);
  const [sent, setSent] = useState("Nothing sent yet.");

  return (
    <PageLayout title="Component gallery" lead="Synthetic content only.">
      <Card heading="Buttons">
        <div class="button-row">
          <Button variant="primary">Primary</Button>
          <Button>Secondary</Button>
          <Button variant="danger">Danger</Button>
          <Button disabled>Unavailable</Button>
        </div>
      </Card>

      <Card heading="Icons">
        <ul class="icon-samples">
          {ICON_NAMES.map((name) => (
            <li key={name}>
              <Icon name={name} />
              {name}
            </li>
          ))}
        </ul>
        <div class="button-row">
          <Button variant="primary">
            <Icon name="check" />
            Icon on a main action
          </Button>
          <Button variant="danger">
            <Icon name="lock" />
            Icon on a destructive action
          </Button>
        </div>
      </Card>

      <Card heading="Fields">
        <div class="stack">
          <TextField
            label="Device name"
            hint="Only you can see this."
            value={name}
            onInput={setName}
          />
          <TextField
            label="Email"
            type="email"
            autocomplete="email"
            value=""
            error="Enter an email address, like name@example.com."
            onInput={() => undefined}
          />
          <TextArea
            label="What's going well?"
            hint="Write as much or as little as you like."
            value={note}
            onInput={setNote}
          />
          <CheckboxGroup
            legend="How are you feeling?"
            hint="Choose any that fit, or none."
            options={["calm", "tired", "hopeful"]}
            selected={feelings}
            onChange={setFeelings}
          />
        </div>
      </Card>

      <Card heading="Status">
        <div class="stack">
          <StatusBanner tone="info" label="Offline">
            Your writing is saved on this device.
          </StatusBanner>
          <StatusBanner tone="success" label="Saved">
            All changes are synced.
          </StatusBanner>
          <StatusBanner tone="warning" label="Needs your attention">
            Two versions of an entry need a decision.
          </StatusBanner>
          <StatusBanner tone="error" label="Couldn't save">
            Storage on this device is full.
          </StatusBanner>
        </div>
      </Card>

      <Card heading="Confirm dialog">
        <p>{outcome}</p>
        <Button
          variant="danger"
          onClick={() => {
            setOpen(true);
          }}
        >
          Delete sample
        </Button>
        <ConfirmDialog
          open={open}
          title="Delete this sample?"
          confirmLabel="Delete sample"
          destructive
          onConfirm={() => {
            setOpen(false);
            setOutcome("You chose to delete.");
          }}
          onCancel={() => {
            setOpen(false);
            setOutcome("You cancelled.");
          }}
        >
          <p>This cannot be undone.</p>
        </ConfirmDialog>
      </Card>

      <Card heading="AI disclosure">
        <p role="status">{sent}</p>
        <Button
          onClick={() => {
            setAsking(true);
          }}
        >
          Ask before sending
        </Button>
        <AiDisclosureDialog
          open={asking}
          request={SAMPLE_REQUEST}
          onConfirm={() => {
            setAsking(false);
            setSent("You chose to send.");
          }}
          onCancel={() => {
            setAsking(false);
            setSent("Nothing was sent.");
          }}
        />
      </Card>

      <AiRequestSample />
    </PageLayout>
  );
}
