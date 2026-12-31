import { HelpIcon, SettingsIcon, StatsIcon } from './Icons';

interface ToolbarProps {
  onHelp: () => void;
  onStats: () => void;
  onSettings: () => void;
}

/** Sits level with the title, and steps aside while the keyboard is up. */
export function Toolbar({ onHelp, onStats, onSettings }: ToolbarProps) {
  return (
    <nav className="toolbar" aria-label="Close Call">
      <button type="button" className="icon-button" onClick={onHelp} aria-label="How to play">
        <HelpIcon />
      </button>
      <button type="button" className="icon-button" onClick={onStats} aria-label="Statistics">
        <StatsIcon />
      </button>
      <button type="button" className="icon-button" onClick={onSettings} aria-label="Settings">
        <SettingsIcon />
      </button>
    </nav>
  );
}
