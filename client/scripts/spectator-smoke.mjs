import { Client } from "colyseus.js";

const ENDPOINT = process.env.ENDPOINT ?? "ws://localhost:2567";
const HTTP_BASE = process.env.HTTP_BASE ?? ENDPOINT.replace(/^ws/i, "http");
const TIMEOUT_MS = Number(process.env.TIMEOUT_MS ?? 20000);
const EXTRA_SPECTATORS = Number(process.env.EXTRA_SPECTATORS ?? 4);
const openRooms = new Set();

function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

function assert(condition, message) {
	if (!condition) throw new Error(`[ASSERT] ${message}`);
}

async function withTimeout(promise, ms, label) {
	let timer = null;
	const timeout = new Promise((_, reject) => {
		timer = setTimeout(() => reject(new Error(`Timeout after ${ms}ms: ${label}`)), ms);
	});
	try {
		return await Promise.race([promise, timeout]);
	} finally {
		if (timer) clearTimeout(timer);
	}
}

async function waitFor(predicate, label, ms = TIMEOUT_MS) {
	const deadline = Date.now() + ms;
	while (Date.now() < deadline) {
		const value = await predicate();
		if (value) return value;
		await sleep(40);
	}
	throw new Error(`Timeout after ${ms}ms: ${label}`);
}

function lobbyEvents() {
	return { slot: null, start: null, lastLobby: null };
}

function matchEvents() {
	return {
		assign: null,
		state: null,
		phaseChanged: [],
		effectChoices: [],
		reveals: [],
		logs: []
	};
}

function bindLobby(room, events) {
	room.onMessage("assign_slot", (msg) => {
		events.slot = msg?.slot || null;
	});
	room.onMessage("lobby_state", (msg) => {
		events.lastLobby = msg;
	});
	room.onMessage("start_match", (msg) => {
		events.start = msg;
	});
}

function bindMatch(room, events) {
	room.onMessage("assign_slot", (msg) => {
		events.assign = msg;
	});
	room.onMessage("phase_changed", (msg) => {
		events.phaseChanged.push(msg);
	});
	room.onMessage("effect_choice_required", (msg) => {
		events.effectChoices.push(msg);
	});
	room.onMessage("revealed_top_card", (msg) => {
		events.reveals.push(msg);
	});
	room.onMessage("effect_log", (msg) => {
		events.logs.push(msg);
	});
	room.onMessage("mulligan_resolved", (msg) => {
		events.mulliganResolved = msg;
	});
	room.onStateChange((state) => {
		events.state = state;
	});
}

function getPlayerBySlot(lobbyState, slot) {
	const players = Array.isArray(lobbyState?.players) ? lobbyState.players : [];
	return players.find((player) => player?.slot === slot) ?? null;
}

async function createReadyLobbyPair() {
	const clientA = new Client(ENDPOINT);
	const clientB = new Client(ENDPOINT);
	const eventsA = lobbyEvents();
	const eventsB = lobbyEvents();
	const roomA = await clientA.create("lobby");
	openRooms.add(roomA);
	bindLobby(roomA, eventsA);
	const roomB = await clientB.joinById(roomA.id);
	openRooms.add(roomB);
	bindLobby(roomB, eventsB);

	await waitFor(() => eventsA.lastLobby && eventsB.lastLobby, "lobby state on both clients");

	roomA.send("set_name", { name: "Tester A" });
	roomB.send("set_name", { name: "Tester B" });
	roomA.send("choose_deck", {
		deckId: "deck-a",
		leaderId: "Valbrak, O Mago Popular",
		cards: [],
		accessories: { sleeve: "sleeve-arcano", playmat: "playmat-livro-arcano" }
	});
	roomA.send("choose_leader", { leaderId: "Valbrak, O Mago Popular" });
	roomB.send("choose_deck", {
		deckId: "deck-b",
		leaderId: "Katsu, o Vingador",
		cards: [],
		accessories: { sleeve: "sleeve-marcial", playmat: "playmat-sede-de-vinganca" }
	});
	roomB.send("choose_leader", { leaderId: "Katsu, o Vingador" });

	await waitFor(() => {
		const lobby = eventsA.lastLobby ?? eventsB.lastLobby;
		const p1 = getPlayerBySlot(lobby, "p1");
		const p2 = getPlayerBySlot(lobby, "p2");
		return p1?.deckId && p2?.deckId && p1?.leaderId && p2?.leaderId;
	}, "decks/leaders reflected in lobby");

	roomA.send("ready", { ready: true });
	roomB.send("ready", { ready: true });

	await waitFor(() => eventsA.start && eventsB.start, "start_match for both players");

	return {
		clientA,
		clientB,
		lobbyA: roomA,
		lobbyB: roomB,
		startA: eventsA.start,
		startB: eventsB.start
	};
}

