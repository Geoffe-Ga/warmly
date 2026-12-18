import type { JSX } from "preact";
import { useEffect, useId, useRef, useState } from "preact/hooks";

import { KeyRefusedError, SeveralKeysError } from "../../../ai/credentials";
import {
  PROVIDER_DISCLOSURE,
  PROVIDERS,
  type RealProviderId,
} from "../../../ai/config";
import { useServices } from "../../../app/services";
import {
  credentialWords,
  keyProblem,
  tidyKey,
  type CredentialLabel,
  type KeyProblem,
} from "../../../domain/settings/credential";
import { ActionForm, useAction } from "../../components/ActionForm";
import { Button } from "../../components/Button";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { SecretField } from "../../components/Field";
import { StatusBanner } from "../../components/StatusBanner";
import { StorageError, type StorageFailure } from "../../../storage/errors";

/** Said where a saved key connects its provider: a production build. */
export const KEY_CONNECTS =
  "Saving a key connects that provider. Saving sends nothing: nothing goes to the provider until you ask, and you are shown what would be sent each time.";

/** Said in a build made for testing, which never calls a real provider. */
export const KEY_NOT_USED_HERE =
  "This is a test build. It uses the built-in test provider whatever key is saved, and never calls a real one.";

/** Said under the key field. */
export const KEY_HINT =
  "Paste the key. It is encrypted on this device before it is saved, it syncs only to your own devices, and it is never shown again.";

/** Said when two devices each saved a key while apart. */
export const SEVERAL_KEYS =
  "More than one key is saved, because one was saved on each of two devices. Delete the ones you do not want, and keep one.";

/** Said before a key is deleted. */
export const DELETE_KEY_WARNING =
  "The key is removed from this device and, once they sync, from your other devices. It stays valid at the provider until you revoke it there.";

/** Why a typed key was not saved, in words. */
export const KEY_PROBLEMS: Readonly<Record<KeyProblem, string>> = {
  empty: "Paste your API key to save it.",
  not_a_key:
    "That doesn't look like an API key. A key has no spaces. Copy it again from the provider and paste it here.",
  too_long:
    "That is too long to be an API key. Copy only the key from the provider and paste it here.",
};

const KEYS_UNREADABLE =
  "Warmly couldn't read your saved key on this device. Nothing was changed. Try again in a moment.";

type KeyTask = "save" | "delete";

/** What went wrong when nothing more is known. */
const otherwise: Readonly<Record<KeyTask, string>> = {
  save: "Warmly couldn't save the key, and the key was not kept on this page. Paste it again in a moment.",
  delete:
    "Warmly couldn't delete the key. It is still saved. Try again in a moment.",
};

/** Why the device's storage refused, and what puts it right. */
const STORAGE_CAUSES: Readonly<
  Record<StorageFailure, { readonly why: string; readonly fix: string }>
> = {
  full: {
    why: "the device has no room left",
    fix: "Free some space on this device",
  },
  unavailable: {
    why: "this browser isn't letting it use its storage. That happens in some private windows and when site data is turned off",
    fix: "Open Warmly in a normal window, or allow site data for it",
  },
  blocked: {
    why: "another Warmly tab or window is in the way",
    fix: "Close the other Warmly tabs",
  },
  newer: {
    why: "a newer version of Warmly has been used on this device",
    fix: "Reload this page to get the latest version",
  },
};

function storageWords(task: KeyTask, kind: StorageFailure): string {
  const { why, fix } = STORAGE_CAUSES[kind];
  // The general storage messages say what was typed is still on the page.
  // A typed key never is: the field is emptied as soon as it is read.
  // The banner these go in is already headed "Nothing was changed".
  return task === "save"
    ? `Warmly couldn't save the key, because ${why}. The key was not kept on this page. ${fix}, then paste the key again.`
    : `Warmly couldn't delete the key, because ${why}. ${fix}, then delete it again.`;
}

