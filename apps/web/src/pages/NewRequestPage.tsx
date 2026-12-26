import { useId, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { ErrorState } from "../components/ErrorState";
import { Loading } from "../components/Loading";
import { RiskBadge } from "../requests/Badges";
import {
  days,
  durationOptions,
  JUSTIFICATION_MAX,
  JUSTIFICATION_MIN,
} from "../requests/format";
import { useCatalog, useSubmitRequest } from "../requests/queries";
import { submitErrorMessage } from "../requests/submitError";
import type { CatalogLevel, CatalogSystem } from "../types";

const card = "rounded-xl border bg-white text-left transition-colors";
const selected = "border-brand bg-brand-soft ring-1 ring-brand";
const unselected = "border-line hover:border-stone-400";
const stepHeading = "text-lg font-semibold";

/** /requests/new: docs/screens/requester-new-request.png (slice 8). */
export function NewRequestPage() {
  const catalog = useCatalog();

  return (
    <section>
      <Link to="/requests" className="text-brand hover:underline">
        ← Your requests
      </Link>
      <h1 className="mt-3 text-3xl font-bold md:text-4xl">
        New access request
      </h1>

      <div className="mt-8 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8">
        <div className="rounded-2xl border border-line bg-white p-5 md:p-8">
          {catalog.isPending ? (
            <Loading />
          ) : catalog.isError ? (
            <ErrorState error={catalog.error} />
          ) : (
            <RequestForm systems={catalog.data.systems} />
          )}
        </div>
        <WhatHappensNext />
      </div>
    </section>
  );
}

function RequestForm({ systems }: { systems: CatalogSystem[] }) {
  const navigate = useNavigate();
  const submit = useSubmitRequest();
  const justificationId = useId();
  const [systemId, setSystemId] = useState<string | null>(null);
  const [levelId, setLevelId] = useState<string | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [justification, setJustification] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  // Blocks a second submit before React has re-rendered with isPending.
  const sending = useRef(false);

  const system = systems.find((s) => s.id === systemId);
  const level = system?.levels.find((l) => l.id === levelId);
  const length = justification.trim().length;
  const lengthOk = length >= JUSTIFICATION_MIN && length <= JUSTIFICATION_MAX;

  const chooseSystem = (id: string) => {
    if (id === systemId) return;
    setSystemId(id);
    setLevelId(null);
    setDuration(null);
    setProblem(null);
  };
  const chooseLevel = (l: CatalogLevel) => {
    setLevelId(l.id);
    if (duration !== null && duration > l.maxDurationDays) setDuration(null);
    setProblem(null);
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (sending.current || !level || duration === null) return;
    if (!lengthOk) {
      // A quick message; the API checks it again and decides.
      setProblem(
        `Write between ${JUSTIFICATION_MIN} and 1,000 characters. You have ${length.toLocaleString("en-GB")}.`,
      );
      return;
    }
    setProblem(null);
    sending.current = true;
    submit.mutate(
      {
        accessLevelId: level.id,
        durationDays: duration,
        justification: justification.trim(),
      },
      {
        onSuccess: ({ request }) => {
          void navigate("/requests", { state: { submitted: request.number } });
        },
        onError: (error) => setProblem(submitErrorMessage(error)),
        onSettled: () => {
          sending.current = false;
        },
      },
    );
  };

  return (
    <form onSubmit={onSubmit} noValidate>
      <fieldset>
        <legend className={stepHeading}>1. Choose a system</legend>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {systems.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={s.id === systemId}
              onClick={() => chooseSystem(s.id)}
              className={`${card} px-5 py-4 ${s.id === systemId ? selected : unselected}`}
            >
              <span className="block font-semibold">{s.name}</span>
              <span className="block text-sm text-muted">{s.description}</span>
            </button>
          ))}
        </div>
      </fieldset>

      {system && (
        <fieldset className="mt-8">
          <legend className={stepHeading}>
            2. Access level for {system.name}
          </legend>
          <div className="mt-3 flex flex-col gap-3">
            {system.levels.map((l) => (
              <button
                key={l.id}
                type="button"
                aria-pressed={l.id === levelId}
                onClick={() => chooseLevel(l)}
                className={`${card} flex items-center justify-between gap-4 px-5 py-4 ${
                  l.id === levelId ? selected : unselected
                }`}
              >
                <span>
                  <span className="block font-semibold">{l.name}</span>
                  <span className="block text-muted">{l.description}</span>
                  <span className="block text-sm text-muted">
                    Up to {days(l.maxDurationDays)}
                  </span>
                  {!l.requestableByContractors && (
                    <span className="mt-1 block text-sm font-medium text-stone-600">
                      Not available to contractors
                    </span>
                  )}
                </span>
                <RiskBadge risk={l.riskLevel} />
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {level && (
        <fieldset className="mt-8">
          <legend className={stepHeading}>3. How long do you need it?</legend>
          <div className="mt-3 flex flex-wrap gap-3">
            {durationOptions(level.maxDurationDays).map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={d === duration}
                onClick={() => {
                  setDuration(d);
                  setProblem(null);
                }}
                className={`rounded-full border px-5 py-2 font-medium ${
                  d === duration
                    ? "border-brand bg-brand-soft ring-1 ring-brand"
                    : "border-line bg-white"
                }`}
              >
                {days(d)}
                {d === level.maxDurationDays && " (maximum)"}
              </button>
            ))}
          </div>
          <p className="mt-3 text-muted">
            Up to {days(level.maxDurationDays)} for this level. Access is
            removed automatically when it expires.
          </p>
        </fieldset>
      )}

      <div className="mt-8">
        <label htmlFor={justificationId} className={`block ${stepHeading}`}>
          4. Why do you need it?
        </label>
        <textarea
          id={justificationId}
          value={justification}
          onChange={(e) => setJustification(e.target.value)}
          rows={4}
          placeholder="Investigating incident INC-2291: refunds failing since Monday. I need to query the refunds table."
          aria-describedby={`${justificationId}-help ${justificationId}-count`}
          className="mt-3 w-full rounded-xl border border-line px-4 py-3"
        />
        <div className="mt-2 flex justify-between gap-4 text-muted">
          <p id={`${justificationId}-help`}>
            20 to 1,000 characters. Mention a ticket or incident number if you
            have one.
          </p>
          <p
            id={`${justificationId}-count`}
            data-testid="char-count"
            className={
              length > JUSTIFICATION_MAX ? "font-semibold text-danger" : ""
            }
          >
            {length.toLocaleString("en-GB")} / 1,000
          </p>
        </div>
      </div>

      {problem && (
        <p
          role="alert"
          className="mt-6 rounded-lg bg-red-50 px-4 py-3 text-danger"
        >
          {problem}
        </p>
      )}

      <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end sm:gap-4">
        <button
          type="button"
          onClick={() => void navigate("/requests")}
          className="rounded-lg border border-line bg-white px-6 py-3 font-semibold hover:bg-page"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={!level || duration === null || submit.isPending}
          className="rounded-lg bg-brand px-6 py-3 font-semibold text-white hover:bg-brand-dark disabled:opacity-60"
        >
          {submit.isPending ? "Submitting…" : "Submit request"}
        </button>
      </div>
    </form>
  );
}

/** Only what is true today: the AI review arrives in milestone 4. */
function WhatHappensNext() {
  return (
    <aside className="rounded-2xl border border-line bg-white p-6">
      <h2 className="text-xl font-bold">What happens next</h2>
      <ol className="mt-4 list-decimal space-y-3 pl-5">
        <li>Your request is saved and sent to your manager.</li>
        <li>Your manager reads the request and decides.</li>
        <li>
          If approved, access appears in Your requests and is removed
          automatically when it expires.
        </li>
      </ol>
      <p className="mt-5 text-sm text-muted">
        The AI review is advice for your manager. It never approves or rejects
        on its own.
      </p>
    </aside>
  );
}
