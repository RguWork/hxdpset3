import { geminiGenerate } from '../gemini.js';
import { Agent1 } from '../agents/Agent1.js';
import { Agent2 } from '../agents/Agent2.js';
import { Agent3 } from '../agents/Agent3.js';



const SELECTION_SCHEMA = {
  type: 'OBJECT',
  properties: {
    agent: { type: 'STRING' },
    reasons: { type: 'STRING' }
  },
  required: ['agent']
};

export class RouterOrchestrator {
  constructor() {
    this.name = 'orchestrator_router';
    this.agentByName = {
      agent1: new Agent1(),
      agent2: new Agent2(),
      agent3: new Agent3()
    };
  }

  async _respondWith(agentName, contents) {
    const agent =
      this.agentByName?.[agentName] ??
      this.agentByName?.agent2; // sensible default

    const res = await agent.respond(contents);
    return res?.text || '';
  }

  async orchestrate(contents) {
    const orchestratorPrompt = `
        You are an orchestrator that selects exactly ONE agent to respond to the user.

        Think in two steps:
        1) Diagnose the user's primary need in the latest message (e.g., levity, structured advice, narrative perspective).
          Consider recent context lightly, but prioritize the latest message.
        2) Choose the single best-matching agent.

        Agents (choose only from these keys):
        - "agent1"  // e.g., Silly Goofball — humor, banter, playful relief
        - "agent2"  // e.g., Logical Advisor — clarity, steps, calm reasoning
        - "agent3"  // e.g., Storyteller — anecdotes, parables, perspective

        Constraints:
        - Output STRICT JSON only (no extra text).
        - Prefer clarity and coherence over breadth.
        - If the user explicitly asks for a style (joke, advice, story), honor that.
        - If the user is distressed, bias toward "agent2" (stabilize) or "agent3" (gentle narrative).
        - If the user is celebratory or joking, bias toward "agent1".

        Output format:
        {
          "agent": "agent2",
          "reasons": "User is overwhelmed and asked for help planning next steps; structured advice best fits."
        }
        `;

    const result = await geminiGenerate({
      contents,
      systemPrompt: orchestratorPrompt,
      config: { responseMimeType: 'application/json',responseSchema: SELECTION_SCHEMA }
    });


    let agent = 'agent2';
    let reasons = 'Defaulted to agent2';

    try {

      let orchestratorResponseText = result.text;

      const parsed = JSON.parse(orchestratorResponseText);
      const rawAgent = String(parsed?.agent || '').toLowerCase();
      
      if (rawAgent && this.agentByName[rawAgent]) agent = rawAgent;

      if (parsed?.reasons) reasons = String(parsed.reasons);
    } catch (_) {}

    const text = await this._respondWith(agent, contents);

    const frameSet = { frames: { persona: { value: agent, rationale: [reasons] } } };
    return { assistantMessage: text || '', frameSet, agent, reasons };
  }
}


