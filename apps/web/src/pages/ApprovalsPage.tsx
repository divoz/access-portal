import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { ApprovalList } from '../approvals/ApprovalList';
import { DecisionForm } from '../approvals/DecisionForm';
import { decisionErrorMessage } from '../approvals/decisionErrorMessage';
import { useApprovals, useDecide } from '../approvals/queries';
import { RequestDetail } from '../approvals/RequestDetail';
import { ErrorState } from '../components/ErrorState';
import { Loading } from '../components/Loading';
import type { ApprovalRequest, DecisionOutcome } from '../types';

/** The result of the last decision, until the next one or another selection. */
type Notice = { id: string; number: number } & (
  | { kind: 'decided'; outcome: DecisionOutcome }
  | { kind: 'failed'; error: unknown }
);

/**
 * /approvals and /approvals/:id, one route, so the notice survives moving
 * between them: docs/screens/approver-queue-with-AI-review.png (slice 9).
 */
export function ApprovalsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const approvals = useApprovals();
  const decide = useDecide();
  // Kept here, not in the form: after a 409 the request leaves the list and
  // its form goes away, but the message must stay.
  const [notice, setNotice] = useState<Notice | null>(null);
  // Blocks a second submit before React has re-rendered with isPending.
  const sending = useRef(false);
  // The selection when a decision's answer arrives, not when it was sent.
  const currentId = useRef(id);
  useEffect(() => {
    currentId.current = id;
  }, [id]);

  const onDecide = (
    request: ApprovalRequest,
    outcome: DecisionOutcome,
    comment: string | undefined,
  ) => {
    if (sending.current) return;
    sending.current = true;
    setNotice(null);
    const about = { id: request.id, number: request.number };
    decide.mutate(
      {
        id: request.id,
        body: { outcome, comment, rowVersion: request.rowVersion },
      },
      {
        onSuccess: () => {
          setNotice({ ...about, kind: 'decided', outcome });
          // Unless the user has opened another request in the meantime.
          // Replace: Back shouldn't return to a decided request.
          if (currentId.current === request.id) {
            void navigate('/approvals', { replace: true });
          }
        },
        onError: (error) => setNotice({ ...about, kind: 'failed', error }),
        onSettled: () => {
          sending.current = false;
        },
      },
    );
  };

  return (
    <section>
      <h1 className="text-3xl font-bold md:text-4xl">
        Waiting for your decision
      </h1>
      <p className="mt-3 text-lg text-muted">
        Requests from your team. You make the call.
      </p>

      {notice && <NoticeBox notice={notice} />}

      <div className="mt-8">{content()}</div>
    </section>
  );

  function content() {
    if (!approvals.data) {
      return approvals.isError ? (
        <ErrorState error={approvals.error} />
      ) : (
        <Loading />
      );
    }
    const { requests } = approvals.data;

    // Put the first request's id in the URL. If "the first one" were selected
    // in place, a background refetch could swap in another request just as
    // the user clicks Approve, and a decision is final.
    if (id === undefined && requests.length > 0) {
      return <Navigate to={`/approvals/${requests[0].id}`} replace />;
    }

    const selected = requests.find((r) => r.id === id);
    // Just decided, and the move to /approvals hasn't rendered yet.
    const leaving = notice?.kind === 'decided' && notice.id === id;

    return (
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <ApprovalList
          requests={requests}
          selectedId={id}
          onSelect={() => setNotice(null)}
        />
        {selected ? (
          <div className="flex min-w-0 flex-col gap-6">
            <RequestDetail request={selected} />
            <DecisionForm
              key={selected.id}
              request={selected}
              sending={decide.isPending}
              onDecide={(outcome, comment) =>
                onDecide(selected, outcome, comment)
              }
            />
          </div>
        ) : (
          id !== undefined && !leaving && <NoLongerWaiting />
        )}
      </div>
    );
  }
}

function NoLongerWaiting() {
  return (
    <div className="rounded-2xl border border-line bg-white px-6 py-8">
      <p className="text-lg font-semibold">
        This request is no longer waiting for you
      </p>
      <Link
        to="/approvals"
        className="mt-3 inline-block font-semibold text-brand hover:underline"
      >
        Back to approvals
      </Link>
    </div>
  );
}

function NoticeBox({ notice }: { notice: Notice }) {
  if (notice.kind === 'decided') {
    return (
      <output className="mt-6 block rounded-lg border border-green-200 bg-green-50 px-4 py-3 font-medium text-green-800">
        REQ-{notice.number} {notice.outcome}
      </output>
    );
  }
  return (
    <div
      role="alert"
      className="mt-6 rounded-lg bg-red-50 px-4 py-3 text-danger"
    >
      <p className="font-semibold">REQ-{notice.number}</p>
      <p>{decisionErrorMessage(notice.error)}</p>
    </div>
  );
}
