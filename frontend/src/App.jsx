import { AnimatePresence, motion } from 'framer-motion';
import { useCallback, useEffect, useState } from 'react';

import { STATUS } from './engine/index.js';

import Layout from './components/Layout.jsx';
import Button from './components/ui/Button.jsx';
import ConnectionBadge from './components/ConnectionBadge.jsx';
import { useLocalGame } from './hooks/useLocalGame.js';
import { useOnlineGame } from './hooks/useOnlineGame.js';
import { useWinProbability } from './hooks/useWinProbability.js';
import Landing from './screens/Landing.jsx';
import HowToPlay from './screens/HowToPlay.jsx';
import Setup from './screens/Setup.jsx';
import WaitingRoom from './screens/WaitingRoom.jsx';
import Game from './screens/Game.jsx';
import Winner from './screens/Winner.jsx';
import Restoring from './screens/Restoring.jsx';

/**
 * Screen router.
 *
 * Local play never touches the socket. Online play is driven entirely by the
 * server snapshot, so the screen is a pure function of `online.room.game.status`:
 * waiting → waiting room, active → board, completed → winner.
 */
const SCREENS = {
  LANDING: 'landing',
  SETUP: 'setup',
  WAITING: 'waiting',
  GAME: 'game',
  WINNER: 'winner',
};

