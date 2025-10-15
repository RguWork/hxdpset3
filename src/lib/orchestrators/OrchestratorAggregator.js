// $lib/orchestrators/OrchestratorAggregator.js
import { geminiGenerate } from "../gemini.js";
import { Agent1 } from "../agents/Agent1.js"; // e.g., Goofball
import { Agent2 } from "../agents/Agent2.js"; // e.g., Logical Advisor
import { Agent3 } from "../agents/Agent3.js"; // e.g., Storyteller

export class AggregatorOrchestrator {
  constructor() {
    this.name = "orchestrator_aggregator";
    this.agentByName = {
      agent1: new Agent1(),
      agent2: new Agent2(),
      agent3: new Agent3(),
    };
    this.defaultBlend = { agent1: 0.25, agent2: 0.45, agent3: 0.3 };
  }

  _latestUser(contents) {
    if (!Array.isArray(contents)) return "";
    for (let i = contents.length - 1; i >= 0; i--) {
      const turn = contents[i];
      if (turn?.role === "user") {
        const part = (turn.parts || []).find(
          (p) => typeof p?.text === "string"
        );
        return part?.text ?? "";
      }
    }
    return "";
  }

  _truncate(s, n = 1200) {
    const t = (s || "").toString();
    return t.length > n ? t.slice(0, n) + "…" : t;
  }

  async _fanout(contents) {
    // Call all agents in parallel; each must implement respond(contents) -> { text }
    const keys = Object.keys(this.agentByName);
    const settled = await Promise.allSettled(
      keys.map(async (k) => {
        const res = await this.agentByName[k].respond(contents);
        return [k, (res?.text ?? "").toString()];
      })
    );
    const outputs = {};
    for (const r of settled) {
      if (r.status === "fulfilled") {
        const [k, txt] = r.value;
        outputs[k] = txt;
      } else {
        // On failure, keep an empty string to avoid breaking synthesis
        // (you could also log r.reason here)
        const idx = settled.indexOf(r);
        const key = keys[idx];
        outputs[key] = "";
      }
    }
    return outputs;
  }

  async orchestrate(contents) {
    // 1) Get drafts from all three agents
    const agentOutputs = await this._fanout(contents);

    // 2) Build an aggregation bundle as TEXT (Gemini parts must be text/file/inline_data)
    const latest = this._latestUser(contents);
    const bundle = JSON.stringify(
      {
        latestUser: latest,
        defaultBlend: this.defaultBlend,
        agentOutputs: {
          agent1: this._truncate(agentOutputs.agent1),
          agent2: this._truncate(agentOutputs.agent2),
          agent3: this._truncate(agentOutputs.agent3),
        },
      },
      null,
      2
    );

    // 3) One synthesis call (router-like structure)
    const AGG_PROMPT = `
You are an aggregator that blends three companion personas into ONE cohesive reply.

Personas:
- agent1: Silly Goofball — humor, playful relief
- agent2: Logical Advisor — clarity, steps, calm reasoning
- agent3: Storyteller — anecdotes, perspective

Goals:
1) Prioritize the user's latest message and emotional need.
2) Integrate strengths: brief validation, clear next steps, and a small anecdote if helpful.
3) Keep it concise, humane, and non-redundant.

Rules:
- If distressed → emphasize agent2 and agent3; keep agent1 light.
- If celebratory/joking → emphasize agent1; keep advice minimal.
- Respect explicit style requests (joke, advice, story).
- Resolve conflicts; prefer safety & clarity.
- Output ONLY the final message text (no JSON, no preamble).
`.trim();

    const result = await geminiGenerate({
      contents: [
        {
          role: "user",
          parts: [{ text: `AGGREGATION CONTEXT (JSON):\n${bundle}` }],
        },
      ],
      systemPrompt: AGG_PROMPT,
      config: { responseMimeType: "text/plain" },
    });

    const assistantMessage = (result?.text ?? "").toString();

    // 4) Provenance frame (for your debug panel)
    const usedAgents = Object.entries(agentOutputs)
      .filter(([, txt]) => (txt || "").trim().length > 0)
      .map(([k]) => k);

    const frameSet = {
      frames: {
        aggregator: {
          usedAgents,
          rationale: [
            "Blended outputs from agent1/agent2/agent3 with tone-sensitive weighting",
          ],
        },
        // Optional debugging: include raw snippets (already truncated above)
        sources: agentOutputs,
      },
    };

    // Return shape compatible with your endpoint’s destructuring
    return {
      assistantMessage,
      frameSet,
      agent: "aggregator",
      reasons: "Synthesized from agent1/agent2/agent3",
    };
  }

  // Optional convenience if some callers prefer (userMessage, context)
  async orchestrateWithArgs(userMessage, context = {}) {
    return this.orchestrate([
      { role: "user", parts: [{ text: userMessage }] },
      ...(context?.history || []),
    ]);
  }
}
