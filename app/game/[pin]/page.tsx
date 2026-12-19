"use client";

import Link from "next/link";
import { GameErrorPanel, GameLoadingPanel, GameStatePanel } from "@/components/game/game-state-panel";
import {
  ActiveHostDashboard,
  AnswerRevealList,
  GameFinishedPanel,
  GameNotice,
  GameProgressBar,
  LeaderboardList,
  PlayerAnswerGrid,
  QuestionMedia,
  RevealStatsLine,
  SpectatorPanel,
  SurvivalStatusBar,
  TeamScoreBar,
  TeamLeaderboard,
  WaitingLobbyPanel,
} from "@/components/game";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { revealCountdownLabel, useRevealCountdown } from "@/lib/game/use-reveal-countdown";
import { revealTotals } from "@/lib/game/reveal-totals";
import { useParams, useRouter } from "next/navigation";
import { useAuth } from "@/components/supabase-provider";
import {
  advancePhoenixSession,
  answerPhoenixSession,
  fetchPhoenixSession,
  reconnectPhoenixSession,
  readyPhoenixSession,
  revealPhoenixSession,
  startPhoenixSession,
} from "@/lib/game-engine/client";
import {
  isPhoenixGameEngine,
  legacySupabaseGameEngine,
  liveGameEngineMisconfigured,
} from "@/lib/game-engine/config";
import {
  clearPlayerSession,
  readPlayerSession,
  shouldDiscardPlayerSession,
  type StoredPlayerSession,
} from "@/lib/player-session";
import {
  clearHostSession,
  readHostSession,
  type StoredHostSession,
} from "@/lib/host-session";
import { gameJoinUrl } from "@/lib/config/public";
import { extractYouTubeId } from "@/lib/media/youtube";
import {
  getTimeLeft,
  normalizePhoenixSession,
  shouldApplySessionSnapshot,
  shouldApplyFallbackSnapshot,
  type CurrentAnswer,
  type GamePlayer,
  type GameQuestion,
  type GameStatus,
  type QuestionHistoryEntry,
} from "@/lib/game/session-normalizers";
import { useGameAudio } from "@/lib/game/use-game-audio";
import { usePhoenixGameChannel } from "@/lib/game/use-phoenix-game-channel";
import { useRequestEpoch } from "@/lib/game/use-request-epoch";
import { executePhoenixGameCommand } from "@/lib/game/command-transport";
import { hasGameErrorReason } from "@/lib/game/command-errors";
import { shouldShowGameReconnectNotice } from "@/lib/game/reconnect-notice";
import {
  calculatePlayerAchievements,
  getGameAccuracy,
  getAnswerFeedback,
  sortLeaderboard,
} from "@/lib/game/game-analytics";

import { buildGameInsightsData } from "@/lib/game/game-insights-data";
import { scorePopPoints } from "@/lib/game/score-pop";
import {
  readPlayerMissedQuestions,
  recordPlayerRoundOutcome,
  shouldRecordPlayerRoundOutcome,
  type MissedQuestionRecord,
} from "@/lib/game/post-game-study";
import { CountdownRing } from "@/components/game/CountdownRing";