export default function App() {
  const [screen, setScreen] = useState(SCREENS.LANDING);
  const [mode, setMode] = useState('local');
  const [showHelp, setShowHelp] = useState(false);

  const local = useLocalGame();
  const online = useOnlineGame();

  const isLocal = mode === 'local';

  /**
   * Win Probability, per mode.
   *
   * Online figures arrive only on this socket's private channel; local figures
   * are computed in-browser from the same core the server uses. Both are gated
   * on the viewer's own player id, so a panel can never render someone else's
   * estimate.
   */
  const localPlayerId = local.state?.players?.[0]?.playerId ?? null;
  const localProbability = useWinProbability({
    mode: 'local',
    game: local.state,
    playerId: localPlayerId,
    connected: true,
  });

  const onlineProbability = useWinProbability({
    mode: 'online',
    socket: online.socket,
    game: online.game,
    playerId: online.session?.playerId ?? null,
    stateVersion: online.game?.turnRevision,
    connected: online.connection === 'connected',
  });

  /* ------------------------------------------------------------------ */
  /* mode-independent navigation                                         */
  /* ------------------------------------------------------------------ */

  const goHome = useCallback(async () => {
    if (!isLocal && online.room) await online.leave();
    local.reset();
    setScreen(SCREENS.LANDING);
  }, [isLocal, local, online]);

  const openLocalSetup = () => {
    setMode('local');
    local.reset();
    setScreen(SCREENS.SETUP);
  };

  const openOnlineSetup = () => {
    setMode('online');
    setScreen(SCREENS.SETUP);
  };

  /* ------------------------------------------------------------------ */
  /* online: the server's status drives the screen                       */
  /* ------------------------------------------------------------------ */

  useEffect(() => {
    const status = online.game?.status;
    if (!status) {
      // No online state: only fall back to setup if we thought we were online.
      if (
        !online.session &&
        !online.restoring &&
        mode === 'online' &&
        [SCREENS.WAITING, SCREENS.GAME, SCREENS.WINNER].includes(screen)
      ) {
        setScreen(SCREENS.SETUP);
      }
      return;
    }

    // A restored room session is authoritative: after a reload `mode` resets to
    // its default, so the presence of server state is what tells us we are
    // still in an online game.
    if (mode !== 'online') setMode('online');

    if (status === STATUS.WAITING) {
      if (screen !== SCREENS.WAITING) setScreen(SCREENS.WAITING);
    } else if (status === STATUS.ACTIVE) {
      if (screen !== SCREENS.GAME) setScreen(SCREENS.GAME);
    } else if (status === STATUS.COMPLETED) {
      if (screen !== SCREENS.WINNER) setScreen(SCREENS.WINNER);
    }
  }, [mode, online.game?.status, online.restoring, online.session, screen]);

  /* ------------------------------------------------------------------ */
  /* local navigation follows the engine status                          */
  /* ------------------------------------------------------------------ */

  useEffect(() => {
    if (isLocal && screen === SCREENS.GAME && local.game.status === STATUS.COMPLETED) {
      setScreen(SCREENS.WINNER);
    }
  }, [isLocal, local.game.status, screen]);

  /* ------------------------------------------------------------------ */
  /* actions                                                             */
  /* ------------------------------------------------------------------ */

  const localPlay = useCallback(
    (number) => local.play(number),
    [local],
  );

  const localReplay = useCallback(() => {
    const ok = local.replay();
    if (ok) setScreen(SCREENS.SETUP);
    return ok;
  }, [local]);

  const onlineReplay = useCallback(async () => {
    const result = await online.replay();
    return Boolean(result);
  }, [online]);

  /* ------------------------------------------------------------------ */
  /* render                                                              */
  /* ------------------------------------------------------------------ */

  const headerRight = (
    <>
      {!isLocal && screen !== SCREENS.SETUP && (
        <ConnectionBadge status={online.connection} className="hidden sm:inline-flex" />
      )}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setShowHelp(true)}
        aria-label="How to play"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M9.1 9a3 3 0 1 1 4.2 2.7c-.8.4-1.3 1.2-1.3 2.1v.2M12 17h.01" />
        </svg>
        <span className="hidden sm:inline">Rules</span>
      </Button>
    </>
  );

  return (
    <>
      <Layout onHome={goHome} headerRight={headerRight} keyName={screen} maxWidth={screen === SCREENS.LANDING ? 'max-w-5xl' : 'max-w-6xl'}>
        <AnimatePresence mode="wait">
          {/* A stored online session is being handed back to the server. */}
          {online.restoring && screen === SCREENS.LANDING && (
            <motion.div key="restoring" exit={{ opacity: 0 }}>
              <Restoring />
            </motion.div>
          )}

          {screen === SCREENS.LANDING && !online.restoring && (
            <motion.div key="landing" exit={{ opacity: 0, y: -8 }}>
              <Landing
                onPlayLocal={openLocalSetup}
                onPlayOnline={openOnlineSetup}
                onHowToPlay={() => setShowHelp(true)}
              />
            </motion.div>
          )}

          {screen === SCREENS.SETUP && (
            <motion.div key="setup" exit={{ opacity: 0, y: -8 }}>
              <Setup
                mode={mode}
                onModeChange={(next) => {
                  setMode(next);
                  local.clearError();
                  online.clearError();
                }}
                onBack={goHome}
                local={local}
                online={online}
                onLocalStarted={() => setScreen(SCREENS.GAME)}
                onRoomReady={() => setScreen(SCREENS.WAITING)}
              />
            </motion.div>
          )}

          {screen === SCREENS.WAITING && !isLocal && (
            <motion.div key="waiting" exit={{ opacity: 0, y: -8 }}>
              <WaitingRoom
                online={online}
                onGameStarted={() => setScreen(SCREENS.GAME)}
                onLeave={goHome}
              />
            </motion.div>
          )}

          {screen === SCREENS.GAME && (
            <motion.div key="game" exit={{ opacity: 0, y: -8 }}>
              <Game
                game={isLocal ? local.state : online.game}
                isLocal={isLocal}
                viewerId={isLocal ? null : online.session?.playerId}
                canAct={isLocal ? true : Boolean(online.me && online.game?.currentPlayerId === online.session?.playerId && online.me.connected && online.connection === 'connected')}
                onPlay={isLocal ? localPlay : online.play}
                onRestart={
                  isLocal
                    ? () => setScreen(SCREENS.SETUP)
                    : onlineReplay
                }
                onExit={goHome}
                error={isLocal ? local.error?.message : online.error?.message}
                onDismissError={isLocal ? local.clearError : online.clearError}
                connection={online.connection}
                notice={online.notice}
                onDismissNotice={online.clearNotice}
                busy={online.busy}
                isHost={isLocal ? true : online.isHost}
                probability={isLocal ? localProbability : onlineProbability}
              />
            </motion.div>
          )}

          {screen === SCREENS.WINNER && (
            <motion.div key="winner" exit={{ opacity: 0, y: -8 }}>
              <Winner
                game={isLocal ? local.state : online.game}
                isLocal={isLocal}
                viewerId={isLocal ? null : online.session?.playerId}
                isHost={isLocal ? true : online.isHost}
                onPlayAgain={isLocal ? localReplay : onlineReplay}
                onReturnToMenu={goHome}
                busy={online.busy}
                probability={isLocal ? localProbability : onlineProbability}
                replayLabel={isLocal ? 'Play Again' : 'Play next round'}
                replayHint="Waiting for the host to start another round…"
              />
            </motion.div>
          )}
        </AnimatePresence>
      </Layout>

      <AnimatePresence>
        {showHelp && <HowToPlay onClose={() => setShowHelp(false)} />}
      </AnimatePresence>
    </>
  );
}
