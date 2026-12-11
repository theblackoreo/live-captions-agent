/**
 * Transcript state for a voice conversation with live captions.
 *
 * Final messages come from `onMessage`. While the user is still speaking, the
 * server can also send `tentative_user_transcript` events (enable them in the
 * agent's client events): each one carries the whole interim text of the
 * current turn so far, which can still change. We show that as a "ghost"
 * bubble and replace it with the final transcript when the turn ends.
 *
 * The reducer is pure, so React can safely replay it (StrictMode does).
 */

export type Speaker = "user" | "agent";

export interface TranscriptEntry {
  /** Unique within the transcript; usable as a React key. */
  id: string;
  speaker: Speaker;
  text: string;
  eventId?: number;
}

export interface TranscriptState {
  entries: TranscriptEntry[];
  /** Interim text of the user's current turn, or null when there is none. */
  live: { text: string; eventId: number } | null;
  /**
   * The newest user turn that has ended (final transcript, agent started
   * speaking, or call ended). Interim text for it or for older turns is stale.
   */
  lastClosedTurn: number;
}

export type TranscriptAction =
  | { type: "tentative"; text: string; eventId: number }
  | { type: "final"; speaker: Speaker; text: string; eventId?: number }
  | { type: "agent-correction"; eventId: number; text: string }
  | { type: "turn-ended" }
  | { type: "reset" };

export const initialTranscript: TranscriptState = {
  entries: [],
  live: null,
  lastClosedTurn: -1,
};

function closeLiveTurn(state: TranscriptState): TranscriptState {
  if (!state.live) return state;
  return {
    ...state,
    live: null,
    lastClosedTurn: Math.max(state.lastClosedTurn, state.live.eventId),
  };
}

export function transcriptReducer(
  state: TranscriptState,
  action: TranscriptAction
): TranscriptState {
  switch (action.type) {
    case "tentative": {
      // Interim text for a turn that has already ended, or for an older turn
      // than the one on screen, arrived late: ignore it.
      if (action.eventId <= state.lastClosedTurn) return state;
      if (state.live && action.eventId < state.live.eventId) return state;

      const text = action.text.trim();
      if (!text) {
        return state.live?.eventId === action.eventId
          ? { ...state, live: null }
          : state;
      }
      if (state.live?.text === text && state.live.eventId === action.eventId) {
        return state;
      }
      return { ...state, live: { text, eventId: action.eventId } };
    }

    case "final": {
      const text = action.text.trim();
      const last = state.entries.at(-1);
      const isResend =
        last !== undefined &&
        last.speaker === action.speaker &&
        last.eventId === action.eventId &&
        last.text === text;

      const entries =
        text && !isResend
          ? [
              ...state.entries,
              {
                // The entry count keeps ids unique even when one turn sends
                // several messages with the same event_id.
                id: `${action.speaker}-${action.eventId ?? "local"}-${state.entries.length}`,
                speaker: action.speaker,
                text,
                eventId: action.eventId,
              },
            ]
          : state.entries;

      if (action.speaker !== "user") {
        return entries === state.entries ? state : { ...state, entries };
      }

      // The user's final transcript ends their turn. It only replaces the
      // interim text if that text belongs to this turn or an older one: the
      // user may already be speaking again.
      const closes =
        action.eventId === undefined ||
        !state.live ||
        state.live.eventId <= action.eventId;
      const lastClosedTurn = Math.max(
        state.lastClosedTurn,
        action.eventId ?? state.live?.eventId ?? -1
      );
      return {
        entries,
        live: closes ? null : state.live,
        lastClosedTurn,
      };
    }

    case "agent-correction": {
      // After an interruption the server sends the part of the response that
      // was actually spoken. Update the latest agent message of that turn.
      const index = state.entries.findLastIndex(
        entry => entry.speaker === "agent" && entry.eventId === action.eventId
      );
      const text = action.text.trim();
      if (index === -1 || !text || state.entries[index].text === text) {
        return state;
      }
      const entries = state.entries.slice();
      entries[index] = { ...entries[index], text };
      return { ...state, entries };
    }

    case "turn-ended":
      // The agent started speaking or the call ended: the user's turn is over
      // even if no final transcript was produced.
      return closeLiveTurn(state);

    case "reset":
      return initialTranscript;
  }
}

/**
 * Pulls the interim transcript out of a raw incoming event, so the app works
 * with SDK versions that don't have a dedicated callback for it yet.
 */
export function readTentativeTranscript(
  event: unknown
): { text: string; eventId: number } | null {
  if (typeof event !== "object" || event === null) return null;
  const { type, tentative_user_transcription_event: payload } = event as {
    type?: unknown;
    tentative_user_transcription_event?: {
      user_transcript?: unknown;
      event_id?: unknown;
    };
  };
  if (type !== "tentative_user_transcript" || !payload) return null;
  if (
    typeof payload.user_transcript !== "string" ||
    typeof payload.event_id !== "number"
  ) {
    return null;
  }
  return { text: payload.user_transcript, eventId: payload.event_id };
}
