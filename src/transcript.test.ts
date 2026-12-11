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
    expect(state.entries).toEqual([
      { id: "user-4", speaker: "user", text: "The quick brown fox." },
    ]);
  });

  it("ignores interim text from an older turn that arrives late", () => {
    const state = run([
      { type: "tentative", text: "second turn", eventId: 6 },
      { type: "tentative", text: "first turn, late", eventId: 5 },
    ]);

    expect(state.live).toEqual({ text: "second turn", eventId: 6 });
  });

  it("clears the interim text when the agent starts speaking", () => {
    const state = run([
      { type: "tentative", text: "umm", eventId: 7 },
      { type: "agent-started" },
    ]);

    expect(state.live).toBeNull();
  });

  it("keeps the user's interim text when an agent message arrives", () => {
    const state = run([
      { type: "tentative", text: "wait, actually", eventId: 9 },
      { type: "final", speaker: "agent", text: "Sure!", eventId: 8 },
    ]);

    expect(state.live).toEqual({ text: "wait, actually", eventId: 9 });
    expect(state.entries).toHaveLength(1);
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
    const second = transcriptReducer(first, {
      type: "tentative",
      text: "hello",
      eventId: 1,
    });

    expect(second).toBe(first);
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