export default function GamePage() {
  const params = useParams();
  const router = useRouter();
  const { user } = useAuth();
  const pin = params.pin as string;

  const [session, setSession] = useState<Record<string, unknown> | null>(null);
  const sessionRef = useRef<Record<string, unknown> | null>(null); // always tracks latest session for staleness checks
  const [players, setPlayers] = useState<GamePlayer[]>([]);
  const [currentAnswers, setCurrentAnswers] = useState<CurrentAnswer[]>([]);
  const [questionHistory, setQuestionHistory] = useState<QuestionHistoryEntry[]>([]);
  const [gameStatus, setGameStatus] = useState<GameStatus>("waiting");
  const [currentQuestion, setCurrentQuestion] = useState<GameQuestion | null>(null);
  const [timeLeft, setTimeLeft] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [submittingAnswer, setSubmittingAnswer] = useState(false);
  const [commandUnknown, setCommandUnknown] = useState(false);
  const [answerFeedback, setAnswerFeedback] = useState<"correct" | "wrong" | null>(null);
  const [scorePop, setScorePop] = useState<number | null>(null);
  const [questionKey, setQuestionKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [playerSession, setPlayerSession] = useState<StoredPlayerSession | null>(null);
  const [hostSession, setHostSession] = useState<StoredHostSession | null>(null);
  const [playerSessionReady, setPlayerSessionReady] = useState(false);
  const phaseTransitionLock = useRef(false);
  const revealRequestLock = useRef(false);
  const revealedStreakKeyRef = useRef<string | null>(null);
  const revealedFeedbackKeyRef = useRef<string | null>(null);
  // Feature 6: Streak tracking
  const [playerStreaks, setPlayerStreaks] = useState<Record<string, number>>({});
  const [missedQuestions, setMissedQuestions] = useState<MissedQuestionRecord[]>([]);
  // AI Summary
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiSummaryLoading, setAiSummaryLoading] = useState(false);
  const { playCorrect, playWrong, playTick, playFanfare } = useGameAudio();
  const isHost = !!user?.id && !!hostSession && hostSession.hostId === user.id;
  const hasActiveSessionKey = !!session?.pin;

  if (liveGameEngineMisconfigured) {
    return (
      <GameStatePanel
        icon="⚙️"
        title="Live Games Unavailable"
        message="The live game service isn't reachable right now. Please try again shortly."
      />
    );
  }

  if (legacySupabaseGameEngine) {
    return (
      <GameStatePanel
        icon="🛑"
        title="Live Games Unavailable"
        message="Live multiplayer games are temporarily unavailable. Please check back shortly."
      />
    );
  }

  useEffect(() => {
    setPlayerSession(readPlayerSession(pin));
    setHostSession(readHostSession(pin));
    setPlayerSessionReady(true);
  }, [pin]);

  useEffect(() => {
    if (!isPhoenixGameEngine || !user?.id || !hostSession) return;

    if (hostSession.hostId !== user.id) {
      clearHostSession(pin);
      setHostSession(null);
      setNotice("You are not the host of this game. Viewing as a spectator.");
    }
  }, [hostSession, pin, user?.id]);

  const gameChannelJoinPayload = useMemo(() => ({
    ...(hostSession?.hostToken ? { host_token: hostSession.hostToken } : {}),
    ...(playerSession?.playerId && playerSession.playerToken
      ? { player_id: playerSession.playerId, player_token: playerSession.playerToken }
      : {}),
  }), [hostSession?.hostToken, playerSession?.playerId, playerSession?.playerToken]);
  const {captureRequestGuard, beginCommand, invalidateRequests} = useRequestEpoch(`${pin}:${JSON.stringify(gameChannelJoinPayload)}`);

  const applySessionSnapshot = useCallback(
    (
      rawSession: Record<string, unknown>,
      explicitAnswers?: {
        player_id: string;
        answer_id: string;
        is_correct?: boolean | null;
        points_awarded?: number;
      }[],
      options: { allowEqual?: boolean } = {}
    ) => {
      // Staleness guard: never apply an older snapshot over a newer one.
      // Prevents REST responses from racing against WS broadcasts and overwriting fresher state.
      if (!shouldApplySessionSnapshot(sessionRef.current, rawSession, options)) return;

      const normalizedSession = normalizePhoenixSession(rawSession) as Record<string, unknown>;
      const nextPlayers = (normalizedSession.players as typeof players) ?? [];
      const nextQuestion = (normalizedSession.current_question as typeof currentQuestion) ?? null;
      const nextAnswers = explicitAnswers ?? (normalizedSession.current_answers as typeof currentAnswers) ?? [];

      const sameRound = sessionRef.current?.game_instance_id === normalizedSession.game_instance_id &&
        sessionRef.current?.current_question_index === normalizedSession.current_question_index;
      if (!sameRound || sessionRef.current?.status !== normalizedSession.status) {
        invalidateRequests();
        setSubmittingAnswer(false);
        revealRequestLock.current = false;
      }
      const hasPrivateAnswers = Object.hasOwn(rawSession, "current_answers");
      setSession(normalizedSession as Record<string, unknown>);
      sessionRef.current = normalizedSession as Record<string, unknown>;
      setPlayers(nextPlayers);
      setCurrentAnswers(nextAnswers);
      setGameStatus(((normalizedSession.status as string) ?? "waiting") as GameStatus);
      setCurrentQuestion(nextQuestion);
      setQuestionKey(nextQuestion?.id ?? "");
      setQuestionHistory((normalizedSession.question_history as typeof questionHistory) ?? []);
      setSelectedAnswer(previous => !hasPrivateAnswers && sameRound && rawSession.status === "active" ? previous :
        playerSession?.playerId
          ? nextAnswers.find((answer) => answer.player_id === playerSession.playerId)?.answer_id ??
              null
          : null
      );
      if (hasPrivateAnswers || !sameRound || rawSession.status !== "active") setCommandUnknown(false);
      setTimeLeft(getTimeLeft(nextQuestion, (normalizedSession.question_started_at as string) ?? null));
      setError(null);
      setLoading(false);
      phaseTransitionLock.current = false;
    },
    [invalidateRequests, playerSession?.playerId]
  );

  const loadSession = useCallback(async () => {
    if (!playerSessionReady) return;
    const isCurrentRequest = captureRequestGuard();
    const sessionAtRequestStart = sessionRef.current;
    try {
      const credentialed = Object.keys(gameChannelJoinPayload).length > 0;
      const response = credentialed
        ? await reconnectPhoenixSession(pin, gameChannelJoinPayload)
        : await fetchPhoenixSession(pin);
      if (!isCurrentRequest() || !response.session) return;
      if (sessionAtRequestStart?.game_instance_id && sessionAtRequestStart.game_instance_id !== response.session.game_instance_id) {
        setNotice("This PIN now belongs to a different game. Rejoin from the PIN screen.");
        return;
      }
      if (!shouldApplyFallbackSnapshot(sessionRef.current, sessionAtRequestStart, response.session)) return;
      applySessionSnapshot(response.session, undefined, { allowEqual: true });
      setCommandUnknown(false);
      setNotice(null);
      return;
    } catch (readError) {
      if (!isCurrentRequest()) return;
      if (shouldDiscardPlayerSession(readError) || hasGameErrorReason(readError, "invalid_token")) {
        clearPlayerSession(pin); setPlayerSession(null);
        clearHostSession(pin); setHostSession(null);
        setNotice("Your game credentials expired. Rejoin from the PIN screen.");
      } else if (sessionRef.current) {
        setNotice("Game state is not confirmed. Check your connection, then check game status.");
      } else {
        setError(hasGameErrorReason(readError, "not_found") ? "Game not found. Check the PIN." : "Game service temporarily unavailable. Please reconnect.");
      }
      setLoading(false);
      return;
    }
  }, [applySessionSnapshot, captureRequestGuard, pin, playerSessionReady, gameChannelJoinPayload]);

  const revealCurrentQuestion = useCallback(async () => {
    if (!isHost || !session || commandUnknown) return false;
    if (gameStatus !== "active") return true;
    if (revealRequestLock.current) return true;

    revealRequestLock.current = true;
    const isCurrentCommand = beginCommand();

    try {
      if (!hostSession?.hostToken) {
        throw new Error("Host session is invalid.");
      }

      const response = await revealPhoenixSession(pin, hostSession.hostToken) as { session?: Record<string, unknown> };
      if (!isCurrentCommand()) return false;
      if (response?.session) applySessionSnapshot(response.session);
    } catch (revealError) {
      if (!isCurrentCommand()) return false;
      if (hasGameErrorReason(revealError, "invalid_state")) {
        return true;
      }
      console.error("Error revealing question:", revealError);
      setCommandUnknown(true);
      setNotice("The reveal is not confirmed. Checking game status without resubmitting.");
      await loadSession();
      return false;
    } finally {
      if (isCurrentCommand()) revealRequestLock.current = false;
    }
  }, [applySessionSnapshot, beginCommand, commandUnknown, gameStatus, hostSession?.hostToken, isHost, loadSession, pin, session]);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  // Channel joins can restore role-private data at the same game revision.
  const applyChannelSnapshot = useCallback((snapshot: Record<string, unknown>, options?: { allowEqual?: boolean }) => {
    applySessionSnapshot(snapshot, undefined, options);
  }, [applySessionSnapshot]);

  const {
    connected: phoenixChannelConnected,
    hasConnectedOnce: phoenixChannelConnectedOnce,
    sendCommand: sendPhoenixCommand,
  } = usePhoenixGameChannel({
    pin,
    joinPayload: gameChannelJoinPayload,
    onSnapshot: applyChannelSnapshot,
    loadSnapshot: loadSession,
  });

  // Show reconnecting notice when WS drops mid-game
  // Use a delay so we don't flash the notice during normal initial connection
  useEffect(() => {
    if (!isPhoenixGameEngine) return;
    if (phoenixChannelConnected) {
      // Connected — clear the notice if it was showing
      setNotice((prev) => prev === "🔄 Reconnecting to game server..." ? null : prev);
      return;
    }
    if (!shouldShowGameReconnectNotice({
      connected: phoenixChannelConnected,
      hasConnectedOnce: phoenixChannelConnectedOnce,
      loading,
      gameStatus,
    })) return;
    // Only alert after a previously healthy socket has stayed down for 4 seconds.
    const timer = setTimeout(() => {
      setNotice("🔄 Reconnecting to game server...");
    }, 4000);
    return () => clearTimeout(timer);
  }, [phoenixChannelConnected, phoenixChannelConnectedOnce, loading, gameStatus]);

  // Feature 6: Update streaks and play reveal feedback once per revealed question,
  // even when private answer rows arrive shortly after the phase transitions to reveal.
  useEffect(() => {
    if (gameStatus !== "reveal" || !questionKey || currentQuestion?.question_type === "poll") return;

    const myRevealAnswer = playerSession?.playerId
      ? currentAnswers.find((a) => a.player_id === playerSession.playerId) ?? null
      : null;

    if (revealedStreakKeyRef.current !== questionKey && (isHost || currentAnswers.length > 0)) {
      revealedStreakKeyRef.current = questionKey;
      setPlayerStreaks((prev) => {
        const next = { ...prev };
        if (isHost) {
          const byPlayer = new Map(currentAnswers.map((ans) => [ans.player_id, ans]));
          for (const p of players) {
            const ans = byPlayer.get(p.id);
            next[p.id] = ans?.is_correct ? (prev[p.id] || 0) + 1 : 0;
          }
          for (const ans of currentAnswers) {
            if (!(ans.player_id in next)) {
              next[ans.player_id] = ans.is_correct ? (prev[ans.player_id] || 0) + 1 : 0;
            }
          }
        } else {
          for (const ans of currentAnswers) {
            next[ans.player_id] = ans.is_correct ? (prev[ans.player_id] || 0) + 1 : 0;
          }
        }
        return next;
      });
    }

    // Feature 12: Play correct/wrong sound + show feedback flash on reveal
    if (myRevealAnswer && revealedFeedbackKeyRef.current !== questionKey) {
      revealedFeedbackKeyRef.current = questionKey;
      const correct = myRevealAnswer.is_correct;
      correct ? playCorrect() : playWrong();
      // Show correct/wrong flash NOW that Phoenix has confirmed the answer
      setAnswerFeedback(correct ? "correct" : "wrong");
      window.setTimeout(() => setAnswerFeedback(null), 1200);
      // Score pop on correct: echo the server's award, never a client estimate.
      const pts = scorePopPoints(myRevealAnswer);
      if (pts !== null) {
        setScorePop(pts);
        window.setTimeout(() => setScorePop(null), 1500);
      }
    }
  }, [gameStatus, questionKey, currentAnswers, currentQuestion?.question_type, isHost, playerSession?.playerId, players, playCorrect, playWrong]);

  // Track this player's own missed questions per game_instance_id for post-game QuickFire / BYO-AI study.
  const gameInstanceId = typeof session?.game_instance_id === "string" ? session.game_instance_id : null;
  const eliminatedBeforeRoundRef = useRef<{ key: string; eliminated: boolean }>({ key: "", eliminated: false });

  useEffect(() => {
    if (!gameInstanceId) return;
    setMissedQuestions(readPlayerMissedQuestions(typeof sessionStorage !== "undefined" ? sessionStorage : null, gameInstanceId));
  }, [gameInstanceId]);

  useEffect(() => {
    if (gameStatus !== "active" || !questionKey) return;
    const eliminatedList = Array.isArray(session?.eliminated) ? (session.eliminated as string[]) : [];
    const wasEliminated = Boolean(playerSession?.playerId && eliminatedList.includes(playerSession.playerId));
    eliminatedBeforeRoundRef.current = { key: questionKey, eliminated: wasEliminated };
  }, [gameStatus, questionKey, session?.eliminated, playerSession?.playerId]);

  useEffect(() => {
    const playerId = playerSession?.playerId ?? null;
    const myReveal = playerId ? currentAnswers.find((a) => a.player_id === playerId) ?? null : null;
    const correctCounts = (session?.correct_counts ?? null) as Record<string, unknown> | null;
    const hasOwnCorrectCount = Boolean(playerId && correctCounts && Object.hasOwn(correctCounts, playerId));
    const eliminatedBeforeRound =
      eliminatedBeforeRoundRef.current.key === questionKey && eliminatedBeforeRoundRef.current.eliminated;

    if (
      !currentQuestion ||
      !shouldRecordPlayerRoundOutcome({
        gameStatus,
        questionType: currentQuestion.question_type,
        playerId,
        gameInstanceId,
        eliminatedBeforeRound,
        hasOwnAnswerRow: myReveal !== null,
        hasOwnCorrectCount,
      })
    ) {
      return;
    }

    const answers = currentQuestion.answers ?? [];
    const correctOpt = answers.find((a) => a.is_correct);
    const chosenOpt = myReveal ? answers.find((a) => a.id === myReveal.answer_id) : null;
    const updated = recordPlayerRoundOutcome(
      typeof sessionStorage !== "undefined" ? sessionStorage : null,
      gameInstanceId,
      {
        questionId: currentQuestion.id,
        text: currentQuestion.text,
        chosenText: chosenOpt?.text ?? null,
        correctText: correctOpt?.text ?? null,
        isCorrect: Boolean(myReveal?.is_correct),
      },
    );
    setMissedQuestions(updated);
  }, [gameStatus, questionKey, currentQuestion, currentAnswers, playerSession?.playerId, gameInstanceId, session?.correct_counts]);

  // Feature 12: Tick sound in last 5 seconds
  useEffect(() => {
    if (gameStatus !== "active" || timeLeft > 5 || timeLeft <= 0) return;
    playTick();
  }, [timeLeft, gameStatus]);

  // Clear transient animations when question changes
  useEffect(() => {
    setAnswerFeedback(null);
    setScorePop(null);
  }, [questionKey]);

  useEffect(() => {
    if (gameStatus !== "active" || !currentQuestion) return;

    setTimeLeft(getTimeLeft(currentQuestion, (session?.question_started_at as string) ?? null));

    const timer = setInterval(() => {
      setTimeLeft(getTimeLeft(currentQuestion, (session?.question_started_at as string) ?? null));
    }, 1000);

    return () => clearInterval(timer);
  }, [gameStatus, currentQuestion, session?.question_started_at]);

  useEffect(() => {
    if (!isHost || !hasActiveSessionKey || !currentQuestion || gameStatus !== "active") {
      phaseTransitionLock.current = false;
      return;
    }

    // In survival mode, eliminated players can't answer — use aliveCount not players.length
    const expectedAnswers = gameMode === "survival" ? aliveCount : players.length;
    const everyoneAnswered =
      expectedAnswers > 0 && currentAnswers.length >= expectedAnswers;
    const shouldReveal =
      players.length > 0 && (everyoneAnswered || timeLeft <= 0);

    if (!shouldReveal || phaseTransitionLock.current) return;

    phaseTransitionLock.current = true;

    void (async () => {
      const reveal = revealCurrentQuestion();
      const isCurrentRequest = captureRequestGuard();
      const scored = await reveal;
      if (!isCurrentRequest()) return;
      if (!scored) {
        phaseTransitionLock.current = false;
        return;
      }
    })();
  }, [
    captureRequestGuard,
    currentAnswers.length,
    currentQuestion,
    gameStatus,
    isHost,
    loadSession,
    players.length,
    revealCurrentQuestion,
    hasActiveSessionKey,
    timeLeft,
  ]);

  // Feature 12: Fanfare on finish
  useEffect(() => {
    if (gameStatus === "finished") playFanfare();
  }, [gameStatus]);

  const totalQuestions = useMemo(() => ((session?.quiz as { questions?: unknown[] })?.questions?.length ?? 0), [session]);
  const currentIndex = ((session?.current_question_index as number) ?? 0);

  // Server aggregates include each revealed scored question once, scoped to this role.
  const { counts: playerCorrectCounts, total: scoredQuestions } = useMemo(() => getGameAccuracy(session), [session]);
  const isPoll = currentQuestion?.question_type === "poll";

  const leaderboard = useMemo(() => sortLeaderboard(players), [players]);

  // Mode-specific derived state
  const typedSession = session as import("@/lib/game/session-normalizers").PhoenixSessionSnapshot | null;
  const gameMode = typedSession?.game_mode ?? "classic";
  const eliminated = (typedSession?.eliminated ?? []) as string[];
  const aliveCount = typedSession?.alive_count ?? players.length;
  const teams = (typedSession?.teams ?? {}) as Record<string, { id: string; name: string; color: string; emoji: string; score: number }>;
  const teamAssignments = (typedSession?.team_assignments ?? {}) as Record<string, string>;
  const readyPlayers = new Set(typedSession?.ready_player_ids ?? []);
  const myTeamId = playerSession?.playerId ? (teamAssignments[playerSession.playerId] ?? null) : null;
  const amReady = playerSession?.playerId ? readyPlayers.has(playerSession.playerId) : false;
  const isEliminated = playerSession?.playerId ? eliminated.includes(playerSession.playerId) : false;

  // Calculate achievements from game data
  const playerAchievements = useMemo(
    () => calculatePlayerAchievements({
      players,
      playerCorrectCounts,
      playerStreaks,
      questionHistory,
      leaderboard,
      totalQuestions: scoredQuestions,
    }),
    [players, playerCorrectCounts, playerStreaks, questionHistory, leaderboard, scoredQuestions]
  );

  // AI post-game summary
  const generateAiSummary = useCallback(async () => {
    if (aiSummary || aiSummaryLoading) return;
    const gameData = buildGameInsightsData(sessionRef.current, isHost);
    if (!gameData) return;
    setAiSummaryLoading(true);
    try {
      const res = await fetch("/api/ai-game-insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gameData }),
      });
      const data = await res.json() as { insights?: string; error?: string };
      if (data.insights) setAiSummary(data.insights);
      else setAiSummary(data.error || "AI analysis unavailable right now.");
    } catch {
      setAiSummary("Could not generate AI summary.");
    }
    setAiSummaryLoading(false);
  }, [aiSummary, aiSummaryLoading, isHost]);

  const currentPlayer = playerSession?.playerId
    ? players.find((player) => player.id === playerSession.playerId) ?? null
    : null;
  const ownAnswer = playerSession?.playerId
    ? currentAnswers.find((answer) => answer.player_id === playerSession.playerId) ?? null
    : null;
  const revealSecondsLeft = useRevealCountdown({
    instanceId: (session?.game_instance_id as string | undefined) ?? null,
    questionIndex: (session?.current_question_index as number | undefined) ?? -1,
    status: gameStatus,
  });
  const isLastQuestion = ((session?.current_question_index as number) ?? 0) >=
    (((session?.quiz as { questions?: unknown[] })?.questions?.length ?? 1) - 1);
  const revealCountdown = revealCountdownLabel(revealSecondsLeft, isLastQuestion);
  // Class-wide totals come from Phoenix's per-option counts: a player's
  // current_answers holds only their own row (see lib/game/reveal-totals.ts).
  const reveal = revealTotals(currentQuestion?.answers, currentAnswers, isHost);
  const answerCounts = reveal.answerCounts;

  const startGame = async () => {
    if (commandUnknown) return;
    if (
      !isHost ||
      gameStatus !== "waiting" ||
      !(session as { quiz?: { questions?: unknown[] } })?.quiz?.questions?.length
    ) {
      return;
    }

    const isCurrentCommand = beginCommand();
    try {
      if (!hostSession?.hostToken) {
        throw new Error("Host session is invalid.");
      }

      const payload = { host_token: hostSession.hostToken };
      const response = await executePhoenixGameCommand<{ session?: Record<string, unknown> }>({
        connected: phoenixChannelConnected,
        event: "host:start",
        payload,
        sendSocketCommand: sendPhoenixCommand,
        sendRestCommand: () => startPhoenixSession(pin, hostSession.hostToken),
      });
      if (!isCurrentCommand()) return;
      if (response?.session) applySessionSnapshot(response.session);
    } catch (startError) {
      if (!isCurrentCommand()) return;
      console.error("Error starting game:", startError);
      if (hasGameErrorReason(startError, "not_host", "invalid_host_session")) {
        clearHostSession(pin);
        setHostSession(null);
        setError("Your host session expired. Return to host and launch the game again.");
      } else {
        setCommandUnknown(true);
        setNotice("Start is not confirmed. Checking game status without resubmitting.");
        await loadSession();
      }
    }
  };

  const markReady = async () => {
    if (!playerSession?.playerId || !playerSession.playerToken || gameStatus !== "waiting") return;

    const isCurrentCommand = beginCommand();
    try {
      const payload = {
        player_id: playerSession.playerId,
        player_token: playerSession.playerToken,
      };
      const response = await executePhoenixGameCommand<{ session?: Record<string, unknown> }>({
        connected: phoenixChannelConnected,
        event: "player:ready",
        payload,
        sendSocketCommand: sendPhoenixCommand,
        sendRestCommand: () => readyPhoenixSession(pin, payload),
      });
      if (!isCurrentCommand()) return;
      if (response.session) applySessionSnapshot(response.session);
    } catch (readyError) {
      if (!isCurrentCommand()) return;
      console.error("Error marking player ready:", readyError);
      setNotice("Could not update your ready status. Please try again.");
    }
  };

  const goToNextQuestion = async () => {
    if (commandUnknown) return;
    if (
      !isHost ||
      gameStatus !== "reveal" ||
      !(session as { quiz?: { questions?: unknown[] } })?.quiz?.questions?.length
    ) {
      return;
    }

    const isCurrentCommand = beginCommand();
    try {
      if (!hostSession?.hostToken) {
        throw new Error("Host session is invalid.");
      }

      const payload = { host_token: hostSession.hostToken };
      const response = await executePhoenixGameCommand<{ session?: Record<string, unknown> }>({
        connected: phoenixChannelConnected,
        event: "host:advance",
        payload,
        sendSocketCommand: sendPhoenixCommand,
        sendRestCommand: () => advancePhoenixSession(pin, hostSession.hostToken),
      });
      if (!isCurrentCommand()) return;
      if (response?.session) applySessionSnapshot(response.session);
    } catch (advanceError) {
      if (!isCurrentCommand()) return;
      console.error("Error advancing game:", advanceError);
      if (hasGameErrorReason(advanceError, "not_host", "invalid_host_session")) {
        clearHostSession(pin);
        setHostSession(null);
        setError("Your host session expired. Return to host and relaunch the session.");
      } else {
        setCommandUnknown(true);
        setNotice("The next round is not confirmed. Checking game status without resubmitting.");
        await loadSession();
      }
    }
  };

  const submitAnswer = async (answer: { id: string }) => {
    if (
      !session ||
      !currentQuestion ||
      !currentPlayer ||
      !playerSession?.playerToken ||
      selectedAnswer ||
      submittingAnswer ||
      commandUnknown ||
      timeLeft <= 0
    ) {
      return;
    }

    setSubmittingAnswer(true);
    const isCurrentCommand = beginCommand();
    setNotice(null);
    setSelectedAnswer(answer.id);

    // Don't show correct/wrong flash on click — Phoenix strips is_correct during "active"
    // phase for security, so fullAnswer.is_correct is always undefined here.
    // Correct/wrong feedback fires in the reveal-phase useEffect once Phoenix sends the result.

    const questionStartedAt = (session as { question_started_at?: string }).question_started_at;
    const questionStart = questionStartedAt
      ? new Date(questionStartedAt).getTime()
      : Date.now();
    const responseTimeMs = Math.max(Date.now() - questionStart, 0);
    try {
      const payload = {
        player_id: currentPlayer.id,
        player_token: playerSession.playerToken,
        answer_id: answer.id,
        response_time_ms: responseTimeMs,
      };
      const response = await executePhoenixGameCommand<{ session?: Record<string, unknown> }>({
        connected: phoenixChannelConnected,
        event: "player:answer",
        payload,
        sendSocketCommand: sendPhoenixCommand,
        sendRestCommand: () => answerPhoenixSession(pin, payload),
      });
      if (!isCurrentCommand()) return;
      if (response?.session) applySessionSnapshot(response.session);
    } catch (answerError) {
      if (!isCurrentCommand()) return;
      console.error("Error submitting answer:", answerError);
      if (shouldDiscardPlayerSession(answerError)) {
        clearPlayerSession(pin);
        setPlayerSession(null);
        setNotice("Your player session expired. Rejoin the game from the PIN screen.");
      } else if (hasGameErrorReason(answerError, "already_answered")) {
        setNotice("Your answer is already locked in.");
      } else if (hasGameErrorReason(answerError, "answer_window_closed")) {
        setNotice("Time is up for this question.");
      } else {
        setCommandUnknown(true);
        setNotice("Your answer is not confirmed. Checking game status without resubmitting.");
      }
      await loadSession();
    } finally {
      if (isCurrentCommand()) setSubmittingAnswer(false);
    }
  };

  const reconciliationControl = commandUnknown ? (
    <div className="game-notice">
      <button className="btn btn-secondary" onClick={() => void loadSession()}>Check game status</button>
    </div>
  ) : null;

  if (loading) return <GameLoadingPanel />;

  if (error) return <GameErrorPanel error={error} pin={pin} />;

  if (gameStatus === "waiting") {
    const joinUrl = gameJoinUrl(pin);
    const readyCount = readyPlayers.size;
    return (
      <>
        <WaitingLobbyPanel
          pin={pin}
          joinUrl={joinUrl}
          notice={notice}
          players={players}
          readyPlayers={readyPlayers}
          readyCount={readyCount}
          isHost={isHost}
          hostToken={hostSession?.hostToken ?? null}
          currentPlayer={currentPlayer}
          playerSessionReady={playerSessionReady}
          amReady={amReady}
          gameMode={gameMode}
          roomPolicy={typeof session?.room_policy === "string" ? session.room_policy : "no_bots"}
          onReady={() => void markReady()}
          onStart={() => void startGame()}
        />
        {reconciliationControl}
        {gameMode === "survival" && (
          <div className="container"><div className="game-mode-lobby-badge game-mode-lobby-badge--survival">
            <span>💀 Survival Mode</span>
            <span className="game-mode-lobby-desc">One wrong answer and you&apos;re out!</span>
          </div></div>
        )}
        {gameMode === "team" && (
          <div className="container"><div className="game-mode-lobby-badge game-mode-lobby-badge--team">
            <span>👥 Team Battle</span>
            <span className="game-mode-lobby-desc">Teams will be auto-assigned when the game starts</span>
          </div></div>
        )}
      </>
    );
  }

  if (gameStatus === "active" && currentQuestion) {
    return (
      <div className="container game-container play-focus">

        <GameNotice notice={notice} />
        {reconciliationControl}
        <GameProgressBar currentIndex={currentIndex} totalQuestions={totalQuestions} compact />

        <div key={questionKey} className="card game-question-card game-question-card--active game-question-enter">
          <div className="game-question-header">
            <span className="game-question-label">
              {currentQuestionIndexLabel(session)}
            </span>
            {!isEliminated && (
              <CountdownRing timeLeft={timeLeft} total={currentQuestion.time_limit ?? 20} className={timeLeft <= 5 ? "game-timer is-critical" : "game-timer is-normal"} />
            )}
          </div>
          <h2 className="font-display game-question-title">
            {currentQuestion.text}
          </h2>
          <QuestionMedia question={currentQuestion} />
        </div>

        {/* Feature 9: Host controls */}
        {isHost && (
          <div className="game-host-controls">
            <button
              onClick={() => { void revealCurrentQuestion(); }}
              className="btn btn-secondary btn-compact game-skip-btn"
            >
              ⏭ Skip Question
            </button>
          </div>
        )}

        {isHost && (
          <ActiveHostDashboard
            currentAnswers={currentAnswers}
            players={players}
            currentQuestion={currentQuestion}
            timeLeft={timeLeft}
            gameMode={gameMode}
            teams={teams}
            teamAssignments={teamAssignments}
            aliveCount={aliveCount}
            showResults={!currentPlayer}
          />
        )}
        {!playerSessionReady || !currentPlayer ? (
          !isHost && <SpectatorPanel />
        ) : isEliminated ? (
          <SurvivalStatusBar
            aliveCount={aliveCount}
            totalPlayers={players.length}
            eliminated={eliminated}
            myPlayerId={playerSession?.playerId ?? null}
          />
        ) : (
          <PlayerAnswerGrid
            currentQuestion={currentQuestion}
            selectedAnswer={selectedAnswer}
            submittingAnswer={submittingAnswer}
            answerAccepted={currentAnswers.some(answer => answer.player_id === currentPlayer?.id)}
            timeLeft={timeLeft}
            myTeam={myTeamId && teams[myTeamId] ? teams[myTeamId] : null}
            onSubmit={(answer) => void submitAnswer(answer)}
          />
        )}
        {/* Survival: show alive count to all players */}
        {gameMode === "survival" && !isEliminated && (
          <SurvivalStatusBar
            aliveCount={aliveCount}
            totalPlayers={players.length}
            eliminated={eliminated}
            myPlayerId={playerSession?.playerId ?? null}
          />
        )}
        {/* Team Battle: show team scores */}
        {gameMode === "team" && Object.keys(teams).length > 0 && (
          <TeamScoreBar teams={teams} myTeamId={myTeamId} />
        )}
      </div>
    );
  }

  if (gameStatus === "reveal" && currentQuestion) {
    return (
      <div className="container game-container play-focus">
        {/* Set when Phoenix confirms the result, so they belong on the reveal screen. */}
        {answerFeedback && (
          <div className={`game-feedback-overlay ${answerFeedback === "correct" ? "is-correct" : "is-wrong"}`} role="status">
            <div className="game-feedback-icon" aria-label={answerFeedback === "correct" ? "Correct" : "Wrong"}>{answerFeedback === "correct" ? "✅" : "❌"}</div>
          </div>
        )}
        {scorePop !== null && (
          <div className="game-score-pop" aria-live="polite">+{scorePop.toLocaleString()} pts</div>
        )}
        <GameNotice notice={notice} />
        {reconciliationControl}
        <GameProgressBar currentIndex={currentIndex} totalQuestions={totalQuestions} compact />
        <div className="card game-question-card">
          <h2 className="font-display game-question-title">
            {isPoll ? "Poll Results — unscored" : "Answer Reveal"}
          </h2>
          <p className="game-question-text">{currentQuestion.text}</p>
          {/* Feature 10: Question breakdown (host only — players only receive their own answer) */}
          <RevealStatsLine
            isPoll={isPoll}
            isHost={reveal.classWide}
            correctCount={reveal.correct}
            totalAnswered={reveal.total}
          />
          <QuestionMedia question={currentQuestion} maxHeight={200} margin="0" />

          {ownAnswer && (
            <div
              className={isPoll ? "game-own-answer" : ownAnswer.is_correct ? "game-own-answer is-correct" : "game-own-answer is-incorrect"}
            >
              <strong>{getAnswerFeedback(currentQuestion.question_type, ownAnswer.is_correct)}</strong>{" "}
              You earned {ownAnswer.points_awarded ?? 0} points.
              {(() => { const myRt = currentAnswers.find(a => a.player_id === playerSession?.playerId) as any; return myRt?.response_time_ms ? <span className="game-response-time">Answered in {(myRt.response_time_ms / 1000).toFixed(1)}s ⚡</span> : null; })()}
              {(playerStreaks[playerSession?.playerId ?? ''] ?? 0) >= 2 && <div className="game-streak">🔥 {playerStreaks[playerSession?.playerId ?? '']} in a row!</div>}
            </div>
          )}

          {revealCountdown && (
            <p className="game-reveal-countdown" role="status" aria-live="polite">{revealCountdown}</p>
          )}

          <AnswerRevealList
            answerCounts={answerCounts}
            showCounts={reveal.classWide}
            ownAnswerId={ownAnswer?.answer_id ?? null}
          />

          {/* Mode-specific reveal panels */}
          {gameMode === "survival" && (
            <>
              <SurvivalStatusBar
                aliveCount={aliveCount}
                totalPlayers={players.length}
                eliminated={eliminated}
                myPlayerId={playerSession?.playerId ?? null}
              />
              {eliminated.length > 0 && (
                <div className="survival-eliminated-list">
                  <span className="survival-eliminated-list-label">💨 Eliminated:</span>
                  {players
                    .filter(p => eliminated.includes(p.id))
                    .map(p => (
                      <span key={p.id} className="survival-eliminated-chip">
                        {p.avatar || "🎮"} {p.nickname}
                      </span>
                    ))}
                </div>
              )}
            </>
          )}
          {gameMode === "team" && Object.keys(teams).length > 0 ? (
            <TeamLeaderboard teams={teams} players={players} teamAssignments={teamAssignments} myTeamId={myTeamId} />
          ) : (
            <LeaderboardList
              leaderboard={leaderboard}
              playerStreaks={playerStreaks}
              playerAchievements={playerAchievements}
              playerCorrectCounts={playerCorrectCounts}
              totalQuestions={scoredQuestions}
            />
          )}
        </div>

        {isHost && (
          <div className="game-next-area">
            <button onClick={() => void goToNextQuestion()} className="btn btn-primary btn-lg">
              {isLastQuestion ? "Finish Game" : "Next Question"}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <GameFinishedPanel
      notice={notice}
      pin={pin}
      leaderboard={leaderboard}
      isHost={isHost}
      session={session}
      playerAchievements={playerAchievements}
      playerCorrectCounts={playerCorrectCounts}
      totalQuestions={scoredQuestions}
      aiSummary={aiSummary}
      aiSummaryLoading={aiSummaryLoading}
      onGenerateAiSummary={() => void generateAiSummary()}
      gameMode={gameMode}
      teams={teams}
      teamAssignments={teamAssignments}
      eliminated={eliminated}
      myTeamId={myTeamId}
      currentPlayerId={playerSession?.playerId ?? null}
      missedQuestions={missedQuestions}
      questionHistory={questionHistory}
      onPlayAgain={() => {
        const quizId = (session as any)?.quiz_id ?? (session as any)?.quiz?.id;
        router.push(quizId ? `/host?quiz=${quizId}` : '/host');
      }}
    />
  );
}

function currentQuestionIndexLabel(session: Record<string, unknown> | null) {
  const index = ((session?.current_question_index as number) ?? 0) + 1;
  const total = (session?.quiz as { questions?: unknown[] })?.questions?.length ?? 0;
  return `Question ${index} of ${total}`;
}