async function fetchJson(url) {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
	return response.json();
}

async function main() {
	console.log(`[SPECTATOR_SMOKE] endpoint=${ENDPOINT}`);
	const created = await createReadyLobbyPair();
	const matchRoomId = String(created.startA?.matchRoomId || "").trim();
	const spectatorRoomIdFromStart = String(created.startA?.spectatorRoomId || "").trim();
	const joinTokenA = String(created.startA?.joinToken || "").trim();
	const joinTokenB = String(created.startB?.joinToken || "").trim();
	assert(matchRoomId, "matchRoomId should exist in start_match payload");
	assert(spectatorRoomIdFromStart, "spectatorRoomId should exist in start_match payload");

	const matchClientA = new Client(ENDPOINT);
	const matchClientB = new Client(ENDPOINT);
	const playerAEvents = matchEvents();
	const playerBEvents = matchEvents();
	const playerARoom = await matchClientA.joinById(matchRoomId, { joinToken: joinTokenA });
	openRooms.add(playerARoom);
	bindMatch(playerARoom, playerAEvents);
	const playerBRoom = await matchClientB.joinById(matchRoomId, { joinToken: joinTokenB });
	openRooms.add(playerBRoom);
	bindMatch(playerBRoom, playerBEvents);

	const listedMatch = await waitFor(async () => {
		const list = await fetchJson(`${HTTP_BASE.replace(/\/+$/, "")}/matches`);
		return list.rooms?.find(room => room.roomId === matchRoomId);
	}, "joined match listed in /matches");
	assert(String(listedMatch.spectatorRoomId || "") === spectatorRoomIdFromStart, "listed spectatorRoomId should match start_match payload");
	console.log("[SPECTATOR_SMOKE] ✅ /matches lists the live match");
	const spectatorLookup = await fetchJson(`${HTTP_BASE.replace(/\/+$/, "")}/matches/${encodeURIComponent(matchRoomId)}/spectator`);
	assert(String(spectatorLookup?.spectatorRoomId || "") === spectatorRoomIdFromStart, "spectator lookup endpoint should resolve the spectator room");
	console.log("[SPECTATOR_SMOKE] ✅ spectator lookup endpoint resolves the room");
	const spectatorClients = [];
	const spectatorRooms = [];
	const spectatorEvents = [];
	for (let index = 0; index < EXTRA_SPECTATORS; index += 1) {
		const client = new Client(ENDPOINT);
		const room = await client.joinById(spectatorRoomIdFromStart);
		openRooms.add(room);
		const events = matchEvents();
		bindMatch(room, events);
		spectatorClients.push(client);
		spectatorRooms.push(room);
		spectatorEvents.push(events);
	}

	await waitFor(() => playerAEvents.state && playerBEvents.state && spectatorEvents.every((events) => !!events.state), "players and spectators receive initiative state");
	for (const [index, events] of spectatorEvents.entries()) {
		assert(events.state?.phase === "INITIATIVE", `spectator ${index} should observe INITIATIVE phase`);
		assert(events.state?.game?.p1?.sleeveId && events.state?.game?.p1?.playmatId, `spectator ${index} should receive p1 sleeve/playmat`);
		assert(events.state?.game?.p2?.sleeveId && events.state?.game?.p2?.playmatId, `spectator ${index} should receive p2 sleeve/playmat`);
	}

	let sawInitiativeRollsOnSpectators = false;
	await waitFor(() => {
		const state = playerAEvents.state;
		if (state.initiativeStatus === "ROLLING") {
			playerARoom.send("roll_initiative");
			playerBRoom.send("roll_initiative");
		}
		if (spectatorEvents.every((e) => Number(e.state?.p1InitiativeRoll || 0) > 0 && Number(e.state?.p2InitiativeRoll || 0) > 0)) {
			sawInitiativeRollsOnSpectators = true;
		}
		if (state.initiativeStatus === "CHOOSING" && sawInitiativeRollsOnSpectators) {
			const winner = state.initiativeWinnerSlot === playerAEvents.assign?.slot ? playerARoom : playerBRoom;
			winner.send("choose_starter", { starterSlot: "p1" });
		}
		return state.game.phase === "MULLIGAN" && spectatorEvents.every((e) => e.state?.game?.phase === "MULLIGAN");
	}, "initiative rolls propagate to spectators and resolve to opening hand");
	assert(sawInitiativeRollsOnSpectators, "spectators should observe rolled D20 values during INITIATIVE");

	for (const [index, events] of spectatorEvents.entries()) {
		assert(events.assign?.spectator === true, `spectator ${index} should receive spectator assign message`);
		const p1Hand = Array.from(events.state?.game?.p1?.hand ?? []);
		const p2Hand = Array.from(events.state?.game?.p2?.hand ?? []);
		const p1Deck = Array.from(events.state?.game?.p1?.deck ?? []);
		const p2Deck = Array.from(events.state?.game?.p2?.deck ?? []);
		assert(p1Hand.length > 0 && p2Hand.length > 0, `spectator ${index} should see hidden hand counts`);
		assert(p1Hand.every((value) => value === "__spectator_hand_hidden__"), `spectator ${index} p1 hand should be masked`);
		assert(p2Hand.every((value) => value === "__spectator_hand_hidden__"), `spectator ${index} p2 hand should be masked`);
		assert(p1Deck.every((value) => value === "__spectator_deck_hidden__"), `spectator ${index} p1 deck should be masked`);
		assert(p2Deck.every((value) => value === "__spectator_deck_hidden__"), `spectator ${index} p2 deck should be masked`);
		assert(events.effectChoices.length === 0, `spectator ${index} should not receive effect choices on join`);
		assert(events.reveals.length === 0, `spectator ${index} should not receive reveal events on join`);
	}
	console.log(`[SPECTATOR_SMOKE] ✅ ${EXTRA_SPECTATORS} spectator(s) received masked state`);

	playerARoom.send("submit_mulligan", { indices: [0, 2] });
	playerBRoom.send("submit_mulligan", { indices: [1] });
	await waitFor(() => playerAEvents.state.game.phase === "PREP"
		&& spectatorEvents.every(events => events.state?.game?.phase === "PREP" && !!events.mulliganResolved), "mulligan completes for players and spectators");
	for (const [index, events] of spectatorEvents.entries()) {
		const totalSwapped = Number(events.mulliganResolved?.p1Swapped || 0) + Number(events.mulliganResolved?.p2Swapped || 0);
		assert(totalSwapped === 3, `spectator ${index} should receive public mulligan swap counts`);
	}

	const phaseBefore = String(playerAEvents.state?.game?.phase || "");
	const phaseEventCountBefore = spectatorEvents[0]?.phaseChanged.length ?? 0;
	await spectatorRooms[0].send("next_phase");
	await sleep(250);
	const phaseAfterSpectatorSend = String(playerAEvents.state?.game?.phase || "");
	assert(phaseAfterSpectatorSend === phaseBefore, "spectator action should not change the phase");
	assert((spectatorEvents[0]?.phaseChanged.length ?? 0) === phaseEventCountBefore, "spectator action should not emit phase changes");
	console.log("[SPECTATOR_SMOKE] ✅ spectator actions do not mutate the match");

	const activePlayerRoom = String(playerAEvents.state?.game?.turnSlot || "") === String(playerAEvents.assign?.slot || "") ? playerARoom : playerBRoom;
	const activePlayerEvents = activePlayerRoom === playerARoom ? playerAEvents : playerBEvents;
	assert(activePlayerEvents.assign?.slot === playerAEvents.state.game.turnSlot, "the acting player must own the current turn");
	console.log("[SPECTATOR_SMOKE] phase transition", JSON.stringify({
		slot: activePlayerEvents.assign.slot,
		phase: activePlayerEvents.state.game.phase,
		counts: spectatorEvents.map(events => events.phaseChanged.length),
		baseline: phaseEventCountBefore
	}));
	const phaseBeforePlayerAction = String(activePlayerEvents.state?.game?.phase || "");
	activePlayerRoom.send("next_phase");
	const phasePayload = await waitFor(() => spectatorEvents.every((events) => events.phaseChanged.length >= phaseEventCountBefore + 1), "phase_changed delivered to all spectators");
	void phasePayload;
	await waitFor(() => spectatorEvents.every((events) => String(events.state?.game?.phase || "") !== phaseBeforePlayerAction), "spectator snapshots updated after phase change");
	console.log("[SPECTATOR_SMOKE] ✅ public phase updates propagate to every spectator");

	for (const [index, events] of spectatorEvents.entries()) {
		assert(events.effectChoices.length === 0, `spectator ${index} should still have no private choice prompts`);
		assert(events.reveals.length === 0, `spectator ${index} should still have no private reveal prompts`);
	}

	console.log("[SPECTATOR_SMOKE] ✅ all spectator smoke checks passed");
}

async function run() {
	try {
		await main();
	} finally {
		const results = await Promise.allSettled([...openRooms].filter(room => room.connection?.isOpen)
			.map(room => withTimeout(room.leave(), 5000, `leaving ${room.id}`)));
		const failures = results.filter(result => result.status === "rejected");
		if (failures.length) throw new AggregateError(failures.map(result => result.reason), "Spectator cleanup failed");
	}
}
run().catch(error => {
	console.error("[SPECTATOR_SMOKE] ❌ failed:", error?.stack ?? error);
	process.exitCode = 1;
});