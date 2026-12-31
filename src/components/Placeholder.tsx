const MESSAGES = {
  none: ['Back tomorrow', 'There’s no close call for today. Check again after midnight.'],
  offline: ['No connection', 'Close Call needs the network once a day to collect today’s photo.'],
  unsupported: [
    'This browser can’t play',
    'Close Call needs WebAssembly, which is missing or turned off here. Try another browser, or if you use Lockdown Mode, turn it off for this site.',
  ],
};

interface PlaceholderProps {
  status: keyof typeof MESSAGES | 'loading';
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
          <h2>{MESSAGES[status][0]}</h2>
          <p>{MESSAGES[status][1]}</p>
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
