import { useEffect, useRef, useState } from 'react';
import { boot, setView, useGame, visit } from './state';
import { Hud } from './ui/Hud';
import { Show } from './ui/Contest';
import { ShowdownScreen } from './ui/Showdown';
import { Studio, Visit } from './ui/Studio';
import { Adult, Auth, Create, Landing } from './ui/Welcome';
import { WorldView } from './world/view';

/** The map lives under every screen, so moving from the landing page into the game is one camera flight. */
function World() {
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState('');
  useEffect(() => {
    try {
      const v = new WorldView(ref.current!);
      v.onSelect = (selected) => useGame.setState({ selected });
      v.onTile = (tile) => useGame.setState({ tile });
      v.onPlotTap = (p) => { if (['game', 'visit'].includes(useGame.getState().phase)) visit(p); };
      v.onFollow = (following) => useGame.setState({ following });
      v.spectate();
      setView(v);
      void boot();
      return () => { setView(null); v.destroy(); };
    } catch (e) {
      setFailed((e as Error).message);
    }
  }, []);
  return <div className="world" ref={ref}>{failed && <p className="failed">The world can't be drawn here: {failed}</p>}</div>;
}

const SCREENS = { loading: () => null, landing: Landing, auth: Auth, create: Create, game: Hud, studio: Studio, visit: Visit, judge: Show, adult: Adult, showdown: ShowdownScreen };

export default function App() {
  const { phase, toasts, online } = useGame();
  const Screen = SCREENS[phase];
  return (
    <div className="app" data-phase={phase}>
      <World />
      <Screen />
      <div className="toasts" role="status">
        {!online && phase === 'game' && <p data-tone="bad">Connection lost, trying again</p>}
        {toasts.map((t) => <p key={t.id} data-tone={t.tone}>{t.text}</p>)}
      </div>
    </div>
  );
}
