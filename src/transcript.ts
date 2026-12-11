/**
 * Transcript state for a voice conversation with live captions.
 *
 * Final messages come from `onMessage`. While the user is still speaking, the
 * server can also send `tentative_user_transcript` events (enable them in the
 * agent's client events): each one carries the whole interim text of the
 * current turn so far, which can still change. We show that as a "ghost"
 * bubble and replace it with the final transcript when it arrives.
 */

export type Speaker = "user" | "agent";

export interface TranscriptEntry {
  id: string;
  speaker: Speaker;
  text: string;
}

export interface TranscriptState {
  entries: TranscriptEntry[];
  /** Interim text of the user's current turn, or null when there is none. */
  live: { text: string; eventId: number } | null;
}

export type TranscriptAction =
  | { type: "tentative"; text: string; eventId: number }
  | { type: "final"; speaker: Speaker; text: string; eventId?: number }
  | { type: "agent-started" }
  | { type: "reset" };

export const initialTranscript: TranscriptState = { entries: [], live: null };

let fallbackId = 0;

export function transcriptReducer(
  state: TranscriptState,
  action: TranscriptAction
): TranscriptState {
  switch (action.type) {
    case "tentative": {
      const text = action.text.trim();
      // An older turn's interim text can arrive late; never let it replace a
      // newer one.
      if (state.live && action.eventId < state.live.eventId) {
        return state;
      }
      if (!text) {
        return state.live ? { ...state, live: null } : state;
      }
      if (state.live?.text === text && state.live.eventId === action.eventId) {
        return state;
      }
      return { ...state, live: { text, eventId: action.eventId } };
    }
    case "final": {
      const text = action.text.trim();
      const id =
        action.eventId !== undefined
          ? `${action.speaker}-${action.eventId}`
          : `${action.speaker}-local-${++fallbackId}`;
      const entries = text
        ? [...state.entries, { id, speaker: action.speaker, text }]
        : state.entries;
      // The user's final transcript supersedes the interim one.
      const live = action.speaker === "user" ? null : state.live;
      return { entries, live };
    }
    case "agent-started":
      // If the agent starts talking, the user's turn is over even if no final
      // transcript was produced (for example, nothing intelligible was said).
      return state.live ? { ...state, live: null } : state;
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
