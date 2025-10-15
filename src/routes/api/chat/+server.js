import { json } from "@sveltejs/kit";
import { Orchestrator as JoySadRouter } from "$lib/orchestrators/ExampleJoySadOrchestrator.js";
import { RouterOrchestrator as Router } from "$lib/orchestrators/OrchestratorRouter.js";
import { AggregatorOrchestrator as Aggregator } from "$lib/orchestrators/OrchestratorAggregator.js";

const ORCHESTRATORS = {
  joysad: () => new JoySadRouter(),
  router: () => new Router(),
  aggregator: () => new Aggregator(),
};

function selectKey({ body, request }) {
  const url = new URL(request.url);
  return (
    body?.orchestrator || // body: { orchestrator: "aggregator" }
    url.searchParams.get("orc") || // query: ?orc=router
    request.headers.get("x-orchestrator") || // header: X-Orchestrator: joysad
    "router"
  );
}

/**
 * Handle chat POST requests for a single-turn pipeline execution.
 *
 * Parameters: ({ request }) SvelteKit request wrapper.
 * Returns: JSON response with pipeline output or error.
 */
export async function POST({ request }) {
  const body = await request.json().catch(() => ({}));
  const { history } = body || {};
  if (!Array.isArray(history)) {
    return json({ error: "history array is required" }, { status: 400 });
  }

  const key = selectKey({ body, request });
  const make = ORCHESTRATORS[key] || ORCHESTRATORS.router;
  const orchestrator = make();

  try {
    const contents = history.map((m) => ({
      role: m.role === "user" ? "user" : "model",
      parts: [{ text: m.content }],
    }));

    const { assistantMessage, frameSet, agent, reasons } =
      await orchestrator.orchestrate(contents);

    return json({
      assistantMessage,
      replierInput: {
        frameSet,
        contextCount: history.length,
        agent,
        reasons,
        orchestrator: key,
      },
    });
  } catch (err) {
    console.error("Chat pipeline error:", err); // <— add this
    const msg = String(err?.message || err || "").toLowerCase();
    if (
      msg.includes("gemini_api_key") ||
      msg.includes("gemini") ||
      msg.includes("api key")
    ) {
      return json({ error: "Gemini API key not found" }, { status: 400 });
    }
    return json(
      { error: "Pipeline error", details: String(err?.message || err) },
      { status: 500 }
    );
  }
}
