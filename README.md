# Live captions agent

A small voice agent built on [ElevenLabs Agents](https://elevenlabs.io/docs/eleven-agents/overview) and [`@elevenlabs/react`](https://www.npmjs.com/package/@elevenlabs/react) that shows **what you are saying while you are still saying it**, the way dictation apps and ChatGPT voice do, instead of waiting for your whole turn to end.

It also shows the health of the call: latency, voice activity and how much of the LLM context window the conversation has used.

![Screenshot](docs/screenshot.png)

## Why

In a voice conversation, the final user transcript only arrives after the agent's turn detection decides you have finished speaking. For a few seconds the screen shows nothing, which breaks the rhythm of the conversation. People have asked for live, word-by-word captions ([elevenlabs/packages#765](https://github.com/elevenlabs/packages/issues/765)).

The Agents WebSocket already has a `tentative_user_transcript` event carrying the interim transcript of the current turn. This app turns it into a "ghost" bubble that updates as you talk and is replaced by the final transcript when your turn ends.

## Run it

1. Create an agent in the [ElevenLabs dashboard](https://elevenlabs.io/app/agents) and make it public (or see [Private agents](#private-agents)).
2. In the agent's settings, find **Client events** (on the Advanced tab at the time of writing) and enable at least:
   - `tentative_user_transcript` (the live captions)
   - `user_transcript` and `agent_response` (the final messages)
   - optionally `vad_score`, `ping` and `context_usage` for the health bar.
3. Then:

```sh
cp .env.example .env.local   # and set VITE_AGENT_ID
pnpm install
pnpm dev
```

Open the printed URL, allow the microphone and press **Start call**. You can also paste an agent ID into the page.

The **Live caption events** counter shows how many interim transcripts arrived. If it stays at 0 while you speak, check the client events above, or try the other connection type: a report on #765 saw none over WebRTC.

## How it works

- [`src/transcript.ts`](src/transcript.ts) is a small, framework-free reducer: interim text for the current turn (keyed by `event_id`, so a late event from an older turn can't overwrite a newer one), final messages (applying `agent_response_correction` when you interrupt the agent), and closing your turn when the agent starts speaking or the call ends, so late interim events for a finished turn are dropped. It is unit-tested in [`src/transcript.test.ts`](src/transcript.test.ts).
- [`src/App.tsx`](src/App.tsx) wires it to `useConversation`. `@elevenlabs/react` 1.26 has no dedicated callback for interim transcripts, so the app reads them from `onIncomingEvent`. [elevenlabs/packages#1266](https://github.com/elevenlabs/packages/pull/1266) proposes a typed `onTentativeUserTranscript` callback; once it ships, the wiring becomes:

```tsx
useConversation({
  onTentativeUserTranscript: ({ user_transcript, event_id }) =>
    dispatch({ type: "tentative", text: user_transcript, eventId: event_id }),
});
```

## Private agents

Agent IDs only work for public agents. For a private agent, have your backend fetch a conversation token (WebRTC) or a signed URL (WebSocket) with your API key, and pass that to `startSession` instead of `agentId`. Never put an API key in the browser.

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm dev` | Start the dev server |
| `pnpm build` | Type-check and build for production |
| `pnpm test` | Run the unit tests |

## License

MIT
