interface PlaceholderProps {
  status: 'loading' | 'none' | 'offline';
  onRetry: () => void;
}

/** The page before there's a Puzzle to play, or when there isn't one. */
export function Placeholder({ status, onRetry }: PlaceholderProps) {
  return (
    <main className="placeholder">
      <h1>Close Call</h1>
      {status === 'loading' ? (
        <p className="sr" role="status">
          Focusing…
        </p>
      ) : (
        <div className="message">
          <h2>{status === 'none' ? 'Back tomorrow' : 'No connection'}</h2>
          <p>
            {status === 'none'
              ? 'There’s no close call for today. Check again after midnight.'
              : 'Close Call needs the network once a day to collect today’s photo.'}
          </p>
          {status === 'offline' ? (
            <button className="button" type="button" onClick={onRetry}>
              Try again
            </button>
          ) : null}
        </div>
      )}
    </main>
  );
}
