import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api';
import { ErrorState } from './ErrorState';

vi.mock('../api', () => import('../test/fakeApi'));

const show = (error: unknown) => render(<ErrorState error={error} />);

describe('ErrorState', () => {
  it('403: no access', () => {
    show(new ApiError(403, 'FORBIDDEN', 'You do not have permission to do this.'));
    expect(screen.getByRole('alert')).toHaveTextContent("You don't have access to this");
  });

  it('404: not found', () => {
    show(new ApiError(404, 'NOT_FOUND', 'Not found.'));
    expect(screen.getByRole('alert')).toHaveTextContent(/^Not found$/);
  });

  it('500: something went wrong, never the server text', () => {
    show(new ApiError(500, 'INTERNAL_ERROR', 'secret detail'));
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong');
    expect(screen.queryByText(/secret detail/)).not.toBeInTheDocument();
  });

  it('503: something went wrong', () => {
    show(new ApiError(503, 'UNKNOWN', 'Service Unavailable'));
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong');
  });

  it('network failure: something went wrong', () => {
    show(new ApiError(0, 'NETWORK_ERROR', 'Failed to fetch'));
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong');
  });

  it('a plain Error (a bug): something went wrong', () => {
    show(new Error('TypeError: x is undefined'));
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong');
  });

  it('409/422: the server message, written for people', () => {
    show(new ApiError(409, 'ALREADY_DECIDED', 'Someone already decided this request.'));
    expect(screen.getByRole('alert')).toHaveTextContent('Someone already decided this request.');
  });
});