const KINDS: readonly StorageFailure[] = [
  "full",
  "unavailable",
  "blocked",
  "newer",
];

/**
 * What to say when the device's storage refused a key. Fixed words: they
 * never hold the key or anything the browser reported.
 */
export const KEY_STORAGE: Readonly<
  Record<KeyTask, Readonly<Record<StorageFailure, string>>>
> = {
  save: Object.fromEntries(
    KINDS.map((kind) => [kind, storageWords("save", kind)]),
  ) as Record<StorageFailure, string>,
  delete: Object.fromEntries(
    KINDS.map((kind) => [kind, storageWords("delete", kind)]),
  ) as Record<StorageFailure, string>,
};

const PROVIDER_IDS = Object.keys(PROVIDERS) as RealProviderId[];

function failure(error: unknown, task: KeyTask): string {
  if (error instanceof SeveralKeysError) {
    return SEVERAL_KEYS;
  }
  return error instanceof StorageError
    ? KEY_STORAGE[task][error.kind]
    : otherwise[task];
}

/** What a provider says about what is sent to it, and its own terms. */
function Disclosure(props: { readonly provider: RealProviderId }): JSX.Element {
  const { name, links } = PROVIDERS[props.provider];
  return (
    <>
      <ul>
        {PROVIDER_DISCLOSURE[props.provider].map((sentence) => (
          <li key={sentence}>{sentence}</li>
        ))}
      </ul>
      <p class="hint">
        {name} in its own words:{" "}
        <a href={links.terms} rel="noopener noreferrer">
          terms
        </a>
        ,{" "}
        <a href={links.usagePolicy} rel="noopener noreferrer">
          usage policy
        </a>{" "}
        and{" "}
        <a href={links.dataHandling} rel="noopener noreferrer">
          how it handles what you send
        </a>
        .
      </p>
    </>
  );
}

/** The saved keys, each with a way to delete it. */
function SavedKeys(props: {
  readonly saved: readonly CredentialLabel[];
  readonly onDelete: (label: CredentialLabel) => void;
}): JSX.Element | null {
  if (props.saved.length === 0) {
    return null;
  }
  return (
    <>
      {props.saved.length > 1 && (
        <StatusBanner tone="warning" label="Choose one key">
          {SEVERAL_KEYS}
        </StatusBanner>
      )}
      {props.saved.map((label) => (
        <div key={label.id} class="stack">
          <p>
            <strong>Saved: {credentialWords(label)}</strong>
          </p>
          <Button
            variant="secondary"
            ariaLabel={`Delete key: ${credentialWords(label)}`}
            onClick={() => {
              props.onDelete(label);
            }}
          >
            Delete key
          </Button>
        </div>
      ))}
    </>
  );
}

/**
 * Saving, replacing and deleting the person's own provider key, on the
 * Settings screen (PRD SEC-004, AC-22; ADR-0023).
 *
 * The typed key lives in the input only. It is read once when the form is
 * sent, handed to `services.credentials`, and the input is emptied at
 * once, whether or not it was saved. It is never put in component state.
 * After that the page shows the provider and the key's last four
 * characters, and has no way to show more.
 *
 * Nothing here calls a provider or the network.
 *
 * @returns The key section.
 */
