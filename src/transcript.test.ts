import { describe, expect, it } from "vitest";
import {
  initialTranscript,
  readTentativeTranscript,
  transcriptReducer,
  type TranscriptAction,
  type TranscriptState,
} from "./transcript";

function run(actions: TranscriptAction[], state = initialTranscript) {
  return actions.reduce<TranscriptState>(transcriptReducer, state);
}

const texts = (state: TranscriptState) =>
  state.entries.map(entry => `${entry.speaker}: ${entry.text}`);

describe("transcriptReducer", () => {
  it("shows the latest interim text of the user's turn", () => {
    const state = run([
      { type: "tentative", text: "the quick", eventId: 4 },
      { type: "tentative", text: "the quick brown fox", eventId: 4 },
    ]);

    expect(state.live).toEqual({ text: "the quick brown fox", eventId: 4 });
    expect(state.entries).toEqual([]);
  });

  it("replaces the interim text with the final transcript", () => {
    const state = run([
      { type: "tentative", text: "the quick brown fo", eventId: 4 },
      { type: "final", speaker: "user", text: "The quick brown fox.", eventId: 4 },
    ]);

    expect(state.live).toBeNull();
    expect(texts(state)).toEqual(["user: The quick brown fox."]);
  });

  it("ignores interim text from an older turn that arrives late", () => {
    const state = run([
      { type: "tentative", text: "second turn", eventId: 6 },
      { type: "tentative", text: "first turn, late", eventId: 5 },
    ]);

    expect(state.live).toEqual({ text: "second turn", eventId: 6 });
  });

  it("does not bring back interim text after the turn's final transcript", () => {
    const state = run([
      { type: "tentative", text: "the quick brown", eventId: 4 },
      { type: "final", speaker: "user", text: "The quick brown.", eventId: 4 },
      { type: "tentative", text: "the quick brown", eventId: 4 },
    ]);

    expect(state.live).toBeNull();
  });

  it("keeps a newer turn's interim text when an older turn's final arrives", () => {
    const state = run([
      { type: "tentative", text: "and also", eventId: 6 },
      { type: "final", speaker: "user", text: "First question.", eventId: 5 },
    ]);

    expect(state.live).toEqual({ text: "and also", eventId: 6 });
    expect(texts(state)).toEqual(["user: First question."]);
  });

  it("ends the user's turn when the agent starts speaking or the call ends", () => {
    const state = run([
      { type: "tentative", text: "umm", eventId: 7 },
      { type: "turn-ended" },
      { type: "tentative", text: "umm", eventId: 7 },
    ]);

    expect(state.live).toBeNull();
  });

  it("keeps the user's interim text when an agent message arrives", () => {
    const state = run([
      { type: "tentative", text: "wait, actually", eventId: 9 },
      { type: "final", speaker: "agent", text: "Sure!", eventId: 8 },
    ]);

    expect(state.live).toEqual({ text: "wait, actually", eventId: 9 });
    expect(texts(state)).toEqual(["agent: Sure!"]);
  });

  it("gives every entry a unique id, even within one turn", () => {
    const state = run([
      { type: "final", speaker: "agent", text: "Let me check that.", eventId: 12 },
      { type: "final", speaker: "agent", text: "It's sunny today.", eventId: 12 },
    ]);

    const ids = state.entries.map(entry => entry.id);
    expect(new Set(ids).size).toBe(2);
    expect(texts(state)).toEqual([
      "agent: Let me check that.",
      "agent: It's sunny today.",
    ]);
  });

  it("ignores a resent message", () => {
    const state = run([
      { type: "final", speaker: "agent", text: "Hello!", eventId: 1 },
      { type: "final", speaker: "agent", text: "Hello!", eventId: 1 },
    ]);

    expect(texts(state)).toEqual(["agent: Hello!"]);
  });

  it("shortens an agent message to what was spoken before an interruption", () => {
    const state = run([
      { type: "final", speaker: "agent", text: "Hi!", eventId: 2 },
      {
        type: "final",
        speaker: "agent",
        text: "Sure, there are three options. The first one is",
        eventId: 3,
      },
      { type: "agent-correction", eventId: 3, text: "Sure, there are" },
    ]);

    expect(texts(state)).toEqual(["agent: Hi!", "agent: Sure, there are"]);
  });

  it("ignores a correction for a message it doesn't have", () => {
    const before = run([
      { type: "final", speaker: "agent", text: "Hi!", eventId: 2 },
    ]);

    expect(
      transcriptReducer(before, {
        type: "agent-correction",
        eventId: 99,
        text: "Hi",
      })
    ).toBe(before);
  });

  it("drops empty interim and final text", () => {
    const state = run([
      { type: "tentative", text: "hello", eventId: 1 },
      { type: "tentative", text: "   ", eventId: 1 },
      { type: "final", speaker: "user", text: "", eventId: 1 },
    ]);

    expect(state.live).toBeNull();
    expect(state.entries).toEqual([]);
  });

  it("returns the same state for a repeated interim event", () => {
    const first = run([{ type: "tentative", text: "hello", eventId: 1 }]);

    expect(
      transcriptReducer(first, { type: "tentative", text: "hello", eventId: 1 })
    ).toBe(first);
  });

  it("is pure: replaying an action gives an equal state", () => {
    const state = run([{ type: "tentative", text: "hi", eventId: 1 }]);
    const action: TranscriptAction = {
      type: "final",
      speaker: "user",
      text: "Hi.",
    };

    expect(transcriptReducer(state, action)).toEqual(
      transcriptReducer(state, action)
    );
  });

  it("resets to an empty transcript", () => {
    const state = run([
      { type: "final", speaker: "agent", text: "Hi!", eventId: 1 },
      { type: "reset" },
    ]);

    expect(state).toEqual(initialTranscript);
  });
});

describe("readTentativeTranscript", () => {
  it("reads the interim text from a tentative_user_transcript event", () => {
    expect(
      readTentativeTranscript({
        type: "tentative_user_transcript",
        tentative_user_transcription_event: {
          user_transcript: "the quick",
          event_id: 3,
        },
      })
    ).toEqual({ text: "the quick", eventId: 3 });
  });

  it.each([
    null,
    "text",
    { type: "user_transcript", user_transcription_event: {} },
    { type: "tentative_user_transcript" },
    {
      type: "tentative_user_transcript",
      tentative_user_transcription_event: { user_transcript: 1, event_id: 3 },
    },
  ])("ignores anything else (%j)", event => {
    expect(readTentativeTranscript(event)).toBeNull();
  });
});
