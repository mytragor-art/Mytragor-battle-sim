import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { PGlite } from "@electric-sql/pglite";
import { Client } from "colyseus.js";

const require = createRequire(new URL("../../server/package.json", import.meta.url));
const { DatabaseStatistics, MatchStatisticsRecorder, statisticsCatalog, statistics } = require("./dist/utils/matchStatistics");
const { usageCard } = require("./dist/utils/usageStats");
const { publicUsageRouter, publicUsageSnapshot } = require("./dist/utils/publicUsageStats");
const root = await mkdtemp(path.join(tmpdir(), "mytragor-db-stats-"));
const db = new PGlite();
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const stores = [];
const originalFetch = globalThis.fetch;
const env = {
	MYTRAGOR_STATS_BACKEND: "supabase", MYTRAGOR_INVENTORY_ENABLED: "false",
	SUPABASE_URL: "https://local-test.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
	SUPABASE_STATS_SECRET_KEY: "sb_secret_test", STATS_OUTBOX_FILE: path.join(root, "rooms.json")
};
const previousEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
let gameServer;
let serviceInitialized = false;
let offline = false;
const errors = [];
const originalError = console.error;
console.error = (...args) => { errors.push(args.map(String).join(" ")); };

async function asRole(role, sql, params = []) {
	return db.transaction(async tx => {
		assert.ok(["anon", "authenticated", "service_role"].includes(role));
		await tx.exec(`set local role ${role}`);
		await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [role === "authenticated" ? A : ""]);
		return tx.query(sql, params);
	});
}
const rpc = async (name, value) => asRole("service_role", `select public.${name}($1::jsonb)`, [JSON.stringify(value)]);
const remote = {
	async syncCatalog(value) { if (offline) throw new Error("simulated offline"); await rpc("mytragor_stats_sync_catalog", value); },
	async record(value) { if (offline) throw new Error("simulated offline"); await rpc("mytragor_stats_record", value); },
	async snapshot(mode, days) {
		if (offline) throw new Error("simulated offline");
		return (await asRole("anon", "select mytragor_public_usage_stats($1,$2) as data", [mode, days])).rows[0].data;
	}
};
function store(name, transport = remote) {
	const instance = new DatabaseStatistics(path.join(root, name), transport);
	stores.push(instance);
	return instance;
}
const game = () => ({
	turn: 1,
	p1: { leaderId: "ranza", hand: ["Cão de Caça Feroz"], deck: ["Cão de Caça Feroz", "token_povo"], displayName: "PRIVATE_PLAYER" },
	p2: { leaderId: "katsu", hand: [], deck: ["Cervo de Galhos Brancos"] }
});
function documents(mode = "pvp", result = "p1") {
	const events = [];
	const collector = new MatchStatisticsRecorder(mode, { enqueue: document => events.push(structuredClone(document)) });
	const state = game();
	collector.record("mulligan_start", {}, state);
	collector.record("mulligan_start", {}, state);
	const play = { slot: "p1", cardId: "Cão de Caça Feroz", fromHand: true, seq: 10 };
	collector.record("card_played", play, state);
	collector.record("card_played", play, state);
	collector.record("card_played", { ...play, fromHand: false, seq: 11 }, state);
	collector.record("card_played", { ...play, cardId: "Cervo de Galhos Brancos", seq: 12 }, state);
	state.turn = 8;
	collector.record("turn_start", {}, state);
	if (result) {
		collector.record("match_ended", { winner: result, reason: "concede" }, state);
		collector.record("match_ended", { winner: result, reason: "concede" }, state);
	}
	collector.dispose();
	assert.equal(events.length, 2);
	assert.equal(events[0].status, "active");
	assert.equal(events[1].turns, 8);
	assert.equal(events[1].p1.cards[0].copies, 2);
	assert.equal(events[1].p1.cards[0].plays, 1);
	assert.equal(events[1].p1.cards[1].copies, 0);
	assert.equal(events[1].p1.cards[1].plays, 1);
	assert.ok(!JSON.stringify(events).includes("PRIVATE_PLAYER"));
	return events;
}
async function until(predicate, label) {
	for (let tries = 0; tries < 200; tries++) {
		if (await predicate()) return;
		await new Promise(resolve => setTimeout(resolve, 25));
	}
	throw new Error(`Timed out: ${label}`);
}

