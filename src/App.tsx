import { ConversationProvider, useConversation } from "@elevenlabs/react";
import { useEffect, useReducer, useRef, useState } from "react";
import {
  initialTranscript,
  readTentativeTranscript,
  transcriptReducer,
} from "./transcript";

type ConnectionType = "websocket" | "webrtc";

interface Health {
  pingMs: number | null;
  vadScore: number;
  contextTokens: number | null;
  contextLimitTokens: number | null;
}

const initialHealth: Health = {
  pingMs: null,
  vadScore: 0,
  contextTokens: null,
  contextLimitTokens: null,
};

export function App() {
  return (
    <ConversationProvider>
      <LiveCaptionsAgent />
    </ConversationProvider>
  );
}

function LiveCaptionsAgent() {
  const [agentId, setAgentId] = useState(
    () => import.meta.env.VITE_AGENT_ID ?? ""
  );
  const [connectionType, setConnectionType] =
    useState<ConnectionType>("websocket");
  const [transcript, dispatch] = useReducer(
    transcriptReducer,
    initialTranscript
  );
  const [health, setHealth] = useState(initialHealth);
  const [error, setError] = useState<string | null>(null);
  const [liveEventsSeen, setLiveEventsSeen] = useState(0);

  const conversation = useConversation({
    onMessage: ({ role, message, event_id }) =>
      dispatch({ type: "final", speaker: role, text: message, eventId: event_id }),
    // `@elevenlabs/react` doesn't have a dedicated callback for interim user
    // transcripts yet (elevenlabs/packages#1266 adds onTentativeUserTranscript),
    // so read them from the raw incoming events.
    onIncomingEvent: event => {
      const tentative = readTentativeTranscript(event);
      if (tentative) {
        setLiveEventsSeen(count => count + 1);
        dispatch({ type: "tentative", ...tentative });
      }
    },
    onModeChange: ({ mode }) => {
      if (mode === "speaking") dispatch({ type: "turn-ended" });
    },
    onAgentResponseCorrection: ({ event_id, corrected_agent_response }) =>
      dispatch({
        type: "agent-correction",
        eventId: event_id,
        text: corrected_agent_response,
      }),
    onDisconnect: () => {
      dispatch({ type: "turn-ended" });
      setHealth(current => ({ ...current, vadScore: 0, pingMs: null }));
    },
    onVadScore: ({ vadScore }) =>
      setHealth(current => ({ ...current, vadScore })),
    onPing: ({ ping_ms }) =>
      setHealth(current => ({ ...current, pingMs: ping_ms ?? null })),
    onContextUsage: ({ context_tokens, context_limit_tokens }) =>
      setHealth(current => ({
        ...current,
        contextTokens: context_tokens,
        contextLimitTokens: context_limit_tokens,
      })),
    onError: message => setError(message),
  });

  const { status, isSpeaking } = conversation;
  // Anything but "disconnected" (including "error") still has a session to end.
  const active = status !== "disconnected";

  const start = async () => {
    setError(null);
    dispatch({ type: "reset" });
    setHealth(initialHealth);
    setLiveEventsSeen(0);
    try {
      // Ask for the microphone up front for a clearer error, then release it:
      // the SDK opens its own stream.
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(track => track.stop());
      conversation.startSession({ agentId: agentId.trim(), connectionType });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Microphone access was denied"
      );
    }
  };

  return (
    <main className="app">
      <header>
        <h1>Live captions agent</h1>
        <p className="subtitle">
          See your words while you speak, before the agent answers.
        </p>
      </header>

      <section className="controls">
        <label>
          Agent ID
          <input
            value={agentId}
            onChange={event => setAgentId(event.target.value)}
            placeholder="agent_..."
            disabled={active}
          />
        </label>
        <label>
          Connection
          <select
            value={connectionType}
            onChange={event =>
              setConnectionType(event.target.value as ConnectionType)
            }
            disabled={active}
          >
            <option value="websocket">WebSocket</option>
            <option value="webrtc">WebRTC</option>
          </select>
        </label>
        {active ? (
          <button onClick={() => conversation.endSession()}>End call</button>
        ) : (
          <button onClick={start} disabled={!agentId.trim()}>
            Start call
          </button>
        )}
      </section>

      {error && <p className="error">{error}</p>}

      <HealthBar
        status={status}
        isSpeaking={isSpeaking}
        health={health}
        liveEventsSeen={liveEventsSeen}
      />

      <Transcript transcript={transcript} />
    </main>
  );
}

function HealthBar({
  status,
  isSpeaking,
  health,
  liveEventsSeen,
}: {
  status: string;
  isSpeaking: boolean;
  health: Health;
  liveEventsSeen: number;
}) {
  const contextShare =
    health.contextTokens !== null && health.contextLimitTokens
      ? health.contextTokens / health.contextLimitTokens
      : null;

  return (
    <section className="health" aria-label="Connection health">
      <Stat label="Status" value={status === "connected" ? (isSpeaking ? "agent speaking" : "listening") : status} />
      <Stat
        label="Latency"
        value={health.pingMs !== null ? `${Math.round(health.pingMs)} ms` : "–"}
        warn={health.pingMs !== null && health.pingMs > 300}
      />
      <div className="stat">
        <span className="label">Voice activity</span>
        <meter min={0} max={1} value={health.vadScore} />
      </div>
      <Stat
        label="Context used"
        value={
          contextShare !== null
            ? `${(contextShare * 100).toFixed(1)}%`
            : "–"
        }
        warn={contextShare !== null && contextShare > 0.8}
      />
      <Stat label="Live caption events" value={String(liveEventsSeen)} />
    </section>
  );
}

function Stat({
  label,
  value,
  warn = false,
}: {
  label: string;
  value: string;
  warn?: boolean;
}) {
  return (
    <div className={warn ? "stat warn" : "stat"}>
      <span className="label">{label}</span>
      <span className="value">{value}</span>
    </div>
  );
}

function Transcript({
  transcript,
}: {
  transcript: ReturnType<typeof transcriptReducer>;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);

  // Follow new text only while the reader is already at the bottom, so
  // scrolling back to read earlier turns isn't interrupted.
  useEffect(() => {
    const onScroll = () => {
      const { scrollY, innerHeight } = window;
      followRef.current =
        scrollY + innerHeight >= document.documentElement.scrollHeight - 80;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (followRef.current) {
      endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
    }
  }, [transcript]);

  if (transcript.entries.length === 0 && !transcript.live) {
    return (
      <p className="empty">
        Start a call and say something. Your words appear here as you speak.
      </p>
    );
  }

  return (
    <section className="transcript">
      {/* Only finished messages are announced; interim text changes too often. */}
      <div aria-live="polite" aria-relevant="additions">
        {transcript.entries.map(entry => (
          <p key={entry.id} className={`bubble ${entry.speaker}`}>
            {entry.text}
          </p>
        ))}
      </div>
      {transcript.live && (
        <p
          className="bubble user live"
          aria-live="off"
          aria-label="What you are saying"
        >
          {transcript.live.text}
          <span className="cursor" aria-hidden="true" />
        </p>
      )}
      <div ref={endRef} />
    </section>
  );
}
