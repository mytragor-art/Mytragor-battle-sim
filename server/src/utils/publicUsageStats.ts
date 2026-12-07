import { Router } from "express";

type Counter = { name: string; decks: number; copies: number; plays: number };
type UsageSnapshot = {
	updatedAt: string; days: number; mode: string; decks: number;
	storage: { persistentConfigured: boolean; healthy: boolean };
	leaders: Counter[]; cards: Counter[];
};

export function publicUsageSnapshot(data: UsageSnapshot) {
	const byDecks = (a: Counter, b: Counter) => b.decks - a.decks || b.plays - a.plays || a.name.localeCompare(b.name, "pt-BR");
	const names = (rows: Counter[]) => rows.slice(0, 10).map(row => ({ name: row.name }));
	return {
		updatedAt: data.updatedAt, days: data.days, mode: data.mode,
		empty: data.decks === 0 && data.leaders.length === 0 && data.cards.length === 0,
		storage: { persistentConfigured: data.storage.persistentConfigured, healthy: data.storage.healthy },
		leaders: names([...data.leaders].sort((a, b) => b.decks - a.decks || a.name.localeCompare(b.name, "pt-BR"))),
		cards: names([...data.cards].sort(byDecks)),
		cardsByPlays: names([...data.cards].sort((a, b) => b.plays - a.plays || byDecks(a, b)))
	};
}

export function publicUsageRouter(load: (mode: "all" | "pvp" | "solo" | "ai", days: number) => Promise<ReturnType<typeof publicUsageSnapshot>>) {
	const router = Router();
	const cache = new Map<string, { expires: number; value: ReturnType<typeof publicUsageSnapshot> }>();
	router.get("/usage-stats", async (req, res) => {
		const mode = String(req.query.mode || "all");
		const days = Number(req.query.days || 30);
		if (!(mode === "all" || mode === "pvp" || mode === "solo" || mode === "ai") || ![7, 30, 90].includes(days)) {
			res.status(400).json({ error: "invalid_stats_filter" });
			return;
		}
		try {
			const key = `${mode}:${days}`;
			let cached = cache.get(key);
			if (!cached || cached.expires <= Date.now()) {
				cached = { expires: Date.now() + 5000, value: await load(mode, days) };
				cache.set(key, cached);
			}
			res.setHeader("Cache-Control", "public, max-age=30");
			res.json(cached.value);
		} catch (error) {
			console.error("[statistics] Public statistics unavailable.", error);
			res.status(503).json({ error: "statistics_unavailable" });
		}
	});
	return router;
}