try {
	await db.exec(`
		create role anon nologin; create role authenticated nologin;
		create role service_role nologin bypassrls; create role supabase_auth_admin nologin;
		create schema auth; create table auth.users(id uuid primary key);
		create function auth.uid() returns uuid language sql stable as
			$$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
		grant usage on schema public,auth to anon,authenticated,service_role;
		grant execute on function auth.uid() to anon,authenticated,service_role;
		insert into auth.users values ('${A}'),('${B}');
	`);
	const migrations = new URL("../../supabase/migrations/", import.meta.url);
	for (const name of (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort()) {
		await db.exec(await readFile(new URL(name, migrations), "utf8"));
	}
	await db.exec("update mytragor_feature_releases set control='forced_on' where id='accounts_and_decks'");
	const catalog = statisticsCatalog();
	assert.ok(catalog.length > 50);
	await remote.syncCatalog(catalog);
	const dog = usageCard("Cão de Caça Feroz").key;
	const deer = usageCard("Cervo de Galhos Brancos").key;
	const [start, end] = documents();
	for (const role of ["anon", "authenticated"]) {
		for (const table of ["mytragor_stats_matches", "mytragor_stats_catalog", "mytragor_admin_match_seats", "mytragor_admin_match_cards", "mytragor_admin_card_performance", "mytragor_admin_leader_performance", "mytragor_admin_saved_card_usage"]) {
			await assert.rejects(asRole(role, `select * from public.${table}`), /permission denied/);
		}
		await assert.rejects(asRole(role, "select mytragor_stats_record($1::jsonb)", [JSON.stringify(end)]), /permission denied/);
		await assert.rejects(asRole(role, "select mytragor_stats_sync_catalog($1::jsonb)", [JSON.stringify(catalog)]), /permission denied/);
		await assert.rejects(asRole(role, "insert into mytragor_stats_matches(id) values ($1)", [randomUUID()]), /permission denied/);
	}
	await remote.record(start);
	await remote.record(end);
	await remote.record(end);
	await remote.record(start);
	assert.equal((await db.query("select count(*)::int as n from mytragor_stats_matches")).rows[0].n, 1);
	await assert.rejects(remote.record({ ...end, winner: "p2" }), /already finalized/);
	const changed = structuredClone(end);
	changed.p1.cards[0].copies++;
	await assert.rejects(remote.record(changed), /identity cannot change/);
	await assert.rejects(remote.record({ ...end, id: randomUUID(), user_id: A }), /Invalid match document/);
	await remote.record(documents("solo", "p2")[1]);
	await remote.record(documents("pvp", "draw")[1]);
	await remote.record(documents("pvp", null)[1]);
	const performance = (await asRole("service_role", "select * from mytragor_admin_card_performance where mode='pvp' and card_id=$1", [dog])).rows[0];
	assert.equal(Number(performance.deck_participations), 3);
	assert.equal(Number(performance.completed_decks), 2);
	assert.equal(Number(performance.wins), 1);
	assert.equal(Number(performance.draws), 1);
	assert.equal(Number(performance.win_rate), 50);
	const generated = (await asRole("service_role", "select * from mytragor_admin_card_performance where mode='pvp' and card_id=$1", [deer])).rows[0];
	assert.equal(Number(generated.deck_participations), 3, "Generated copies do not inflate presence");
	assert.equal(Number(generated.completed_decks), 2);
	assert.equal(Number(generated.resolved_plays), 3);
	const modes = (await asRole("service_role", "select mode,result from mytragor_admin_match_seats where mode in ('solo','ai') order by mode")).rows;
	assert.deepEqual(modes, [{ mode: "ai", result: "win" }, { mode: "solo", result: "loss" }]);
	console.log("PASS DB: all migrations, private permissions, immutable/idempotent facts, snapshot copies, authoritative outcomes, W/L/D samples and PvP/solo/AI separation.");

	await db.query("insert into mytragor_decks(user_id,payload) values ($1,$2),($3,$4)", [
		A, { name: "PRIVATE_DECK", cards: ["Cão de Caça Feroz", "cao de caca feroz", { name: "Cervo de Galhos Brancos" }, "Desconhecida"] },
		B, { cards: ["Cão de Caça Feroz"] }
	]);
	const saved = (await asRole("service_role", "select * from mytragor_admin_saved_card_usage where card_id=$1", [dog])).rows[0];
	assert.equal(Number(saved.saved_decks), 2);
	assert.equal(Number(saved.accounts), 2);
	assert.equal(Number(saved.copies), 3);
	assert.equal((await asRole("service_role", "select * from mytragor_admin_saved_card_usage where not recognized")).rows.length, 1);
	await db.exec("update mytragor_decks set payload='{\"cards\":[]}'");
	assert.equal((await db.query("select p1->'cards'->0->>'copies' as n from mytragor_stats_matches where id=$1", [end.id])).rows[0].n, "2");
	const historical = structuredClone(end);
	historical.id = randomUUID();
	historical.started_at = historical.ended_at = new Date(Date.now() - 8 * 86400000).toISOString();
	historical.p1.cards = catalog.filter(row => !["leader", "chosen", "fragment"].includes(row.kind)).slice(0, 15)
		.map((row, i) => ({ id: row.id, name: row.name, copies: 1, plays: i }));
	await remote.record(historical);
	assert.equal((await remote.snapshot("pvp", 7)).cards.length, 2);
	assert.equal((await remote.snapshot("pvp", 30)).cards.length, 10);
	const old = { ...historical, id: randomUUID(), started_at: new Date(Date.now() - 100 * 86400000).toISOString(), ended_at: new Date(Date.now() - 100 * 86400000).toISOString() };
	await remote.record(old);
	assert.equal((await asRole("service_role", "select count(*)::int as n from mytragor_stats_matches")).rows[0].n, 6);
	for (const role of ["anon", "authenticated"]) {
		for (const mode of ["all", "pvp", "solo", "ai"]) {
			const data = (await asRole(role, "select mytragor_public_usage_stats($1,7) as data", [mode])).rows[0].data;
			assert.deepEqual(Object.keys(data).sort(), ["updatedAt", "days", "mode", "empty", "leaders", "cards", "cardsByPlays"].sort());
			for (const rows of [data.leaders, data.cards, data.cardsByPlays]) {
				assert.ok(rows.length <= 10);
				rows.forEach(row => assert.deepEqual(Object.keys(row), ["name"]));
			}
			assert.ok(!JSON.stringify(data).includes("PRIVATE_"));
		}
		await assert.rejects(asRole(role, "select mytragor_public_usage_stats('bad',7)"), /Invalid statistics filters/);
	}
	console.log("PASS Saved decks: aliases, copies, distinct lists/accounts, drafts/unknown cards and independent match history. Public RPC exposes only Top 10 names.");

	const queue = store("queue.json");
	assert.equal(await queue.initialize(), true);
	offline = true;
	const queued = documents()[1];
	queue.enqueue(queued);
	assert.equal(await queue.flush(), false);
	assert.equal(JSON.parse(await readFile(path.join(root, "queue.json"), "utf8")).entries.length, 1);
	await queue.close();
	offline = false;
	const restored = store("queue.json");
	assert.equal(await restored.initialize(), true);
	assert.equal((await db.query("select count(*)::int as n from mytragor_stats_matches where id=$1", [queued.id])).rows[0].n, 1);
	assert.equal(JSON.parse(await readFile(path.join(root, "queue.json"), "utf8")).entries.length, 0);

	let acknowledge;
	let received;
	const waiting = new Promise(resolve => { received = resolve; });
	const race = store("race.json", { ...remote, async record(value) {
		await remote.record(value);
		if (value.status === "active") { received(); await new Promise(resolve => { acknowledge = resolve; }); }
	} });
	await race.initialize();
	const racing = documents();
	race.enqueue(racing[0]);
	await waiting;
	race.enqueue(racing[1]);
	await until(async () => JSON.parse(await readFile(path.join(root, "race.json"), "utf8")).entries[0]?.status === "completed", "terminal snapshot persisted during delayed HTTP");
	acknowledge();
	assert.equal(await race.flush(), true);
	assert.equal((await db.query("select status from mytragor_stats_matches where id=$1", [racing[0].id])).rows[0].status, "completed");
	let lostAck = true;
	const lost = store("ack.json", { ...remote, async record(value) { await remote.record(value); if (lostAck) { lostAck = false; throw new Error("response lost after commit"); } } });
	await lost.initialize();
	const acknowledged = documents()[1];
	lost.enqueue(acknowledged);
	await lost.flush();
	assert.equal((await db.query("select count(*)::int as n from mytragor_stats_matches where id=$1", [acknowledged.id])).rows[0].n, 1);
	const corruptFile = path.join(root, "corrupt.json");
	await writeFile(corruptFile, '{"version":1,"entries":[{"bad":true}]}');
	const corrupt = store("corrupt.json");
	assert.equal(await corrupt.initialize(), false);
	assert.equal(await corrupt.close(), false);
	assert.equal(await readFile(corruptFile, "utf8"), '{"version":1,"entries":[{"bad":true}]}');
	console.log("PASS Outbox: offline/restart recovery, no deletion before confirmation, delayed-start/terminal race, lost acknowledgement retry, corruption preserved without blocking gameplay.");

	Object.assign(process.env, env);
	const testSession = "test.account.session";
	globalThis.fetch = async (input, init) => {
		const request = new Request(input, init);
		if (!request.url.startsWith(env.SUPABASE_URL)) return originalFetch(input, init);
		const name = new URL(request.url).pathname.split("/").pop();
		if (name === "mytragor_feature_status" || name === "user") {
			assert.equal(request.headers.get("apikey"), env.SUPABASE_PUBLISHABLE_KEY);
			assert.equal(request.headers.get("Authorization"), `Bearer ${testSession}`);
			if (name === "user") return Response.json({ id: A, is_anonymous: false });
			const { p_feature_id } = await request.json();
			return Response.json((await asRole("authenticated", "select * from mytragor_feature_status($1)", [p_feature_id])).rows);
		}
		assert.equal(request.headers.get("apikey"), name === "mytragor_public_usage_stats" ? env.SUPABASE_PUBLISHABLE_KEY : env.SUPABASE_STATS_SECRET_KEY);
		assert.equal(request.headers.get("Authorization"), null);
		const body = await request.json();
		if (name === "mytragor_stats_sync_catalog") { await remote.syncCatalog(body.p_catalog); return new Response(null, { status: 204 }); }
		if (name === "mytragor_stats_record") { await remote.record(body.p_match); return new Response(null, { status: 204 }); }
		assert.equal(name, "mytragor_public_usage_stats");
		return Response.json(await remote.snapshot(body.p_mode, body.p_days));
	};
	await statistics.initialize();
	serviceInitialized = true;
	const express = require("express");
	const { Server } = require("colyseus");
	const { WebSocketTransport } = require("@colyseus/ws-transport");
	const { SoloMatchRoom } = require("./dist/rooms/SoloMatchRoom");
	const app = express();
	app.use(publicUsageRouter(statistics.snapshot));
	app.use("/offline", publicUsageRouter(async () => { throw new Error("simulated offline"); }));
	const http = createServer(app);
	gameServer = new Server({ transport: new WebSocketTransport({ server: http }), greet: false, gracefullyShutdown: false });
	gameServer.define("solo_match", SoloMatchRoom);
	await gameServer.listen(0, "127.0.0.1");
	const endpoint = `http://127.0.0.1:${http.address().port}`;
	assert.equal((await fetch(`${endpoint}/usage-stats?mode=bad`)).status, 400);
	assert.equal((await fetch(`${endpoint}/usage-stats?days=8`)).status, 400);
	assert.equal((await fetch(`${endpoint}/offline/usage-stats`)).status, 503);
	const deck = { leaderId: "ranza", cards: Array(40).fill("Cão de Caça Feroz") };
	const joinToken = `private-test-${randomUUID()}`;
	const room = await new Client(endpoint.replace("http", "ws")).create("solo_match", {
		joinToken, seatReservation: { joinToken, lobbySessionId: joinToken, slot: "p1", displayName: "PRIVATE_ROOM_PLAYER" },
		p1: deck, p2: deck, bot: deck, inventoryTokens: { p1: testSession }
	});
	room.onMessage("*", () => {});
	room.onStateChange(state => {
		if (state.phase !== "INITIATIVE") return;
		if (state.initiativeStatus === "ROLLING" && !state.p1InitiativeRoll) room.send("roll_initiative");
		if (state.initiativeStatus === "CHOOSING") room.send("choose_starter", { starterSlot: "p1" });
	});
	if (room.state.phase === "INITIATIVE" && room.state.initiativeStatus === "ROLLING" && !room.state.p1InitiativeRoll) {
		room.send("roll_initiative");
	}
	await until(() => room.state.game?.phase === "MULLIGAN", "actual room opening");
	room.send("concede");
	await until(() => room.state.phase === "FINISHED", "engine concession");
	await statistics.flush();
	const actual = (await db.query("select * from mytragor_stats_matches where mode='solo' and reason='concede' and p1->'cards'->0->>'copies'='40'")).rows;
	assert.equal(actual.length, 1);
	assert.equal(actual[0].winner, "p2");
	assert.equal(actual[0].status, "completed");
	assert.ok(!JSON.stringify(actual).includes(joinToken) && !JSON.stringify(actual).includes("PRIVATE_ROOM_PLAYER"));
	const response = await fetch(`${endpoint}/usage-stats?mode=solo&days=7`);
	assert.equal(response.status, 200);
	const payload = await response.json();
	assert.ok(payload.leaders.some(row => /Ranza/i.test(row.name)));
	assert.ok(payload.cards.some(row => /Caça Feroz/i.test(row.name)));
	assert.ok(!("decks" in payload));
	for (const list of [payload.leaders, payload.cards, payload.cardsByPlays]) list.forEach(row => assert.deepEqual(Object.keys(row), ["name"]));
	await room.leave();
	const publicLegacy = publicUsageSnapshot({
		updatedAt: new Date().toISOString(), days: 7, mode: "all", decks: 400,
		storage: { persistentConfigured: true, healthy: true },
		leaders: [], cards: Array.from({ length: 20 }, (_, i) => ({ name: `Card ${i}`, decks: i, plays: i, copies: i }))
	});
	assert.equal(publicLegacy.cards.length, 10);
	assert.equal(publicLegacy.cards[0].name, "Card 19");
	assert.ok(!("decks" in publicLegacy));
	assert.ok(errors.some(message => message.includes("unconfirmed records retained")));
	assert.ok(errors.some(message => message.includes("existing file preserved")));
	await db.exec(await readFile(new URL("../../supabase/statistics-reports.sql", import.meta.url), "utf8"));
	console.log("PASS Real Colyseus + HTTP: opening snapshot, engine concession, 40 initial copies, database result, backend-only credentials, Top 10 without numbers, invalid filters and explicit offline 503.");
	console.log("NOT TESTED: hosted migration/RPC or production deployment; no remote changes made.");
} finally {
	if (gameServer) await gameServer.gracefullyShutdown(false);
	if (serviceInitialized) await statistics.flush();
	for (const instance of stores) await instance.close();
	globalThis.fetch = originalFetch;
	for (const [key, value] of Object.entries(previousEnv)) {
		if (value === undefined) delete process.env[key]; else process.env[key] = value;
	}
	console.error = originalError;
	await db.close();
	await rm(root, { recursive: true, force: true });
}
