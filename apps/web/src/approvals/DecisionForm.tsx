import { useId, useState } from 'react';
import type { ApprovalRequest, DecisionOutcome } from '../types';

const COMMENT_MAX = 1000;

/**
 * Comment, Reject and Approve. Render with key={request.id}, so a comment
 * never moves to another request; it does survive a refresh of this one.
 */
export function DecisionForm({
  request,
  sending,
  onDecide,
}: {
  request: ApprovalRequest;
  sending: boolean;
  /** `comment` is trimmed; undefined when empty. */
  onDecide: (outcome: DecisionOutcome, comment: string | undefined) => void;
}) {
  const id = useId();
  const [comment, setComment] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const blocked = request.blockers.length > 0;

  // Quick messages only; the API checks the same rules and decides.
  const decide = (outcome: DecisionOutcome) => {
    const text = comment.trim();
    if (outcome === 'rejected' && text === '') {
      setProblem('Write a comment to reject.');
      return;
    }
    if (text.length > COMMENT_MAX) {
      setProblem(
        `Write at most 1,000 characters. You have ${text.length.toLocaleString('en-GB')}.`,
      );
      return;
    }
    setProblem(null);
    onDecide(outcome, text || undefined);
  };

  return (
    <section
      aria-label="Your decision"
      className="rounded-2xl border border-line bg-white p-5 md:p-6"
    >
      {blocked && (
        <div className="mb-5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900">
          <p className="font-semibold">This request can't be approved.</p>
          <ul className="mt-1 list-disc pl-5">
            {request.blockers.map((b) => (
              <li key={b.code}>{b.message}</li>
            ))}
          </ul>
        </div>
      )}

      <label htmlFor={id} className="block font-semibold">
        Your comment
      </label>
      <p id={`${id}-help`} className="text-sm text-muted">
        Optional to approve, required to reject.
      </p>
      <textarea
        id={id}
        value={comment}
        onChange={(e) => {
          setComment(e.target.value);
          setProblem(null);
        }}
        rows={3}
        aria-invalid={problem !== null}
        aria-describedby={`${id}-help`}
        className="mt-3 w-full rounded-xl border border-line px-4 py-3"
      />
      {problem && (
        <p role="alert" className="mt-2 text-danger">
          {problem}
        </p>
      )}

      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted">
          Your decision is final and recorded in the audit log.
        </p>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => decide('rejected')}
            disabled={sending}
            className="flex-1 rounded-lg border border-red-300 bg-white px-5 py-3 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60 sm:flex-none"
          >
            Reject
          </button>
          <button
            type="button"
            onClick={() => decide('approved')}
            disabled={sending || blocked}
            className="flex-1 rounded-lg bg-green-800 px-5 py-3 font-semibold text-white hover:bg-green-900 disabled:opacity-60 sm:flex-none"
          >
            Approve
          </button>
        </div>
      </div>
    </section>
  );
}