export function ProviderKey(): JSX.Element {
  const { credentials } = useServices();
  const action = useAction();
  const input = useRef<HTMLInputElement>(null);
  const group = useId();
  const [saved, setSaved] = useState<readonly CredentialLabel[] | undefined>(
    undefined,
  );
  const [unreadable, setUnreadable] = useState(false);
  const [provider, setProvider] = useState<RealProviderId>("openai");
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [failed, setFailed] = useState<string | undefined>(undefined);
  const [deleting, setDeleting] = useState<CredentialLabel | undefined>(
    undefined,
  );
  const [announced, setAnnounced] = useState<string | undefined>(undefined);

  // Counts the changes made here, so the saved keys are read again after
  // each one.
  const [changes, setChanges] = useState(0);
  useEffect(() => {
    let current = true;
    credentials.saved().then(
      (found) => {
        if (current) {
          setSaved(found);
          setUnreadable(false);
        }
      },
      () => {
        if (current) {
          setUnreadable(true);
        }
      },
    );
    return () => {
      current = false;
    };
  }, [credentials, changes]);
  const read = (): void => {
    setChanges((count) => count + 1);
  };

  const save = async (): Promise<void> => {
    const field = input.current;
    const typed = field?.value ?? "";
    if (field !== null) {
      // The page keeps the key no longer than this.
      field.value = "";
    }
    setFailed(undefined);
    setAnnounced(undefined);
    try {
      await credentials.save(provider, typed);
      setAnnounced("The key was saved.");
    } catch (error) {
      if (error instanceof KeyRefusedError) {
        setProblem(KEY_PROBLEMS[error.problem]);
      } else {
        setFailed(failure(error, "save"));
      }
    }
    read();
  };

  const remove = async (label: CredentialLabel): Promise<void> => {
    setDeleting(undefined);
    setFailed(undefined);
    setAnnounced(undefined);
    try {
      await credentials.remove(label.id);
      setAnnounced("The key was deleted.");
    } catch (error) {
      setFailed(failure(error, "delete"));
    }
    read();
  };

  const one = saved?.length === 1;
  return (
    <div class="stack">
      <h3>Your provider key</h3>
      <p>
        {import.meta.env.MODE === "production"
          ? KEY_CONNECTS
          : KEY_NOT_USED_HERE}
      </p>
      {unreadable && (
        <StatusBanner tone="error" label="Couldn't read your key">
          {KEYS_UNREADABLE}
        </StatusBanner>
      )}
      {failed !== undefined && (
        <StatusBanner tone="error" label="Nothing was changed">
          {failed}
        </StatusBanner>
      )}
      <p role="status">{announced ?? ""}</p>
      <SavedKeys saved={saved ?? []} onDelete={setDeleting} />
      {/* Not before the saved keys are known: the form replaces one. */}
      {saved !== undefined && saved.length <= 1 && (
        <ActionForm
          action={action}
          validate={() => {
            const field = input.current;
            const found = keyProblem(tidyKey(field?.value ?? ""));
            if (found !== undefined && field !== null) {
              // A key that will not be saved is not kept on the page
              // either. The form then moves focus to the field.
              field.value = "";
            }
            setProblem(found === undefined ? undefined : KEY_PROBLEMS[found]);
            return found === undefined;
          }}
          onValid={save}
        >
          <fieldset class="choices">
            <legend class="field__label">Which provider is the key for?</legend>
            <ul class="choices__list">
              {PROVIDER_IDS.map((id) => (
                <li key={id}>
                  <label class="choices__option">
                    <input
                      type="radio"
                      name={group}
                      value={id}
                      checked={provider === id}
                      onChange={() => {
                        setProvider(id);
                      }}
                    />
                    <span>{PROVIDERS[id].name}</span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          <Disclosure provider={provider} />
          <SecretField
            label={`${PROVIDERS[provider].name} API key`}
            hint={KEY_HINT}
            error={problem}
            inputRef={input}
            name="provider-key"
          />
          <Button type="submit" disabled={action.busy}>
            {one ? "Replace the saved key" : "Save key"}
          </Button>
        </ActionForm>
      )}
      <ConfirmDialog
        open={deleting !== undefined}
        title="Delete this key?"
        confirmLabel="Delete key"
        destructive
        onConfirm={() => {
          if (deleting !== undefined) {
            void remove(deleting);
          }
        }}
        onCancel={() => {
          setDeleting(undefined);
        }}
      >
        <p>
          {deleting === undefined ? "" : `${credentialWords(deleting)}. `}
          {DELETE_KEY_WARNING}
        </p>
      </ConfirmDialog>
    </div>
  );
}
